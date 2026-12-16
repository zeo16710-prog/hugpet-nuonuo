import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const page = await readFile(new URL('../index.html', import.meta.url), 'utf8');
function section(from, to) {
  const start = page.indexOf(from), end = page.indexOf(to, start);
  assert.ok(start >= 0 && end > start);
  return page.slice(start, end);
}
const controls = section('let activeVoiceCapture = null;', '    function close()')
  + section('function showVoiceKeyboard(', '    function renderPause(');

function fixture(options = {}) {
  const status = { textContent: '' }, title = {}, hint = {}, field = { hidden: true };
  const button = {
    disabled: false, isConnected: true,
    querySelector: selector => selector === 'strong' ? title : hint,
    setAttribute(name, value) { this[name] = value; },
  };
  const input = { isConnected: true, value: '', closest: () => field, focus() {} };
  const tracks = [], recorders = [], sent = [];
  const mediaDevices = { async getUserMedia() {
    const track = { live: true, stop() { this.live = false; } };
    tracks.push(track);
    await options.permission?.(tracks.length);
    return { getTracks: () => [track] };
  } };
  class MediaRecorder {
    constructor() {
      if (options.failSetup) throw Error('unsupported');
      recorders.push(this);
    }
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      this.ondataavailable({ data: new Blob(['a'.repeat(options.clipSize ?? 100)]) });
      this.finished = this.onstop();
    }
  }
  let requests = 0;
  const env = {
    input, status, state: {}, flow: { isConnected: true,
      querySelector: selector => selector === '.listening-status' ? status : button },
    peerSupportLine: () => '', wantsPause: () => false,
    window: { MediaRecorder, SpeechRecognition: options.Recognition }, MediaRecorder,
    navigator: { userAgent: options.Recognition ? 'Android Chrome' : 'iPhone', mediaDevices },
    sessionStorage: new Map(),
    document: { hidden: false }, location: { hostname: 'localhost' },
    Blob, FormData, AbortController, setTimeout, clearTimeout,
    async fetch() {
      requests++;
      return { ok: true, json: async () => ({ text: options.empty ? '' : options.words ?? '合成文字' }) };
    },
    receive: line => sent.push(line),
  };
  env.sessionStorage.getItem = env.sessionStorage.get;
  env.sessionStorage.setItem = env.sessionStorage.set;
  if (options.clock) Object.assign(env, options.clock);
  const api = runInNewContext(controls + `
    ({ start: () => startCloudRecording(input, status, 'happened', receive),
       tap: () => listen(input, status, 'happened', receive),
       interrupt: handleVoicePageHide })`, env);
  return { ...api, input, status, button, title, field, tracks, recorders, sent, requests: () => requests };
}

function nativeSpeech(options = {}) {
  const instances = [];
  let timeout;
  class Recognition {
    constructor() {
      if (options.failInit) throw Error('unavailable');
      instances.push(this);
    }
    start() { this.onstart(); }
    stop() { this.onend(); }
    abort() { this.aborted = true; this.onerror({error: 'aborted'}); this.onend(); }
    result(resultIndex, ...parts) {
      this.onresult({ resultIndex, results: parts.map(([transcript, isFinal]) => ({
        0: { transcript }, isFinal
      })) });
    }
  }
  const f = fixture({Recognition, clock: {
    setTimeout(fn, delay) { if (delay) timeout = fn; else fn(); return 1; },
    clearTimeout() { timeout = undefined; }
  }});
  f.tap();
  return {...f, instances, expire: () => timeout?.()};
}

test('waits for the complete speech result list and sends the corrected sentence only once', () => {
  const f = nativeSpeech(), first = f.instances[0];
  first.result(0, ['我想画', true], ['小狗', false]);
  assert.deepEqual(f.sent, []);
  first.result(1, ['我想画', true], ['小猫', true]);
  first.result(1, ['我想画', true], ['旧结果', true]);
  f.expire();
  assert.deepEqual(f.sent, ['我想画小猫']);
  assert.equal(f.button['aria-pressed'], 'false');
});

