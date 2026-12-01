import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
for (const marker of ['navigator.mediaDevices?.getUserMedia','window.MediaRecorder','/api/hugpet-transcribe',"'audio/mp4'",'12_000','prefersStableRecording()','hugpet.speech.network-unavailable','listening-replay','不会保存原始录音']) {
  assert.ok(html.includes(marker), `missing mobile voice marker: ${marker}`);
}
assert.match(html, /appleMobile \|\| safari \|\| browserSpeechFailed/);
assert.match(html, /form\.append\('audio', blob/);
assert.match(html, /speechSynthesis\.resume/);
console.log('mobile voice frontend markers: ok');
