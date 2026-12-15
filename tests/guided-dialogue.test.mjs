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
    fetch: async () => { throw Error('offline'); },
    setTimeout, clearTimeout, AbortController, ...overrides
  };
  return runInNewContext(source('function safeModelReply(', 'function renderIntro(')
    + source('function rewindDialogue(', 'function showVoiceKeyboard(')
    + '({state, rewindDialogue, localCompanionReply, wantsPause, send: m => askCloud(m, {})})', env);
}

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
  assert.match(instruction('hope'), /愿望/);
  assert.equal(instruction('unexpected'), instruction(undefined));
});
