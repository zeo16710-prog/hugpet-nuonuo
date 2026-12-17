import {segments} from './mandarin.mjs';
import {clips} from './phrases.mjs?v=3';

// Stream the original WAV bytes in a single request. Decode only the selected
// sentence and keep the small byte index independent of the current dialogue.
export function openPhrases(){
  const index=new Map();
  let complete=false;
  return {
    read(url){return index.get(url.split('/').pop())?.slice(0);},
    async fill(signal){
      if(complete)return;
      const res=await fetch(new URL('./openings-v1.bin',import.meta.url),{signal,cache:'force-cache'});
      if(!res.ok || !res.body)return;
      const reader=res.body.getReader(),decoder=new TextDecoder();
      let bytes=new Uint8Array(0);
      for(;;){
        const {done,value}=await reader.read();
        if(signal.aborted)return;
        if(done){complete=!bytes.length;return;}
        const joined=new Uint8Array(bytes.length+value.length);
        joined.set(bytes);joined.set(value,bytes.length);bytes=joined;
        while(bytes.length>=20){
          const name=decoder.decode(bytes.subarray(0,16));
          const size=new DataView(bytes.buffer,bytes.byteOffset,20).getUint32(16,true);
          if(!/^[a-f0-9]{16}$/.test(name)||size<44||size>600000){await reader.cancel();return;}
          if(bytes.length<20+size)break;
          index.set(name+'.wav',bytes.slice(20,20+size).buffer);
          bytes=bytes.subarray(20+size);
        }
      }
    }
  };
}

// Keep the pitch of the short recordings unchanged. Use a narrower range for
// speech so the Mandarin tones stay distinct, even in the bright profile.
export const styles={
  warm:{rate:1.25,level:.95,shelf:-1.8,pause:100},
  soft:{rate:1.18,level:.87,shelf:-3.2,pause:140},
  bright:{rate:1.39,level:.89,shelf:.45,pause:90}
};
export function plan(line) {
  return segments(line).map(text=>({text,path:clips[text]?
    new URL('./clips/'+clips[text]+'.wav',import.meta.url).href:null}));
}

// One pending synthesis per player. No dialogue text in requests, URLs or disk caches.
export function synthesizer() {
  let worker, idle;
  function close(){
    clearTimeout(idle);
    worker?.terminate();
    worker=null;
  }
  function open(){
    return worker??=new Worker(new URL('./voice-worker.mjs?v=2',import.meta.url),{type:'module'});
  }
  function warm(){
    if(worker)return;
    try{
      const job=open();
      job.onerror=close;
      job.postMessage({warm:true});
      idle=setTimeout(close,60000);
    }catch{close();}
  }
  function make(ctx,text,signal){
    return new Promise((resolve,reject)=>{
      if(signal.aborted)return reject(Error('cancelled'));
      clearTimeout(idle);
      open();
      const fail=()=>{
        signal.removeEventListener('abort',fail);
        close();
        reject(Error('voice unavailable'));
      };
      signal.addEventListener('abort',fail,{once:true});
      worker.onerror=fail;
      worker.onmessage=({data})=>{
        if(!data.wave)return fail();
        try{
          const buffer=ctx.createBuffer(1,data.wave.length,data.rate);
          buffer.copyToChannel(data.wave,0);
          signal.removeEventListener('abort',fail);
          worker.onmessage=worker.onerror=null;
          idle=setTimeout(close,60000);
          resolve(buffer);
        }catch{fail();}
      };
      worker.postMessage({text});
    });
  }
  return {make,close,warm};
}
