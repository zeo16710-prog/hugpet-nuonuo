export { drawingTurn } from '../nono-brain.mjs?v=8';
export { sharingTurn } from './sharing.mjs?v=4';
// A turn is bounded even when continuous background noise keeps the gate open.
export function segmenter(rate, probe) {
  const blocks = [];
  let length=0, voiced=0, quiet=0, started=false, noise=.002;
  let candidate;
  function snapshot(pad=0) {
    const samples=new Float32Array(length+pad);
    let at=0;
    for (const data of blocks) { samples.set(data,at); at+=data.length; }
    return samples;
  }
  return block => {
    let energy=0;
    for (const x of block) energy+=x*x;
    const level=Math.sqrt(energy/block.length);
    const active=level>Math.max(.006, noise*3.5);
    if (!started && !active) noise=noise*.88+level*.12;
    if (active) {
      candidate=undefined;
      voiced+=block.length;
      quiet=0;
      if (voiced>=rate*.085) started=true;
    } else {
      quiet+=block.length;
      if (!started && quiet>rate*.13) voiced=0;
    }
    blocks.push(block);
    length+=block.length;
    if (!started && length>rate*.5) length-=blocks.shift().length;
    if (length>rate*18) return { error:'这一句有点长，先停一下。可以分两句再说。' };
    // Decode during the pause. A resumed syllable drops the tentative
    // transcript, while all the audio stays available for the longer turn.
    if(started && probe && quiet>=rate*.30 && !candidate) {
      const pending={};
      if(probe(()=>snapshot(Math.max(0,Math.ceil(rate*1.28)-quiet)),pending))candidate=pending;
    }
    if (started && candidate?.text) {
      const text=candidate.text;
      const unfinished=/(?:因为|然后|就是|但是|我想|所以|可是|还有|那个|如果|我觉得|我跟|还有一个|他说|她说|我说|我今天|我有点|我想说|比如说|其实|想跟你说|和|把|在|跟|的|了以后|想要)$/.test(text);
      const quick=/^(?:你好呀?|诺诺|在吗|我跟你说呀?|谢谢你?|再见|不聊了|再说一遍|然后呢|好呀|晚安)$|[吗呢吧呀]$/.test(text);
      const wait=unfinished||text.length===1 ? 1.28 : quick ? .52 : .74;
      if(quiet>=rate*wait)return {text};
    }
    if (started && quiet>rate*1.28) return candidate ? {pending:candidate} : {samples:snapshot()};
    return null;
  };
}

