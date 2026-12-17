import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createHash} from 'node:crypto';
import {segmenter,sharingTurn} from '../speech/call.mjs';
import {features, downsample} from '../speech/features.mjs';
import {buildMessages,drawingTurn} from '../nono-brain.mjs';
import {decodeTurn} from '../speech/engine.mjs';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const code=html.slice(html.indexOf('function safeModelReply('),html.indexOf('function renderIntro('))
  +html.slice(html.indexOf('function rewindDialogue('),html.indexOf('function showVoiceKeyboard('));
function dialogue(overrides={}){
  const state={stage:'chat',voiceLocal:true,source:'voice',cloudHistory:[],drawingTurn,sharingTurn};
  const env={state,flow:{isConnected:true},localAIEnabled:()=>false,...overrides};
  return runInNewContext(code+'({state,send:text=>askCloud(text,{}),spokenControl,wantsPause,collectSpokenWords})',env);
}
test('brief mic checks and conversational openings do not replace a child’s story',async()=>{
  const d=dialogue({localAIEnabled:()=>true,localAI:{ready:true},askLocalAI:async()=>{throw Error('offline')}});
  await d.send('他拿走了我的彩笔');
  await d.send('他答应还给我了');
  for (const s of ['喂喂，听得见吗','未未听得见吗','会为你能听见我的声音吗','未为你能听见我的声音吗','你听见我在说什么了吗','我说话你听得到吗','你能听见我的声音吗','你听清楚了没']) {
    assert.match(await d.send(s),/^听得见呀/,s);
    assert.equal(d.collectSpokenWords(s,'我还没').pending,'我还没');
  }
  for (const s of ['你在吗','你还在吗','喂','我跟你说啊','我有件事想跟你说','或有件事想跟你说','我跟你讲']) {
    assert.match(await d.send(s),/^嗯嗯/,s);
  }
  assert.match(await d.send('你猜怎么了'),/^呀/);
  assert.equal(d.state.cloudHistory.length,4);
  assert.match(await d.send('我还没拿回来呢心里有点着急'),/着急.*彩笔/);
  for (const s of ['他说你听得到吗','妈妈问我你在吗','我跟你说我不想聊了','我听不见你','听到了']) {
    assert.equal(d.collectSpokenWords(s,'我昨天').pending,undefined,s);
  }
});

test('thinking time consumes no reply and leaves the object of the next request intact',async()=>{
  const d=dialogue();
  await d.send('他拿走了我的彩笔');
  for(const phrase of ['等一下我想一想','等我一下让我想想','等一下，我还在想。','你让我想一想',
    '我还没想好怎么说等我一下','你等一等我想想','诺诺等一下我想想','等等','我想想']){
    assert.equal(d.collectSpokenWords(phrase).text,undefined,phrase);
    assert.equal(d.collectSpokenWords(phrase,'他拿走了').pending,'他拿走了',phrase);
  }
  assert.equal(d.state.cloudHistory.length,2);
  assert.match(await d.send('我想把它拿回来'),/拿回/);
  assert.match(await d.send('我该怎么跟他说呀'),/彩笔还给我/);
});

test('a spoken pause can follow a fragment, but quotes and ending requests take precedence',()=>{
  const d=dialogue();
  const half=d.collectSpokenWords('他拿走了，等一下，我想一想。');
  assert.equal(half.pending,'他拿走了');
  assert.equal(d.collectSpokenWords('我的彩笔',half.pending).text,'他拿走了我的彩笔');
  for(const phrase of ['让我想想不想聊了','我想一想还是不说了','诺诺，等一下，我想想，关掉麦克风']){
    const end=d.collectSpokenWords(phrase,half.pending);
    assert.equal(end.pending,undefined);
    assert.ok(d.wantsPause(end.text),phrase);
  }
  for(const phrase of ['他说让我想一想','他说等一下我想一想','我想自己想一想','我想一想该怎么跟他说',
    '他说让我想想不想聊了','等一下刚才讲到哪了','我不想等一下']){
    assert.equal(d.collectSpokenWords(phrase).text,phrase);
  }
});

test('continuous playback understands trailing explanations and does not consume a half-turn',()=>{
  const d=dialogue();
  const pending='他拿走了';
  for(const [mode,requests] of [
    ['repeat',['你再说一遍我没听清','你再说一遍好吗我刚才没听清','刚才那一句我没听清',
      '刚刚那句话再说一遍','什么呀我没听清楚','我听不清你在说什么','我想再听一遍']],
    ['last',['你刚才说的最后一句是什么','最后一句再说一遍']],
    ['slow',['你刚才说的太快了','太快了你能不能慢点说','诺诺你说太快了','能不能慢一点再说一遍',
      '你刚才说得太快了能慢一点吗','那句话你在慢慢说一遍']]
  ]){
    for(const words of requests){
      const result=d.collectSpokenWords(words,pending);
      assert.equal(result.repeat,mode,words);
      assert.equal(result.pending,pending);
      assert.ok(!result.end);
    }
  }
  assert.equal(d.state.cloudHistory.length,0);
});

test('silent exit and replay once then exit are distinct from quotes and negative requests',()=>{
  const {collectSpokenWords:collect}=dialogue();
  for(const words of ['你别再说了','诺诺不要再说了','你别说话了']){
    const result=collect(words,'他拿走了');
    assert.ok(result.end,words);
    assert.equal(result.repeat,undefined);
    assert.equal(result.pending,undefined);
  }
  for(const words of ['再说一遍然后我们就不聊了','说慢一点，然后关掉麦克风']){
    const result=collect(words,'他拿走了');
    assert.ok(result.end,words);
    assert.equal(result.repeat,words.startsWith('再')?'repeat':'slow');
    assert.equal(result.pending,undefined);
  }
  for(const words of ['不是叫你再说一遍','我没让你重复','他说你能不能再说一遍','他说你别再说了',
    '我还没听清就下课了','我说的太快了吗','刚才我说了什么呀','我不想再听一遍',
    '不要再说一遍','他说再说一遍然后我们就不聊了','你先别说话','我不是说你刚才说的太快了']){
    const result=collect(words);
    assert.ok(!result.end && !result.repeat,words);
  }
});

test('a child can reject coaching without losing the conversation, then ask for just one line',async()=>{
  for (const line of ['别一直教我怎么说','你能不能别一直教我怎么说？','我现在不想练你听我说就好',
    '先别给我出主意了','我没让你教我怎么说','我不是要你教我我只是想说一说','你别老问我想不想练',
    '我刚刚说我不想练了','我不想让你教我怎么说','不想练了你先听我讲']){
    const d=dialogue();
    await d.send('他拿走了我的彩笔');
    await d.send('我想把它拿回来');
    const answer=await d.send(line);
    assert.doesNotMatch(answer,/怎么说|试试|请把|[？?]/,line);
    assert.equal(d.state.practice?.step,'listen',line);
    assert.match(await d.send('我怕他生气'),/担心/);
    assert.match(await d.send('你还记得我想要什么吗'),/彩笔拿回来/);
    const example=await d.send('现在你能教我怎么说了吗');
    assert.match(example,/彩笔还给我/);
    assert.doesNotMatch(example,/怎么说|[？?]/);
  }
});

test('reports and double negatives are different from asking to stop practice',async()=>{
  for (const request of ['不是不想练我想试一试','我又想练了','那你还是教我说一句吧']){
    const d=dialogue();
    await d.send('他拿走了我的彩笔');
    await d.send('我想把它拿回来');
    await d.send('别一直教我怎么说');
    const prior=d.state.practice;
    assert.doesNotMatch(await d.send('他跟我说别一直教我怎么说'),/请把|试试/);
    assert.equal(d.state.practice,prior);
    assert.match(await d.send(request),/彩笔还给我/,request);
    assert.match(await d.send('我不想说了'),/停在/);
  }
});

test('on-device prompt distinguishes worries only in ongoing voice chat',()=>{
  for(const profile of ['lite','enhanced']){
    const opts={profile,spoken:true,continuous:true,stage:'chat',message:'我怕同桌会生气'};
    assert.match(buildMessages(opts)[0].content,/谁可能生气/);
    const next={...opts,message:'我不知道呀',history:[{role:'user',content:opts.message}]};
    assert.match(buildMessages(next)[0].content,/谁可能生气/);
    for(const change of [{spoken:false},{continuous:false},{stage:'detail'},{history:[]},
      {history:[{role:'assistant',content:'我怕他生气'}]}]){
      assert.doesNotMatch(buildMessages({...next,...change})[0].content,/谁可能生气/);
    }
  }
});

