import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const start = html.indexOf('    async function requestTranscription(');
const end = html.indexOf('    async function startCloudRecording(', start);
assert.ok(start >= 0 && end > start);
const source = html.slice(start, end);
async function scenario(cancelDuringRetry) {
  let requests = 0;
  const context = vm.createContext({
    AbortController, FormData, Blob, Error,
    flow: { isConnected: true }, document: { hidden: false },
    voiceRequestToken: 1, voiceTranscriptionController: null,
    transcriptionEndpoint: () => 'https://example.invalid/transcribe',
    setTimeout: (callback, delay) => {
      if (delay === 450) {
        if (cancelDuringRetry) context.voiceRequestToken++;
        callback();
      }
      return 1;
    }, clearTimeout() {},
    fetch: async () => {
      requests++;
      if (requests === 1) throw new Error('network');
      return { ok: true, json: async () => ({ text: '今天很开心' }) };
    }
  });
  vm.runInContext(source, context);
  const task = context.requestTranscription(new Blob(['test'], { type: 'audio/mp4' }), {}, 1);
  if (cancelDuringRetry) await assert.rejects(task, /transcription_cancelled/);
  else assert.equal(await task, '今天很开心');
  return requests;
}
assert.equal(await scenario(true), 1, 'cancelled flow must not upload again');
assert.equal(await scenario(false), 2, 'active flow can retry once');
console.log('voice cancellation behavior: 2 passed');
