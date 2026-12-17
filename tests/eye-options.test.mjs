import assert from 'node:assert/strict';
import fs from 'node:fs';
import { runInNewContext } from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

assert.match(html, /age=\(e-Number\(trial\[1\]\)\)%1800/, 'eye-option previews repeat while the tray stays open');
assert.match(html, /w\*\.062\*phase\*sideScale/, 'side gaze is visible without leaving the original iris');
assert.match(html, /dy=-h\*\.058\*phase/, 'the upward gaze is visibly distinct');
assert.match(html, /r=i%2\?4\.5:12/, 'the star signal is slightly larger');
assert.match(html, /if\(kind==='heart'\)\{/, 'the accepted heart rendering is unchanged');

const tray = html.split("className:'studio-looks'},")[1].split('.map(')[0];
assert.deepEqual(JSON.parse(JSON.stringify(runInNewContext(tray))).map(row=>row[0]),
  ['head','heart','star','follow','relax','search']);
assert.ok(!html.includes('停手回望'));
assert.ok(html.includes('style="return";age=e-releaseAt'), 'stopping a stroke still triggers the natural glance');
const curve = runInNewContext('(' + html.slice(html.indexOf('function studioExpression('),
  html.indexOf('window.hugpetStudioEyes=')) + ')');
for (let t=0;t<=1800;t+=10) {
  const follow=curve('follow',t), relax=curve('relax',t);
  assert.ok(Math.abs(follow.x)<=1 && follow.lid===0);
  assert.ok(relax.lid>=0 && relax.lid<=1 && relax.x===0);
}
assert.equal(curve('follow',400).x,-1);
assert.ok(curve('follow',1100).x>0);
assert.equal(curve('relax',600).lid,1);
assert.equal(curve('relax',1700).lid,0);
assert.equal(curve('follow',1700).x,0);
assert.match(html,/Ny\(smoothFrames\[11\]\)/);
assert.match(html,/width:468,height:248,ref/);
