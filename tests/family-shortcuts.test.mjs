import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
function between(start, end) {
  const i = html.indexOf(start);
  const j = html.indexOf(end, i);
  assert.ok(i >= 0 && j > i);
  return html.slice(i, j);
}

function fixture() {
  const data = new Map();
  const localStorage = { getItem: k => data.get(k), setItem: (k,v) => data.set(k,v) };
  const window = {};
  runInNewContext(between('const SAMPLE_KEY =', 'window.hugpetLoadSetting =')
    + between('function currentOutfit()', 'function mountFamilySpecificity()')
    + 'window.outfit = currentOutfit;', { window, localStorage });
  return { data, window };
}

test('touch replay and family counts exclude legacy summaries and retain the latest 24 touches', () => {
  const { data, window } = fixture();
  const samples = Array.from({length:25}, (_, time) => ({time, zone:'绒球'}));
  data.set('hugpet.touch.memory.v1', JSON.stringify([...samples, {kind:'reflection'}, {eventType:'reflection'}]));
  const result = window.hugpetLoadSamples();
  assert.equal(result.length, 24);
  assert.equal(result[0].time, 1);
  assert.equal(result.at(-1).time, 24);
  assert.match(html, /function Xy\(\{samples:e\}\)\{let t=e\.slice\(-24\)/);
  assert.match(html, /samples:i\}\)\{let a=i\.slice\(-24\)/);
});

test('leaving early does not save a draft or erase the last completed summary', () => {
  const { window } = fixture();
  const leave = () => window.hugpetSaveReflection({finished:false, answers:['未完成']});
  leave();
  assert.equal(window.hugpetLoadReflection(), null);
  window.hugpetSaveReflection({finished:true, answers:['','','抱抱','休息']});
  leave();
  assert.equal(window.hugpetLoadReflection().answers[3], '休息');
  assert.equal(window.hugpetLoadSamples().length, 0);
});

test('outfit reflects only applied choices and handles obsolete values', () => {
  const { data, window } = fixture();
  data.set('hugpet.voice.v21', 'obsolete');
  assert.deepEqual(Object.values(window.outfit()), ['抬眼','琥珀','小猫']);
  data.set('hugpet.head.eye', 'heart');
  data.set('hugpet.iris', 'jade');
  data.set('hugpet.voice.v21', 'soft');
  assert.deepEqual(Object.values(window.outfit()), ['爱心','青玉','绵兔']);
});