test('empty or interrupted speech never overwrites or submits existing typed text', () => {
  const f = nativeSpeech(), first = f.instances[0];
  f.input.value = '还没写好';
  first.result(0, ['一小段', false]);
  assert.equal(f.input.value, '还没写好');
  first.result(0, ['  ', true]);
  first.onend();
  assert.equal(f.input.value, '还没写好');
  assert.deepEqual(f.sent, []);
});

test('recording keeps unsent typing for review and replaces only the last voice part on retry', async () => {
  const f = fixture();
  f.input.value = '今天';
  for (let i = 0; i < 2; i++) {
    await f.start();
    f.tap();
    await f.recorders[i].finished;
    assert.deepEqual(f.sent, []);
    assert.equal(f.input.value, '今天 合成文字');
    assert.equal(f.field.hidden, false);
    assert.equal(f.button.disabled, false);
    assert.match(f.status.textContent, /还没发送/);
  }
});

test('editing an interrupted phrase makes it a protected draft on the next recognition', () => {
  const f = nativeSpeech();
  f.instances[0].result(0, ['同桌', false]);
  f.instances[0].onend();
  f.input.value = '同学';
  f.tap();
  f.instances[1].result(0, ['借了我的尺子', true]);
  assert.equal(f.input.value, '同学 借了我的尺子');
  assert.deepEqual(f.sent, []);
  f.tap();
  f.instances[2].result(0, ['同学借了我的笔', true]);
  assert.equal(f.input.value, '同学借了我的笔');
  assert.deepEqual(f.sent, []);
});

test('long transcripts keep the ending for review instead of sending only the first 160 units', async () => {
  for (const words of ['画'.repeat(160),'画'.repeat(159)+'🌻和小兔']) {
    const speech=nativeSpeech();
    speech.instances[0].result(0,[words,true]);
    const recording=fixture({words});
    await recording.start();
    recording.tap();
    await recording.recorders[0].finished;
    for (const f of [speech,recording]) {
      assert.equal(f.input.value,words);
      if (words.length===160) assert.deepEqual(f.sent,[words]);
      else {
        assert.equal(f.button.disabled,false);
        assert.deepEqual(f.sent,[]);
        assert.equal(f.field.hidden,false);
        assert.match(f.status.textContent,/还没发送/);
      }
    }
  }
});

test('an incomplete long transcript remains editable and a shorter retry can replace it', () => {
  const words='蓝'.repeat(160)+'色的围巾';
  const f=nativeSpeech();
  f.instances[0].result(0,[words,false]);
  f.instances[0].onend();
  assert.equal(f.input.value,words);
  assert.deepEqual(f.sent,[]);
  f.tap();
  f.instances[1].result(0,['蓝色的围巾',true]);
  assert.deepEqual(f.sent,['蓝色的围巾']);
});

test('combined input over the limit keeps the original draft without sending a cut sentence', () => {
  const f = nativeSpeech();
  f.input.value = '呀'.repeat(159);
  f.instances[0].result(0, ['明天再说', true]);
  assert.deepEqual(f.sent, []);
  assert.equal(f.input.value, '呀'.repeat(159));
  assert.match(f.status.textContent, /太长/);
});

test('after a speech network error, a keyboard correction survives retry through recording', async () => {
  const f = nativeSpeech();
  f.instances[0].result(0, ['昨天', false]);
  f.instances[0].onerror({error: 'network'});
  f.input.value = '今天';
  f.tap();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.title.textContent, '说完了，看看文字');
  f.tap();
  await f.recorders[0].finished;
  assert.equal(f.input.value, '今天 合成文字');
  assert.deepEqual(f.sent, []);
  assert.equal(f.button.disabled, false);
});

