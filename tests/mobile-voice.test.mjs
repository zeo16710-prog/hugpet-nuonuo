import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
for (const marker of ['navigator.mediaDevices?.getUserMedia','window.MediaRecorder','/api/hugpet-transcribe',"'audio/mp4'",'12_000','prefersStableRecording()','hugpet.speech.network-unavailable','listening-replay','不会保存原始录音','voicePermissionPending','voiceRequestToken','voiceTranscriptionController','handleVoicePageHide','handleVoiceVisibility','requestTranscription','网络刚刚抖了一下，诺诺再听一次']) {
  assert.ok(html.includes(marker), `missing mobile voice marker: ${marker}`);
}
assert.match(html, /appleMobile \|\| safari \|\| browserSpeechFailed/);
assert.match(html, /form\.append\('audio', blob/);
const responses = html.slice(html.indexOf('function speakListeningLine('),html.indexOf('function collectSpokenWords('));
assert.match(responses, /hugpetReplies\.play/);
assert.doesNotMatch(responses, /SpeechSynthesisUtterance|speechSynthesis\.speak/);
assert.match(html, /makeNonoReplies\(window\.nonoCalls,nonoProfiles,\(\)=>window\.hugpetPreferredVoice\)/);
assert.match(html, /response\.status === 408 \|\| response\.status === 429 \|\| response\.status >= 500/);
assert.match(html, /window\.addEventListener\('pagehide', handleVoicePageHide\)/);
assert.match(html, /document\.addEventListener\('visibilitychange', handleVoiceVisibility\)/);
assert.match(html, /voiceTranscriptionController\?\.abort\(\)/);
assert.match(html, /requestToken !== voiceRequestToken \|\| !flow\.isConnected/);
console.log('mobile voice frontend markers: ok');
