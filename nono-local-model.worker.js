import { pipeline } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';
import { buildMessages, cleanReply } from './nono-brain.mjs?v=6';

const MODELS = {
  lite: 'onnx-community/Qwen2.5-0.5B-Instruct',
  enhanced: 'onnx-community/Qwen2.5-1.5B-Instruct'
};
let generatorPromise;
let activeModel = MODELS.lite;

function reportProgress(progress) {
  const value = Number(progress?.progress);
  self.postMessage({
    type: 'progress',
    file: String(progress?.file || ''),
    percent: Number.isFinite(value) ? Math.round(value) : null,
    status: String(progress?.status || 'loading')
  });
}

async function ensureGenerator(profile = 'lite') {
  if (!generatorPromise) {
    activeModel = MODELS[profile] || MODELS.lite;
    generatorPromise = pipeline('text-generation', activeModel, {
      dtype: 'q4',
      device: 'webgpu',
      progress_callback: reportProgress
    }).catch(error => { generatorPromise = null; throw error; });
  }
  return generatorPromise;
}

self.onmessage = async event => {
  const data = event.data || {};
  try {
    if (data.type === 'init') {
      await ensureGenerator(data.profile);
      self.postMessage({ type: 'ready', model: activeModel, profile: data.profile === 'enhanced' ? 'enhanced' : 'lite' });
      return;
    }
    if (data.type !== 'chat') return;
    const generator = await ensureGenerator(data.profile);
    const messages = buildMessages(data);
    const result = await generator(messages, {
      max_new_tokens: data.profile === 'enhanced' ? 120 : 96,
      temperature: 0.52,
      top_p: 0.85,
      repetition_penalty: 1.08,
      do_sample: true
    });
    self.postMessage({ type: 'reply', id: data.id, reply: cleanReply(result) });
  } catch (error) {
    self.postMessage({ type: 'error', id: data.id || null, message: String(error?.message || error || 'local_model_error') });
  }
};