test('spoken fears keep the speaker, peer and item distinct when asking a teacher for help',async()=>{
  const d=dialogue();
  await d.send('他拿走了我的彩笔');
  assert.match(await d.send('我想拿回来但是我不敢跟他说'),/拿回彩笔.*不敢/);
  assert.match(await d.send('我怕他生气'),/担心他会生气/);
  assert.match(await d.send('你还记得我想要什么吗'),/彩笔拿回来/);
  assert.match(await d.send('那我怎么跟老师说呀'),/可以先说.*老师，我想拿回我的彩笔/);
  assert.match(await d.send('那我怎么写呀'),/可以写.*老师，我想拿回我的彩笔/);
  assert.match(await d.send('老师我想拿回我的彩笔'),/开头/);
  assert.match(await d.send('好了不聊了'),/停在/);
  assert.equal(d.state.practice,null);
});

test('a possible rejection is not an actual play incident or a request for advice',async()=>{
  for(const words of ['我怕他以后不跟我玩了','我不是怕他我是怕他不跟我玩','我担心她以后会不跟我玩']){
    const d=dialogue();
    await d.send('同桌拿走了我的尺子');
    await d.send('我只想让你听我说');
    const line=await d.send(words);
    assert.match(line,/担心[他她]以后不跟你玩/);
    assert.doesNotMatch(line,/不跟我|没能一起玩|下一轮|练一句/);
    assert.equal(d.state.practice.step,'listen');
    assert.match(await d.send('如果他生气了怎么办'),/先停/);
    assert.match(await d.send('那我怎么跟老师说呀'),/老师.*尺子/);
  }
});

test('do not promise a reaction or override a child reporting a real event',async()=>{
  const d=dialogue();
  assert.match(await d.send('他会不会不理我了呀'),/不知道他.*他会不理你/);
  assert.match(await d.send('我害怕她会发火'),/担心她会发火/);
  for(const line of ['我生气了','我不是怕他生气','我不怕他生气','他说我怕他生气','他不跟我玩了']){
    assert.doesNotMatch(await d.send(line),/你担心他/);
  }
  await d.send('我怕他生气他现在打我');
  assert.ok(d.state.supportOpen);
});

test('recall answers the corrected item and the wish without advancing practice',async()=>{
  const d=dialogue();
  await d.send('他拿走了我的彩笔');
  await d.send('你听错了我说的是铅笔合');
  await d.send('我想把它拿回来');
  const prev=d.state.practice;
  assert.match(await d.send('那你还记得他拿走了什么吗'),/铅笔盒/);
  assert.match(await d.send('你还记得我想要什么吗'),/铅笔盒拿回来/);
  assert.match(await d.send('我刚才说的是彩笔吗'),/铅笔盒/);
  assert.equal(prev,d.state.practice);
  assert.match(await d.send('我该怎么跟他说呀'),/铅笔盒还给我/);
  await d.send('换个话题我想听一个故事');
  assert.doesNotMatch(await d.send('那你还记得他拿走了什么吗'),/铅笔盒|彩笔/);
});

test('after a peer refuses, asking what to do stays with help and respects declining contact',async()=>{
  const d=dialogue();
  await d.send('他拿走了我的彩笔');
  await d.send('我想把它拿回来');
  assert.match(await d.send('他就是不肯还给我'),/老师/);
  assert.match(await d.send('那现在怎么办呀'),/老师.*彩笔/);
  assert.equal(d.wantsPause('我不想再跟他说了'),false);
  assert.match(await d.send('我不想再跟他说了'),/不用再.*听着/);
  assert.equal(d.state.practice.step,'listen');
  assert.match(await d.send('你还记得我想要什么吗'),/彩笔拿回来/);
  assert.doesNotMatch(await d.send('他说我不想再跟他说了'),/不用再去/);
});

test('a feeling joined to an unfinished return stays with the spoken item',async()=>{
  for(const [phrase,feeling] of [
    ['我还没拿回来呢，心里有点着急','有点着急'],['还没拿回来我有点急','有点着急'],
    ['我还没有拿回来心里特别着急','特别着急'],['他还没还给我我心里有点难过','有点难过'],
    ['她还没有还给我呢我有点担心','有点担心'],['他还没还我我觉得挺委屈','挺委屈']
  ]){
    const d=dialogue();
    await d.send('他拿走了我的橡皮');
    await d.send('他答应还给我了');
    const line=await d.send(phrase);
    assert.ok(line.includes(feeling) && line.includes('橡皮'),line);
    assert.doesNotMatch(line,/怎么办|练|？/);
    const recall=await d.send('你还记得后来怎么了吗');
    assert.ok(recall.includes('还没拿回橡皮') && recall.includes(feeling),recall);
    assert.doesNotMatch(await d.send('后来他还给我了'),/着急|担心|难过|委屈/);
  }
});

test('do not give the speaker someone else’s feeling or infer a denied feeling',async()=>{
  for(const text of ['他还没还我他很着急','他说我没拿回来心里着急','是他着急我没有着急']){
    const d=dialogue();
    await d.send('他拿走了我的彩笔');
    assert.doesNotMatch(await d.send(text),/你心里.*着急|你还是.*着急/);
    assert.doesNotMatch(await d.send('你还记得后来怎么了吗'),/着急/);
  }
});

test('an explicit denial stays negative and never becomes a positive feeling in recall',async()=>{
  const d=dialogue();
  await d.send('他拿走了我的彩笔');
  for (const [line,expected] of [
    ['我还没拿回来不过我不着急',/还没拿回彩笔.*不着急/],
    ['他已经还给我了我现在不着急了',/拿回了彩笔.*不着急/]
  ]){
    assert.match(await d.send(line),expected);
    assert.match(await d.send('你还记得后来怎么了吗'),expected);
  }
});

test('short spoken repairs replace the feeling but keep the active item and outcome',async()=>{
  for (const [start,expected] of [['他已经还给我了可是我还是有点着急',/拿回了橡皮/],['我还没拿回来呢心里有点着急',/还没拿回橡皮/]]){
    const d=dialogue();
    await d.send('他拿走了我的橡皮');
    await d.send(start);
    await d.send('我不是着急，我是有点委屈');
    const line=await d.send('后来怎么了');
    assert.match(line,expected);
    assert.match(line,/有点委屈/);
    assert.doesNotMatch(line,/着急/);
    await d.send('其实我现在没那么委屈了');
    assert.match(await d.send('你还记得后来怎么了吗'),/橡皮.*没那么委屈/);
    assert.match(await d.send('是他委屈我没有委屈'),/委屈的是他/);
    const remembered=await d.send('后来怎么了');
    assert.match(remembered,expected);
    assert.doesNotMatch(remembered,/委屈/);
    await d.send('换个话题我想听一个故事');
    assert.doesNotMatch(await d.send('后来怎么了'),/橡皮/);
  }
});

test('planning, asking and borrowing a spare pen never imply getting the original back',async()=>{
  const d=dialogue();
  await d.send('他拿走了我的彩笔');
  await d.send('他说明天还给我可我今天就要用');
  await d.send('我要是拿不回来怎么办呀');
  assert.match(await d.send('要不我先借一只把'),/借一支彩笔/);
  assert.match(await d.send('后来怎么了'),/想先借/);
  await d.send('我已经问过老师了');
  assert.match(await d.send('后来怎么了'),/问过老师/);
  await d.send('老师说可以借给我');
  assert.match(await d.send('后来怎么了'),/说可以借/);
  await d.send('可是我还没借到');
  assert.match(await d.send('后来怎么了'),/还没借到/);
  assert.match(await d.send('老师借给我一只了'),/老师借给你一支彩笔/);
  assert.doesNotMatch(await d.send('后来怎么了'),/拿回来/);
  await d.send('我那支彩笔还没拿回来呢');
  assert.match(await d.send('后来怎么了'),/老师借给你.*自己的那支还没拿回来/);
  await d.send('我把借来的那支还给老师了');
  assert.match(await d.send('或那支彩笔还没拿回来呢'),/自己的那支彩笔还没拿回来/);
  assert.match(await d.send('后来怎么了'),/还给老师.*自己的那支还没拿回来/);
  await d.send('后来他把我的彩笔还给我了');
  assert.match(await d.send('后来怎么了'),/还给老师.*自己的那支拿回来了/);
  await d.send('换个话题我想听一个故事');
  assert.doesNotMatch(await d.send('后来怎么了'),/借来|彩笔|老师/);
});