// The recognizer stays warm between turns. No microphone samples leave this device.
export function startCall({onStatus, onWords, onStop, onMiss, onReady}) {
  const Audio=window.AudioContext || window.webkitAudioContext;
  let stream,context,processor,worker,source,collect,deadline,pause,closed=false;
  let retrying=false,notice,received=false,heard=false;
  let decoding, submitted;
  function probe(snapshot,pending) {
    if(decoding)return false;
    decoding=pending;
    const samples=snapshot();
    worker.postMessage({samples,rate:context.sampleRate},[samples.buffer]);
    return true;
  }
  const wechat=/MicroMessenger/i.test(navigator.userAgent||'');
  const help=wechat?'请点微信右上角「…」，用 Safari 打开并允许麦克风。':'请在浏览器的网站设置中允许麦克风，再点开麦。';
  function stop(reason='连续对话已停止。') {
    if (closed) return;
    closed=true;
    clearTimeout(deadline);
    clearTimeout(pause);
    clearTimeout(notice);
    collect=null;
    if (processor) processor.onaudioprocess=null;
    stream?.getTracks().forEach(t=>t.stop());
    source?.disconnect();
    processor?.disconnect();
    context?.close().catch(()=>{});
    worker?.terminate();
    onStop(reason);
  }
  function limit(ms,reason) {
    clearTimeout(deadline);
    deadline=setTimeout(()=>stop(reason),ms);
  }
  function listen() {
    if (closed) return;
    if (document.hidden || context.state!=='running' || !stream.active) return stop('麦克风已暂停，请重新开始。');
    stream.getAudioTracks().forEach(t=>t.enabled=true);
    submitted=undefined;
    collect=segmenter(context.sampleRate,probe);
    received=heard=false;
    onStatus('我在听，说完停一下就好。');
    notice=setTimeout(()=>{
      if(!closed&&collect&&!heard)onStatus(received?'麦克风已打开，声音太小，请靠近一点说。':'还没收到麦克风的声音。'+help);
    },5500);
    limit(22000,'先休息一下吧，想聊时再点连续对话。');
  }
  function process(event) {
    if (!collect || closed) return;
    const samples=event.inputBuffer.getChannelData(0).slice();
    if(!heard){
      let power=0;
      for(const v of samples)power+=v*v;
      if(power>0)received=true;
      if(power>samples.length*.000036){heard=true;onStatus('听到声音了，说完停一下。')}
    }
    const result=collect(samples);
    if (!result) return;
    if (result.error) return stop(result.error);
    collect=null;
    clearTimeout(notice);
    stream.getAudioTracks().forEach(t=>t.enabled=false);
    onStatus('正在听刚才那句话…');
    limit(20000,'这次没能听清，点连续对话再试。');
    if(result.text)void respond(result);
    else if(result.pending){
      submitted=result.pending;
      if('text' in submitted)void respond(submitted);
    }else{
      submitted={};
      // Slow speculative decode still in flight: serialize access to the
      // same WASM runtime, retaining the most recent complete utterance.
      if(decoding)submitted.samples=result.samples;
      else probe(()=>result.samples,submitted);
    }
  }
  async function open() {
    try {
      if (!Audio || !navigator.mediaDevices?.getUserMedia) return stop('这里无法开麦，请用 Safari 打开。');
      context=new Audio();
      const resumed=context.resume();
      resumed.catch(()=>{});
      // Ask during the initiating tap. Keep the track disabled until the decoder is ready.
      onStatus('请允许麦克风，准备好再说。');
      const permitted=navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false}).then(media=>{
        if(closed){media.getTracks().forEach(t=>t.stop());return false}
        stream=media;
        stream.getAudioTracks().forEach(t=>t.enabled=false);
        stream.getAudioTracks()[0].onended=()=>stop('麦克风已断开。'+help);
        onStatus('正在准备本机听写，首次约 38 MB…');
        return true;
      }).catch(err=>{stop(err.name==='NotAllowedError'?'没有麦克风权限。'+help:'麦克风无法使用。'+help);return false});
      limit(180000,'听写模型还没准备好，请检查网络后重试。');
      worker=new Worker(new URL('./recognizer.mjs?v=5',import.meta.url),{type:'module'});
      worker.onerror=()=>stop('本机听写暂时不可用，可以用单句语音。');
      worker.onmessage=async ({data})=>{
        if (closed) return;
        if (data.progress) {
          onStatus('本机听写准备中，已收到 '+data.progress+' MB / 约 38 MB');
          return;
        }
        if (data.error) return stop('本机听写暂时不可用，可以用单句语音。');
        if (data.ready) {
          try {
            limit(30000,'没有开启麦克风。');
            if(!await permitted||closed)return;
            await resumed;
            if (closed) return;
            // Use the audio session opened by the tap. Keep capture disabled
            // through the greeting so the toy cannot answer its own sound.
            if (onReady && !await onReady(context)) return stop('诺诺的声音没能播放，请重新开麦。');
            if (closed) return;
            source=context.createMediaStreamSource(stream);
            processor=context.createScriptProcessor(2048,1,1);
            processor.onaudioprocess=process;
            source.connect(processor);
            processor.connect(context.destination);
            listen();
          } catch { stop('没能开启麦克风，请检查浏览器权限。'); }
          return;
        }
        const job=decoding;
        decoding=undefined;
        if(!job)return;
        job.text=data.text||'';
        if(job===submitted)await respond(job);
        else if(submitted?.samples)probe(()=>submitted.samples,submitted);
      };
    } catch { stop('这里暂时无法连续对话，可以用单句语音。'); }
  }
  async function respond(data){
    submitted=undefined;
    limit(120000,'对话已暂停，可以重听刚才的回应。');
    try {
      if (!data.text && (retrying || !onMiss)) return stop('这次没听清，点连续对话再试。');
      retrying=!data.text;
      const next=retrying ? await onMiss() : await onWords(data.text);
      if (closed) return;
      if (!next) return stop('');
      // Let the speaker tail die out before opening the input again.
      pause=setTimeout(listen,195);
    } catch { stop('回应声没有播完，点「再听一遍」试试。'); }
  }
  open();
  return stop;
}
