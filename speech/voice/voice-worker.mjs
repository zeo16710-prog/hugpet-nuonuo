import * as ort from '../ort.wasm.min.mjs';
import {phones} from './quick-phones.mjs';

ort.env.wasm.numThreads=1;
let runtime;
async function init(){
  const get=async file=>{
    const res=await fetch(new URL(file,import.meta.url),{cache:'force-cache'});
    if(!res.ok)throw Error('voice assets');
    return res;
  };
  const [bytes,dict]=await Promise.all([
    get('quick-zh.onnx').then(r=>r.arrayBuffer()),
    get('mandarin.json').then(r=>r.json())
  ]);
  if(bytes.byteLength!==30482262)throw Error('incomplete voice');
  const session=await ort.InferenceSession.create(new Uint8Array(bytes),{executionProviders:['wasm']});
  return {session,dict};
}
const ids=(x,shape=[1])=>new ort.Tensor('int64',BigInt64Array.from(x,BigInt),shape);
const scalar=n=>new ort.Tensor('float32',Float32Array.of(n),[1]);

self.onmessage=async({data})=>{
  if(data.warm){
    try{await (runtime??=init());}catch{runtime=null;}
    return;
  }
  try{
    const {session,dict}=await (runtime??=init());
    const x=phones(data.text,dict);
    if(x.length<6||x.length>90)throw Error('voice input');
    const {audio}=await session.run({
      tokens:ids(x,[1,x.length]),tokens_lens:ids([x.length]),speaker:ids([103]),
      noise_scale:scalar(.64),alpha:scalar(1.27),noise_scale_dur:scalar(.68)
    });
    const raw=audio.data;
    let energy=0,first=raw.length,last=0;
    for(let i=0;i<raw.length;i++){
      energy+=raw[i]*raw[i];
      if(Math.abs(raw[i])>.004){first=Math.min(first,i);last=i;}
    }
    if(!Number.isFinite(energy)||energy<=0||last<=first)throw Error('empty voice');
    const gain=Math.min(9,.115/Math.sqrt(energy/raw.length));
    const wave=raw.slice(Math.max(0,first-240),last+650);
    for(let i=0;i<wave.length;i++){
      const fade=Math.min(1,i/40,(wave.length-1-i)/65);
      wave[i]=.95*Math.tanh(gain*wave[i])*fade;
    }
    self.postMessage({wave,rate:8000},[wave.buffer]);
  }catch{
    self.postMessage({error:true});
  }
};
