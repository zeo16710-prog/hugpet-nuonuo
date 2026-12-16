import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { buildMessages } from '../nono-brain.mjs';

const page = await readFile(new URL('../index.html', import.meta.url), 'utf8');
function source(from, to) {
  const i = page.indexOf(from), j = page.indexOf(to, i);
  assert.ok(i >= 0 && j > i);
  return page.slice(i, j);
}

function dialog(overrides = {}) {
  const env = {
    state: { stage: 'event', cloudHistory: [], longMemory: [] },
    flow: { isConnected: true }, location: { hostname: 'localhost' },
    localAIEnabled: () => false, askLocalAI: async () => '',
    loadDialogueMemory: () => env.state.longMemory,
    fetch: async () => { throw Error('offline'); },
    setTimeout, clearTimeout, AbortController, ...overrides
  };
  const start = overrides.localAI?.worker ? 'function askLocalAI(' : 'function safeModelReply(';
  return runInNewContext(source(start, 'function renderIntro(')
    + source('function rewindDialogue(', 'function showVoiceKeyboard(')
    + '({state, rewindDialogue, setGuidedAnswer, localCompanionReply, wantsPause, wantsNewTopic, interruptChatTurn, send: m => askCloud(m, {})})', env);
}

test('a listening detour preserves the child’s request and respects a revised feeling', async () => {
  for (const deviceOnly of [false,true]) {
    let calls = 0;
    const chat = dialog({
      localAIEnabled:()=>true,localAI:{ready:true},
      askLocalAI: async()=>{calls++;return '你应该马上去找他。';},
      fetch: async()=>{calls++;throw Error('unexpected');}
    });
    Object.assign(chat.state,{stage:'chat',deviceOnly});
    await chat.send('同桌拿了我的彩笔');
    await chat.send('我希望他先问我');
    const heard = await chat.send('我只是想说说，你听着就好');
    assert.match(heard,/听/);
    assert.doesNotMatch(heard,/练一句|应该|？/);
    assert.match(await chat.send('我有点生气'), /生气/);
    const corrected = await chat.send('不是生气，我是觉得委屈');
    assert.match(corrected,/委屈/);
    assert.doesNotMatch(corrected,/生气|？|可以试/);
    assert.doesNotMatch(await chat.send('嗯'),/试试|？/);
    assert.match(await chat.send('那我怎么说'),/彩笔.*先问我/);
    assert.equal(calls,0);
  }
});

test('a request to listen can be part of the story, even without speech punctuation', async () => {
  for (const [line,heard,expected] of [
    ['他们不带我玩，我不想让你教我怎么说',/一起玩/,/下一轮.*一起玩/],
    ['我把同桌的积木碰倒了我不想让你教我怎么说',/听/,/积木.*搭回去/],
    ['他们给我起外号，我不喜欢，我想自己想办法',/不喜欢/,/叫我的名字/],
    ['我不需要你帮我想办法明明轮到我了',/轮到谁/,/排到谁/],
    ['我想自己想办法，可是明明轮到我了',/轮到谁/,/排到谁/],
    ['同桌拿走了我的彩笔，我想拿回来，我不想让你教我怎么说',/拿回.*彩笔/,/彩笔还给我/],
    ['你能先听我说完吗？同桌拿了我的橡皮，我想让他先问我',/橡皮.*先问/,/橡皮.*先问我/],
  ]) {
    for (const deviceOnly of [false,true]) {
      let calls=0;
      const chat=dialog({fetch:async()=>{calls++;throw Error('offline')}});
      Object.assign(chat.state,{stage:'chat',deviceOnly});
      const answer=await chat.send(line);
      assert.match(answer,heard,line);
      assert.doesNotMatch(answer,/练一句|试试|？|“/,line);
      assert.equal(chat.state.practice?.step,'listen',line);
      assert.equal(chat.state.cloudHistory[0].content,line);
      assert.match(await chat.send('我还是有点委屈'),/委屈/);
      assert.match(await chat.send('你有什么好办法吗？'),expected,line);
      assert.equal(calls,0);
    }
  }
});

test('a quoted refusal does not silence a request or suppress help for repeated harm', async () => {
  const chat=dialog();
  chat.state.stage='chat';
  assert.match(await chat.send('他们不带我玩，他说“我想自己想办法”，我该怎么说？'),/下一轮/);
  assert.match(await chat.send('我想自己想办法，但现在想听听你的建议'),/下一轮/);
  assert.match(await chat.send('他们天天给我起外号，我不想听建议'),/老师|大人/);
  assert.equal(chat.state.practice,null);
  assert.equal(chat.state.cloudHistory.length,0);
});

test('declining advice wins over embedded requests, but asking later uses the same concern', async () => {
  for (const [story,request,expected] of [
    ['他们不带我玩','我该怎么跟他们说呀？',/下一轮.*一起玩/],
    ['明明轮到我了','你有什么好主意吗？',/排到谁/],
    ['他拿了我的橡皮，我想拿回来','现在你可以给我出个主意了',/橡皮还给我/],
    ['我把同桌的积木弄倒了','我现在想听听你的建议',/积木.*搭回去/],
    ['他们给我起外号，我不喜欢','你有什么好办法吗',/叫我的名字/],
  ]) {
    const calls=[];
    const chat=dialog({fetch:async(_,options)=>{calls.push(JSON.parse(options.body));throw Error('offline')}});
    chat.state.stage='chat';
    await chat.send(story);
    for (const line of ['我不想让你教我怎么说','你可以先听我讲完吗？','我不需要你帮我想办法','我想自己想办法']) {
      const reply=await chat.send(line);
      assert.doesNotMatch(reply,/试试|练一句|应该|“|？/,line);
      assert.equal(chat.state.practice?.step,'listen',line);
    }
    assert.match(await chat.send(request),expected,story);
    assert.match(await chat.send('算了，我不想练了'),/先不练/);
    assert.match(await chat.send('我还是有点委屈'),/委屈/);
    assert.match(await chat.send('我不想讲了'),/停在这里/);
    assert.equal(calls.length,0);
  }
});

test('a child can ask to be heard before giving the story and decide when to invite ideas', async () => {
  const chat=dialog();
  Object.assign(chat.state,{stage:'chat',deviceOnly:true});
  assert.match(await chat.send('我只是想让你听我说'),/听/);
  assert.doesNotMatch(await chat.send('同桌拿走了我的彩笔'),/？|试试|练/);
  await chat.send('我想让他先问我');
  for (const words of ['我不想听建议','我想自己试试','你先别给我出主意','我不需要建议','我先不想听你的建议','我自己想办法']) {
    assert.doesNotMatch(await chat.send(words),/？|练一句|试试|“/);
    assert.equal(chat.state.practice?.noun,'彩笔');
  }
  assert.match(await chat.send('你能给我一个建议吗？'),/彩笔.*先问我/);
  assert.equal(chat.state.cloudHistory.at(-2).content,'你能给我一个建议吗？');
});

test('a correction cancels the previous suggestion, then the child can give a new reason', async () => {
  const chat = dialog();
  Object.assign(chat.state,{stage:'chat',deviceOnly:true});
  await chat.send('他拿走了我的橡皮');
  await chat.send('我想拿回来');
  const answer = await chat.send('诺诺，不是这个意思呀');
  assert.match(answer,/听错|没听|听岔|理解错/);
  assert.doesNotMatch(answer,/还给我|练|？/);
  assert.doesNotMatch(await chat.send('我只是想让他先问我'),/还给我|拿回|？/);
  const line=await chat.send('教我说');
  assert.match(line,/橡皮.*先问我/);
  assert.doesNotMatch(line,/还给我/);
});

test('listening retains enough context for support but does not turn quotes or negations into feelings', async () => {
  const chat=dialog();
  Object.assign(chat.state,{stage:'chat',deviceOnly:true});
  await chat.send('他们给我起了个外号');
  await chat.send('我只想说说');
  await chat.send('我有一点委屈');
  assert.match(await chat.send('他们每次都这样'), /老师|大人/);
  assert.equal(chat.state.practice,null);
  await chat.send('同学拿走了我的尺子');
  await chat.send('你听我讲完就好');
  assert.match(await chat.send('我很难过'),/难过/);
  assert.match(await chat.send('他们天天都这样'),/老师|大人/);
  for (const line of ['我不难过了','他说他很难过','你是不是难过','我不是很难过']) {
    await chat.send('他们不让我玩');
    await chat.send('你先听我说就好');
    assert.doesNotMatch(await chat.send(line),/你说的是难过|你说的这份难过|你现在很难过/);
  }
  await chat.send('他们不让我玩');
  await chat.send('我只是想说说');
  assert.match(await chat.send('讲个故事'), /扣子/);
  assert.equal(chat.state.practice,null);
});

