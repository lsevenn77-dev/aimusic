import {VocalProcessor} from './vocal-effects.js';
class AifectVocal extends AudioWorkletProcessor {
 constructor(options){
  super();
  const {mix,recording}=options.processorOptions||{};
  this.fx=new VocalProcessor(sampleRate,recording?mix:{...mix,roomModel:'classic'});
  this.bypass=recording&&mix?.preset==='original';
  this.port.onmessage=({data})=>{
   this.bypass=recording&&data.preset==='original';
   this.fx.update(recording?data:{...data,roomModel:'classic'});
  };
 }
 process(inputs,outputs){
  const input=inputs[0]?.[0],out=outputs[0]?.[0];
  if(!out)return true;
  const right=outputs[0][1];
  if(this.bypass){
   if(input)out.set(input);else out.fill(0);
   if(right)right.set(out);
  }else for(let i=0;i<out.length;i++){
   const mid=this.fx.process(input?.[i]||0);
   out[i]=right?mid+this.fx.side:mid;
   if(right)right[i]=mid-this.fx.side;
  }
  return true;
 }
}
registerProcessor('aifect-vocal',AifectVocal);
