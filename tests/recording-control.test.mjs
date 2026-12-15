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
  const input = { isConnected: true, closest: () => field, focus() {} };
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
      this.ondataavailable({ data: new Blob(['a'.repeat(100)]) });
      this.finished = this.onstop();
    }
  }
  let requests = 0;
  const env = {
    input, status, state: {}, flow: { isConnected: true,
      querySelector: selector => selector === '.listening-status' ? status : button },
    window: { MediaRecorder }, MediaRecorder, navigator: { userAgent: 'iPhone', mediaDevices },
    document: { hidden: false }, location: { hostname: 'localhost' },
    Blob, FormData, AbortController, setTimeout, clearTimeout,
    async fetch() {
      requests++;
      return { ok: true, json: async () => ({ text: options.empty ? '' : '合成文字' }) };
    },
    receive: line => sent.push(line),
  };
  const api = runInNewContext(controls + `
    ({ start: () => startCloudRecording(input, status, 'happened', receive),
       tap: () => listen(input, status, 'happened', receive),
       interrupt: handleVoicePageHide })`, env);
  return { ...api, status, button, title, field, tracks, recorders, sent, requests: () => requests };
}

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
});
