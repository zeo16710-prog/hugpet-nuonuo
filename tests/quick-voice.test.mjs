import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {segmenter} from '../speech/call.mjs';
import {phones} from '../speech/voice/quick-phones.mjs';
import {plan,openPhrases} from '../speech/voice/sentences.mjs';
import {runInNewContext} from 'node:vm';

const bytes=file=>readFileSync(new URL('../'+file,import.meta.url));
const dict=JSON.parse(bytes('speech/voice/mandarin.json'));
const html=bytes('index.html').toString();
test('the streaming pack preserves every recording, including spoken acknowledgements',async t=>{
  const buf=bytes('speech/voice/openings-v1.bin');
  const stream=new ReadableStream({start(out){
    for(let i=0;i<buf.length;i+=14731)out.enqueue(buf.subarray(i,i+14731));
    out.close();
  }});
  t.mock.method(globalThis,'fetch',async()=>new Response(stream));
  const pack=openPhrases();
  await pack.fill(new AbortController().signal);
  let count=0;
  for(let i=0;i<buf.length;count++){
    const name=buf.toString('ascii',i,i+16)+'.wav';
    const packed=pack.read(name);
    assert.deepEqual(Buffer.from(packed),bytes('speech/voice/clips/'+name));
    i+=20+buf.readUInt32LE(i+16);
  }
  assert.ok(count>=30);
  for(const line of ['嗯嗯，我在呢。','嗯嗯，你说。','嗯，我听着。','嗨，我是诺诺。','你的彩笔被拿走了。']){
    assert.ok(pack.read(plan(line)[0].path));
  }
});
test('quick Mandarin asset and tone boundaries match the runtime vocabulary',()=>{
  assert.equal(createHash('sha256').update(bytes('speech/voice/quick-zh.onnx')).digest('hex'),
    '5511d651b7840c0a93a6bbfd4afd070a2c7f39ca1ec3ff2ecd73191519bbb852');
  assert.deepEqual(phones('诺诺.',dict),[0,19,197,3,19,197,3,0,1]);
  for(const s of ['我在这里','画里的小猫戴着蓝色帽子','晚上睡个好觉','小雨也喜欢云朵','咱们一起玩游戏']){
    const ids=phones(s,dict);
    assert.equal(ids.length,3*s.length+3);
    assert.ok(ids.every(id=>Number.isInteger(id)&&id>=0&&id<219));
  }
});
function silenceTest(phrases){
  const gate=segmenter(16000,(audio,job)=>{
    assert.ok(audio().length>16000);
    job.text=phrases.shift();
    return true;
  });
  return (frames,level=0)=>{
    for(let i=0;i<frames;i++){
      const result=gate(new Float32Array(800).fill(level));
      if(result)return result;
    }
    return null;
  };
}
test('short greetings do not wait for a full 1.28 seconds of silence',()=>{
  const feed=silenceTest(['你好']);
  feed(12,.1);
  assert.equal(feed(10),null);
  assert.deepEqual(feed(1),{text:'你好'});
});
test('an unfinished thought can continue after a second, without a stale partial reply',()=>{
  const feed=silenceTest(['因为','因为他拿走了我的彩笔']);
  feed(8,.1);
  assert.equal(feed(21),null);
  assert.equal(feed(12,.1),null);
  assert.deepEqual(feed(16),{text:'因为他拿走了我的彩笔'});
});
test('a second phrase supersedes a tentative transcript',()=>{
  const feed=silenceTest(['我还没拿回来呢','我还没拿回来呢心里有点着急']);
  feed(14,.1);
  assert.equal(feed(9),null);
  feed(20,.1);
  assert.deepEqual(feed(16),{text:'我还没拿回来呢心里有点着急'});
});
test('every spoken tap is pre-rendered, repeated taps do not overlap or overwrite playback',async()=>{
  let time=10000,done;
  const played=[];
  const window={hugpetReplies:{
    play(line,options){
      played.push([line,options]);
      return new Promise(resolve=>{done=resolve});
    },
    stop(){done(false);}
  }};
  const taps=runInNewContext(html.slice(html.indexOf('function tapVoice(){'),html.indexOf('const lastTake = new Map();'))+'tapVoice()',{
    window,document:{hidden:false},performance:{now:()=>time}
  });
  for(const kind of ['heart','head','star','hug','arm-left','arm-right','back','rapid-pat','heavy-pat']){
    time+=12000;
    taps.answer(kind);
    const n=played.length;
    const [line,options]=played.at(-1);
    assert.ok(options.words && options.tap);
    assert.ok(plan(line).length&&plan(line).every(p=>p.path));
    time+=1100;
    taps.answer(kind);
    assert.equal(played.length,n);
    done(true);
    await Promise.resolve();
  }
});
