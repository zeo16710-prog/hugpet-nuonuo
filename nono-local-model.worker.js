import { pipeline } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';

const MODELS = {
  lite: 'onnx-community/Qwen2.5-0.5B-Instruct',
  enhanced: 'onnx-community/Qwen2.5-1.5B-Instruct'
};
const SYSTEM_PROMPT = `你是儿童陪伴玩偶“诺诺”。用户是6到9岁的孩子。
请用自然、温柔、具体的简体中文回应，每次1到3句、最多90个汉字。
先复述孩子最重要的一点，再问一个容易回答的小问题；不要连续追问。
不要诊断、说教、要求孩子保密、索要姓名学校住址电话，也不要让孩子只依赖你。
遇到受伤、自伤、虐待、性侵、威胁或现实危险时，明确请孩子立刻找身边可信任的大人陪同。`;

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
    });
  }
  return generatorPromise;
}

function extractReply(result) {
  const generated = result?.[0]?.generated_text;
  if (Array.isArray(generated)) {
    const assistant = [...generated].reverse().find(item => item?.role === 'assistant');
    return String(assistant?.content || '').trim();
  }
  return String(generated || '').trim();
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
    const history = Array.isArray(data.history) ? data.history.slice(data.profile === 'enhanced' ? -8 : -6) : [];
    const memories = Array.isArray(data.memory) ? data.memory.slice(-4) : [];
    const messages = [
      { role: 'system', content: SYSTEM_PROMPT },
      ...(memories.length ? [{ role: 'user', content: `下面是孩子以前主动确认留在本机的记录。只有与现在的话题有关时才自然接续，不要逐条复述：\n${memories.map(item => `- ${String(item.summary || '').slice(0, 120)}`).join('\n')}` }] : []),
      ...history.map(item => ({ role: item.role === 'assistant' ? 'assistant' : 'user', content: String(item.content || '').slice(0, 180) })),
      { role: 'user', content: String(data.message || '').slice(0, 180) }
    ];
    const result = await generator(messages, {
      max_new_tokens: data.profile === 'enhanced' ? 120 : 96,
      temperature: 0.52,
      top_p: 0.85,
      repetition_penalty: 1.08,
      do_sample: true
    });
    self.postMessage({ type: 'reply', id: data.id, reply: extractReply(result) });
  } catch (error) {
    self.postMessage({ type: 'error', id: data.id || null, message: String(error?.message || error || 'local_model_error') });
  }
};