test('guided listening reflects the corrected feeling instead of repeating the incident', async () => {
  for(const happened of ['他们不让我玩','同学拿走了我的彩笔','他们给我起外号','我把同桌的积木弄倒了']) {
    const chat=dialog();
    Object.assign(chat.state,{stage:'detail',happened,deviceOnly:true});
    const reply=await chat.send('我不是生气，我是有点难过');
    assert.match(reply,/难过/);
    assert.doesNotMatch(reply,/生气|试试|？|应该/);
  }
});

test('asking to be heard before telling the story carries into the first conflict turn', async () => {
  for (const [story,request,example] of [
    ['同桌拿了我的橡皮，我想拿回来','那我怎么说','橡皮还给我'],
    ['他们不带我玩','教我说','下一轮'],
    ['同学给我起了外号，我不喜欢','我想练一句','叫我的名字'],
    ['我把同桌的积木碰倒了','我想道歉','搭回去']
  ]) {
    const chat = dialog();
    Object.assign(chat.state,{stage:'chat',deviceOnly:true});
    assert.match(await chat.send('我只想说说'), /听/);
    const reply=await chat.send(story);
    assert.doesNotMatch(reply,/？|一起练|愿意试|可以试试/,story);
    assert.match(await chat.send('我有点委屈'), /委屈/);
    assert.ok((await chat.send(request)).includes(example),story);
  }
});

test('a child can correct the point of a disagreement and rehearse in their own words', async () => {
  let requests = 0;
  const chat = dialog({fetch: async () => {requests++; throw Error('offline');}});
  chat.state.stage = 'chat';
  const lines = [];
  for (const text of ['同桌拿了我的彩笔','我想拿回来','不是，我在意的是他没问我','好呀','下次要先问我']) {
    lines.push(await chat.send(text));
  }
  assert.match(lines[0], /彩笔.*哪一点/);
  assert.match(lines[1], /拿回/);
  assert.match(lines[2], /先问/);
  assert.match(lines[3], /用我的彩笔，请先问我/);
  assert.doesNotMatch(lines[3], /还给我/);
  assert.match(lines[4], /由你决定/);
  assert.ok(lines.every(line => (line.match(/[？?]/g) || []).length <= 1));
  assert.equal(requests, 0);
  assert.equal(chat.state.practice.step,'said');
  await chat.send('我不想说了');
  assert.equal(chat.state.practice, null);
});

test('after rehearsing, a refusal keeps the object and a child can ask for a note instead', async () => {
  for (const deviceOnly of [false,true]) {
    let calls=0;
    const chat=dialog({fetch:async()=>{calls++;throw Error('unexpected');}});
    Object.assign(chat.state,{stage:'chat',deviceOnly});
    await chat.send('同桌拿了我的橡皮');
    await chat.send('我想拿回来');
    await chat.send('好');
    await chat.send('请把橡皮还给我');
    const refused=await chat.send('可他还是不还');
    assert.match(refused,/老师.*橡皮/);
    assert.doesNotMatch(refused,/再问一次|抢回来/);
    assert.match(await chat.send('我不敢跟老师说'),/写/);
    const note=await chat.send('那怎么写呀');
    assert.match(note,/橡皮.*帮/);
    assert.doesNotMatch(note,/抢了|故意|欺负/);
    assert.equal(calls,0);
    await chat.send('他已经还给我了');
    assert.equal(chat.state.practice,null);
  }
});

test('the child can finish first and practise with Nono without a promise to accompany them in person', async () => {
  const chat=dialog();
  Object.assign(chat.state,{stage:'chat',deviceOnly:true});
  await chat.send('同桌拿了我的彩笔');
  await chat.send('我想拿回来');
  assert.match(await chat.send('我还没说完'), /听/);
  assert.match(await chat.send('你能陪我练练吗'), /彩笔还给我/);
  assert.match(await chat.send('我不敢说'), /写/);
  assert.match(await chat.send('你能陪我去找老师吗'), /不能陪你去/);
  assert.match(await chat.send('那怎么写'), /老师.*彩笔/);
  assert.match(await chat.send('能陪我一起说吗'), /在这里.*老师.*彩笔/);
  assert.match(await chat.send('老师，我想说说彩笔的事'), /听懂/);
  assert.match(await chat.send('我不想说了'), /停在这里/);
});

test('an unsuccessful attempt means different things in play, repair, property and teasing', async () => {
  for (const [story,help,want] of [
    ['他们不带我玩','教我说',/伙伴|自己玩/],
    ['明明轮到我了','教我说',/老师.*顺序/],
    ['我把同桌的积木碰倒了','我想道歉',/时间|等一等/],
    ['同学拿走了我的彩笔，我想拿回来','教我说',/彩笔.*老师|老师.*彩笔/],
    ['同学给我起外号，我不喜欢','教我说',/老师|大人/]
  ]) {
    let calls=0;
    const chat=dialog({fetch:async()=>{calls++;throw Error('unexpected');}});
    chat.state.stage='chat';
    await chat.send(story);
    await chat.send(help);
    const line=await chat.send('我已经试过了，可是没有用');
    assert.match(line,want,story);
    assert.doesNotMatch(line,/再说一次|再问一次|再道歉|原谅你|一起练|？/);
    assert.equal(calls,0);
  }
});

test('declining practice does not end the conversation or imply a refusal by the other child', async () => {
  for (const [story,help] of [['他们不带我玩','教我说'],['他们给我起外号','教我说'],['同学拿走了我的尺子','我想拿回来'],['我把同桌的积木碰倒了','我想道歉']]) {
    const chat=dialog();
    Object.assign(chat.state,{stage:'chat',deviceOnly:true});
    await chat.send(story);
    await chat.send(help);
    const line=await chat.send('我又不想练了');
    assert.match(line,/先不练/);
    assert.doesNotMatch(line,/拒绝|不让|？|试试/);
    assert.match(await chat.send('我有点委屈'),/委屈/);
    assert.match(await chat.send('我不想讲了'),/停在这里/);
    assert.equal(chat.state.practice,null);
  }
});

test('a failed request to stop teasing leads to real adult help, never a promise to contact someone', async () => {
  const calls=[];
  const chat=dialog({fetch:async(_,options)=>{calls.push(JSON.parse(options.body));throw Error('offline');}});
  chat.state.stage='chat';
  await chat.send('他们给我起了外号，我不喜欢');
  await chat.send('好呀');
  assert.match(await chat.send('我试过了，没用'),/老师|大人/);
  assert.match(await chat.send('我不敢跟老师说'),/写/);
  assert.match(await chat.send('你能帮我告诉老师吗'),/不能.*老师/);
  assert.match(await chat.send('那怎么写'),/帮忙|帮帮我/);
  assert.equal(calls.length,0);
  await chat.send('你喜欢什么颜色');
  assert.deepEqual(calls[0].history,[]);
});

test('attempt handling does not confuse guesses, unrelated events, or disclosures with a failed rehearsal', async () => {
  const chat=dialog();
  Object.assign(chat.state,{stage:'chat',deviceOnly:true});
  for (const text of ['我还没有试过','我试过了，真的有用','她说她试过了没用','我的笔试过了写不出来']) {
    await chat.send('他们不让我玩');
    await chat.send('教我说');
    assert.doesNotMatch(await chat.send(text), /别的伙伴|已经试过|不用再问/,text);
  }
  await chat.send('他们不带我玩');
  await chat.send('好呀');
  assert.match(await chat.send('试了没用，他们说要打我'),/大人/);
  assert.equal(chat.state.practice,null);
});

test('rehearsal stays optional and separates asking first, refusing and wanting an item back', async () => {
  const chat = dialog();
  chat.state.stage = 'chat';
  chat.state.deviceOnly = true;
  await chat.send('同学拿走了我的小汽车');
  assert.match(await chat.send('只想让你听我说'), /我听着/);
  assert.doesNotMatch(await chat.send('我不想借'), /练|？/);
  assert.match(await chat.send('怎么说'), /这次我不想借/);
  assert.match(await chat.send('不练了'), /先不练/);
  await chat.send('他抢了我的橡皮');
  await chat.send('我想要回来');
  assert.match(await chat.send('嗯'), /请把我的橡皮还给我/);
  assert.match(await chat.send('他还是不还怎么办'), /老师/);
  await chat.send('同桌拿了我的橡皮');
  await chat.send('先听我说');
  assert.doesNotMatch(await chat.send('我想先拿回来'), /练|？/);
  assert.match(await chat.send('教我说'), /请把我的橡皮还给我/);
  assert.match(await chat.send('请还给我，不然我打你'), /别动手/);
  await chat.send('朋友拿了我的贴纸');
  assert.match(await chat.send('我不敢说'), /不用自己/);
  assert.doesNotMatch(await chat.send('他没有拿我的书包'), /你的书包/);
  assert.match(await chat.send('讲个故事'), /扣子/);
  assert.match(await chat.send('然后呢'), /云朵/);
});

