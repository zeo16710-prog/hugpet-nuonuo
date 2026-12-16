import {createDecoder} from './engine.mjs?v=2';

async function load(name) {
  const response=await fetch(new URL(name,import.meta.url),{cache:'force-cache'});
  if (!response.ok) throw Error('model_download');
  return response;
}
try {
  const [model,tokens]=await Promise.all([load('model.int8.onnx'),load('tokens.txt')]);
  const bytes=new Uint8Array(26342340);
  let at=0;
  const reader=model.body.getReader();
  for (;;) {
    const {done,value}=await reader.read();
    if (done) break;
    const before=Math.floor(at/1e6);
    bytes.set(value,at);
    at+=value.length;
    if (Math.floor(at/1e6)>before) self.postMessage({progress:Math.floor(at/1e6)});
  }
  if (at!==bytes.length) throw Error('model_length');
  const decode=await createDecoder(bytes,await tokens.text());
  self.onmessage=async ({data})=>{
    try {
      const text=await decode(data.samples,data.rate);
      self.postMessage({text:text.includes('�')?'':text});
    } catch { self.postMessage({error:true}); }
  };
  self.postMessage({ready:true});
} catch { self.postMessage({error:true}); }