test('unfinished speech opens an editable draft and network failure changes retry mode', () => {
  for (const reason of ['end', 'network']) {
    const f = nativeSpeech(), first = f.instances[0];
    first.result(0, ['今天', true], ['去了公园', false]);
    if (reason === 'network') first.onerror({error: reason});
    first.onend();
    first.result(0, ['迟到的结果', true]);
    assert.equal(f.field.hidden, false);
    assert.equal(f.input.value, '今天去了公园');
    assert.deepEqual(f.sent, []);
    if (reason === 'network') {
      f.tap();
      assert.equal(f.tracks.length, 1);
      f.interrupt();
    }
  }
});

test('cancelling, leaving or timing out detaches old callbacks before another attempt', () => {
  for (const action of ['tap','interrupt','expire']) {
    const f = nativeSpeech(), first = f.instances[0];
    first.result(0, ['不用发', false]);
    f[action]();
    assert.equal(first.aborted, true);
    if (action !== 'expire') assert.equal(f.input.value, '');
    f.tap();
    first.result(0, ['旧结果', true]);
    first.onerror({error:'network'});
    f.instances[1].result(0, ['新结果', true]);
    assert.deepEqual(f.sent, ['新结果']);
  }
});

test('unavailable speech constructor falls back to keyboard without losing the send button', () => {
  const f = nativeSpeech({failInit:true});
  assert.equal(f.field.hidden, false);
  assert.equal(f.button.disabled, false);
  assert.deepEqual(f.sent, []);
});

test('a second tap sends once without waiting for the automatic stop', async () => {
  const f = fixture();
  await f.start();
  assert.equal(f.button.disabled, false);
  assert.equal(f.button['aria-pressed'], 'true');
  f.tap();
  await f.recorders[0].finished;
  assert.equal(f.requests(), 1);
  assert.deepEqual(f.sent, ['合成文字']);
  assert.equal(f.tracks[0].live, false);
});

test('cancelled recording and a delayed error cannot disturb its replacement', async () => {
  const f = fixture();
  await f.start();
  f.interrupt();
  assert.equal(f.tracks[0].live, false);
  assert.equal(f.requests(), 0);
  await f.start();
  f.recorders[0].onerror();
  assert.equal(f.button['aria-pressed'], 'true');
  assert.equal(f.field.hidden, true);
  f.interrupt();
});

test('permission granted after switching to the keyboard releases the stream', async () => {
  let grant;
  const f = fixture({ permission: () => new Promise(resolve => { grant = resolve; }) });
  const pending = f.start();
  f.interrupt();
  grant();
  await pending;
  assert.equal(f.tracks[0].live, false);
  assert.equal(f.recorders.length, 0);
  assert.equal(f.button.disabled, false);
});

test('an unsupported recording format releases the microphone and offers typing', async () => {
  const f = fixture({ failSetup: true });
  await f.start();
  assert.equal(f.tracks[0].live, false);
  assert.equal(f.field.hidden, false);
  assert.equal(f.button.disabled, false);
});

test('empty recognition results allow another recording without resending the clip', async () => {
  const f = fixture({ empty: true });
  await f.start();
  f.tap();
  await f.recorders[0].finished;
  assert.equal(f.requests(), 1);
  assert.equal(f.sent.length, 0);
  assert.equal(f.button.disabled, false);
  assert.match(f.status.textContent, /没听清/);
  assert.equal(f.field.hidden, false);
});

test('a silent recognition end or short recording reveals typing without sending the draft', async () => {
  for (const value of ['', '同桌']) {
    const speech=nativeSpeech();
    speech.input.value=value;
    speech.instances[0].onend();
    const recording=fixture({clipSize:12});
    recording.input.value=value;
    await recording.start();
    recording.tap();
    await recording.recorders[0].finished;
    for (const f of [speech,recording]) {
      assert.equal(f.field.hidden,false);
      assert.equal(f.input.value,value);
      assert.equal(f.requests(),0);
      assert.deepEqual(f.sent,[]);
      assert.equal(f.button.disabled,false);
    }
  }
});