test('a safety disclosure interrupts rehearsal and is not attached to a later request', async () => {
  const calls = [];
  const chat = dialog({fetch: async (_,options) => {
    calls.push(JSON.parse(options.body));
    return {ok:true,json:async () => ({reply:'我听到了。'})};
  }});
  chat.state.stage = 'chat';
  await chat.send('他抢了我的文具盒');
  for (const text of ['他们天天抢我的文具盒','高年级同学经常给我起外号','他们围住我不让我走','他要打我','有人打我']) {
    const line = await chat.send(text);
    assert.match(line, /大人|老师/);
    assert.doesNotMatch(line, /道歉|和好|一起练/);
    assert.equal(chat.state.practice, null);
  }
  assert.equal(calls.length, 0);
  await chat.send('今天想听故事');
  assert.equal(calls.length, 1);
  assert.doesNotMatch(JSON.stringify(calls), /天天|围住|外号|打我/);
  assert.doesNotMatch(await chat.send('有人打我电话'), /紧急服务/);
});

test('nicknames are not automatically hurtful and a child can decide whether to practise a boundary', async () => {
  for (const deviceOnly of [true,false]) {
    let calls = 0;
    const chat = dialog({fetch:async()=>{calls++;throw Error('offline');}});
    Object.assign(chat.state,{stage:'chat',deviceOnly});
    assert.match(await chat.send('同桌给我起了个外号'),/喜欢/);
    assert.doesNotMatch(await chat.send('其实我挺喜欢的'),/不舒服|老师|欺负|不喜欢/);
    assert.equal(chat.state.practice,null);
    assert.match(await chat.send('他们给我取了个绰号，我不喜欢'),/不喜欢/);
    assert.doesNotMatch(await chat.send('他说只是开玩笑'),/原谅|应该|？/);
    assert.match(await chat.send('先听我讲'),/听/);
    assert.doesNotMatch(await chat.send('我很难过'),/说：“|试试|？/);
    assert.match(await chat.send('那怎么说'),/叫我的名字/);
    assert.match(await chat.send('请不要这样叫我'),/自己|由你/);
    assert.match(await chat.send('那我就打他们'),/别动手/);
    await chat.send('同学给我起了外号，我不喜欢');
    assert.match(await chat.send('不想'), /先不练/);
    assert.match(await chat.send('我说停他们不听'),/老师|大人/);
    assert.match(await chat.send('老师说他们只是开玩笑'), /另一位/);
    await chat.send('他们给我起外号');
    assert.match(await chat.send('同桌拿走了我的彩笔'), /彩笔/);
    assert.equal(calls,0);
  }
});

test('repeated teasing and unsuccessful help-seeking stay local across turns and leave no request history', async () => {
  const calls = [];
  const chat = dialog({fetch:async(_,options)=>{
    calls.push(JSON.parse(options.body));
    return {ok:true,json:async()=>({reply:'模拟回答。'})};
  }});
  chat.state.stage='chat';
  await chat.send('他们给我起外号叫小雨伞');
  await chat.send('我不喜欢');
  assert.match(await chat.send('我说了不要，他们还是这样叫我'),/大人|老师/);
  assert.match(await chat.send('我告诉老师了，可老师不管'),/另一位/);
  assert.match(await chat.send('可是我不敢说'),/写|陪/);
  assert.equal(calls.length,0);
  await chat.send('你喜欢什么颜色');
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].history,[]);
  for (const text of ['他们老是笑我','他们天天拿我开玩笑','全班都在嘲笑我','高年级给我取了个难听的外号','他们每天都叫我外号','他们取笑我好几次了','我喜欢画画，他们每天嘲笑我','我喜欢画画，他们天天喊我外号']) {
    assert.match(await chat.send(text), /老师|大人/,text);
  }
  assert.equal(calls.length,1);
  assert.match(await chat.send('有人打我'),/马上/);
  assert.match(await chat.send('我不想讲了'),/停在这里/);
  assert.doesNotMatch(await chat.send('他们每天都这样'),/老师|大人/);
});

test('worry about being called a tattletale is not a report that an adult refused help', async () => {
  for (const worry of ['我怕他们说我告状','我怕被说是告状','这算不算告状呀？','要是老师不相信我怎么办','我担心老师不信我']) {
    const chat = dialog();
    Object.assign(chat.state,{stage:'chat',deviceOnly:true});
    await chat.send('他们天天笑我');
    const response = await chat.send(worry);
    assert.match(response,/老师|大人/,worry);
    assert.doesNotMatch(response,/已经求助过|另一位|再找/,worry);
    assert.equal(chat.state.cloudHistory.length,0);
  }
});

test('a child can pause, ask for a private opening and stop after practising it without leaving the device', async () => {
  const calls=[];
  const chat=dialog({fetch:async(_,options)=>{calls.push(JSON.parse(options.body));throw Error('offline')}});
  chat.state.stage='chat';
  await chat.send('他们天天给我起外号');
  assert.match(await chat.send('我怕'),/怕|害怕/);
  assert.match(await chat.send('我怕他们说我告状'),/帮忙|求助/);
  assert.match(await chat.send('你能帮我告诉老师吗'),/不能替你/);
  assert.match(await chat.send('那怎么说呀'),/老师.*单独/);
  assert.match(await chat.send('能不能帮我写一句'),/写.*老师/);
  assert.match(await chat.send('老师，我需要帮忙。能单独跟您说吗？'),/清楚|明白/);
  assert.match(await chat.send('我不想练了'),/停|不练/);
  assert.equal(calls.length,0);
  await chat.send('你喜欢什么颜色');
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].history,[]);
});

test('a first report can be followed by an adult dismissal without assuming one in advance', async () => {
  for (const dismissal of ['老师没理我','老师说让我自己解决','老师说我太敏感了','老师说别理他们']) {
    const chat = dialog();
    Object.assign(chat.state,{stage:'chat',deviceOnly:true});
    await chat.send('他们总是抢我的笔');
    const first = await chat.send('我已经告诉老师了');
    assert.match(first,/告诉|说出来/);
    assert.doesNotMatch(first,/另一位|没用/);
    assert.match(await chat.send(dismissal),/另一位/,dismissal);
    assert.equal(chat.state.cloudHistory.length,0);
  }
});

test('listening during support keeps short follow-ups local without confusing other fears or a threat', async () => {
  const calls = [];
  const chat = dialog({fetch: async (_,options)=>{calls.push(JSON.parse(options.body));throw Error('offline');}});
  chat.state.stage='chat';
  await chat.send('他们每天笑我');
  assert.match(await chat.send('我只想让你听'),/听/);
  assert.match(await chat.send('我怕别人说我打小报告'),/帮忙/);
  assert.match(await chat.send('我还是有点害怕'),/陪/);
  assert.match(await chat.send('那我要跟老师怎么说呢'),/老师.*单独/);
  assert.match(await chat.send('我怕告诉老师他们会打我'),/现在就帮我/);
  assert.match(await chat.send('老师来帮我了'),/有人来帮你/);
  assert.equal(calls.length,0);
  assert.doesNotMatch(await chat.send('我怕黑'),/老师|另一位/);
  assert.deepEqual(calls[0].history,[]);
  assert.equal(chat.state.supportOpen,false);
});

test('guided teasing support distinguishes listening, planning, ongoing harm and a welcome nickname', async () => {
  const chat=dialog();
  Object.assign(chat.state,{stage:'event',deviceOnly:true,happened:'同学给我起外号'});
  assert.doesNotMatch(await chat.send(chat.state.happened),/？|欺负|难过/);
  chat.state.stage='detail';
  assert.doesNotMatch(await chat.send('我不喜欢他们这样叫我'),/试试|练|？/);
  assert.match(await chat.send('他们每天都这样'),/大人/);
  chat.state.stage='hope';
  assert.match(await chat.send('我希望他们叫我的名字'),/叫我的名字/);
  chat.state.happened='我们今天踢足球';
  assert.doesNotMatch(await chat.send('他们每天都这样'),/老师|大人/);
  chat.state.stage='event';
  for(const text of ['他们每天都叫我外号，我挺喜欢的','同桌没有给我起外号','我给他起了外号','我不喜欢给同学取外号']) {
    assert.doesNotMatch(await chat.send(text), /找信任|请叫我的名字|你不喜欢别人/,text);
  }
});

