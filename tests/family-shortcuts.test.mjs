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

test('guided review stores only the two choices shown, and incomplete answers keep the last summary', () => {
  const { window, data } = fixture();
  const result=window.hugpetSaveReflection({finished:true,answers:['私密事件','私密感受','抱抱','休息']});
  assert.deepEqual([...result.answers],['','','抱抱','休息']);
  assert.doesNotMatch(data.get('hugpet.reflection.memory.v1'),/私密/);
  assert.equal(window.hugpetSaveReflection({finished:true,answers:['','','其他']}),null);
  assert.equal(window.hugpetLoadReflection().answers[3],'休息');
});

test('a changed route only saves confirmed fields and preserves the last 40 characters', () => {
  const { window }=fixture();
  const happened='字'.repeat(159)+'末';
  const fields={finished:true,happened,detail:'听我说',hoped:'打球',nextStep:'找同学'};
  window.hugpetSaveReflection({...fields,mode:'listen'});
  const saved=window.hugpetLoadReflection();
  assert.equal(saved.happened,happened);
  assert.equal(saved.detail,'听我说');
  assert.equal(saved.hoped+saved.nextStep,'');
  window.hugpetSaveReflection({...fields,mode:'plan'});
  const plan=window.hugpetLoadReflection();
  assert.equal(plan.detail,'');
  assert.equal(plan.hoped+plan.nextStep,'打球找同学');
});

test('failed writes are reported, allow retry and leave the previous record intact', () => {
  const {window,data}=fixture();
  window.hugpetSaveReflection({finished:true,happened:'上一次'});
  data.set=()=>{throw Error('full')};
  assert.equal(window.hugpetSaveReflection({finished:true,happened:'新内容'}),null);
  assert.equal(window.hugpetLoadReflection().happened,'上一次');
  delete data.set;
  assert.equal(window.hugpetSaveReflection({finished:true,happened:'新内容'}).happened,'新内容');
});

test('older summaries hide abandoned fields without rewriting the stored record', () => {
  const {window,data}=fixture();
  const key='hugpet.reflection.memory.v1';
  const raw=JSON.stringify({finished:true,happened:'一起玩',mode:'listen',detail:'看花',hoped:'旧答案'});
  data.set(key,raw);
  assert.equal(window.hugpetLoadReflection().hoped,'');
  assert.equal(data.get(key),raw);
});

test('only explicitly retained, reviewed fields survive another save', () => {
  const {window:w}=fixture();
  const first=w.hugpetSaveReflection({finished:true,happened:'一起画画',detail:'画花',audioIds:['clip']});
  const second=w.hugpetSaveReflection({finished:true,answers:['事件','感受','希望','下一步']},{expected:first,keep:true});
  assert.equal(w.hugpetSummaries().length,2);
  assert.equal(w.hugpetLoadReflection().kept,undefined);
  assert.doesNotMatch(JSON.stringify(w.hugpetSummaries()),/clip|事件|感受|audioIds/);
  assert.equal(w.hugpetSaveReflection({finished:true,happened:'晚到的确认'},{expected:first,keep:true}),null);
  assert.equal(w.hugpetLoadReflection().id,second.id);
  w.hugpetSaveReflection({finished:true,happened:'新的一天'});
  const list=w.hugpetSummaries();
  assert.deepEqual(Array.from(list,item=>item.happened),['新的一天','一起画画']);
  assert.equal(w.hugpetRemoveKept(list[1]),true);
  assert.equal(w.hugpetSummaries().length,1);
  assert.equal(w.hugpetLoadReflection().happened,'新的一天');
});

test('an unsuccessful save or removal leaves both the archive and the latest untouched',()=>{
  const {window:w,data}=fixture();
  w.hugpetSaveReflection({finished:true,happened:'花'});
  w.hugpetSaveReflection({finished:true,happened:'树'},{keep:true});
  const original=JSON.stringify(w.hugpetSummaries());
  data.set=()=>{throw Error('quota')};
  assert.equal(w.hugpetSaveReflection({finished:true,happened:'湖'},{keep:true}),null);
  assert.equal(w.hugpetRemoveKept(w.hugpetSummaries()[1]),false);
  assert.equal(JSON.stringify(w.hugpetSummaries()),original);
});
