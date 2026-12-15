import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const code = html.split('<script id="hugpet-book">')[1].split('</script>')[0];
function book(data = new Map()) {
  const localStorage = {
    getItem: k => data.get(k),
    setItem: (k,v) => data.set(k,v),
    removeItem: k => data.delete(k)
  };
  const window = { addEventListener() {} };
  runInNewContext(code.replace('return { mount, identity, clear };',
    'return { clear, toggle, stars, diary, timeline, suggestion, device };'), {window, localStorage});
  return window.hugpetBook;
}
const t = new Date(2026,11,31,23,59,59).getTime();
const touch = {time:t, kind:'heart', zone:'桃色绒球', duration:65, action:'轻碰', reaction:'睁眼，眼内浮现爱心', path:[{x:0.2,y:0.1}], trace:[0.25]};
test('calendar handles local midnight, deduplicates favorites, excludes unfinished summaries', () => {
  const b = book();
  const days = b.timeline([touch,{...touch,time:t+1100}], [touch], {finished:false,savedAt:t});
  assert.equal(days.size,2);
  assert.equal(days.get('2026-12-31').touches.length,1);
  assert.equal(days.get('2026-12-31').summary,null);
  assert.equal(days.get('2027-01-01').touches.length,1);
});
test('diary uses real reactions without copying saved conversation fields', () => {
  const b=book();
  const record=b.timeline([touch],[],{finished:true,savedAt:t,happened:'private',answers:['private']}).get('2026-12-31');
  assert.match(b.diary(record), /绒球.*爱心.*小结/);
  assert.doesNotMatch(b.diary(record), /private/);
});
test('keepsake survives eviction and reload without storing messages or audio', () => {
  const data=new Map();
  assert.equal(book(data).toggle({...touch,text:'private',audioIds:['recording']}),'');
  const b=book(data);
  assert.equal(b.stars().length,1);
  assert.doesNotMatch(JSON.stringify(b.stars()),/private|recording/);
  assert.equal(b.timeline([],b.stars(),null).get('2026-12-31').touches[0].path[0].x,0.2);
  b.toggle(touch);
  assert.equal(b.stars().length,0);
  b.toggle(touch);
  b.clear();
  assert.equal(book(data).stars().length,0);
});
test('full favorites and storage failures do not silently remove a keepsake', () => {
  const b=book();
  for(let i=0;i<30;i++) assert.equal(b.toggle({...touch,time:t+i}),'');
  assert.match(b.toggle({...touch,time:t+30}),/30/);
  assert.equal(b.stars().length,30);
  assert.equal(b.stars().at(-1).time,t);
  const data=new Map();
  data.set=()=>{throw Error('full')};
  assert.match(book(data).toggle(touch),/未能保存/);
});
test('only an explicit guided choice selects advice, no inference from free text or touch', () => {
  const b=book();
  assert.equal(b.suggestion({finished:true,answers:['','','让大人先听我说完']}),2);
  assert.equal(b.suggestion({finished:false,answers:['','','让大人先听我说完']}),0);
  assert.equal(b.suggestion({finished:true,happened:'先抱一会儿，不急着说',pressure:1}),0);
  assert.equal(b.suggestion(null),0);
});
test('device labels stay separate from memories and recover from invalid locations', () => {
  const data=new Map([['hugpet.device.label.v1',JSON.stringify({name:'小诺',room:'书房'})]]);
  const b=book(data);
  b.clear();
  assert.deepEqual(Object.values(b.device()),['小诺','书房']);
  data.set('hugpet.device.label.v1','{"name":"","room":"invalid"}');
  assert.deepEqual(Object.values(b.device()),['HugPet','客厅']);
});