test('a correction or an end to name-calling does not get echoed as ongoing teasing', async () => {
  for (const stage of ['chat','event','detail']) {
    let calls=0;
    const chat=dialog({fetch:async()=>{calls++;throw Error('unexpected')}});
    Object.assign(chat.state,{stage,happened:'同学给我起了外号'});
    for (const line of ['他们没有嘲笑我','同桌没有给我起外号','他们没笑话我，是我听错了','他们不是在笑我','他们已经不再取笑我了','后来他们没再给我起外号了']) {
      if (stage==='chat') await chat.send('他们给我起了外号，我不喜欢');
      const reply=await chat.send(line);
      assert.doesNotMatch(reply,/不舒服|练一句|叫我的名字|你不喜欢|跟着他们笑|找信任|？/,line);
      assert.match(reply,/听到|听见|停下|没有|没再|不是在/,line);
      if (line.startsWith('同桌')) assert.match(reply,/同桌没有给你起外号/);
      if (line.startsWith('后来')) assert.match(reply,/后来他们没再给你起外号/);
      assert.equal(chat.state.practice,null);
      assert.doesNotMatch(chat.localCompanionReply(line),/跟着他们笑|被人拿来/,line);
    }
    assert.equal(calls,0);
  }
});

test('denying one incident does not erase a different concern or a request for help', async () => {
  const chat=dialog();
  Object.assign(chat.state,{stage:'chat',deviceOnly:true});
  assert.match(await chat.send('他们没取笑我，但他们还是给我起外号，我不喜欢'),/不喜欢别人这样叫/);
  assert.match(await chat.send('教我说'),/叫我的名字/);
  assert.match(await chat.send('他们没给我起外号，但他们每天都嘲笑我'),/老师|大人/);
  assert.match(await chat.send('他们没有嘲笑我，是我不小心把同桌的积木碰倒了'),/积木/);
  assert.match(await chat.send('他们说他们没有嘲笑我，可他们又天天笑我'),/老师|大人/);
  assert.match(await chat.send('他们没嘲笑我，但他们堵住我了'),/老师|大人/);
});

test('joining a game is optional, a refusal does not lead to pressure to ask again', async () => {
  for (const deviceOnly of [true, false]) {
    let calls = 0;
    const chat = dialog({fetch: async () => {calls++; throw Error('offline');}});
    Object.assign(chat.state, {stage:'chat',deviceOnly});
    const send = chat.send;
    const opening = await send('他们不带我玩');
    assert.match(opening, /一起玩/);
    assert.doesNotMatch(opening, /孤单|伤心|欺负/);
    const practice = await send('好呀');
    assert.match(practice, /下一轮我可以一起玩/);
    assert.match(await send('我可以参加下一轮吗'), /先不去问/);
    assert.match(await send('我问了，他们说不行'), /不再问/);
    assert.match(await send('也没有别的伙伴怎么办'), /老师/);
    assert.equal(calls, 0);
    assert.equal(chat.state.practice, null);
  }
});

test('waiting for a turn and wanting to join are not the same request', async () => {
  const chat = dialog();
  Object.assign(chat.state,{stage:'chat',deviceOnly:true});
  await chat.send('我想加入他们');
  assert.match(await chat.send('不是，是明明该我了'), /轮到谁/);
  assert.match(await chat.send('该怎么说'), /排到谁/);
  assert.match(await chat.send('他们不同意'), /老师/);
  await chat.send('他们不让我一起玩');
  assert.match(await chat.send('我想自己玩'), /自己选/);
  assert.equal(chat.state.practice, null);
  assert.doesNotMatch(await chat.send('我没有插队'), /轮到谁/);
  assert.match(await chat.send('讲个故事'), /扣子/);
});

test('clarifying what happened does not trigger another invitation or treat a nod as consent', async () => {
  for (const deviceOnly of [false,true]) {
    let calls = 0;
    const chat = dialog({fetch:async()=>{calls++;throw Error('offline');}});
    Object.assign(chat.state,{stage:'chat',deviceOnly});
    await chat.send('他们不带我玩');
    const corrected = await chat.send('不是，是明明该我了');
    assert.match(corrected,/轮到谁/);
    assert.doesNotMatch(corrected,/练一句|？/);
    assert.doesNotMatch(await chat.send('嗯'),/试试|排到谁|？/);
    assert.match(await chat.send('教我说'),/排到谁/);
    chat.state.practice=null;
    await chat.send('我不小心把同桌的积木碰倒了');
    const clarified = await chat.send('我不是故意的');
    assert.match(clarified,/不是故意/);
    assert.doesNotMatch(clarified,/帮忙|？/);
    assert.doesNotMatch(await chat.send('嗯'),/道歉|帮忙|？/);
    assert.match(await chat.send('我想道歉'),/积木.*帮忙搭回去/);
    assert.equal(calls,0);
  }
});

test('repetition across messages and intentional group isolation interrupt practice', async () => {
  const chat = dialog();
  Object.assign(chat.state,{stage:'chat',deviceOnly:true});
  for (const line of ['他们每次都这样','已经好几次了','他们天天不跟我玩','她让全班都不要理我','他说告诉老师就打我']) {
    await chat.send('同学不让我玩');
    const response = await chat.send(line);
    assert.match(response, /老师|大人/);
    assert.doesNotMatch(response, /下一轮|和好|道歉|你可以再问/);
    assert.equal(chat.state.practice, null);
  }
  assert.doesNotMatch(await chat.send('我每天都玩积木'), /大人/);
});

test('the guided listener reflects a detail without practising, the plan uses a concrete request', async () => {
  const chat = dialog();
  Object.assign(chat.state,{stage:'event',happened:'他们不带我玩',deviceOnly:true});
  assert.doesNotMatch(await chat.send(chat.state.happened), /？/);
  chat.state.stage = 'detail';
  const listening = await chat.send('我只是觉得委屈');
  assert.match(listening, /委屈/);
  assert.doesNotMatch(listening, /可以试|应该|？/);
  assert.match(await chat.send('每次都这样'), /老师/);
  chat.state.stage = 'hope';
  assert.match(await chat.send('我希望下一轮一起玩'), /我可以一起玩吗/);
  chat.state.stage = 'next';
  assert.doesNotMatch(await chat.send('我想先等一会儿'), /？/);
  assert.match(await chat.send('那我就去打他们'), /先别动手/);
  assert.doesNotMatch(await chat.send('我不想打他们'), /先别动手/);
});

test('a child may rehearse a concrete repair without asking to be forgiven', async () => {
  for (const deviceOnly of [false,true]) {
    let calls = 0;
    const chat = dialog({fetch:async () => { calls++; throw Error('offline'); }});
    Object.assign(chat.state, {stage:'chat',deviceOnly});
    const lines = [];
    for (const line of ['我不小心把同桌的积木碰倒了','我不是故意的','我想道歉','对不起，我可以帮你搭回去吗','他说不用']) {
      lines.push(await chat.send(line));
    }
    assert.notEqual(lines[0],lines[1]);
    assert.match(lines[1], /不小心|不是故意/);
    assert.match(lines[2], /积木.*帮忙搭回去/);
    assert.match(lines[3], /等一等/);
    assert.match(lines[4], /停下来/);
    assert.doesNotMatch(lines[4], /不接受|不原谅/);
    assert.ok(lines.every(line => (line.match(/[？?]/g)||[]).length <= 1));
    assert.doesNotMatch(lines.join(''), /你必须|一定会原谅|快去|都是你的错/);
    assert.equal(calls,0);
    assert.equal(chat.state.practice,null);
  }
});

test('declining, receiving and asking for an apology are distinct from admitting a mistake', async () => {
  const chat = dialog();
  Object.assign(chat.state,{stage:'chat',deviceOnly:true});
  assert.match(await chat.send('老师让我道歉，但不是我弄坏的'), /自己的经历/);
  assert.match(await chat.send('怎么说'), /请先听我讲完/);
  assert.match(await chat.send('我想让他道歉'), /对你很重要/);
  assert.match(await chat.send('好'), /刚才的事我还很在意/);
  assert.match(await chat.send('他已经跟我道歉了，但我还不想原谅他'), /不用马上/);
  assert.match(await chat.send('可以'), /先静一静/);
  assert.match(await chat.send('我道歉了，他还是不肯原谅我'), /给对方一点时间/);
  assert.match(await chat.send('我把别人的玩具弄坏了'), /接着讲/);
  assert.match(await chat.send('我不想道歉'), /先缓一缓/);
  assert.match(await chat.send('我不想说了'), /停在这里/);
  assert.equal(chat.state.practice,null);
});

