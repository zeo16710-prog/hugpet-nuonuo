import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const html = await readFile(new URL('../index.html',import.meta.url),'utf8');
function source(from, to) {
  const start=html.indexOf(from),end=html.indexOf(to,start);
  assert.ok(start>=0 && end>start);
  return html.slice(start,end);
}

test('rounds include repeated touches, split at 90 seconds, restart at midnight and clear without resetting days',()=>{
  let now = new Date(2026,11,14,23,58,0).getTime();
  class Clock extends Date {
    constructor(...args){ super(...(args.length ? args : [now])); }
    static now(){ return now; }
  }
  const events={}, ctx={
    Date:Clock, window:{addEventListener:(k,f)=>{events[k]=f}},
    localStorage:{getItem:()=>null,setItem(){}}, document:{querySelector:()=>null}
  };
  runInNewContext(source("const storageKey = 'hugpet.overview.v4'","function openToday()")+'window.stats=stats;',ctx);
  const sample=()=>events['hugpet-sample']({detail:{kind:'heart'}});
  const stats=ctx.window.stats;
  sample();
  now+=1000; sample();
  assert.equal(stats.count,1);
  now+=90000; sample();
  assert.equal(stats.count,2);
  const first=stats.first;
  now+=30000; sample();
  assert.equal(stats.count,1);
  events['hugpet-overview-clear']();
  assert.equal(stats.count,0);
  assert.equal(stats.first,first);
});

test('quiet call still cues the gaze but does not play a voice',()=>{
  const code=source('function setCompanionMessage(', 'function mountMemoryPaths()');
  const sound={dataset:{night:'false'},on:false,getAttribute(){return String(this.on)},addEventListener(){},click(){this.on=!this.on;sync()}};
  const quiet={setAttribute(k,v){this[k]=v}},call={setAttribute(){},removeAttribute(){}};
  const canvas={dataset:{angle:'0'}},session={dataset:{},classList:{contains:()=>false}};
  const stub={textContent:'',insertBefore(){}};
  let sync,voice=0,gaze=0;
  const ctx={
    q:selector=>({
      '.touch-screen.model-session':session, '.mode-header .icon-button:last-child':sound,
      '[data-action="quiet"]':quiet,'[data-action="call"]':call,'.fur-portrait':canvas
    }[selector] || stub),
    window:{nonoGaze(){gaze++},nonoSpeak(){voice++},dispatchEvent(){}},
    MutationObserver:class {constructor(cb){sync=cb} observe(){}},
    document:{createElement:()=>({setAttribute(){}})},CustomEvent:class {},setTimeout(){},clearTimeout(){}
  };
  runInNewContext(code+'mountCompanionActions()',ctx);
  const invoke=()=>call.onclick({currentTarget:call});
  invoke();
  assert.equal(quiet['aria-pressed'],'true');
  assert.equal(voice,0);
  quiet.onclick();
  invoke();
  assert.equal(voice,1);
  sound.click();
  invoke();
  assert.equal(voice,1);
  assert.equal(gaze,3);
});

test('ordinary chat has no saved label or summary link',()=>{
  const recent = runInNewContext(source('const lastCopy = detail', 'function updateHomeRecent(')+'lastCopy',{});
  assert.equal(recent({kind:'chat'})[2],undefined);
  assert.equal(recent({kind:'reflection'})[2],'talk');
  assert.equal(recent({kind:'hug'})[2],'touch');
  assert.equal(recent({kind:'call'})[2],undefined);
});
