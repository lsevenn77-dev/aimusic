// HTMLVideoElement.currentTime is the single media clock. Only decoded buffers
// are scheduled. The capture graph has no connection from any playback node.
// Measure only the microphone samples that will actually be kept. A single
// scale for the take preserves dynamics through gaps and subtitle boundaries.
function videoVoiceLevel(parts,rate,sensitivity=1){
 const frame=Math.round(rate*.02),levels=[];
 let peak=0;
 for(const pcm of parts){
  for(let i=0;i<pcm.length;i+=frame){
   const end=Math.min(pcm.length,i+frame),n=end-i;
   let energy=0,sum=0;
   for(let j=i;j<end;j++){
    const s=pcm[j];
    peak=Math.max(peak,Math.abs(s));sum+=s;energy+=s*s;
   }
   // Ignore DC, near-silence and incomplete frames when measuring speech.
   const rms=Math.sqrt(Math.max(0,energy/n-(sum/n)**2));
   if(n>=frame/2&&rms>=.003)levels.push(rms);
  }
 }
 // Avoid raising room tone or an isolated microphone click. Leave headroom
 // for sample-rate conversion, including when the input was manually boosted.
 const limit=peak>0 ? .89/peak : 1;
 if(levels.length<3)return {gain:Math.min(1,limit),weak:true};
 levels.sort((a,b)=>a-b);
 const speech=levels[Math.floor(levels.length*.8)];
 // Follow the manual control as well: measuring after the gain node with
 // a fixed target would otherwise undo a user's sensitivity adjustment.
 const gain=Math.min(limit,8,Math.max(1,.12*sensitivity/speech));
 return {gain,weak:speech*gain<.03};
}
class VideoDubClock {
 constructor(video,tick=()=>{}){
  this.video=video;this.tick=tick;this.layers=[];this.voices=[];this.aborter=new AbortController();
  const on=(el,k,f)=>el.addEventListener(k,f,{signal:this.aborter.signal});
  for(const k of ['waiting','seeking','pause','ended'])on(video,k,()=>{
   this.silence();
   // During a stalled download discard microphone frames until the film
   // advances again. A seek, interruption or user pause still cancels.
   if(k==='waiting'&&this.capture?.started&&this.until&&!video.paused&&!video.seeking){
    this.capture.stalled=true;return;
   }
   if(this.capture?.started&&!this.ending&&k!=='ended'&&video.currentTime*1000<this.until-45)this.interrupt?.();
  });
  for(const k of ['playing','ratechange','seeked'])on(video,k,()=>{if(!video.paused&&!video.seeking)this.align();});
  const away=()=>{
   if(document.hidden||document.documentElement.hasAttribute('data-aifect-room-inactive')||document.documentElement.hasAttribute('data-aifect-call-active')){
    video.pause();this.interrupt?.();
   }
  };
  on(document,'visibilitychange',away);on(window,'aifect:room-visibility',away);on(window,'aifect:native-call',away);
  on(video,'play',()=>{void this.ctx?.resume();});
  const frame=()=>{
   if(this.closed)return;
   const time=video.currentTime*1000;
   if(this.anchor&&!video.paused&&!video.seeking&&video.readyState>=3){
    const delta=(this.ctx.currentTime-this.anchor.wall)*video.playbackRate-(time-this.anchor.time)/1000;
    if(Math.abs(delta)>.085)this.align();
   }
   this.tick(time);
   if(this.until&&(time>=this.until-8||video.ended)){
    const fn=this.onDone;this.until=0;this.ending=true;video.pause();this.ending=false;fn?.();
   }
   this.frame=requestAnimationFrame(frame);
  };frame();
 }
 context(){
  if(!this.ctx){const C=window.AudioContext||window.webkitAudioContext;this.ctx=new C({latencyHint:'interactive'});}
  return this.ctx;
 }
 unlock(){const c=this.context();return c.state==='running'?Promise.resolve():c.resume();}
 async decode(url){
  const r=await fetch(url,{signal:this.aborter.signal,cache:'no-store'});
  if(!r.ok)throw Error('음성 파일을 이용할 수 없습니다.');
  return this.context().decodeAudioData(await r.arrayBuffer());
 }
 silence(){
  this.anchor=null;for(const {src,gain} of this.voices){src.stop();src.disconnect();gain.disconnect();}this.voices=[];
 }
 align(){
  this.silence();
  const v=this.video,ctx=this.ctx;
  if(!ctx||v.paused||v.seeking||this.closed)return;
  const t=v.currentTime,rate=v.playbackRate,wall=ctx.currentTime;
  this.anchor={wall,time:t*1000};
  if(this.capture?.stalled&&v.readyState>=3){
   this.capture.shift=wall-t-this.capture.zero;
   this.capture.resumeAt=wall;
   this.capture.stalled=false;
  }
  if(this.capture&&!this.capture.started){
   const cap=this.capture;
   cap.started=true;cap.zero=wall-t;
   if(cap.prior){
    for(const chunk of cap.prior)cap.chunks.push({t:chunk.t+cap.zero,d:chunk.d});
    cap.prior=null;
   }
  }
  for(const layer of this.layers){
   const start=(layer.start+(layer.offset||0))/1000,elapsed=t-start;
   if(!layer.buffer||elapsed>=layer.buffer.duration)continue;
   const src=ctx.createBufferSource(),gain=ctx.createGain();
   src.buffer=layer.buffer;src.playbackRate.value=rate;gain.gain.value=layer.volume??1;
   src.connect(gain).connect(ctx.destination);
   src.start(wall+Math.max(0,-elapsed)/rate,Math.max(0,elapsed));
   this.voices.push({src,gain,layer});
  }
 }
 volume(layer,value){
  layer.volume=value;for(const v of this.voices)if(v.layer===layer)v.gain.gain.setTargetAtTime(value,this.ctx.currentTime,.015);
 }
 async play(from,end,layers,speed,done){
  const v=this.video;
  await this.unlock();
  if(this.closed)return;
  this.silence();this.layers=layers;this.until=end;this.onDone=done;
  v.playbackRate=speed;
  if(Math.abs(v.currentTime-from/1000)>.001){
   v.currentTime=from/1000;
   if(v.seeking)await new Promise((ok,bad)=>{
    const timer=setTimeout(()=>bad(Error('영상 위치를 이동할 수 없습니다.')),8000);
    v.addEventListener('seeked',()=>{clearTimeout(timer);ok();},{once:true});
   });
  }
  if(!this.closed){await v.play();this.align();}
 }
 async arm(check,settings={}){
  const ready=this.unlock();check?.prepare();
  if(!navigator.mediaDevices?.getUserMedia)throw Error('보안 연결에서 마이크를 허용해 주세요.');
  const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:settings.noise!==false,autoGainControl:false,...(settings.device?{deviceId:{exact:settings.device}}:{})}});
  try{
   await ready;const ctx=this.ctx;
   if(!this.loaded){await ctx.audioWorklet.addModule('/recorder-worklet.js?v=20260929');this.loaded=true;}
   if(this.closed||document.hidden)throw Error('녹음 화면으로 돌아와 주세요.');
   const node=new AudioWorkletNode(ctx,'aifect-recorder',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],channelCount:1,channelCountMode:'explicit'});
   const mic=ctx.createMediaStreamSource(stream),mute=ctx.createGain();mute.gain.value=0;
   const inputGain=ctx.createGain();inputGain.gain.value=settings.gain??1;
   mic.connect(inputGain).connect(node).connect(mute).connect(ctx.destination);check?.attach(stream,ctx);
   const cap=this.capture={stream,node,mic,mute,inputGain,check,chunks:[],started:false,rate:ctx.sampleRate};
   node.port.onmessage=({data})=>{
    if(data.d)cap.peak=data.peak||0;
    if(data==='done')cap.done?.();
    else if(cap.started&&data.d&&!cap.stalled&&data.t>=(cap.resumeAt||0)){
     cap.chunks.push({t:data.t-(cap.shift||0),d:data.d});
    }
   };
   stream.getTracks().forEach(t=>t.onended=()=>this.interrupt?.());
  }catch(e){stream.getTracks().forEach(t=>t.stop());throw e;}
 }
 // Keep a paused live performance only in the actor's memory. Use media
 // timestamps so a new AudioContext can continue from the room position.
 snapshot(){
  const cap=this.capture;
  if(!cap)return null;
  return {rate:cap.rate,chunks:cap.prior||cap.chunks.map(({t,d})=>({t:t-cap.zero,d}))};
 }
 async finish(lines=[],autoLevel=false){
  const cap=this.capture;if(!cap)return [];
  this.capture=null;const {node,stream,mic,mute,check}=cap;
  if(lines.length)await new Promise(ok=>{cap.done=ok;node.port.postMessage('stop');setTimeout(ok,400);});
  check?.detach(stream);stream.getTracks().forEach(t=>t.stop());mic.disconnect();cap.inputGain.disconnect();node.disconnect();mute.disconnect();
  if(!lines.length)return [];
  if(!cap.started||!cap.chunks.length)throw Error('마이크 입력이 끊겼습니다. 다시 녹음해 주세요.');
  const rate=this.ctx.sampleRate;
  const parts=lines.map(l=>AifectKaraoke.placeChunks(cap.chunks,cap.zero+l.start/1000,rate,Math.round((l.end-l.start)*rate/1000)));
  const level=autoLevel?videoVoiceLevel(parts,rate,cap.inputGain.gain?.value):null;
  return Promise.all(lines.map(async (l,i)=>{
   const n=l.end-l.start;
   let samples=parts[i];parts[i]=null;
   if(level&&level.gain!==1)for(let k=0;k<samples.length;k++)samples[k]*=level.gain;
   const buffer=this.ctx.createBuffer(1,samples.length,rate);buffer.copyToChannel(samples,0);
   if(rate!==48000){
    const out=new OfflineAudioContext(1,n*48,48000),src=out.createBufferSource();
    src.buffer=buffer;src.connect(out.destination);src.start();samples=(await out.startRendering()).getChannelData(0);
   }
   return {line:l.id,role:l.role,start:l.start,level,buffer,bytes:AifectKaraoke.encodeWav([samples],48000),volume:1,offset:0};
  }));
 }
 stop(){
  this.until=0;this.onDone=null;this.layers=[];this.silence();this.video.pause();this.video.playbackRate=1;
 }
 close(){
  if(this.closed)return;
  this.closed=true;this.interrupt=null;this.aborter.abort();this.stop();cancelAnimationFrame(this.frame);
  void this.finish();void this.ctx?.close();this.video.removeAttribute('src');this.video.load();
 }
}