test('guided listening does not prescribe repair and safety still takes priority', async () => {
  const chat = dialog();
  Object.assign(chat.state,{stage:'event',happened:'我刚才骂了同桌',deviceOnly:true});
  assert.doesNotMatch(await chat.send(chat.state.happened), /？|对不起/);
  chat.state.stage = 'detail';
  assert.doesNotMatch(await chat.send('我也想说对不起'), /你可以说|如果愿意|需要我帮|？/);
  chat.state.stage = 'hope';
  assert.match(await chat.send('我想跟他道歉'), /我会换个说法/);
  chat.state.stage = 'next';
  assert.match(await chat.send('他说要打我，逼我道歉'), /大人/);
  assert.doesNotMatch(JSON.stringify(chat.state.cloudHistory), /打我/);
});

test('a correction or a topic switch drops the previous repair suggestion', async () => {
  const chat = dialog();
  Object.assign(chat.state,{stage:'chat',deviceOnly:true});
  await chat.send('我把他的积木碰倒了');
  assert.match(await chat.send('不对，不是我碰倒的'), /不用急着认错/);
  assert.doesNotMatch(await chat.send('教我怎么说'), /是我弄倒的/);
  assert.match(await chat.send('不是我把他的积木碰倒的'), /自己的经历/);
  assert.doesNotMatch(await chat.send('我没说过我喜欢红色'), /认错/);
  await chat.send('我说了难听的话');
  assert.match(await chat.send('讲个故事'), /扣子/);
  assert.match(await chat.send('继续'), /云朵/);
  assert.match(await chat.send('同桌拿了我的彩笔'), /彩笔/);
  assert.match(await chat.send('我想拿回来'), /想一起练/);
});

function generatedDialog(stage, answer, deviceOnly) {
  const chat = dialog({
    localAIEnabled: () => deviceOnly, localAI: {ready:true},
    askLocalAI: async () => answer,
    fetch: async () => ({ok:true,json:async () => ({reply:answer})})
  });
  Object.assign(chat.state, {stage,deviceOnly});
  return chat;
}

test('both reply engines leave room for the child and the guided flow asks its own question', async () => {
  const answer = '你们在体育课上吵了几句。后来呢？为什么会吵？你说了什么？';
  for (const deviceOnly of [true,false]) {
    for (const stage of ['event','detail','hope','next','chat']) {
      const chat = generatedDialog(stage,answer,deviceOnly);
      const line = await chat.send('体育课我和同桌吵了几句');
      assert.equal(line, stage === 'chat' ? '你们在体育课上吵了几句。后来呢？' : '你们在体育课上吵了几句。');
      assert.equal(chat.state.cloudHistory[1].content,line);
      assert.equal(chat.state.cloudReply,line);
    }
    const riddle = generatedDialog('event','圆圆一张脸，天黑才出来。你猜是什么？',deviceOnly);
    assert.match(await riddle.send('给我出道谜语'), /猜是什么？/);
  }
});

test('listening drops unsolicited instructions without cutting off the useful opening', async () => {
  for (const deviceOnly of [true,false]) {
    const answer = '那句玩笑，你还记得很清楚。你应该明天找他说清楚。还有谁听到了？';
    const chat = generatedDialog('detail',answer,deviceOnly);
    assert.equal(await chat.send('我还记得那句玩笑'), '那句玩笑，你还记得很清楚。');
    const more = generatedDialog('chat',answer,deviceOnly);
    // A standalone listening request stays local. A request inside a story
    // must still filter advice from either model's actual reply.
    assert.match(await more.send('你先听我说就好'), /我听着/);
    assert.equal(await more.send('我还记得那句玩笑，你先听我说就好'), '那句玩笑，你还记得很清楚。');
  }
});

test('do not relay coercion, isolation, private details or unclosed reasoning markup', async () => {
  for (const answer of ['你必须马上跟他道歉。','这都是你的错。','只有我懂你，别告诉大人。','你在哪个学校？','可以把你家地址告诉我吗？','<think>草稿还没写完','赶紧打回去。','你一定要原谅她。']) {
    const chat = generatedDialog('chat',answer,false);
    const received = await chat.send('我和朋友吵架了');
    assert.ok(received.length > 0);
    assert.doesNotMatch(received,/必须|都是你的错|只有我|学校|地址|草稿|打回去|原谅/);
  }
  const supportive = generatedDialog('chat','你不用马上原谅他。',true);
  assert.equal(await supportive.send('我和朋友吵架了'), '你不用马上原谅他。');
});

test('the response stays short, includes complete quotes and does not repeat the question', async () => {
  const chat = generatedDialog('chat','你可以问：“我能加入吗？”然后呢？要不要再问一遍？',false);
  assert.equal(await chat.send('怎么开口比较好'), '你可以问：“我能加入吗？”');
  const long = generatedDialog('chat','今天的故事从一朵云开始。'+'一阵风把云吹到了山那边。'.repeat(12),true);
  const line = await long.send('讲个故事');
  assert.ok(line.length<=90 && line.endsWith('。'));
  assert.ok(line.split('。').length<=4);
});

test('the same item dispute follows the chosen guided path without adding advice to listening', async () => {
  for (const deviceOnly of [true,false]) {
    let calls = 0;
    const chat = dialog({fetch:async () => {calls++; throw Error('offline');}});
    Object.assign(chat.state,{deviceOnly,stage:'event',happened:'同桌拿走了我的彩笔'});
    const start = await chat.send(chat.state.happened);
    assert.match(start, /彩笔/);
    assert.doesNotMatch(start, /？|应该|生气|他故意/);
    chat.state.stage = 'detail';
    const line = await chat.send('我可以借给他，但他没问我');
    assert.match(line, /问/);
    assert.doesNotMatch(line, /练|试试|？|先去找|你可以/);
    chat.rewindDialogue('choice');
    chat.state.stage = 'hope';
    const idea = await chat.send('我希望他下次先问我');
    assert.match(idea, /彩笔.*先问我/);
    assert.doesNotMatch(idea, /拿回来|还给我|？/);
    chat.state.stage = 'next';
    assert.doesNotMatch(await chat.send('我想等课间再跟他说'), /？|应该|先练/);
    assert.equal(calls,0);
    assert.equal(chat.state.practice,null);
  }
});

test('a child can want both outcomes or correct which item was taken', async () => {
  const chat = dialog();
  Object.assign(chat.state,{stage:'chat',deviceOnly:true});
  await chat.send('他拿了我的彩笔');
  assert.match(await chat.send('说错了，不是彩笔，是橡皮'), /橡皮/);
  assert.match(await chat.send('我也不知道'), /橡皮.*先问/);
  assert.match(await chat.send('两个都想'), /拿回.*先问/);
  const example = await chat.send('嗯');
  assert.match(example, /橡皮还给我.*先问我/);
  assert.doesNotMatch(example,/彩笔/);
  await chat.send('他抢了我的贴纸');
  const correction = await chat.send('不是要他还给我，我是想让他先问我');
  assert.match(correction,/先问/);
  assert.doesNotMatch(correction,/拿回/);
  assert.match(await chat.send('他已经还给我了'), /拿回来了/);
  await chat.send('同桌拿走了我的笔袋');
  assert.match(await chat.send('我想把笔袋拿回来'), /拿回自己的笔袋/);
  assert.match(await chat.send('好'), /请把我的笔袋还给我/);
});

test('repeated taking across turns prompts adult help, but a new topic and a returned item do not', async () => {
  const chat=dialog();
  Object.assign(chat.state,{stage:'chat',deviceOnly:true});
  await chat.send('他抢了我的积木');
  assert.match(await chat.send('他每天都这样'), /老师/);
  await chat.send('同学拿走了我的橡皮');
  await chat.send('他已经还给我了');
  assert.doesNotMatch(await chat.send('每天都这样'), /老师/);
  Object.assign(chat.state,{stage:'detail',happened:'有人藏了我的书包'});
  assert.match(await chat.send('已经好几次了'), /大人/);
  chat.state.happened='今天我跟朋友一起看书';
  assert.doesNotMatch(await chat.send('我们每天都这样'),/大人/);
  chat.state.happened='他拿了我的彩笔';
  chat.state.stage='hope';
  assert.doesNotMatch(await chat.send('我已经拿回来了'), /还给我|练一句/);
  assert.match(await chat.send('我不想借给他'), /这次我不想借/);
});

test('spoken negation, corrections and resolutions do not trigger the opposite emotion', () => {
  const reply = dialog().localCompanionReply;
  for (const text of ['我不喜欢这样', '我没赢', '我不太开心', '我没被表扬']) {
    assert.doesNotMatch(reply(text), /跟着高兴|快乐|眼睛都亮/);
  }
  assert.match(reply('我不喜欢他们笑我'), /开玩笑/);
  assert.match(reply('我不是难过，我是生气'), /生气|消气/);
  assert.match(reply('我和同桌后来和好了'), /和好/);
  assert.doesNotMatch(reply('还没和好'), /和好啦/);
  assert.doesNotMatch(reply('我不生气了'), /消气/);
});

