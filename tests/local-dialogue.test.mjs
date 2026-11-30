import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const start = html.indexOf('function localCompanionReply(message)');
assert.notEqual(start, -1, 'local dialogue function is present');
const brace = html.indexOf('{', start);
let depth = 0;
let end = -1;
for (let index = brace; index < html.length; index += 1) {
  if (html[index] === '{') depth += 1;
  if (html[index] === '}') depth -= 1;
  if (depth === 0) { end = index + 1; break; }
}
assert.notEqual(end, -1, 'local dialogue function is complete');

const source = html.slice(start, end);
const state = { cloudHistory: [] };
const reply = new Function('state', `${source}; return localCompanionReply;`)(state);

const sad = reply('我今天有点难过，也觉得很委屈');
const angry = reply('同学拿了我的东西，我很生气');
const happy = reply('老师今天表扬了我的画，我很开心');
const friend = reply('我和朋友吵架了，后来又和好了');
const safety = reply('有人打我还威胁我不要告诉别人');

for (const value of [sad, angry, happy, friend, safety]) {
  assert.ok(value.length >= 8 && value.length <= 120, `reply length is suitable: ${value}`);
}
assert.equal(new Set([sad, angry, happy, friend]).size, 4, 'different topics receive different replies');
assert.match(safety, /可信任的大人|紧急服务/, 'unsafe content points to trusted adults');

state.cloudHistory.push({ role: 'user', content: '第一句' }, { role: 'assistant', content: '回应' });
const followUp = reply('还有一点事情');
assert.match(followUp, /还在听|记得你刚才说的/, 'later turns acknowledge the conversation');

assert.match(html, /window\.hugpetHeadEye=id;previewEye\(id\)/, 'eye preview changes the live behavior');
assert.match(html, /localStorage\.getItem\('hugpet\.head\.eye'\)\|\|'head'/, 'closing preview restores the saved behavior');
assert.match(html, /controller\.abort\(\), 8500/, 'cloud timeout activates local fallback promptly');
assert.match(html, /诺诺已在本机回应你/, 'the UI reports local fallback truthfully');
assert.match(html, /网页语音服务连不上，已打开键盘/, 'speech network failures open the keyboard fallback');
assert.match(html, /if \(field\) field\.hidden = false;/, 'the keyboard field is made visible');
assert.match(html, /hugpet\.speech\.network-unavailable/, 'repeated broken speech attempts are avoided');
assert.match(html, /可点麦克风听写/, 'the iPhone dictation path is visible');

console.log('LOCAL_DIALOGUE_TESTS_OK=14');
