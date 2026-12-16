import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createHash} from 'node:crypto';
import {segmenter} from '../speech/call.mjs';
import {features, downsample} from '../speech/features.mjs';
import {buildMessages} from '../nono-brain.mjs';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const code=html.slice(html.indexOf('function safeModelReply('),html.indexOf('function renderIntro('))
  +html.slice(html.indexOf('function rewindDialogue('),html.indexOf('function showVoiceKeyboard('));
function dialogue(){
  const state={stage:'chat',voiceLocal:true,source:'voice',cloudHistory:[]};
  const env={state,flow:{isConnected:true},localAIEnabled:()=>false};
  return runInNewContext(code+'({state,send:text=>askCloud(text,{}),spokenControl,wantsPause})',env);
}
test('spoken controls respect quotations and negatives',()=>{
  const {spokenControl,wantsPause}=dialogue();
  for(const s of ['好了不聊了','我不太想聊天了','诺诺我们先聊到这吧','关掉麦克风','先不说了']) assert.ok(wantsPause(s),s);
  for(const s of ['他跟我说我不想说了','我还没说完','先不要停','别再说一遍','他叫我说慢一点']) assert.equal(wantsPause(s),false,s);
  assert.equal(spokenControl('我没听清楚你再说一遍好不好'),'repeat');
  assert.equal(spokenControl('那你说慢一点好不好'),'slow');
  assert.equal(spokenControl('等一下我还没讲完呢'),'hold');
  assert.equal(spokenControl('不要再说一遍'),'');
});
test('spoken corrections keep the new object across turns without cloud access',async()=>{
  const d=dialogue();
  assert.match(await d.send('他拿走了我的铅笔'),/铅笔/);
  assert.match(await d.send('我是说彩笔不是铅笔'),/彩笔/);
  assert.match(await d.send('我该怎么跟他说呀'),/我的彩笔/);
  assert.match(await d.send('好了不聊了'),/停在这里/);
  assert.equal(d.state.cloudHistory.length,0);
});
test('local model receives speech guidance only for spoken turns',()=>{
  const turn={message:'那他呢',stage:'chat'};
  assert.match(buildMessages({...turn,spoken:true})[0].content,/语音聊天/);
  assert.doesNotMatch(buildMessages(turn)[0].content,/语音聊天/);
});
test('the voice gate keeps short pauses inside a turn and ignores silence and a click',()=>{
  const gate=segmenter(16000);
  const frame=(level=0)=>new Float32Array(1600).fill(level);
  for(let i=0;i<30;i++) assert.equal(gate(frame()),null);
  const click=frame();click[20]=.1;
  assert.equal(gate(click),null);
  for(let i=0;i<8;i++) assert.equal(gate(frame(.1)),null);
  for(let i=0;i<10;i++) assert.equal(gate(frame()),null);
  assert.equal(gate(frame(.1)),null);
  for(let i=0;i<12;i++) assert.equal(gate(frame()),null);
  assert.ok(gate(frame()).samples.length>=16000*3);
});
test('a long turn cannot be silently clipped and submitted',()=>{
  const gate=segmenter(16000);
  let result;
  for(let i=0;i<181;i++) result=gate(new Float32Array(1600).fill(.1));
  assert.match(result.error,/长/);
  assert.equal(result.samples,undefined);
});
test('44.1 and 48 kHz produce 100 finite filterbank frames per second',()=>{
  for(const rate of [44100,48000]){
    const f=features(downsample(new Float32Array(rate),rate));
    assert.equal(f.length,8000);
    assert.ok(f.every(Number.isFinite));
  }
});
test('published recognizer is the verified int8 model',()=>{
  const data=readFileSync(new URL('../speech/model.int8.onnx',import.meta.url));
  assert.equal(createHash('sha256').update(data).digest('hex'),'68c9c943840f7d9cf3e8a4970ba50f404feb5277f611fa82b7e72267786fa84a');
});