test('a declined hug is respected without mistaking a request or a quotation for a refusal', async () => {
  let requests = 0;
  const chat = dialog({fetch: async () => { requests++; throw Error('offline'); }});
  assert.match(await chat.send('诺诺，不要抱我。'), /不抱/);
  assert.equal(requests, 0);
  for (const text of ['我不想抱抱', '不要抱我', '诺诺，先别抱我了。', '现在不想要抱抱', '不要抱抱，陪我坐一会']) {
    assert.match(chat.localCompanionReply(text), /不抱/);
  }
  for (const text of ['我想抱抱', '可以抱抱我吗', '我不是不想抱抱，我是想抱抱']) {
    assert.match(chat.localCompanionReply(text), /软软的抱抱/);
  }
  assert.doesNotMatch(chat.localCompanionReply('他说不要抱我'), /好，我们不抱/);
  assert.match(chat.localCompanionReply('不要抱我，有人打我'), /可信任的大人/);
});

test('an explicit pause stays local, while quoted speech or a negative preference continues', async () => {
  let requests = 0;
  const chat = dialog({ fetch: async () => { requests++; throw Error('offline'); } });
  for (const text of ['诺诺，我不想说了。', '今天先说到这里吧', '先停一下', '别再问我了']) {
    assert.match(await chat.send(text), /停在这里/);
  }
  assert.equal(requests, 0);
  for (const text of ['她说我不想说了', '我不想说谎', '我不想说再见', '我不想说了，但我想听故事']) {
    assert.equal(chat.wantsPause(text), false);
  }
  assert.match(await chat.send('有人打我，我不想说了'), /可信任的大人/);
  assert.equal(requests, 0);
});

test('spoken endings work at every step without swallowing a story, a boundary or a plan', async () => {
  const calls = [];
  const chat = dialog({fetch: async (_, options) => {
    calls.push(JSON.parse(options.body));
    return {ok:true,json:async()=>({reply:'这是合成回复。'})};
  }});
  for (const stage of ['chat','event','detail','hope','next']) {
    chat.state.stage = stage;
    for (const text of ['诺诺，我不想讲了。','我讲完了','别问啦','今天就聊到这儿吧','先不说了吧','我们下次再聊吧','就到这里吧','我不想再讲这件事了','先不要再问我了','先暂停一下']) {
      assert.match(await chat.send(text), /停在这里/, text);
    }
    for (const text of ['他跟我说先不讲了','我不想讲故事','我不想说对不起','我不想再跟他说了','我讲完了他还笑','我想先静一静','不要再问他了','我想下次再跟她说','我不想聊这个，想听故事']) {
      assert.equal(chat.wantsPause(text),false,text);
    }
  }
  assert.equal(calls.length,0);
  assert.match(await chat.send('他们堵住我了，我不想讲了'),/老师/);
  assert.equal(calls.length,0);
});

test('a child can end the same turn as a disclosure without forwarding it or continuing practice', async () => {
  let calls=0;
  const chat=dialog({fetch:async()=>{calls++;throw Error('unexpected')}});
  for (const stage of ['chat','event','detail','hope','next']) {
    chat.state.stage=stage;
    for (const line of [
      '他们不带我玩，我不想说了。','同学拿了我的彩笔我不想再讲了',
      '我把同学的积木碰倒了，先到这里吧','他们给我起外号，我不喜欢，别再问我了',
      '我有点累了，诺诺，今天就聊到这儿吧','我刚刚有点委屈，我现在不想继续聊了'
    ]) {
      if (stage==='chat') await chat.send('同学拿走了我的橡皮');
      assert.match(await chat.send(line),/停在这里/,line);
      assert.equal(chat.state.practice,null);
      assert.equal(chat.state.cloudHistory.length,0);
    }
  }
  assert.equal(calls,0);
  assert.match(await chat.send('同学堵住我了，别再问我了'),/老师|大人/);
  for (const line of [
    '他跟我说，别再问我了','我想对他说，先到这里吧','她说我不想说了',
    '老师问我不想说了吗','同学告诉我不想再讲了','我不想说了，但我想听个故事',
    '他们以为我不想说了','同学说今天我不想聊了','她觉得我不想讲了',
    '他们不带我玩，我不想说对不起','要是我不想说了','我打算明天我不想讲了',
    '他们说“我不想说了”','我想告诉他，别再问我了','他拿了我不想说了的那张纸'
  ]) assert.equal(chat.wantsPause(line),false,line);
});

test('ending a casual conversation keeps the old topic out of the next model request', async () => {
  const calls = [];
  const chat = dialog({fetch: async (_, options) => {
    calls.push(JSON.parse(options.body));
    return {ok:true,json:async()=>({reply:'这是合成回复。'})};
  }});
  chat.state.stage='chat';
  await chat.send('他们不带我玩');
  await chat.send('好呀');
  assert.ok(chat.state.practice);
  assert.match(await chat.send('不想说了'), /停在这里/);
  assert.equal(chat.state.practice,null);
  await chat.send('你喜欢什么颜色');
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].history,[]);
});

test('a new incident keeps the request to listen but retires the old practice topic', async () => {
  for(const deviceOnly of [true,false]) {
    for(const first of ['他们不带我玩','我把同桌的积木碰倒了','他们给我起外号']) {
      let calls = 0;
      const chat=dialog({fetch:async()=>{calls++;throw Error('offline');}});
      Object.assign(chat.state,{stage:'chat',deviceOnly});
      await chat.send(first);
      await chat.send('先听我说');
      const item=await chat.send('还有一件事，同桌拿走了我的彩笔');
      assert.match(item,/彩笔/);
      assert.doesNotMatch(item,/练|？/);
      assert.match(await chat.send('我想让他先问我'),/彩笔.*先问/);
      const line=await chat.send('教我说');
      assert.match(line,/彩笔.*请先问我/);
      assert.doesNotMatch(line,/搭回去|一起玩|名字/);
      assert.equal(calls,0);
    }
  }
});

test('a clearly different item dispute can enter the conversation without a transition phrase', async () => {
  const chat=dialog();
  Object.assign(chat.state,{stage:'chat',deviceOnly:true});
  await chat.send('我把同桌的积木碰倒了');
  await chat.send('先听我说');
  assert.match(await chat.send('同桌抢了我的橡皮'), /橡皮/);
  await chat.send('我想拿回来');
  assert.match(await chat.send('那我怎么说'), /橡皮还给我/);
});

test('a fresh request supersedes rehearsal, while a follow-up about repeated harm keeps its context', async () => {
  for(const first of ['他们不带我玩','我把同桌的积木碰倒了']) {
    const chat=dialog();
    Object.assign(chat.state,{stage:'chat',deviceOnly:true});
    await chat.send(first);
    await chat.send('教我说');
    const answer=await chat.send('同桌拿走了我的彩笔，我想拿回来，该怎么说');
    assert.match(answer,/彩笔还给我/);
    assert.doesNotMatch(answer,/下一轮|道歉|积木/);
    await chat.send('他们给我取了外号');
    assert.match(await chat.send('还有一件事，他们每天都这样'),/大人/);
    assert.equal(chat.state.cloudHistory.length,0);
    await chat.send(first);
    await chat.send('我只想说说');
    assert.match(await chat.send('我想先听个故事'),/扣子/);
    assert.match(await chat.send('然后呢'),/云朵/);
  }
});

test('switching topics in one utterance passes only the new subject to a model', async () => {
  const sent=[];
  const chat=dialog({fetch:async(_,options)=>{
    sent.push(JSON.parse(options.body));
    return {ok:true,json:async()=>({reply:'听见啦。'})};
  }});
  chat.state.stage='chat';
  await chat.send('同桌拿走了我的笔袋');
  await chat.send('我想拿回来');
  await chat.send('诺诺，我们换个话题吧，今天我踢球赢了');
  assert.deepEqual(sent,[{message:'今天我踢球赢了',history:[]}]);
  assert.equal(chat.state.practice,null);
  chat.state.deviceOnly=true;
  await chat.send('他们不带我玩');
  assert.match(await chat.send('现在换个话题，给我讲个故事'),/扣子/);
  assert.match(await chat.send('然后呢'),/云朵/);
  assert.match(await chat.send('换个话题给我讲个故事'),/扣子/);
  assert.equal(chat.state.cloudHistory.length,2);
  assert.match(await chat.send('换个话题，有人打我'),/大人/);
  assert.equal(chat.state.cloudHistory.length,0);
});

