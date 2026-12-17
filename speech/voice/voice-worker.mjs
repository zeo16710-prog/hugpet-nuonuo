import * as ort from '../ort.wasm.min.mjs';
import {encode} from './mandarin.mjs';

ort.env.wasm.numThreads=1;
let runtime;
async function init(){
  const get=async file=>{
    const res=await fetch(new URL(file,import.meta.url),{cache:'force-cache'});
    if(!res.ok)throw Error('voice assets');
    return res;
  };
  const [bytes,dict]=await Promise.all([
    get('model.int8.onnx').then(r=>r.arrayBuffer()),
    get('mandarin.json').then(r=>r.json())
  ]);
  if(bytes.byteLength!==53517430)throw Error('incomplete voice');
  const session=await ort.InferenceSession.create(new Uint8Array(bytes),{executionProviders:['wasm']});
  return {session,dict};
}
const ids=(x,shape=[1])=>new ort.Tensor('int64',BigInt64Array.from(x,BigInt),shape);
const scalar=n=>new ort.Tensor('float32',Float32Array.of(n),[1]);

self.onmessage=async({data})=>{
  try{
    const {session,dict}=await (runtime??=init());
    const {x,tones}=encode(data.text,dict);
    if(x.length<9||x.length>125)throw Error('voice input');
    const {y}=await session.run({
      x:ids(x,[1,x.length]),tones:ids(tones,[1,x.length]),x_lengths:ids([x.length]),
      sid:ids([1]),noise_scale:scalar(.43),length_scale:scalar(1.41),noise_scale_w:scalar(.35)
    });
    const raw=y.data;
    let energy=0,first=raw.length,last=0;
    for(let i=0;i<raw.length;i++){
      energy+=raw[i]*raw[i];
      if(Math.abs(raw[i])>.004){first=Math.min(first,i);last=i;}
    }
    if(!Number.isFinite(energy)||energy<=0||last<=first)throw Error('empty voice');
    const gain=Math.min(9,.115/Math.sqrt(energy/raw.length));
    const wave=raw.slice(Math.max(0,first-1350),last+4200);
    for(let i=0;i<wave.length;i++){
      const fade=Math.min(1,i/220,(wave.length-1-i)/330);
      wave[i]=.95*Math.tanh(gain*wave[i])*fade;
    }
    self.postMessage({wave},[wave.buffer]);
  }catch{
    self.postMessage({error:true});
  }
};
