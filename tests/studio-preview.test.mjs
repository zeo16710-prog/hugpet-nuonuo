import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
function between(start, end) {
  const a = html.indexOf(start);
  const b = html.indexOf(end, a);
  assert.ok(a >= 0 && b > a);
  return html.slice(a, b);
}

test('failed eye save restores the previous iris, including first use', () => {
  for (const previous of [null, 'amber']) {
    const values = new Map(previous ? [['iris', previous]] : []);
    const localStorage = {
      getItem: k => values.get(k) ?? null,
      setItem(k, v) {
        if (k === 'eye') throw Error('full');
        values.set(k, v);
      },
      removeItem: k => values.delete(k),
    };
    const save = runInNewContext(between('function storeStudioSettings(', 'function EyeRoom(')
      + 'storeStudioSettings', { localStorage });
    assert.equal(save([['iris', 'jade'], ['eye', 'heart']]), false);
    assert.equal(localStorage.getItem('iris'), previous);
  }
});

function studio() {
  const clips = [], drafts = [], eyes = [], buttons = new Map();
  let cleanup;
  const window = {
    hugpetPreferredVoice: 'warm',
    nonoSpeak(cue, id, fail) {
      const audio = {
        fail, paused: false,
        pause() { this.paused = true; },
        addEventListener(event, callback) { this[event] = callback; },
      };
      clips.push(audio);
      window.__hugpetAudio = audio;
      return true;
    },
  };
  const b = {
    useRef: current => ({ current }),
    useState: initial => [initial, () => {}],
    useLayoutEffect(fn) { cleanup = fn() || cleanup; },
    createElement(tag, props) {
      if (tag === 'button') buttons.set(props['aria-label'], props.onClick);
    },
  };
  const render = runInNewContext(between('function LocalVoiceChoices(', 'window.nonoGaze =')
    + 'LocalVoiceChoices', {
      b, window, setTimeout: () => 1, clearTimeout() {},
      nonoProfiles: [['soft', '绵兔'], ['bright', '啾啾雀']],
    });
  render({
    draft: 'warm', report() {}, waitForVoice() {},
    previewEye: eye => eyes.push(eye), setDraft: id => drafts.push(id),
  });
  return { clips, drafts, eyes, cleanup, tap: name => buttons.get(name)() };
}

test('silent tap looks up without selecting a different voice', () => {
  const s = studio();
  s.tap('绵兔轻点抬眼，无声');
  assert.deepEqual(s.eyes, ['head']);
  assert.equal(s.clips.length, 0);
  assert.deepEqual(s.drafts, []);
});

test('only the newest preview can select a voice, after playback begins', () => {
  const s = studio();
  s.tap('试听绵兔叫诺诺');
  s.tap('试听啾啾雀顺毛');
  const [old, current] = s.clips;
  assert.ok(old.paused);
  old.playing();
  assert.deepEqual(s.drafts, []);
  current.playing();
  old.fail();
  old.ended();
  assert.deepEqual(s.drafts, ['bright']);
  s.cleanup();
  assert.ok(current.paused);
  current.fail();
  assert.deepEqual(s.drafts, ['bright']);
});

test('blocked audio clears the pending selection and ignores late events', () => {
  const s = studio();
  s.tap('试听绵兔哼唧');
  s.clips[0].fail();
  s.clips[0].playing();
  assert.deepEqual(s.drafts, ['warm']);
  assert.deepEqual(s.eyes, []);
});