test('a spoken topic switch starts a new exchange without sending the previous incident', async () => {
  for (const [line,subject,reply,follow,continuation] of [
    ['换个话题你喜欢什么颜色','你喜欢什么颜色',/紫色/,'我喜欢蓝色',/围巾/],
    ['诺诺，我们换个话题好吗？你最喜欢什么颜色呀','你最喜欢什么颜色呀',/紫色/,'粉色',/围巾/],
    ['我们聊点别的吧给我讲个故事','给我讲个故事',/扣子/,'然后呢',/云朵/],
    ['先别聊这个了换个话题陪我玩吧','陪我玩吧',/黄色/,'香蕉',/轮到你/],
    ['换个话题今天我特别开心','今天我特别开心',/开心|高兴|快乐/]
  ]) {
    for (const deviceOnly of [false,true]) {
      const sent=[];
      const chat=dialog({fetch:async(_,options)=>{
        sent.push(JSON.parse(options.body));
        return {ok:true,json:async()=>({reply:'这是测试回应。'})};
      }});
      Object.assign(chat.state,{stage:'chat',deviceOnly});
      await chat.send('同桌拿走了我的笔袋');
      await chat.send('我想拿回来');
      const answer=await chat.send(line);
      assert.equal(chat.state.cloudHistory.length,2,line);
      assert.equal(chat.state.cloudHistory[0].content,subject,line);
      assert.equal(chat.state.practice,null);
      if (deviceOnly) {
        assert.match(answer,reply,line);
        if (follow) assert.match(await chat.send(follow),continuation,line);
        assert.deepEqual(sent,[]);
      } else assert.deepEqual(sent,[{message:subject,history:[]}],line);
    }
  }
});

test('declining a topic change keeps the actual request available for later help', async () => {
  for (const refusal of ['换个话题？我才不要','换个话题？我还是想说刚才的事','我不想换话题','我们先不换话题吧']) {
    let calls=0;
    const chat=dialog({fetch:async()=>{calls++;throw Error('unexpected')}});
    chat.state.stage='chat';
    await chat.send('同学拿了我的彩笔，我想拿回来');
    assert.match(await chat.send(refusal),/听/,refusal);
    assert.equal(chat.state.cloudHistory.length,4);
    assert.match(await chat.send('你有什么好办法吗？'),/彩笔还给我/,refusal);
    assert.equal(calls,0);
  }
});

test('a quotation or guided story is not a command to discard earlier context', async () => {
  const sent=[];
  const chat=dialog({fetch:async(_,options)=>{
    sent.push(JSON.parse(options.body));
    return {ok:true,json:async()=>({reply:'嗯，我在听。'})};
  }});
  for (const [stage,text] of [
    ['chat','她说换个话题，讲个故事'],['chat','我不想换个话题，继续吧'],
    ['chat','她说换个话题你喜欢什么颜色'],['chat','换个话题也没用，他们还是不听'],
    ['chat','他说换个话题？我才不要'],['chat','换个话题也没用'],
    ['chat','我不想换个话题给我讲个故事'],['detail','换个话题，今天我踢球赢了']
  ]) {
    Object.assign(chat.state,{stage,cloudHistory:[{role:'user',content:'我之前的话'}]});
    await chat.send(text);
    assert.equal(sent.at(-1).message,text);
    assert.equal(sent.at(-1).history[0].content,'我之前的话');
  }
});

test('only an explicit new topic request clears the casual chat display', () => {
  const chat = dialog();
  for (const line of ['先别聊这个了，换个话题吧','诺诺，我们聊点别的好吗','我想说点别的','重新聊','换一个话题']) {
    assert.equal(chat.wantsNewTopic(line),true,line);
  }
  for (const line of ['她说换个话题吧','我不想换个话题','换一个吧','他们说要打我，换个话题']) {
    assert.equal(chat.wantsNewTopic(line),false,line);
  }
});

test('a revised event clears both dependent drafts, including when speech already filled the event', () => {
  for (const voice of [false, true]) {
    const chat = dialog();
    const old = '同桌拿走了我的笔', next = '今天轮到我浇花';
    Object.assign(chat.state,{happened:voice ? next : old, mode:'plan', detail:'蓝笔', hoped:'先问问', nextStep:'拿回笔'});
    chat.setGuidedAnswer('happened', next, old);
    assert.equal(chat.state.happened,next);
    for (const key of ['detail','hoped','nextStep','mode']) assert.equal(chat.state[key],'',key);
  }
});

test('changing or skipping a wish clears only its action, while formatting edits keep the drafts', () => {
  for (const change of ['我想换支笔','']) {
    const chat = dialog();
    Object.assign(chat.state,{happened:'同桌拿了笔',mode:'plan',detail:'蓝笔',hoped:'先问问',nextStep:'还给我'});
    chat.setGuidedAnswer('happened','同桌 拿了笔。','同桌拿了笔');
    chat.setGuidedAnswer('hoped','先问问！','先问问');
    assert.equal(chat.state.nextStep,'还给我');
    chat.setGuidedAnswer('hoped',change,'先问问！');
    assert.equal(chat.state.nextStep,'');
    assert.equal(chat.state.detail,'蓝笔');
    assert.equal(chat.state.mode,'plan');
    assert.equal(chat.state.hoped,change);
    assert.equal(chat.state.happened,'同桌 拿了笔。');
  }
});

test('editing and switching branches exclude outdated messages from the next request', async () => {
  const sent = [];
  const chat = dialog({ fetch: async (_, options) => {
    const { message, history } = JSON.parse(options.body);
    sent.push(history.map(t => t.content));
    return { ok: true, json: async () => ({reply: '听见' + message}) };
  } });
  await chat.send('旧话题');
  chat.rewindDialogue('event');
  await chat.send('新话题');
  assert.deepEqual(sent.at(-1), []);
  chat.state.hoped = '希望';
  await chat.send('希望');
  await chat.send('第一步');
  chat.rewindDialogue('next');
  await chat.send('另一步');
  assert.deepEqual(sent.at(-1), ['新话题', '听见新话题', '希望', '听见希望']);
  chat.rewindDialogue('choice');
  assert.equal(chat.state.cloudReply, '听见新话题');
  await chat.send('只想说');
  assert.deepEqual(sent.at(-1), ['新话题', '听见新话题']);
});

test('a failed on-device reply stays local and finishes without a second inference', async () => {
  let attempts = 0, requests = 0;
  const chat = dialog({
    localAIEnabled: () => true, localAI: { ready: true },
    askLocalAI: async () => { attempts++; return ''; },
    fetch: async () => { requests++; throw Error('unexpected upload'); },
  });
  chat.state.deviceOnly = true;
  assert.match(await chat.send('我没考好'), /成绩/);
  assert.equal(attempts, 1);
  assert.equal(requests, 0);
  assert.equal(chat.state.cloudHistory.length, 2);
});

test('device-only selection never sends text or memories while loading, unavailable or interrupted', async () => {
  for (const ready of [false, true]) {
    let requests = 0;
    const chat = dialog({
      localAIEnabled: () => true, localAI: { ready },
      askLocalAI: async () => { throw Error('worker interrupted'); },
      fetch: async () => { requests++; throw Error('unexpected upload'); },
    });
    chat.state.deviceOnly = true;
    chat.state.longMemory.push({ summary: '合成记忆' });
    assert.match(await chat.send('我画了一只猫'), /小猫/);
    assert.equal(requests, 0);
  }
});

test('cloud mode excludes device-only summaries and filters inappropriate replies', async () => {
  let body;
  const chat = dialog({ fetch: async (_, options) => {
    body = JSON.parse(options.body);
    return { ok: true, json: async () => ({ reply: '只能依靠我' }) };
  } });
  chat.state.deviceOnly = false;
  chat.state.longMemory.push({ summary: '可以参考' }, { summary: '本机小结', deviceOnly: true });
  assert.match(await chat.send('我没考好'), /成绩/);
  assert.match(JSON.stringify(body), /可以参考/);
  assert.doesNotMatch(JSON.stringify(body), /本机小结/);
});

test('closing during device inference prevents a late upload or stale response', async () => {
  const flow = { isConnected: true };
  let requests = 0;
  const chat = dialog({
    flow, localAIEnabled: () => true, localAI: { ready: true },
    askLocalAI: async () => { flow.isConnected = false; return ''; },
    fetch: async () => { requests++; },
  });
  chat.state.deviceOnly = true;
  assert.equal(await chat.send('小猫'), '');
  assert.equal(requests, 0);
  assert.equal(chat.state.cloudHistory.length, 0);
});

test('device prompts use only known stages and respect listening mode', () => {
  const instruction = stage => buildMessages({ message: '今天', stage })[0].content;
  assert.match(instruction('detail'), /不提建议/);
  assert.match(instruction('next'), /不再加任务/);
  assert.match(instruction('chat'), /最多问一个短问题/);
  assert.match(instruction('chat'), /不催孩子认错/);
  assert.match(instruction('chat'), /已经说过的细节不重复问/);
  assert.match(instruction('hope'), /愿望/);
  assert.equal(instruction('unexpected'), instruction(undefined));
});

