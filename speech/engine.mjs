import * as ort from './ort.wasm.min.mjs';
import { features, downsample } from './features.mjs';

// Invert the printable ranges used by Icefall byte-BPE. A character can span
// several tokens and several inference chunks, so decode only at end of turn.
export function vocabulary(text) {
  const byCode=new Map();
  for(const [start,end,base] of [[0,32,256],[32,127,32],[127,145,288],[145,156,308],[156,164,321],[164,217,330],[217,256,384]]){
    for(let i=start;i<end;i++) byCode.set(i-start+base,i);
  }
  const pieces=[];
  for(const line of text.trim().split(/\r?\n/)){
    const [piece,id]=line.split(' ');
    pieces[Number(id)]=Array.from(piece.replaceAll('▁',''),c=>byCode.get(c.codePointAt(0)));
  }
  return pieces;
}

// Sometimes a competing token lands between the first and last UTF-8
// bytes of one Han character. Only accept the retry if it supplies that
// one character, both surviving bytes agree and both neighbors are intact.
function confirmsSplit(first,second,bytes) {
  const match=/^([^�]+)�([\u4e00-\u9fff])�([^�]+)$/.exec(first);
  if (!match || !bytes) return false;
  const [,left,middle,right]=match;
  if (!second.endsWith(right) || second.length!==left.length+1+right.length) return false;
  const replacement=second[left.length];
  if (!/^[\u4e00-\u9fff]$/.test(replacement) ||
      /[不没别无未非莫否勿要想停我你他她它谁零一二三四五六七八九十两]/.test(middle+replacement)) return false;
  const encoder=new TextEncoder();
  const pos=encoder.encode(left).length;
  const word=encoder.encode(replacement);
  return bytes.length===pos+5+encoder.encode(right).length &&
    bytes[pos]===word[0] && bytes[pos+4]===word[2] &&
    encoder.encode(middle).every((b,i)=>bytes[pos+1+i]===b);
}

// Re-evaluate damaged text only once with a different frame origin.
export async function decodeTurn(pcm,infer) {
  let bytes;
  const first=await infer(pcm,raw=>{bytes=raw;});
  if (!first.includes('�')) return first;
  const intact=first.split(/�+/);
  const start=pcm.findIndex(x=>Math.abs(x)>.015);
  if (start<0 || intact.join('').length<2) return '';
  // A broken character can land on the same chunk boundary again.
  // Shift by half a block for endings. Give a split erhua syllable
  // before a continuation another 100 ms of lead-in on that same retry.
  // Keep the existing limit on trimming the gate's half-second pre-roll.
  const split=bytes && /^[^�]+�[\u4e00-\u9fff]�[^�]+$/.test(first);
  const lead=split || /一(?:会�.|��)/.test(first) ? 6720 : first.endsWith('�') ? 5120 : 2440;
  const shift=Math.max(-8000,lead-start);
  const aligned=new Float32Array(pcm.length+shift);
  aligned.set(pcm.subarray(Math.max(0,-shift)),Math.max(0,shift));
  const second=await infer(aligned);
  if (second.includes('�') || !second.startsWith(intact[0])) return '';
  if (split && confirmsSplit(first,second,bytes)) return second;
  let cursor=intact[0].length;
  for (const part of intact.slice(1)) {
    const at=part ? second.indexOf(part,cursor+1) : second.length;
    if (at<=cursor || at>cursor+3) return '';
    cursor=at+part.length;
  }
  return cursor===second.length ? second : '';
}

export async function createDecoder(model,text) {
  ort.env.wasm.numThreads=1;
  const session=await ort.InferenceSession.create(model,{executionProviders:['wasm']});
  const pieces=vocabulary(text);
  return (samples,rate)=>decodeTurn(downsample(samples,rate),infer);
  async function infer(pcm,onDamage) {
    const logMel=features(pcm);
    const feeds={};
    for(const {name,type,shape} of session.inputMetadata.slice(1)){
      const dims=shape.map(d=>d==='N'?1:d);
      const ArrayType=type==='int64'?BigInt64Array:Float32Array;
      feeds[name]=new ort.Tensor(type,new ArrayType(dims.reduce((a,b)=>a*b)),dims);
    }
    let previous=0;
    const bytes=[];
    for(let pos=0;pos<logMel.length;pos+=64*80){
      const block=new Float32Array(77*80).fill(-15.94);
      block.set(logMel.subarray(pos,pos+block.length));
      feeds.x=new ort.Tensor('float32',block,[1,77,80]);
      const output=await session.run(feeds);
      for(const name of session.inputNames.slice(1)) feeds[name]=output['new_'+name];
      const {data,dims}=output.log_probs;
      const width=dims.at(-1);
      for(let i=0;i<data.length;i+=width){
        let best=0;
        for(let j=1;j<width;j++) if(data[i+j]>data[i+best]) best=j;
        if(best>2 && best!==previous) bytes.push(...pieces[best]);
        previous=best;
      }
    }
    const raw=new Uint8Array(bytes);
    const decoded=new TextDecoder().decode(raw).trim();
    if (decoded.includes('�')) onDamage?.(raw);
    return decoded;
  };
}
