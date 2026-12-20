import {renderVocalChannels,VocalProcessor} from './vocal-effects.js';
let dubbing;
self.onmessage=({data})=>{
 try{
  if(!(data.samples instanceof Float32Array)||!Number.isFinite(data.sampleRate)||data.sampleRate<8000||data.sampleRate>96000||data.samples.length>data.sampleRate*600)throw new Error('녹음 데이터를 확인하지 못했습니다.');
  // A dubbing worker is scoped to one preview/save. Use the centre signal
  // (the stereo mix folded to mono), retaining state between joined cues.
  if(data.dubbing){
   const {samples,sampleRate,mix}=data;
   if(!data.join||!dubbing)dubbing=new VocalProcessor(sampleRate,mix);
   for(let i=0;i<samples.length;i++)samples[i]=dubbing.process(samples[i]);
   self.postMessage({dubbing:true,samples},[samples.buffer]);
   return;
  }
  const [samples,right]=renderVocalChannels(data.samples,data.sampleRate,data.mix);
  self.postMessage({samples,right},right?[samples.buffer,right.buffer]:[samples.buffer]);
 }catch(error){self.postMessage({error:error.message||'효과를 준비하지 못했습니다.'});}
};