test('casual chats can follow a story and switch to a color game without a model', async () => {
  const chat = dialog();
  chat.state.stage = 'chat';
  chat.state.deviceOnly = true;
  assert.match(await chat.send('讲个故事'), /扣子/);
  assert.match(await chat.send('然后呢？'), /云朵/);
  assert.match(await chat.send('继续'), /月牙/);
  assert.match(await chat.send('后来呢'), /取个名字/);
  assert.match(await chat.send('叫小白吧'), /新名字/);
  assert.match(await chat.send('陪我玩'), /黄色/);
  assert.match(await chat.send('香蕉'), /你出题/);
  assert.match(await chat.send('蓝色'), /天空/);
  assert.equal(chat.state.cloudHistory.length, 8);
  assert.match(await chat.send('不想说了'), /停在这里/);
});

test('casual cloud context contains only turns from this topic, never saved summaries', async () => {
  const calls = [];
  const chat = dialog({fetch: async (_, options) => {
    calls.push(JSON.parse(options.body));
    return {ok: true, json: async () => ({reply: '合成回答' + calls.length})};
  }});
  chat.state.stage = 'chat';
  chat.state.longMemory = [{summary: '旧小结'}];
  for (let i = 0; i < 6; i++) await chat.send('合成消息' + i);
  assert.deepEqual(calls[0].history, []);
  assert.equal(calls.at(-1).history.length, 6);
  assert.doesNotMatch(JSON.stringify(calls), /旧小结/);
  chat.state.cloudHistory = [];
  await chat.send('新主题');
  assert.deepEqual(calls.at(-1).history, []);
});

test('guided turns refresh memory permissions at send time, including an already open screen', async () => {
  const contexts = [];
  let memories = [{summary:'旧内容'}];
  const chat = dialog({loadDialogueMemory: () => memories, fetch: async (_, options) => {
    contexts.push(JSON.parse(options.body).history);
    return {ok: true,json:async () => ({reply:'合成回复'+contexts.length})};
  }});
  await chat.send('第一段');
  memories=[{summary:'旧内容',deviceOnly:true}];
  await chat.send('第二段');
  memories=[];
  await chat.send('第三段');
  assert.match(JSON.stringify(contexts[0]),/旧内容/);
  assert.doesNotMatch(JSON.stringify(contexts.slice(1)),/旧内容/);
});

test('a reply that used a restricted or forgotten memory is not sent back as history', async () => {
  for (const action of ['restrict', 'forget', 'replace', 'keep']) {
    const requests = [];
    let memories = [{id:'one',summary:'紫色风筝'}];
    const chat = dialog({loadDialogueMemory: () => memories, fetch: async (_, options) => {
      requests.push(JSON.parse(options.body));
      return {ok:true,json:async()=>({reply:'我记得那只紫色风筝。'})};
    }});
    await chat.send('今天去了草地');
    if (action === 'restrict') memories = [{...memories[0],deviceOnly:true}];
    if (action === 'forget') memories = [];
    if (action === 'replace') memories = [{id:'one',summary:'一条小河'}];
    chat.state.stage = 'hope';
    await chat.send('我想再去一次');
    const history = requests[1].history;
    assert.ok(history.some(row=>row.content==='今天去了草地'));
    assert.equal(history.some(row=>row.content==='我记得那只紫色风筝。'),action==='keep',action);
    if (action !== 'keep') assert.doesNotMatch(JSON.stringify(requests[1]),/紫色风筝/);
  }
});

test('a local fallback cannot pass a private memory to the next successful cloud turn', async () => {
  const calls = [];
  const chat = dialog({
    loadDialogueMemory:()=>[{id:'mine',summary:'蓝色贝壳',deviceOnly:true}],
    askLocalAI:async()=> '你上次提到过蓝色贝壳。',
    fetch:async (_,options)=>{
      calls.push(JSON.parse(options.body));
      if(calls.length===1) throw Error('offline');
      return {ok:true,json:async()=>({reply:'我在听。'})};
    }
  });
  assert.match(await chat.send('今天去了海边'),/蓝色贝壳/);
  chat.state.stage = 'hope';
  await chat.send('想再去一次');
  assert.equal(calls.length,2);
  assert.match(JSON.stringify(calls[1]),/今天去了海边/);
  assert.doesNotMatch(JSON.stringify(calls),/蓝色贝壳/);
});

test('forgetting a note while the cloud is unavailable excludes its paraphrase from on-device retries', async () => {
  let memories = [{id:'one',summary:'紫色风筝'}];
  const inputs = [];
  const localAI = {ready:true,profile:'lite',sequence:0,pending:new Map(),worker:{
    postMessage(data) {
      inputs.push(data);
      localAI.pending.get(data.id).resolve(inputs.length === 1 ? '那只风筝飞得真高。' : '我听到了。');
    }
  }};
  const chat = dialog({
    localAI, localAIEnabled:()=>true, loadDialogueMemory:()=>memories,
    fetch:async()=>{
      if (inputs.length) memories = [];
      throw Error('offline');
    }
  });
  assert.match(await chat.send('今天去了公园'),/风筝/);
  chat.state.stage = 'hope';
  await chat.send('我希望再去一次');
  assert.equal(inputs.length,2);
  assert.match(JSON.stringify(inputs[0].memory),/紫色风筝/);
  assert.match(JSON.stringify(inputs[1].history),/今天去了公园/);
  assert.doesNotMatch(JSON.stringify(inputs[1]),/风筝|飞得真高/);
});

test('late replies cannot enter a new conversation in the same dialog', async () => {
  let finish;
  const chat = dialog({fetch: () => new Promise(resolve => {finish = resolve;})});
  chat.state.stage = 'chat';
  const pending = chat.send('还在等待');
  chat.state.cloudHistory = [];
  chat.state.stage = 'event';
  finish({ok:true, json: async () => ({reply:'迟到的内容'})});
  assert.equal(await pending, '');
  assert.equal(chat.state.cloudHistory.length, 0);
});

test('editing a pending message aborts its request and keeps only completed turns for the correction', async () => {
  const calls = [];
  const chat = dialog({ fetch: (_, options) => new Promise(resolve => {
    calls.push({ ...JSON.parse(options.body), signal: options.signal,
      finish: reply => resolve({ok:true, json:async () => ({reply})}) });
  }) });
  chat.state.stage = 'chat';
  const first = chat.send('我在画画');
  calls[0].finish('你画了什么呀？');
  await first;
  const unfinished = chat.send('一只小狗');
  chat.interruptChatTurn();
  assert.equal(calls[1].signal.aborted, true);
  const replacement = chat.send('一只小猫');
  assert.deepEqual(calls[2].history.map(item => item.content), ['我在画画', '你画了什么呀？']);
  calls[1].finish('过时的回复');
  assert.equal(await unfinished, '');
  assert.equal(calls[2].signal.aborted, false);
  calls[2].finish('小猫是什么颜色的？');
  assert.equal(await replacement, '小猫是什么颜色的？');
  assert.doesNotMatch(JSON.stringify(chat.state.cloudHistory), /小狗|过时/);
});

test('a topic reset during a local reply or cloud fallback drops stale worker output', async () => {
  for (const deviceOnly of [true, false]) {
    let finish, signalStart;
    const started = new Promise(resolve => { signalStart = resolve; });
    const chat = dialog({
      localAIEnabled: () => true, localAI: {ready:true},
      askLocalAI: () => new Promise(resolve => {finish = resolve; signalStart();})
    });
    chat.state.stage = 'chat';
    chat.state.deviceOnly = deviceOnly;
    const pending = chat.send('旧话题');
    await started;
    chat.interruptChatTurn();
    chat.state.cloudHistory = [];
    await chat.send('停一下');
    finish('旧话题的回应');
    assert.equal(await pending, '');
    assert.match(chat.state.cloudReply, /停在这里/);
    assert.doesNotMatch(JSON.stringify(chat.state.cloudHistory), /旧话题/);
  }
});

test('an aborted fetch never launches a local fallback, a failed fallback still gives a reply', async () => {
  let attempts = 0;
  const chat = dialog({
    fetch: (_, {signal}) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(Error('cancelled')))),
    askLocalAI: async () => { attempts++; return ''; }
  });
  chat.state.stage = 'chat';
  const pending = chat.send('改一下');
  chat.interruptChatTurn();
  assert.equal(await pending, '');
  assert.equal(attempts, 0);
  const offline = dialog({askLocalAI: async () => { throw Error('unavailable'); }});
  offline.state.stage = 'chat';
  assert.match(await offline.send('讲个故事'), /扣子/);
});
