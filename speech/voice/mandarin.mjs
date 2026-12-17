// Mandarin input for the pinned 44.1 kHz MeloTTS export. The dictionary stores
// (initial, final, lexical tone) triples, including multi-character readings.
const punctuation = {',':106,'.':107,'!':103,'?':104};
const digits = '零一二三四五六七八九';
const names = {HugPet:'诺诺',AI:'诶爱',OK:'欧开',App:'应用'};
const readings = {
  '嗯':[3,30,4], '还我':[37,86,2,97,65,3], '还你':[37,86,2,62,40,3],
  '只小':[101,52,1,98,46,3], '只兔':[101,52,1,78,82,4],
  '只猫':[101,52,1,60,16,1], '只鸟':[101,52,1,62,46,3],
  '还没':[37,13,2,60,29,2], '还在':[37,13,2,101,14,4],
  '长大':[101,15,3,23,8,4], '重新':[22,67,2,98,49,1],
  '待一':[23,13,1,99,40,1], '待着':[23,13,1,101,26,5],
  '答应':[23,8,1,99,50,5], '小兔':[98,46,3,78,82,4]
};
export function normalize(line) {
  return line.replace(/HugPet|AI|OK|App/g,m=>names[m])
    .replace(/[0-9]/g,m=>digits[+m])
    .replace(/[。…～~]/g,'.').replace(/[，、：；:;]/g,',')
    .replace(/！/g,'!').replace(/？/g,'?').replace(/[“”‘’《》「」『』"'\s]/g,'')
    .replace(/^[嗯唔]+[,\.]+(?=.)/,'').replace(/[,.!?]+/g,m=>m.at(-1));
}
export function segments(line) {
  const parts=[];
  let text=normalize(line);
  while(text.length){
    const sentence=text.search(/[.?!]/);
    let end=sentence<0?text.length:sentence+1;
    if(end>26) {
      const split=text.lastIndexOf(',',24);
      end=split>=5?split+1:22;
    }
    const part=text.slice(0,end);
    if(/[\u3400-\u9fff]/.test(part))parts.push(part);
    text=text.slice(end);
  }
  return parts;
}
export function encode(text,dict) {
  const syllables=[];
  for(let pos=0;pos<text.length;) {
    const c=text[pos];
    if(punctuation[c]) { syllables.push([punctuation[c],null,0]);pos++;continue; }
    let phrase,phones;
    for(let n=Math.min(10,text.length-pos);n>0;n--){
      phrase=text.slice(pos,pos+n);
      phones=readings[phrase]||dict[phrase];
      if(phones)break;
    }
    if(!phones){pos++;continue;}
    for(let k=0;k<phones.length;k+=3)syllables.push([...phones.slice(k,k+3),pos+k/3]);
    pos+=phrase.length;
  }
  const x=[0,0,0],tones=[0,0,0];
  for(let i=0;i<syllables.length;i++){
    let [a,b,t,j=i]=syllables[i];
    const next=syllables[i+1]?.[2];
    const pair=text.slice(j-1,j+1);
    if(['朋友','眼睛','喜欢','时候','事情','知道','耳朵','名字','故事','什么','怎么','这个','那个','咱们','听见','答应'].includes(pair))t=5;
    if(t===3 && next===3)t=2;
    if(a===19 && b===82 && t===4 && next===4)t=2;
    if(a===99 && b===40 && t===1 && next && text[j]==='一' && text[j-1]!=='第')t=next===4?2:4;
    if(text[j]==='只' && /[一两几这那]/.test(text[j-1]||''))t=1;
    if(text[j]==='得' && /[听说觉看记做过玩走跑笑写]/.test(text[j-1]||''))t=5;
    if(text[j]==='地' && /[轻慢静悄好]/.test(text[j-1]||'')){a=23;b=26;t=5;}
    if(j && text[j]===text[j-1] && /[妈爸哥姐弟妹看试讲谈说想抱]/.test(text[j]))t=5;
    if(text[j]==='子' && /[孩扣样兔点日种法桌椅房鼻]/.test(text[j-1]||''))t=5;
    x.push(a,0);tones.push(t,0);
    if(b!==null){x.push(b,0);tones.push(t,0);}
  }
  x.push(0,0);tones.push(0,0);
  return {x,tones};
}
