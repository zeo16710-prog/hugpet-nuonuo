import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const code = html.split('<script id="hugpet-book">')[1].split('</script>')[0];
function book(data = new Map(), env = {}) {
  const localStorage = {
    getItem: k => data.get(k),
    setItem: (k,v) => data.set(k,v),
    removeItem: k => data.delete(k)
  };
  const window = env.window || { addEventListener() {} };
  runInNewContext(code.replace('return { mount, identity, clear,',
    'return { replayList, toggle, stars, diary, timeline, suggestion, device, changeMemory, watchBookChanges, clear,'), {window, localStorage, ...env});
  return window.hugpetBook;
}
const t = new Date(2026,11,31,23,59,59).getTime();
const memoryKey = 'hugpet.dialogue.memory.v1';

function summaryReview() {
  let previous={id:'a',savedAt:t,happened:'昨天拼了火车'}, check;
  const writes=[];
  const window={
    addEventListener(){},
    hugpetLoadReflection:()=>previous && {...previous},
    hugpetSaveReflection:(_,options)=>writes.push(options.keep)
  };
  const document={createElement(tag){
    const el={children:[],append(child){this.children.push(child)},remove(){}};
    if (tag==='input') check=el;
    return el;
  }};
  const b=book(new Map(),{window,document});
  const notice={before(label){this.label=label}};
  return {
    writes,notice,open:choice=>b.prepareSave(notice,choice),replace:value=>{previous=value},
    select:value=>{check.checked=value;check.onchange()},
    selected:()=>!!check.checked
  };
}

test('keep previous summary survives editing in this dialogue only and respects unchecking',()=>{
  const f=summaryReview(), choice={};
  f.open(choice);
  f.select(true);
  const save=f.open(choice);
  assert.equal(f.selected(),true);
  assert.match(f.notice.label.children[1].children[1].textContent,/两份/);
  assert.deepEqual(f.writes,[]);
  assert.doesNotMatch(JSON.stringify(choice),/火车/);
  save({});
  assert.deepEqual(f.writes,[true]);
  f.open({});
  assert.equal(f.selected(),false);
  f.open(choice);
  f.select(false);
  f.open(choice)({});
  assert.deepEqual(f.writes,[true,false]);
});

test('a different previous summary never inherits keep consent, including a concurrent save',()=>{
  const f=summaryReview(), choice={};
  f.open(choice);
  f.select(true);
  f.replace({id:'b',savedAt:t});
  const save=f.open(choice);
  assert.equal(f.selected(),false);
  f.select(true);
  f.replace({id:'b',savedAt:t+1});
  assert.equal(save({}),null);
  assert.match(f.notice.textContent,/重新确认/);
  assert.equal(f.selected(),false);
  assert.deepEqual(f.writes,[]);
});

test('the open memory list follows another tab and stops listening when closed',()=>{
  const data=new Map([[memoryKey,JSON.stringify([{id:'a',summary:'纸风筝'}])]]);
  const events=new EventTarget();
  const b=book(data,{window:events});
  const updates=[];
  const stop=b.watchBookChanges(memoryKey,()=>updates.push(b.dialogueMemories().map(x=>x.deviceOnly).join(',')));
  const storage=key=>events.dispatchEvent(Object.assign(new Event('storage'),{key}));
  storage('hugpet.overview.v4');
  events.dispatchEvent(new Event('pageshow'));
  assert.deepEqual(updates,[]);
  data.set(memoryKey,JSON.stringify([{id:'a',summary:'纸风筝',deviceOnly:true}]));
  storage(memoryKey);
  data.delete(memoryKey);
  storage(null);
  events.dispatchEvent(Object.assign(new Event('pageshow'),{persisted:true}));
  assert.deepEqual(updates,['true','','']);
  stop();
  storage(memoryKey);
  events.dispatchEvent(Object.assign(new Event('pageshow'),{persisted:true}));
  assert.equal(updates.length,3);
});