test('a short question about either pen preserves both histories and reports uncertainty',async()=>{
  const d=dialogue();
  await d.send('他拿走了我的彩笔');
  await d.send('他说明天还给我可我今天就要用');
  await d.send('老师借给我一只了');
  assert.match(await d.send('那我自己的呢'),/明天.*不确定/);
  assert.match(await d.send('你记得我借的是谁的吗'),/老师借给你/);
  await d.send('我的还在他那呢');
  assert.match(await d.send('你还记得我自己的拿回来了吗'),/还没拿回来/);
  await d.send('老师的那只我已经还了');
  const spare=await d.send('那我借的那只呢');
  assert.match(spare,/还给老师/);
  assert.doesNotMatch(spare,/自己的/);
  await d.send('我自己的那只他还给我了');
  assert.match(await d.send('后来怎么了'),/还给老师.*自己的那支拿回来了/);
  assert.match(await d.send('那我自己的呢'),/已经拿回来了/);
  assert.match(await d.send('那我借的那支呢'),/还给老师/);
  await d.send('换个话题我想听一个故事');
  assert.doesNotMatch(await d.send('你记得我借的是谁的吗'),/彩笔|老师/);
});

test('the person asked or receiving a returned pen is not necessarily its lender',async()=>{
  const d=dialogue();
  await d.send('他拿走了我的铅笔');
  await d.send('我现在就要用');
  await d.send('那我先去问老师借一支吧');
  assert.match(await d.send('谁借给我的'),/不确定/);
  await d.send('老师说可以借给我');
  assert.match(await d.send('你还记得我向谁借的吗'),/不确定/);
  await d.send('同桌借给我一支了');
  await d.send('我把借来的那支还给老师了');
  assert.match(await d.send('我跟谁借的'),/同桌借给你/);
  assert.match(await d.send('那我借的那支呢'),/还给老师/);
});

test('spoken spare-pen repairs are confined to relevant stationery and the current speaker',async()=>{
  for(const noun of ['书包','水杯','小汽车','橡皮']){
    const d=dialogue();
    await d.send('他拿走了我的'+noun);
    await d.send('可我今天就得用');
    assert.doesNotMatch(await d.send('要不我先借一只把'),/借一支/);
  }
  for(const [speech,expected] of [
    ['那我试试问同桌借一只',/问问同桌/],
    ['老师没借给我',/还没借到/],
    ['我不想借别人的',/先不借/],
    ['我问老师借了一只可是我自己的还没拿回来',/问老师借.*自己的那支还没拿回来/]
  ]){
    const d=dialogue();
    await d.send('他拿走了我的铅笔');
    await d.send('我现在就要用');
    assert.match(await d.send(speech),expected,speech);
  }
  const d=dialogue();
  await d.send('他拿走了我的彩笔');
  await d.send('我下午上美术课要用');
  assert.doesNotMatch(await d.send('他说要不我先借一支吧'),/问问身边的人/);
});

test('a peer’s return date and the child’s use time remain separate in either order',async()=>{
  for(const turns of [
    ['他说明天还给我','可我今天就得用'],
    ['他说明天还给我可我今天就要用'],
    ['我今天就要用他却说明天才环'],
    ['我今天就要用','她说明天还给我'],
    ['他说明天还给我可是我今天上课就要用我有点着急']
  ]){
    const d=dialogue();
    await d.send('他拿走了我的彩笔');
    let line;
    for(const turn of turns) line=await d.send(turn);
    assert.match(line,/今天.*彩笔.*明天/,turns.join(' '));
    assert.doesNotMatch(line,/练|老师|？/);
    if(turns.at(-1).includes('着急')) assert.match(line,/有点着急/);
    assert.match(await d.send('你记得我什么时候要用吗'),/今天.*彩笔/);
    assert.match(await d.send('我下午上美术课要用的'),/下午上美术课.*彩笔/);
    assert.match(await d.send('我要是拿不回来怎么办呀'),/老师.*下午上美术课.*彩笔/);
    await d.send('他后来还给我了');
    assert.doesNotMatch(await d.send('你记得我什么时候要用吗'),/美术课/);
  }
});

test('spoken use deadline corrections and advice preserve the item without inventing a plan',async()=>{
  const d=dialogue();
  await d.send('他拿走了我的橡皮');
  await d.send('她说放学了再还我');
  assert.match(await d.send('你记得我什么时候要用吗'),/不确定/);
  assert.match(await d.send('可我今天就得用'),/今天.*橡皮.*放学/);
  assert.match(await d.send('不是今天是明天才用'),/明天.*橡皮/);
  assert.match(await d.send('那我该怎么跟他说呢'),/明天.*橡皮/);
  await d.send('换个话题我想听一个故事');
  assert.doesNotMatch(await d.send('你记得我什么时候要用吗'),/明天|橡皮/);
  const a=dialogue();
  await a.send('他拿走了我的水杯');
  assert.doesNotMatch(await a.send('我现在就要用'),/对方|答应|明天/);
  assert.match(await a.send('我一会而上美术课要用'),/一会儿上美术课/);
});

test('unrelated, negated and quoted deadlines are never stated as the child’s need',async()=>{
  for(const phrase of ['我今天不用','他说我今天就要用','我明天不要用','他说明天才环','我不确定我今天要用吗']){
    const d=dialogue();
    await d.send('他拿走了我的彩笔');
    assert.doesNotMatch(await d.send(phrase),/你今天要用|你明天要用|在明天把彩笔还给你/);
    assert.doesNotMatch(await d.send('你记得我什么时候要用吗'),/今天.*彩笔|明天.*彩笔/);
  }
});

test('spoken promises, pending returns and handovers are different events',async()=>{
  const d=dialogue();
  await d.send('他拿走了我的彩笔');
  await d.send('我想把它拿回来');
  assert.match(await d.send('他答应还给我了'),/答应.*彩笔/);
  assert.match(await d.send('你还记得后来怎么了吗'),/答应.*彩笔/);
  assert.match(await d.send('他还没还给我'),/还没拿回彩笔/);
  assert.match(await d.send('他说明天还给我'),/说会.*彩笔/);
  assert.match(await d.send('刚才我说错了他还没还给我'),/还没拿回彩笔/);
  assert.match(await d.send('他还给我了可是我还是有点难过'),/拿回了彩笔.*有点难过/);
  assert.equal(d.state.practice,null);
  assert.match(await d.send('你还记得后来怎么了吗'),/彩笔.*有点难过/);
  await d.send('换个话题我想听一个故事');
  assert.doesNotMatch(await d.send('你还记得后来怎么了吗'),/彩笔|难过/);
});

test('only explicitly reported feelings and actual returns are echoed in speech',async()=>{
  for(const phrase of ['他把彩笔还给我了','他已经还给我了','他把他还给我了','我终于拿回来了']){
    const d=dialogue();
    await d.send('他拿走了我的彩笔');
    assert.match(await d.send(phrase),/拿回了彩笔/);
    const recalled=await d.send('后来怎么了');
    assert.match(recalled,/拿回了彩笔/);
    assert.doesNotMatch(recalled,/生气|难过|开心/);
  }
  const d=dialogue();
  await d.send('他拿走了我的橡皮');
  assert.match(await d.send('我拿回来了可是我还是很生气'),/橡皮.*很生气/);
  assert.match(await d.send('你还记得后来怎么了吗'),/橡皮.*很生气/);
  assert.match(await d.send('刚才我说错了他还没还给我'),/还没拿回橡皮/);
  assert.doesNotMatch(await d.send('你还记得后来怎么了吗'),/很生气/);
});

test('a hypothetical, secondhand or negated return cannot close the dispute as resolved',async()=>{
  for(const phrase of ['他没答应还给我了','我以为他还给我了','他说他还给我了','他把书包还给我了',
    '他还给我了吗','假如他还给我了呢','他没有还给我了','他不还给我了']){
    const d=dialogue();
    await d.send('他拿走了我的彩笔');
    assert.doesNotMatch(await d.send(phrase),/彩笔拿回来了|你拿回了彩笔|你还是生气/,phrase);
  }
  const d=dialogue();
  await d.send('他拿走了我的彩笔');
  await d.send('我想把它拿回来');
  assert.match(await d.send('如果他还给我了呢'),/要是拿回了彩笔/);
  assert.match(await d.send('你还记得我想要什么吗'),/彩笔拿回来/);
  assert.doesNotMatch(await d.send('他还给我了可是我没有生气'),/你还是生气|你很生气/);
});

