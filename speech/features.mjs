// 16 kHz Kaldi-compatible log mel features, 25 ms windows every 10 ms.
const windowFn = Float32Array.from({length:400}, (_,i) => (.5-.5*Math.cos(2*Math.PI*i/399))**.85);
const reverse = Uint16Array.from({length:512}, (_,i) => parseInt(i.toString(2).padStart(9,'0').split('').reverse().join(''),2));
const cos = Float64Array.from({length:256},(_,i)=>Math.cos(Math.PI*i/256));
const sin = Float64Array.from({length:256},(_,i)=>-Math.sin(Math.PI*i/256));
const mel = hz => Math.log1p(hz/700);
const spacing = (mel(7600)-mel(20))/81;
const filters = Array.from({length:80},(_,b)=>{
  const taps = [];
  for(let k=1;k<256;k++){
    const weight=1-Math.abs((mel(k*16000/512)-mel(20))/spacing-b-1);
    if(weight>0) taps.push([k,weight]);
  }
  return taps;
});
export function features(samples) {
  const frames = Math.floor((samples.length+80)/160);
  const out = new Float32Array(frames*80);
  const re = new Float64Array(512), im = new Float64Array(512);
  const frame = new Float32Array(400);
  for(let t=0;t<frames;t++){
    let mean=0;
    for(let j=0;j<400;j++){
      const i=t*160-120+j;
      mean+=frame[j]=samples[i<0 ? -i-1 : i>=samples.length ? 2*samples.length-i-1 : i] || 0;
    }
    mean/=400;
    re.fill(0); im.fill(0);
    for(let j=0;j<400;j++) re[reverse[j]]=(frame[j]-mean-.97*(frame[j?j-1:0]-mean))*windowFn[j];
    for(let size=2;size<=512;size*=2){
      for(let base=0;base<512;base+=size){
        for(let j=0;j<size/2;j++){
          const a=base+j,b=a+size/2,k=j*512/size;
          const r=re[b]*cos[k]-im[b]*sin[k], v=re[b]*sin[k]+im[b]*cos[k];
          re[b]=re[a]-r; im[b]=im[a]-v; re[a]+=r; im[a]+=v;
        }
      }
    }
    for(let k=0;k<256;k++) re[k]=re[k]**2+im[k]**2;
    for(let b=0;b<80;b++){
      let power=0;
      for(const [k,w] of filters[b]) power+=re[k]*w;
      out[80*t+b]=Math.log(Math.max(1.1920929e-7,power));
    }
  }
  return out;
}

// Box-filter downsampling for microphone streams at device sample rate.
export function downsample(samples, rate) {
  const step=rate/16000;
  if(step===1) return samples;
  const output=new Float32Array(Math.floor(samples.length/step));
  for(let i=0;i<output.length;i++){
    const lo=i*step,hi=(i+1)*step;
    let value=0;
    for(let j=Math.floor(lo);j<hi;j++) value+=samples[j]*(Math.min(hi,j+1)-Math.max(lo,j));
    output[i]=value/step;
  }
  return output;
}
