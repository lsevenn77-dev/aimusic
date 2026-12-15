// HTMLVideoElement.currentTime is the single media clock. Only decoded buffers
// are scheduled. The capture graph has no connection from any playback node.
// Use the same speech measure on the selected microphone and reference
// windows. Silence, DC offset, the countdown and other actors do not set gain.
function videoFrameLevel(pcm,i,end){
 let sum=0,energy=0;
 for(let j=i;j<end;j++){const s=pcm[j];sum+=s;energy+=s*s;}
 const n=end-i;
 return Math.sqrt(Math.max(0,energy/n-(sum/n)**2));
}
function videoSpeechLevel(parts,rate){
 const frame=Math.round(rate*.02),levels=[];
 for(const pcm of parts){
  for(let i=0;i+frame/2<=pcm.length;i+=frame){
   const rms=videoFrameLevel(pcm,i,Math.min(pcm.length,i+frame));
   if(rms>=.003)levels.push(rms);
  }
 }
 if(levels.length<3)return 0;
 levels.sort((a,b)=>a-b);
 return levels[Math.floor(levels.length*.8)];
}
function videoVoiceLevel(parts,rate,sensitivity=1,reference=[]){
 const speech=videoSpeechLevel(parts,rate);
 if(!speech)return {gain:1,weak:true};
 const target=Math.min(.22,Math.max(.16,videoSpeechLevel(reference,rate)));
 // Keep the sensitivity control meaningful even after automatic levelling.
 const gain=Math.min(24,Math.max(1,Math.min(.32,target*sensitivity)/speech));
 return {gain,weak:speech*gain<.06};
}
// A plosive or a tap should not turn down a whole performance. Ramp down
// before a hot 5 ms block, then recover smoothly without clipping the PCM.
function videoApplyLevel(pcm,rate,gain){
 const size=Math.round(rate*.005),limits=new Float64Array(Math.ceil(pcm.length/size)+1);
 limits.fill(gain);
 for(let i=0,k=0;i<pcm.length;i+=size,k++){
  let peak=0;
  for(let j=i;j<Math.min(pcm.length,i+size);j++)peak=Math.max(peak,Math.abs(pcm[j]));
  const limit=peak?Math.min(gain,.89/peak):gain;
  limits[k]=Math.min(limits[k],limit);
  limits[k+1]=Math.min(limit,limits[k]+(gain-limits[k])*.12);
 }
 for(let i=0,k=0;i<pcm.length;i+=size,k++){
  const step=(limits[k+1]-limits[k])/size;
  for(let j=i;j<Math.min(pcm.length,i+size);j++)pcm[j]*=limits[k]+(j-i)*step;
 }
}
// Keep only a short rolling window while the countdown runs. A resumed
// live performance must not import sounds made while the room was paused.
function videoAppendChunk(cap,data){
 if(!cap.started&&cap.prior)return;
 // A 4096-sample worklet message may straddle both ends of a video stall.
 // Keep the two playing portions even if the message arrived after resume.
 if(cap.windows){
  while(cap.windows.length>1&&cap.windows[0].end<=data.t)cap.windows.shift();
  for(const w of cap.windows){
   const first=Math.max(0,Math.round((w.start-data.t)*cap.rate));
   const last=Math.min(data.d.length,Math.round((w.end-data.t)*cap.rate));
   if(first<last)cap.chunks.push({t:data.t+first/cap.rate-w.shift,d:data.d.subarray(first,last)});
  }
 }else cap.chunks.push({t:data.t,d:data.d});
 if(!cap.started){
  const first=data.t-.35;
  while(cap.chunks.length&&cap.chunks[0].t+cap.chunks[0].d.length/cap.rate<first)cap.chunks.shift();
 }
}
// Protect an attack that crosses the cue boundary. Require a recent, distinct
// onset and sustained sound on both sides. Never copy a full countdown.
function videoRecoverOnset(samples,before,rate){
 const step=Math.round(rate*.01),frames=Math.floor(before.length/step);
 if(frames<5||samples.length<step*10)return;
 const at=i=>videoFrameLevel(before,i*step,(i+1)*step);
 const body=videoFrameLevel(samples,0,step*3);
 if(body<.003||at(frames-1)<.003||at(frames-2)<.003)return;
 const quiet=Math.max(.0015,Math.min(body,at(frames-1),at(frames-2))*.12);
 let i=frames-3;
 while(i>0&&(at(i)>quiet||at(i-1)>quiet))i--;
 if(!i)return; // Continuous room noise or the end of a different line.
 const extra=Math.min(frames-i,20)*step;
 if(extra>samples.length*.25)return;
 // Catch up in the first pause. If there is none, use short waveform-matched
 // overlaps, preserving pitch and the exact tail, duration and subtitle times.
 const length=Math.min(samples.length,rate),src=new Float32Array(extra+length);
 src.set(before.subarray(before.length-extra));src.set(samples.subarray(0,length),extra);
 let still=0;
 for(let j=extra+3*step;j+step<=src.length;j+=step){
  still=videoFrameLevel(src,j,j+step)<=quiet?still+step:0;
  if(still>=extra+step){
   const cut=j-extra;
   samples.set(src.subarray(0,cut));
   return;
  }
 }
 const fade=step,margin=step*3,span=length-2*margin-fade;
 const cuts=Math.max(1,Math.min(Math.ceil(extra/(1.4*step)),Math.floor(span/(2*fade))));
 let written=0,skip=0;
 for(let k=1;k<=cuts;k++){
  const pos=margin+Math.round(span*k/(cuts+1));
  const aim=Math.round(extra*k/cuts),radius=k===cuts?0:Math.round(step*.48);
  let best=aim,error=Infinity;
  for(let offset=Math.max(skip+1,aim-radius);offset<=Math.min(extra,aim+radius);offset+=2){
   let sum=0;
   for(let n=0;n<fade;n+=4){
    const d=src[pos+skip+n]-src[pos+offset+n];sum+=d*d;
   }
   if(sum<error){best=offset;error=sum;}
  }
  samples.set(src.subarray(written+skip,pos+skip),written);
  for(let n=0;n<fade;n++){
   const fraction=n/(fade-1);
   samples[pos+n]=src[pos+skip+n]*(1-fraction)+src[pos+best+n]*fraction;
  }
  written=pos+fade;skip=best;
 }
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
    const cap=this.capture;
    if(!cap.stalled){
     cap.windows??=[{start:-Infinity,end:Infinity,shift:0}];
     const w=cap.windows.at(-1);
     w.end=Math.min(this.ctx.currentTime,cap.zero+video.currentTime+w.shift);
     cap.stalled=true;
    }
    return;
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
   const cap=this.capture;
   cap.windows.push({start:wall,end:Infinity,shift:wall-t-cap.zero});
   cap.stalled=false;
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
   // Do not seek past a line at time zero on the first video paint.
   const offset=!this.capture&&start===0&&t<.06?0:Math.max(0,elapsed);
   src.start(wall+Math.max(0,-elapsed)/rate,offset);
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
  if(!this.closed){await v.play();if(!this.anchor&&!this.closed)this.align();}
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
    else if(data.d)videoAppendChunk(cap,data);
   };
   stream.getTracks().forEach(t=>t.onended=()=>this.interrupt?.());
  }catch(e){stream.getTracks().forEach(t=>t.stop());throw e;}
 }
 // Keep a paused live performance only in the actor's memory. Use media
 // timestamps so a new AudioContext can continue from the room position.
 snapshot(){
  const cap=this.capture;
  if(!cap||!cap.started&&!cap.prior)return null;
  return {rate:cap.rate,chunks:cap.prior||cap.chunks.map(({t,d})=>({t:t-cap.zero,d}))};
 }
 async finish(lines=[],autoLevel=false,guide=null){
  const cap=this.capture;if(!cap)return [];
  this.capture=null;const {node,stream,mic,mute,check}=cap;
  if(lines.length)await new Promise(ok=>{cap.done=ok;node.port.postMessage('stop');setTimeout(ok,400);});
  check?.detach(stream);stream.getTracks().forEach(t=>t.stop());mic.disconnect();cap.inputGain.disconnect();node.disconnect();mute.disconnect();
  if(!lines.length)return [];
  if(!cap.started||!cap.chunks.length)throw Error('마이크 입력이 끊겼습니다. 다시 녹음해 주세요.');
  const rate=this.ctx.sampleRate;
  const parts=lines.map(l=>AifectKaraoke.placeChunks(cap.chunks,cap.zero+l.start/1000,rate,Math.round((l.end-l.start)*rate/1000)));
  for(let i=0;i<lines.length;i++){
   const l=lines[i],gap=i?l.start-lines[i-1].end:Infinity;
   // A joined take already contains the audio up to its next cue.
   const frames=Math.min(22,Math.floor(gap/10));
   if(frames<5)continue;
   const size=frames*Math.round(rate*.01),start=cap.zero+l.start/1000;
   const before=AifectKaraoke.placeChunks(cap.chunks,start-size/rate,rate,size);
   videoRecoverOnset(parts[i],before,rate);
  }
  const ref=autoLevel&&guide?.sampleRate===rate?guide.getChannelData(0):null;
  const reference=ref?lines.map(l=>ref.subarray(Math.round(l.start*rate/1000),Math.round(l.end*rate/1000))):[];
  const level=autoLevel?videoVoiceLevel(parts,rate,cap.inputGain.gain?.value,reference):null;
  return Promise.all(lines.map(async (l,i)=>{
   const n=l.end-l.start;
   let samples=parts[i];parts[i]=null;
   if(level)videoApplyLevel(samples,rate,level.gain);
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
