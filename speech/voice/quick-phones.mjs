import {encode} from './mandarin.mjs';

// Reuse the same word readings and tone sandhi for clips and live speech.
// IDs are the initial and tone-1 final in the Icefall AISHELL-3 vocabulary.
const initial={19:8,21:9,22:10,23:11,34:12,35:13,37:14,55:15,57:16,59:17,60:18,
  62:19,71:20,73:21,74:22,76:23,77:24,78:25,98:26,100:27,101:28};
const final={2:54,4:64,8:29,13:34,14:39,15:44,16:49,26:54,29:59,30:64,31:69,32:74,
  40:79,43:84,44:89,45:94,46:99,47:104,41:109,52:114,49:119,50:124,51:129,
  53:134,65:139,67:144,68:149,82:154,84:159,85:164,86:169,87:174,89:179,
  90:184,91:194,93:199,94:204,95:209,96:214};
const y={2:104,4:89,8:84,14:89,15:94,16:99,26:104,40:79,49:119,50:124,67:129,68:134,
  82:199,86:204,90:214,95:209};
const w={8:159,13:164,14:169,15:174,29:179,30:184,31:189,65:194,82:154};
export function phones(text,dict){
  const {x,tones}=encode(text,dict);
  const tokens=[0];
  for(let i=3;i<x.length-2;i+=2){
    const a=x[i];
    if(a>=103){
      if(a===106 && tokens.length>1)tokens.push(3);
      continue;
    }
    const b=x[i+2],tone=tones[i];
    const vowel=(a===99?y[b]:a===97?w[b]:null)??final[b];
    if(vowel && tone)tokens.push(initial[a]??7,vowel+tone-1,3);
    i+=2;
  }
  return [...tokens,0,1];
}