test('the summary list refreshes independently from the dialogue permission list',()=>{
  const events=new EventTarget();
  const b=book(new Map(),{window:events});
  const key='hugpet.reflection.memory.v1';
  const storage=name=>events.dispatchEvent(Object.assign(new Event('storage'),{key:name}));
  let draws=0;
  const stop=b.watchBookChanges(key,()=>draws++);
  storage(memoryKey);
  assert.equal(draws,0);
  storage(key);
  storage(null);
  assert.equal(draws,2);
  stop();
  storage(key);
  assert.equal(draws,2);
});

test('restricting or forgetting a memory leaves the footprint summary unmodified',()=>{
  const data = new Map([
    ['hugpet.reflection.memory.v1', 'untouched'],
    [memoryKey, JSON.stringify([{id:'a',summary:'合成文字'},null,{id:'b',summary:'合成文字'}])]
  ]);
  const b=book(data);
  const before=b.dialogueMemories();
  assert.equal(b.changeMemory(before,1,'private'),'ok');
  assert.equal(before[1].deviceOnly,undefined);
  assert.equal(b.dialogueMemories()[1].deviceOnly,true);
  assert.equal(b.changeMemory(before,1,'forget'),'changed');
  assert.equal(b.changeMemory(b.dialogueMemories(),0,'forget'),'ok');
  assert.deepEqual(JSON.parse(data.get(memoryKey)),[null,{id:'b',summary:'合成文字',deviceOnly:true}]);
  assert.equal(data.get('hugpet.reflection.memory.v1'),'untouched');
});

test('a stale view, failed write or unexpected action cannot erase a memory',()=>{
  const data=new Map([[memoryKey,JSON.stringify([{id:'a',summary:'之前'}])]]);
  const b=book(data);
  const stale=b.dialogueMemories();
  data.set(memoryKey,JSON.stringify([{id:'a',summary:'刚修改'}]));
  assert.equal(b.changeMemory(stale,0,'forget'),'changed');
  assert.equal(b.changeMemory(b.dialogueMemories(),0,'upload'),'invalid');
  data.set=()=>{throw Error('full')};
  assert.equal(b.changeMemory(b.dialogueMemories(),0,'forget'),'failed');
  assert.equal(b.dialogueMemories()[0].summary,'刚修改');
});
const touch = {time:t, kind:'heart', zone:'桃色绒球', duration:65, action:'轻碰', reaction:'睁眼，眼内浮现爱心', path:[{x:0.2,y:0.1}], trace:[0.25]};
test('all replays include archived favorites once, latest first, and intersect both filters', () => {
  const b=book();
  const hug={...touch,time:t+1,zone:'胸腹',action:'双手拥抱'};
  const tap={...touch,time:t+2,zone:'胸腹'};
  const recent=[hug,tap], pinned=[{...tap},touch];
  const filter=(a,z)=>b.replayList(recent,pinned,a,z);
  assert.deepEqual(Array.from(filter(),x=>x.time),[t+2,t+1,t]);
  assert.equal(filter('轻碰').length,2);
  assert.equal(filter('','胸腹').length,2);
  assert.equal(filter('轻碰','胸腹')[0],tap);
  assert.equal(filter('双手拥抱','桃色绒球').length,0);
  assert.equal(recent[0],hug);
});
test('undated older touches stay available after dated ones without inventing a timestamp',()=>{
  const b=book();
  const old={...touch,time:undefined};
  const list=b.replayList([old,touch],[old]);
  assert.equal(list.length,2);
  assert.equal(list[1],old);
});
test('replays recover old normalized paths and keep timed canvas paths through favorites',()=>{
  const b=book();
  const front=b.replayData({...touch,path:[{x:.5,y:.2,t:26}]},400,500);
  assert.equal(front.angle,0);
  assert.equal(front.x,200);
  assert.equal(front.path[0].y,100);
  assert.equal(front.path[0].time,26);
  const side={...touch,angle:149,x:120,y:35,path:[{x:100,y:42,time:15}]};
  b.toggle(side);
  const result=b.replayData(b.stars()[0],400,500);
  assert.equal(result.angle,149);
  assert.equal(result.x,120);
  assert.equal(result.path[0].x,100);
  assert.equal(result.path[0].time,15);
  assert.equal(b.replayData({...touch,angle:-116},400,500).angle,244);
});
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
