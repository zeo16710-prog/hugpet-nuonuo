import {segments} from './mandarin.mjs';
import {clips} from './phrases.mjs';

// Keep the pitch of the short recordings unchanged. Use a narrower range for
// speech so the Mandarin tones stay distinct, even in the bright profile.
export const styles={
  warm:{rate:1.21,level:.94,shelf:-1.1,pause:115},
  soft:{rate:1.15,level:.86,shelf:-2.8,pause:165},
  bright:{rate:1.30,level:.90,shelf:1.25,pause:100}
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
  function make(ctx,text,signal){
    return new Promise((resolve,reject)=>{
      if(signal.aborted)return reject(Error('cancelled'));
      clearTimeout(idle);
      worker??=new Worker(new URL('./voice-worker.mjs',import.meta.url),{type:'module'});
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
          const buffer=ctx.createBuffer(1,data.wave.length,44100);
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
  return {make,close};
}