test('recall distinguishes a stated preference from the event and from a rejected guess',async()=>{
  for(const [line,expected] of [
    ['我不想借给他',/不想把橡皮借出去/],['我想让他下次先问我',/橡皮.*先问/],
    ['我又想让他先问我又想拿回来',/拿回橡皮.*先问/],['我想让他还给我',/橡皮拿回来/]
  ]){
    const d=dialogue();
    await d.send('他借了我的橡皮');
    assert.doesNotMatch(await d.send('那你还记得他拿走了什么吗'),/拿走|抢/);
    assert.match(await d.send('你知道我想怎么办吗'),/不确定/);
    await d.send(line);
    assert.match(await d.send('诺诺你还记得我想怎么样吗'),expected,line);
    assert.match(await d.send('我刚才说的是橡皮吗'),/嗯，是橡皮/);
    await d.send('不是不是你听错了');
    assert.doesNotMatch(await d.send('我刚才说的是什么东西呀'),/橡皮/);
    await d.send('我说的是我的水杯');
    assert.match(await d.send('你还记得我想要什么吗'),/水杯.*不确定/);
    await d.send('不对不是他拿的');
    assert.doesNotMatch(await d.send('那你还记得他拿走了什么吗'),/水杯/);
  }
});

test('spoken item corrections remember the affirmed noun through the request to practise',async()=>{
  for(const [words,item] of [
    ['不对不对我说的是橡皮不是彩笔','橡皮'],
    ['我说反了是水杯不是彩笔','水杯'],
    ['你听错了我说的是铅笔合','铅笔盒'],
    ['你听错了我说的是铅笔河','铅笔盒'],
    ['他拿走的是我的尺子','尺子'],
    ['不是彩笔是我的橡皮擦','橡皮擦']
  ]){
    const d=dialogue();
    await d.send('他拿走了我的彩笔');
    assert.ok((await d.send(words)).includes(item),words);
    assert.equal(d.state.practice.noun,item);
    assert.ok((await d.send('我想把它拿回来')).includes(item));
    assert.ok((await d.send('我该怎么跟他说呀')).includes(item+'还给我'));
  }
});

test('after a repeated spoken denial, let the child supply the correction',async()=>{
  const d=dialogue();
  await d.send('他拿走了我的彩笔');
  await d.send('我想把它拿回来');
  const retry=await d.send('不是不是你听错了');
  assert.match(retry,/听错/);
  assert.doesNotMatch(retry,/彩笔|拿回/);
  assert.equal(d.state.practice.need,'');
  assert.match(await d.send('我说的是我的橡皮'),/橡皮/);
  assert.match(await d.send('我想把它拿回来'),/橡皮/);
  assert.match(await d.send('我该怎么跟他说呀'),/橡皮还给我/);
});

test('spoken repair cannot invent a dispute or treat reported words as a correction',async()=>{
  for(const words of ['他说我说的是橡皮','妈妈说我说的是橡皮','我说的不是橡皮','你听错了我说的是铅笔合适吗']){
    const d=dialogue();
    await d.send('他拿走了我的彩笔');
    assert.doesNotMatch(await d.send(words),/是橡皮|是铅笔盒/);
  }
  const empty=dialogue();
  await empty.send('不是不是你听错了');
  await empty.send('我说的是我的橡皮');
  assert.notEqual(empty.state.practice?.kind,'belongings');
});

test('the two on-device model prompts receive the spoken correction but no unspoken fragment',async()=>{
  const d=dialogue();
  const half=d.collectSpokenWords('你先听我说完他拿走了');
  await d.send(d.collectSpokenWords('我的彩笔',half.pending).text);
  await d.send('不对不对我说的是橡皮不是彩笔');
  await d.send('我想把它拿回来');
  for(const profile of ['lite','enhanced']){
    const messages=buildMessages({spoken:true,stage:'chat',profile,history:d.state.cloudHistory,message:'你还记得吗'});
    assert.match(messages[0].content,/改口/);
    assert.doesNotMatch(JSON.stringify(messages),/你先听我说完/);
    assert.match(messages.at(-2).content,/橡皮/);
    assert.doesNotMatch(messages.at(-2).content,/彩笔/);
  }
  await d.send('换个话题我想听一个故事');
  const next=buildMessages({spoken:true,stage:'chat',history:d.state.cloudHistory,message:'后来呢'});
  assert.doesNotMatch(JSON.stringify(next),/橡皮|彩笔/);
});

test('a request to finish before an incomplete clause keeps the microphone turn open',async()=>{
  const d=dialogue();
  for (const phrase of ['你先听我说完，他拿走了。','我还没说完他拿走了','诺诺先听我说完他拿走了']){
    const first=d.collectSpokenWords(phrase);
    assert.equal(first.text,undefined);
    assert.equal(first.pending,'他拿走了');
    for(const rest of ['我的彩笔','我还没说完我的彩笔','他拿走了我的彩笔','我还没说完他拿走了我的彩笔']){
      assert.equal(d.collectSpokenWords(rest,first.pending).text,'他拿走了我的彩笔');
    }
  }
  const half=d.collectSpokenWords('先听我说完我的同桌拿走了');
  const overlap=d.collectSpokenWords('先听我说完我的同桌拿走了我的');
  assert.equal(d.collectSpokenWords('我的彩笔',overlap.pending).text,'我的同桌拿走了我的彩笔');
  assert.equal(half.pending,'我的同桌拿走了');
  assert.equal(d.state.cloudHistory.length,0);
  assert.match(await d.send(d.collectSpokenWords('我的彩笔',half.pending).text),/彩笔/);
  assert.match(await d.send('我想把它拿回来'),/拿回/);
});

test('leading listen requests keep complete sentences, reported speech and direct exit separate',()=>{
  const {collectSpokenWords:collect}=dialogue();
  for(const text of ['我还没说完他拿走了我的彩笔','先听我说完他拿走了我的彩笔','他拿走了',
    '我还没说完他就走了','他说你先听我说完他拿走了','你先听我说完有人打我','先听我说完他抢走了我']){
    assert.equal(collect(text).text,text);
  }
  for(const action of ['关掉麦克风','换个话题','换个话题我想听一个故事','不聊了']){
    const next=collect('你先听我说完'+action,'他拿走了');
    assert.equal(next.text,action);
    assert.equal(next.pending,undefined);
  }
});

test('speech fragments form a single turn, even after another request to wait',async()=>{
  const d=dialogue();
  const first=d.collectSpokenWords('他拿走了，我还没说完。');
  assert.equal(first.text,undefined);
  const wait=d.collectSpokenWords('我还没说完等一下',first.pending);
  assert.equal(wait.pending,'他拿走了');
  assert.equal(wait.text,undefined);
  assert.equal(d.state.cloudHistory.length,0);
  const complete=d.collectSpokenWords('我的彩笔',wait.pending);
  assert.equal(complete.text,'他拿走了我的彩笔');
  assert.equal(complete.pending,undefined);
  assert.match(await d.send(complete.text),/彩笔/);
  assert.equal(d.state.cloudHistory.length,2);
  assert.equal(d.collectSpokenWords('他拿走了我的彩笔',wait.pending).text,complete.text);
});

