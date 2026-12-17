import {segments} from './mandarin.mjs';
import {clips} from './phrases.mjs?v=2';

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
