import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
const source=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const route=runInNewContext('('+source.slice(source.indexOf('function replayRoute('),source.indexOf('function replayMarker('))+')');
test('a tap uses its position and missing touch data does not invent a stroke',()=>{
  assert.equal(route({path:[]},400,500).length,0);
  const tap=route({x:.6,y:.8,path:[]},400,500);
  assert.equal(tap.length,1);
  assert.equal(tap[0].x,240);
  assert.equal(tap[0].y,400);
  assert.equal(route({path:[{x:20,y:60},{x:22,y:62}]},400,500).length,1);
});
test('a stroke preserves order, relative pauses and both endpoints',()=>{
  const path=[{x:60,y:80,time:140},{x:70,y:120,time:340},{x:45,y:190,time:1140}];
  const out=route({path},400,500);
  assert.equal(out[0].at,0);
  assert.equal(out[1].at,200);
  assert.equal(out[2].at,1000);
  assert.equal(out[2].x,45);
  assert.equal(path[0].time,140);
  const old=route({path:path.map(({x,y})=>({x,y}))},400,500);
  assert.ok(old[1].at>0&&old[1].at<old[2].at);
});