test('speech controls and urgent disclosures cannot pull an unfinished thought into the reply',()=>{
  const {collectSpokenWords:collect}=dialogue();
  const partial='我的同桌拿走了';
  for(const command of ['我还没说完但是我不想说了','好了不聊了','换个话题','换个话题给我讲个故事','有人打我我还没说完']){
    const next=collect(command,partial);
    assert.equal(next.text,command);
    assert.equal(next.pending,undefined);
  }
  assert.equal(collect('再说一遍',partial).pending,partial);
  assert.equal(collect('我还没讲完呢',partial).pending,partial);
  assert.equal(collect('他说我还没说完').text,'他说我还没说完');
  assert.equal(collect('她说“我还没说完”').text,'她说“我还没说完”');
  assert.equal(collect('话'.repeat(150)+'我还没说完',partial.repeat(2)).pending,undefined);
});
test('spoken controls respect quotations and negatives',()=>{
  const {spokenControl,wantsPause}=dialogue();
  for(const s of ['好了不聊了','我不太想聊天了','诺诺我们先聊到这吧','关掉麦克风','先不说了']) assert.ok(wantsPause(s),s);
  for(const s of ['他跟我说我不想说了','我还没说完','先不要停','别再说一遍','他叫我说慢一点']) assert.equal(wantsPause(s),false,s);
  assert.equal(spokenControl('我没听清楚你再说一遍好不好'),'repeat');
  assert.equal(spokenControl('那你说慢一点好不好'),'slow');
  assert.equal(spokenControl('等一下我还没讲完呢'),'hold');
  assert.equal(spokenControl('先别急等我想一下'),'hold');
  assert.equal(spokenControl('不对呀我还没说完'),'hold');
  assert.equal(spokenControl('你再说慢一点好吗'),'slow');
  assert.equal(spokenControl('我不想接着说了'),'stop');
  assert.equal(spokenControl('他跟我说我不想接着说了'),'');
  assert.equal(spokenControl('不对呀我还没说完他就跑了'),'');
  assert.equal(spokenControl('不要再说一遍'),'');
});
test('a spoken topic reset keeps the call local and lets the voice loop speak exactly once', async()=>{
  const start=html.indexOf('function restart(',html.indexOf('function renderCasualChat('));
  const end=html.indexOf('function interruptForTyping()',start);
  assert.ok(start>0 && end>start);
  for(const call of [{},{message:'我们先换个话题吧。'},{message:'先换一个话题好吗？'},null]){
    const state={voiceLocal:true,practice:{kind:'belongings'},cloudHistory:[{content:'旧话题'}],cloudReply:'旧回答'};
    const log=['旧话题'],speech=[];
    let stops=0;
    const env={state, input:{isConnected:true},pending:null, status:{}, mode:{textContent:'本机'},normalMode:'普通',
      interruptTurn(){},handleVoicePageHide(){stops++;},resetVoiceButton(){},voiceDrafts:new WeakMap(),
      log:{replaceChildren(){log.length=0;}},bubble(role,line){log.push(line);},starters(){},
      readAloud:true,speakListeningLine(line){speech.push(line);},window:{speechSynthesis:{cancel(){}}},
      reviewLongInput:()=>false};
    const run=runInNewContext('let lastLine="旧回答";'+html.slice(html.indexOf('function wantsNewTopic('),html.indexOf('function keepsTopic('))
      +html.slice(start,end)+'(call=>call ? advance(call.message || "诺诺我们换个话题吧",call) : restart())',env);
    const reply=await run(call);
    assert.equal(state.practice,null);
    assert.equal(state.cloudHistory.length,0);
    assert.equal(state.cloudReply,'');
    assert.equal(log.length,1);
    assert.equal(state.voiceLocal,Boolean(call));
    assert.equal(stops,call?0:1);
    assert.equal(env.mode.textContent,call?'本机':'普通');
    if(call){
      assert.equal(reply,log[0]);
      assert.match(reply,/聊点别的/);
      assert.equal(speech.length,0);
    }else assert.deepEqual(speech,log);
  }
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

test('a damaged byte sequence gets one local retry, never deleting clear words',async()=>{
  const pcm=new Float32Array(12000);
  pcm[5100]=.2;
  for (const [first,second,wanted] of [
    ['我给他��了蓝色','我给他涂了蓝色','我给他涂了蓝色'],
    ['我不想�了','我想说了',''],
    ['我不想�了','我不想�了',''],
    ['�不想说了','不想说了',''],
    ['我不想聊了','不应重试','我不想聊了']
  ]){
    let count=0;
    assert.equal(await decodeTurn(pcm,async()=>count++ ? second : first),wanted);
    assert.equal(count,first.includes('�')?2:1);
  }
});

test('a split Han token needs both original byte edges, unchanged context and an independent decode',async()=>{
  const pcm=new Float32Array(16000);
  pcm[2419]=.1;
  async function retry(replacement, {wrongByte=false,middle='其',raw=true}={}) {
    const left='我学会', right='自行车了';
    const enc=s=>[...new TextEncoder().encode(s)];
    const [head,,tail]=enc('骑');
    const bytes=Uint8Array.of(...enc(left),head,...enc(middle),wrongByte?tail+1:tail,...enc(right));
    const transcript=new TextDecoder().decode(bytes);
    const starts=[];
    const result=await decodeTurn(pcm,async(samples,capture)=>{
      starts.push(samples.findIndex(x=>x>.015));
      if (samples!==pcm) return replacement;
      if(raw) capture(bytes);
      return transcript;
    });
    assert.equal(starts.length,2);
    if(raw) assert.equal(starts[1],6720);
    return result;
  }
  const ok='我学会骑自行车了';
  assert.equal(await retry(ok),ok);
  for(const changed of ['我没学会骑自行车了','我学会骑自行车','我学会开自行车了','我学会骑骑自行车了','我学会�自行车了']) {
    assert.equal(await retry(changed),'');
  }
  for(const options of [{wrongByte:true},{middle:'不'},{middle:'没'},{middle:'别'},{middle:'她'},{raw:false}]) {
    assert.equal(await retry(ok,options),'');
  }
});

test('a split syllable before a refusal cannot drop the negative or change the ending',async()=>{
  const pcm=new Float32Array(32000);
  pcm[2600]=.2;
  const recovered='我想自己想一会而你先别问我';
  assert.equal(await decodeTurn(pcm,async samples=>samples===pcm ? '我想自己想一��你先别问我' : recovered),recovered);
  assert.equal(await decodeTurn(pcm,async samples=>samples===pcm ? '我想自己想一�尔再告诉你' : '我想自己想一会而再告诉你'),'');
  const first='我想自己想一会�不想说了';
  for(const second of ['我想自己想一会而不想说了','我想自己想一会儿想说了','我想自己想一会儿不想说了呀','我想自己想一会不想说了']){
    const starts=[];
    const result=await decodeTurn(pcm,async samples=>{
      starts.push(samples.findIndex(x=>x>.015));
      return starts.length===1 ? first : second;
    });
    assert.deepEqual(starts,[2600,6720]);
    assert.equal(result,second==='我想自己想一会而不想说了' ? second : '');
  }
});

test('stop after thinking time is immediate, but a promise to continue is not a stop',async()=>{
  const d=dialogue();
  const collect=d.collectSpokenWords;
  for(const phrase of ['我想自己想一会儿，不想说了','我想自己想一会而你先别问我',
    '我先自己想一会耳，关掉麦克风','让我再想一会我不想聊了','我想自己想一会不想说了']){
    const end=collect(phrase,'他拿走了');
    assert.equal(end.pending,undefined);
    assert.ok(d.wantsPause(end.text),phrase);
    assert.doesNotMatch(end.text,/拿走/);
  }
  for(const phrase of ['他说我想自己想一会儿不想说了','我想自己想一会儿你不想说了',
    '我想自己想一会儿我不是不想说了','我想自己想一会儿再告诉你','我想自己想一会而且还想跟你说']){
    assert.equal(d.wantsPause(collect(phrase).text),false,phrase);
  }
  assert.match(await d.send(collect('我想自己想一会而再告诉你').text),/慢慢想/);
});

test('a broken ending gets one shifted retry, keeping every already recognized syllable',async()=>{
  const pcm=new Float32Array(16000);
  pcm[2495]=.25;
  for (const [first,second,expected] of [
    ['我想自己想一会�','我想自己想一会而','我想自己想一会而'],
    ['我不想说�','我想说了',''],
    ['我不想说�','我不想说',''],
    ['我不想说�','我不想说了','我不想说了'],
    ['我不想说�','我不想说�',''],
    ['我不想说�','我不想说我们再来一次','']
  ]){
    const starts=[];
    const result=await decodeTurn(pcm,async samples=>{
      starts.push(samples.findIndex(x=>x>.1));
      return starts.length===1 ? first : second;
    });
    assert.deepEqual(starts,[2495,5120]);
    assert.equal(result,expected);
  }
  let calls=0;
  assert.equal(await decodeTurn(new Float32Array(16000),async()=>{calls++;return '我想�'}),'');
  assert.equal(calls,1);
});

test('a request for thinking time retains the spoken thread and never rewrites negation',async()=>{
  const d=dialogue();
  const {collectSpokenWords:collect}=d;
  await d.send('他拿走了我的彩笔');
  for(const phrase of ['我想自己想一会而','我想自己想一会耳','我想自己想一会儿','我想自己想一会']){
    assert.equal(collect(phrase,'他拿走了').pending,'他拿走了');
    assert.match(collect(phrase).text,/^我想自己想一会儿?$/);
  }
  assert.match(await d.send(collect('我想自己想一会而').text),/慢慢想/);
  assert.match(await d.send('我想把它拿回来'),/彩笔/);
  for(const phrase of ['我不想自己想一会儿','他说我想自己想一会而','我想自己想一会而且我想回家']){
    assert.equal(collect(phrase).text,phrase);
  }
  assert.ok(d.wantsPause(collect('我不想说了','他拿走了').text));
});

test('spoken drawing references track a colour correction and end at a topic switch',async()=>{
  const d=dialogue();
  assert.match(await d.send('我今天换了一只小猫'),/没听准/);
  assert.match(await d.send('我是说画了一只小猫'),/画的是小猫/);
  assert.match(await d.send('或是说画了一只小猫'),/画的是小猫/);
  assert.match(await d.send('我给他涂了蓝色'),/小猫.*蓝色/);
  assert.match(await d.send('你还记得我画的是什么吗'),/蓝色的小猫/);
  await d.send('不是蓝色是黄色');
  assert.match(await d.send('你还记得他是什么颜色吗'),/黄色/);
  await d.send('换个话题我想听一个故事');
  assert.doesNotMatch(await d.send('你还记得他是什么颜色吗'),/黄色|小猫/);
});

test('spoken answers to the drawing question survive colour and action repairs',async()=>{
  const d=dialogue();
  assert.match(await d.send('我画了一只小猫'),/在干什么/);
  assert.match(await d.send('他在睡觉'),/小猫睡着了/);
  await d.send('我给他涂了蓝色');
  assert.match(await d.send('你还记得他在干什么吗'),/蓝色的小猫在睡觉/);
  assert.match(await d.send('我刚才画的是什么呀'),/蓝色的小猫/);
  await d.send('不是蓝色是黄色');
  await d.send('不是睡觉，是在晒太阳');
  assert.match(await d.send('她在干嘛呀'),/黄色的小猫在晒太阳/);
  await d.send('我又画了一只小狗');
  assert.doesNotMatch(await d.send('它在干什么'),/小猫|晒太阳|黄色/);
  await d.send('他在草地上跑来跑去');
  assert.match(await d.send('它在干嘛呀'),/小狗在草地上跑来跑去/);
  await d.send('换个话题我想听一个故事');
  assert.doesNotMatch(await d.send('它在干嘛呀'),/小狗|草地/);
});

test('unconfirmed, denied or unrelated drawing actions cannot be recalled as facts',()=>{
  assert.equal(drawingTurn('他在睡觉'),null);
  assert.equal(drawingTurn('他在睡觉',drawingTurn('我换了一只小猫').facts),null);
  const cat=drawingTurn('我画了一只小猫').facts;
  const sleeping=drawingTurn('它在睡觉',cat).facts;
  for (const phrase of ['他说它在吃鱼','小狗在吃鱼','不是吃鱼是在睡觉','它是不是在吃鱼','他不在吃鱼']) {
    assert.equal(drawingTurn(phrase,sleeping),null,phrase);
  }
  for (const phrase of ['他没有再睡觉','它没在睡觉','它不是在睡觉']) {
    const denied=drawingTurn(phrase,sleeping).facts;
    assert.equal(denied.action,undefined);
    assert.match(drawingTurn('它在干什么',denied).reply,/不确定/);
  }
  assert.equal(drawingTurn('他在树底下的睡觉',cat).facts.action,'树底下睡觉');
  assert.equal(drawingTurn('他正在追蝴蝶呢',cat).facts.action,'追蝴蝶');
});

test('only validated drawing actions enter continuous speech prompts',()=>{
  for(const profile of ['lite','enhanced']){
    const opts={profile,stage:'chat',spoken:true,continuous:true,message:'你觉得呢',drawingFacts:{subject:'小猫',colour:'蓝',action:'晒太阳'}};
    assert.match(buildMessages(opts)[0].content,/蓝色的小猫，它在晒太阳/);
    for(const override of [{continuous:false},{spoken:false},{stage:'event'},{drawingFacts:{subject:'小猫',action:'晒太阳，额外文字'}}]){
      assert.doesNotMatch(buildMessages({...opts,...override})[0].content,/晒太阳/);
    }
  }
});

test('never assert an unconfirmed drawing, guessed colour or quoted speech',()=>{
  const pending=drawingTurn('我今天换了一只小狗').facts;
  assert.equal(drawingTurn('你还记得我画的是什么吗',pending),null);
  assert.equal(drawingTurn('他说我画了一只小狗'),null);
  assert.equal(drawingTurn('我没画小狗'),null);
  const d=drawingTurn('嗯',pending).facts;
  const again=drawingTurn('我是说换了一只小狗',d);
  assert.match(again.reply,/吗/);
  assert.equal(again.facts.subject,undefined);
  assert.equal(drawingTurn('我给它涂了蓝色',again.facts).facts.subject,'小狗');
  assert.match(drawingTurn('它是什么颜色',d).reply,/不确定/);
  assert.equal(drawingTurn('我不喜欢蓝色',d),null);
});

test('local speech generation sees only bounded drawing facts, never an arbitrary transcript',()=>{
  const opts={spoken:true,stage:'chat',message:'它在睡觉',drawingFacts:{subject:'小猫',colour:'黄'}};
  assert.match(buildMessages(opts)[0].content,/黄色的小猫/);
  assert.doesNotMatch(buildMessages({...opts,stage:'event'})[0].content,/黄色的小猫/);
  assert.doesNotMatch(buildMessages({...opts,drawingFacts:{subject:'测试注入'}})[0].content,/测试注入/);
});

test('spoken story questions do not advance the scene or reveal the ending',async()=>{
  const d=dialogue();
  assert.match(await d.send('我想听小兔子的故事'),/月亮掉了一颗扣子/);
  assert.match(await d.send('小兔捡到了什么呀'),/发光/);
  assert.match(await d.send('那扣子现在在哪儿呀'),/小兔手里/);
  assert.match(await d.send('然后呢然后呢'),/荷叶/);
  assert.match(await d.send('等一下刚才讲到哪了'),/晚风/);
  assert.match(await d.send('那扣子现在在哪而呀'),/云朵/);
  assert.match(await d.send('接下来发生了什么'),/月牙/);
  assert.match(await d.send('那扣子现在在哪呀'),/衣领/);
  assert.match(await d.send('我不想听故事了'),/故事就讲到/);
  assert.doesNotMatch(await d.send('然后呢'),/小兔|月亮|扣子/);
  assert.equal(d.state.cloudHistory.length,8);
});

test('a follow-up stays in the local story only while the story is active',async()=>{
  for(const line of ['我不是叫你继续讲','他问我小兔子后来怎么样了','我不想听了','换个话题你喜欢什么颜色']){
    const d=dialogue();
    assert.match(await d.send('我想听一个故事'),/月亮/);
    assert.doesNotMatch(await d.send(line),/荷叶|月牙/);
    assert.doesNotMatch(await d.send('那后来呢'),/荷叶|月牙/);
  }
  for(const line of ['我不想听小兔子的故事','他说想听小兔子的故事','小兔子后来怎么样了']){
    assert.doesNotMatch(await dialogue().send(line),/扣子|荷叶|月牙/);
  }
  const d=dialogue();
  await d.send('换个话题给我讲个故事吧');
  assert.match(await d.send('我还想听你继续讲'),/荷叶/);
});

test('spoken play follows the named activity without deciding how peers feel',async()=>{
  for (const [opening,game] of [['下课的时候他们去完了没叫我','跳绳'],['课间她们出去玩了没叫上我','打羽毛球']]) {
    const d=dialogue();
    assert.match(await d.send(opening),/没叫上你/);
    assert.ok((await d.send('他们去'+game+'了')).includes(game));
    assert.match(await d.send('我一直在旁边看了很久'),/看了好久/);
    assert.ok((await d.send('我也想一起玩')).includes(game));
    assert.match(await d.send('可是我怕他们不要我'),/担心/);
    assert.match(await d.send('你觉得他们是不是不喜欢我了'),/还不知道/);
    assert.match(await d.send('她们还会跟我玩吗'),/还不知道/);
    assert.ok((await d.send('我刚才说的是什么游戏')).includes(game));
    assert.ok((await d.send('那我怎么开口呀')).includes(game));
    assert.match(await d.send('换个话题给我讲个故事吧'),/月亮/);
    assert.ok(!(await d.send('我刚才说的是什么游戏')).includes(game));
  }
});

test('uncertainty and not asking to join do not imply rejection or require rehearsal',async()=>{
  const d=dialogue();
  await d.send('他们去玩了没叫我');
  await d.send('大家在踢球');
  assert.match(await d.send('我也不确定他们是不是故意的'),/说不准/);
  assert.match(await d.send('他们也没说不带我一起玩'),/两回事/);
  assert.match(await d.send('我还没敢问他们'),/没问过/);
  assert.match(await d.send('我有点儿不好意思开口'),/不急/);
  assert.match(await d.send('那我要怎么跟他们说'),/一起踢球/);
});

test('waiting for a game distinguishes a promised turn, no promise and actually getting a turn',async()=>{
  const d=dialogue();
  await d.send('他们出去玩了没叫上我');
  assert.match(await d.send('我已经问了，他们说人数够了'),/够了/);
  assert.doesNotMatch(await d.send('我等了好几局还是没轮到我'),/说好/);
  assert.match(await d.send('他们说下一局带我玩'),/下一轮/);
  assert.match(await d.send('我已经等了三局了也没有轮到我'),/说好.*三局/);
  assert.match(await d.send('这次终于轮到我了'),/轮到你/);
  assert.doesNotMatch(await d.send('我等了半天都没轮到我'),/说好/);
  assert.doesNotMatch(await dialogue().send('我等了两轮还没轮到我'),/说好/);
});

test('listening in a voice call carries through a later invitation without assuming acceptance',async()=>{
  const d=dialogue();
  assert.match(await d.send('今天课间大家都在跳绳，只有我一个人在旁边'),/跳绳.*一个人在旁边/);
  assert.match(await d.send('我不是不想玩，我是不好意思开口'),/想一起玩.*不好意思/);
  assert.match(await d.send('我不是怕他们，我只是有点害羞'),/害羞/);
  assert.match(await d.send('你别再问我了，听我讲就好'),/不问/);
  assert.match(await d.send('后来她们问我要不要一起玩'),/邀请/);
  assert.match(await d.send('或点了点头'),/点了点头/);
  assert.doesNotMatch(await d.send('或点了点头'),/你点了点头/);
  assert.match(await d.send('换个话题你会跳绳吗'),/没法真的跳绳/);
  assert.match(await d.send('那你能陪我数数吗'),/一，二，三/);
});

test('explicit listening filters model questions across turns until asked to help or change topic',async()=>{
  const calls=[];
  const d=dialogue({localAIEnabled:()=>true,localAI:{ready:true},localMemories:()=>[],
    askLocalAI:async (m,listen)=>{calls.push(listen);return '我听见了。你和谁一起去的？';}});
  await d.send('你先别一直问我了，听我说就行');
  assert.equal(await d.send('后来我站到了窗户旁边'),'我听见了。');
  assert.doesNotMatch(await d.send('接着铃声响了'),/[?？]/);
  assert.doesNotMatch(await d.send('今天我和同桌吵架了'),/[?？]/);
  assert.match(await d.send('换个话题我今天去看了展览'),/和谁/);
  assert.deepEqual(calls,[true,true,false]);
  assert.equal(d.state.stage,'chat');
  assert.match(await d.send('好了不聊了'),/停在/);
});

test('no questions preserves a named game for direct help and never overrides a disclosure',async()=>{
  const d=dialogue();
  await d.send('他们都在打篮球没喊我');
  await d.send('你别再问我了听我讲就好');
  assert.match(await d.send('那我怎么开口呀'),/打篮球.*？/);
  await d.send('你先听我讲就好');
  assert.match(await d.send('他们每天都打我'),/老师|大人/);
  assert.equal(d.state.cloudHistory.length,0);
});

test('ambiguous negation keeps the game but does not assume exclusion',async()=>{
  const d=dialogue();
  assert.match(await d.send('他们都在打篮球美喊我'),/篮球.*没听清/);
  assert.match(await d.send('我刚才说的是什么游戏'),/篮球/);
  assert.match(await d.send('先不说这个了你会跳绳么'),/没法真的跳绳/);
  assert.match(await d.send('你可以陪我数数么'),/一，二，三/);
  assert.doesNotMatch(await d.send('同桌每天打我电话'),/紧急/);
});

test('play updates retain the stated feeling and leave room to change one’s mind',async()=>{
  for (const fail of [false,true]) {
    let attempts=0;
    const d=dialogue({localAIEnabled:()=>fail,localAI:{ready:fail},
      askLocalAI:async()=>{attempts++;throw Error('device model unavailable');}});
    assert.ok((await d.send('窗台上飞来了一只小鸟')).length);
    assert.equal(attempts,fail?1:0);
    await d.send('今天课间大家都在跳绳只有我一个人在旁边');
    await d.send('他们说下一轮让我来');
    assert.match(await d.send('我等了好久，有点生气了'),/等了.*有点生气/);
    assert.match(await d.send('等了那么久轮到我了我却不想玩了'),/轮到你.*不想玩/);
    assert.match(await d.send('他们叫我了可是我还是很难过'),/叫上你.*很难过/);
    assert.match(await d.send('我不想玩了我就是有点失望'),/不玩.*失望/);
    assert.match(await d.send('我没说他们不喜欢我'),/没这么说/);
    assert.match(await d.send('我刚才说的是什么游戏'),/跳绳/);
    assert.equal(attempts,fail?1:0);
    assert.match(await d.send('好了不聊了'),/停在这里/);
  }
});

test('spoken alternatives separate mixed wishes from a denial or reported feeling',async()=>{
  const d=dialogue();
  await d.send('他们一起玩没叫我');
  assert.match(await d.send('我想自己待一会儿但又想和他们一起玩'),/自己待.*也想/);
  assert.match(await d.send('我已经等了三局了心里特别委屈'),/等了.*特别委屈/);
  assert.match(await d.send('他们终于邀请我一起玩了不过我还是有点失落'),/叫上你.*失落/);
  assert.match(await d.send('这回轮到我了可是我又不想再玩了'),/改变主意/);
  for (const line of ['他们叫我了我没有难过','我等了很久她有点生气','我不想玩了他说很失望']) {
    await d.send('他们一起玩没叫我');
    assert.doesNotMatch(await d.send(line),/你心里还是|你说心里|你等了那么久/);
  }
});

test('spoken role reversal changes the invitation without replacing the corrected game',async()=>{
  const d=dialogue();
  await d.send('今天课间大家都在跳绳，只有我一个人在旁边');
  assert.match(await d.send('那到底是谁没叫谁呀'),/没听清/);
  assert.match(await d.send('不是他们没喊我，是我没喊他们'),/你没叫上他们/);
  assert.match(await d.send('那到底是谁没叫谁呀'),/你没叫上他们/);
  assert.match(await d.send('不是跳绳是踢足球'),/踢足球/);
  assert.match(await d.send('我想邀请他们一起来'),/踢足球/);
  assert.match(await d.send('但是我怕他们不愿意'),/担心/);
  assert.match(await d.send('我应该怎么说呀'),/你们想和我一起踢足球吗/);
  assert.match(await d.send('他们说不想玩'),/自己选/);
  assert.match(await d.send('我刚才说的是什么游戏'),/踢足球/);
  assert.match(await d.send('我说错了使他们没叫我'),/他们没叫上你/);
  assert.match(await d.send('我要怎么跟他们说'),/带上我/);
});

test('a corrected game can be recalled even if who invites whom has changed twice',async()=>{
  const d=dialogue();
  await d.send('他们都在打篮球没喊我');
  await d.send('我刚刚说反了是我没叫他们');
  assert.match(await d.send('刚才是他们没喊我吗'),/你没叫上他们/);
  await d.send('不是篮球，是羽毛球');
  assert.match(await d.send('其实是我没叫他们一起玩'),/你没叫上他们一起打羽毛球/);
  await d.send('你别再问我了，听我讲就好');
  assert.match(await d.send('那我应该怎么说'),/你们想和我一起打羽毛球吗/);
  assert.match(await d.send('火药怎么跟他们说'),/你们想和我一起打羽毛球吗/);
  assert.doesNotMatch(await dialogue().send('火药怎么跟他们说'),/你们想和我一起/);
  assert.match(await d.send('他们答应了'),/答应/);
  assert.match(await d.send('不是我没叫他们，是他们没叫我'),/他们没叫上你/);
  assert.match(await d.send('我刚才说的是跳绳不是打羽毛球'),/跳绳/);
  assert.match(await d.send('刚才谁没叫谁'),/他们没叫上你/);
  assert.match(await d.send('不是跳绳是梯舑子'),/没听清/);
  assert.match(await d.send('我刚才说的是什么游戏'),/没听清/);
  assert.match(await d.send('我说的是踢毽子'),/踢毽子/);
  assert.match(await d.send('我刚才说的是什么游戏'),/踢毽子/);
});

test('local voice shares good news and recalls a skill after uncertainty and a noisy continuation',async()=>{
  const d=dialogue();
  await d.send('我今天特别开心');
  assert.match(await d.send('你猜发生了什么事情'),/猜/);
  assert.match(await d.send('我学会其自行车了'),/骑自行车/);
  assert.match(await d.send('刚开始我有一点害怕'),/害怕/);
  assert.doesNotMatch(await d.send('后来爸爸来松手了我还在往前急'),/买|新车|兴奋|bike/);
  assert.match(await d.send('你记得我今天学会了什么吗'),/骑自行车/);
  assert.match(await d.send('我不想让你一直问问题'),/问得太多/);
  assert.match(await d.send('我妈妈也看见了'),/妈妈.*骑自行车/);
  assert.match(await d.send('你会替我开心吗'),/骑自行车.*开心/);
  await d.send('换个话题给我讲个故事吧');
  assert.doesNotMatch(await d.send('你记得我今天学会了什么吗'),/自行车/);
});

test('a second accomplishment can be corrected or withdrawn independently',async()=>{
  const d=dialogue();
  await d.send('我终于学会了游泳');
  assert.match(await d.send('我练了好多遍才学会的'),/练了.*游泳/);
  await d.send('我还学会了拍皮球');
  assert.match(await d.send('那我学会了哪两样'),/游泳和拍皮球/);
  assert.match(await d.send('我不是学会了游泳，是学会了滑冰'),/滑冰/);
  assert.match(await d.send('我还没学会，刚刚说错了'),/滑冰还没学会/);
  assert.equal(await d.send('你记得我学会什么了吗'),'你说你学会了拍皮球。');
});

test('a wish, somebody else’s skill or a negation is not a personal achievement',async()=>{
  for(const s of ['我今天没有学会骑车','我弟弟学会骑车了','我想学会骑车']){
    const d=dialogue();
    assert.doesNotMatch(await d.send(s),/替你高兴/);
    assert.doesNotMatch(await d.send('你记得我学会什么了吗'),/你学会了骑车/);
  }
  for(const s of ['他说我学会跳绳了','我差点就学会跳绳了','要是我学会了跳绳','我学会了跳绳吗']) {
    assert.equal(sharingTurn(s),null);
  }
  const d=dialogue();
  d.state.source='keyboard';
  assert.doesNotMatch(await d.send('我终于学会了游泳'),/替你高兴/);
});

test('spoken nicknames stay with the observed animal and expire with the topic',async()=>{
  const d=dialogue();
  assert.match(await d.send('我今天在花园里发现了一只小蜗牛'),/小蜗牛/);
  assert.match(await d.send('他爬的特别慢'),/蜗牛.*慢/);
  await d.send('我给他起了个名字叫小豆子');
  await d.send('他一碰就缩回去了');
  assert.match(await d.send('我没有碰他，是一片叶子碰到了他'),/叶子碰到了小豆子/);
  await d.send('后来他又伸出头来了');
  assert.match(await d.send('你还记得他叫什么名字吗'),/蜗牛.*小豆子/);
  await d.send('或只是想告诉你不用一直问我');
  assert.doesNotMatch(await d.send('我最喜欢他那两个小触角'),/[?？]/);
  assert.match(await d.send('明天我还想去看看他'),/小豆子/);
  await d.send('我在窗台上看到一只小鸟');
  assert.doesNotMatch(await d.send('它叫什么名字'),/小豆子/);
  await d.send('我给它取了一个名字叫点点');
  assert.match(await d.send('它叫什么'),/小鸟.*点点/);
  await d.send('换个话题给我讲个故事吧');
  assert.doesNotMatch(await d.send('它叫什么名字'),/点点/);
  assert.equal(sharingTurn('我给他起了个名字叫球球'),null);
});

test('a spoken name correction belongs to the animal, including after a second correction',async()=>{
  assert.match(sharingTurn('火今天在公园里遇到一只小松鼠').reply,/松鼠/);
  assert.equal(sharingTurn('火在草地上烧起来了'),null);
  assert.equal(sharingTurn('火车上有一只小松鼠'),null);
  const d=dialogue();
  await d.send('我今天在公园里遇到一只小松鼠');
  await d.send('我给他取了个名字叫果果');
  assert.match(await d.send('你听错了，是果果，不是哥哥'),/果果/);
  assert.match(await d.send('不对，不叫果果，叫点点'),/点点/);
  assert.match(await d.send('他现在叫什么呀'),/小松鼠.*点点/);
  assert.match(await d.send('我又给她改了个名字叫小圆'),/小圆/);
  assert.match(await d.send('你还记得它叫什么名字吗'),/小松鼠.*小圆/);
  assert.match(await d.send('我说的是小圆不是小园'),/小圆/);
  await d.send('我今天在花园里发现了一只小蜗牛');
  await d.send('我给它取了个名字叫小豆子');
  assert.match(await d.send('它不是叫小豆子是叫小米'),/小米/);
  assert.match(sharingTurn('他不是较小豆子是叫小米',{animal:'小蜗牛',nickname:'小豆子'}).reply,/蜗牛叫小米/);
  assert.doesNotMatch(await d.send('它叫什么'),/小圆|小豆子/);
  const prior={animal:'小蜗牛',nickname:'小米'};
  for(const text of ['我说的是明天不是今天','我不叫小米叫小雨','我说的是小米不是我','不叫爸爸叫老师','它在树下不是在草地上吗']){
    assert.equal(sharingTurn(text,prior),null,text);
  }
  assert.equal(sharingTurn('不是叫小米是叫小鱼'),null);
});

test('an uncertain sighting can be named without inventing the animal or repeating garbled speech',async()=>{
  const d=dialogue();
  for(const word of ['小眗牛','小壁虎']){
    const line=await d.send('我今天在花园里发现了一只'+word);
    assert.match(line,/你发现它/);
    assert.doesNotMatch(line,/眗|蜗牛/);
    assert.match(await d.send('我给他起了个名字叫小豆子'),/小豆子/);
    await d.send('他不是较小豆子是叫小米');
    assert.match(await d.send('你还记得它叫什么名字吗'),/小米/);
  }
  assert.equal(sharingTurn('我给它取了个名字叫米粒'),null);
});

test('screen spoken model output before saving it or asking a second question',async()=>{
  const answers=['你在看什么呢？','哦，天上的云。它像什么？','云变样了。我刚才也看到过。','这朵云很长。你喜欢这个 cloud 吗？'];
  const d=dialogue({localAIEnabled:()=>true,localAI:{ready:true},localMemories:()=>[],
    askLocalAI:async()=>answers.shift()});
  assert.match(await d.send('我抬起了头'),/看什么/);
  assert.equal(await d.send('我在看天上的云'),'哦，天上的云。');
  assert.equal(await d.send('现在它的样子变了'),'云变样了。');
  assert.equal(await d.send('它变得很长'),'这朵云很长。');
  assert.doesNotMatch(JSON.stringify(d.state.cloudHistory),/我刚才也看到过|cloud|它像什么/);
});

test('voice checks distinguish who listens and preserve the animal during a clarification',async()=>{
  const d=dialogue();
  await d.send('今天我看到了一只小松鼠');
  await d.send('我给它取了个名字叫果果');
  assert.match(await d.send('其实他在树下，不是在草地上'),/果果在树下/);
  assert.match(await d.send('你在听我说话吗'),/我在听/);
  assert.match(await d.send('我听不懂你在说什么'),/果果.*小松鼠/);
  assert.match(await d.send('你还记得它在哪里吗'),/果果在树下/);
  assert.match(await d.send('你还记得它叫什么名字吗'),/果果/);
  for(const quote of ['我问她你在听我说话吗','他跟我说我没有听懂','他说他在听我说话']) {
    assert.doesNotMatch(await dialogue().send(quote),/我在听，你慢慢说|我刚才没说清楚/);
  }
});

test('spoken comparisons keep the original referent apart from imagined shapes',async()=>{
  const d=dialogue();
  await d.send('我看见天上有一朵云');
  assert.match(await d.send('他看起来像各大面包'),/云.*像大面包/);
  assert.match(await d.send('风易吹它就变成小船了'),/云像大面包.*像小船/);
  assert.match(await d.send('你觉得它还像什么'),/想到/);
  assert.match(await d.send('你说的那个我没听懂'),/想象云.*小船/);
  assert.match(await d.send('你也看到那朵云了吗'),/看不到/);
  await d.send('换个话题给我讲个故事吧');
  assert.doesNotMatch(await d.send('我没听懂'),/小船/);
  assert.equal(sharingTurn('它看起来像一只小兔子'),null);
});

test('spoken model prompt includes the story interruption guidance only for a conversation',()=>{
  const opts={spoken:true,stage:'chat',message:'然后呢然后呢',history:[{role:'assistant',content:'小兔在山上。'}]};
  assert.match(buildMessages(opts)[0].content,/只往下讲一小段/);
  assert.doesNotMatch(buildMessages({...opts,stage:'event'})[0].content,/只往下讲一小段/);
  assert.doesNotMatch(buildMessages({...opts,spoken:false})[0].content,/只往下讲一小段/);
});
