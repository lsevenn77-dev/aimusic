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
  const first=data.t-1.2;
  while(cap.chunks.length&&cap.chunks[0].t+cap.chunks[0].d.length/cap.rate<first)cap.chunks.shift();
 }
}
// A user can start as soon as "1" appears. Look back across a short
// articulation gap at zero, not just at the two frames touching the cue.
function videoRecoverOnset(samples,before,rate){
 const step=Math.round(rate*.01),frames=Math.floor(before.length/step);
 if(frames<5||samples.length<step*10)return;
 const levels=Array.from({length:frames},(_,i)=>videoFrameLevel(before,i*step,(i+1)*step));
 // Require an identifiable onset above the local floor, not a continuous
 // sound, an isolated click or a previous phrase that has already ended.
 let floor=Infinity;
 for(let i=1;i<frames;i++)floor=Math.min(floor,Math.max(levels[i-1],levels[i]));
 const quiet=Math.max(.0015,floor*2.5);
 // Search forward from the final count. Korean consonants and syllable
 // breaks can leave several unvoiced frames before the next vowel.
 let start=-1;
 for(let i=Math.max(2,frames-105);i<frames;i++){
  if(levels[i]<=quiet||levels[i-1]>quiet||levels[i-2]>quiet)continue;
  let voiced=0,last=i;
  for(let j=i;j<frames&&j-last<=6;j++){
   if(levels[j]>quiet){voiced++;last=j;}
  }
  const gap=frames-last-1;
  const minimum=gap===0?2:gap<=16?8:14;
  if(voiced>=minimum){start=i;break;}
 }
 if(start<0)return;
 // A cue at film zero cannot have an earlier timestamp. Only move a
 // complete phrase into genuinely unused space at its end. Keep every
 // internal pause and voiced sample, even on a sub-second cue.
 const extra=Math.min(100,frames-start+1)*step;
 const head=before.subarray(before.length-extra);
 const quietTail=(pcm,from)=>{
  for(let i=from;i<pcm.length;i+=step){
   if(videoFrameLevel(pcm,i,Math.min(pcm.length,i+step))>quiet)return false;
  }
  return true;
 };
 // Prefer the safety frame before the attack, but don't lose a whole
 // syllable if only that frame would displace the end of the word.
 const pad=extra>(frames-start)*step?step:0;
 const shift=extra-pad;
 if(!quietTail(samples,Math.max(0,samples.length-shift))||!quietTail(head,samples.length+pad))return false;
 const keepPad=pad&&quietTail(samples,Math.max(0,samples.length-extra))&&quietTail(head,samples.length);
 const offset=keepPad?0:pad;
 samples.copyWithin(extra-offset,0);
 samples.set(head.subarray(offset,offset+samples.length));
 return true;
}
// Before a render exists, room screenings and cast playback sum the
// individual mono WAVs. Bound the sum per 5 ms without allocating a second
// copy of the film's PCM. Sliders can attenuate these base gains at any time.
function videoCastHeadroom(layers,ms){
 const peaks=new Float32Array(Math.ceil(ms/5));
 let hot=false;
 for(const layer of layers){
  const pcm=layer.buffer.getChannelData(0),rate=layer.buffer.sampleRate/1000;
  const start=layer.start+(layer.offset||0),skip=layer.skipMs||0;
  const gain=layer.gain??layer.baseVolume??layer.volume??1;
  if(!gain)continue;
  let i=Math.round(Math.max(skip,-start)*rate);
  for(let k=Math.max(0,Math.floor((start+skip)/5));i<pcm.length&&k<peaks.length;k++){
   const end=Math.min(pcm.length,Math.ceil(((k+1)*5-start)*rate));
   let peak=0;
   while(i<end)peak=Math.max(peak,Math.abs(pcm[i++]));
   peaks[k]+=peak*gain;
   if(peaks[k]>.89)hot=true;
  }
 }
 if(!hot)return null;
 // Protect both sides of a peak, including a seek between curve points.
 const curve=new Float32Array(peaks.length+1).fill(1);
 for(let i=0;i<peaks.length;i++){
  const limit=peaks[i]>.89 ? .89/peaks[i] : 1;
  if(i)curve[i-1]=Math.min(curve[i-1],limit);
  curve[i]=Math.min(curve[i],limit);
  curve[i+1]=Math.min(limit,curve[i]+(1-curve[i])*.12);
 }
 return curve;
}
// The timed take contract is mono PCM16 at 48 kHz. Process a copy of those
// exact frames, not the device-rate monitor, and leave the original intact.
function videoTakeSamples(bytes){
 const view=new DataView(bytes.buffer,bytes.byteOffset+44,bytes.byteLength-44);
 const samples=new Float32Array(view.byteLength/2);
 for(let i=0;i<samples.length;i++)samples[i]=view.getInt16(i*2,true)/32768;
 return samples;
}
function videoVocalChunk(worker,take,settings,join,signal){
 const samples=videoTakeSamples(take.bytes);
 return new Promise((resolve,reject)=>{
  const fail=()=>end(Error('목소리 효과를 적용하지 못했습니다. 다시 시도하거나 원음을 선택해 주세요.'));
  const cancel=()=>end(new DOMException('녹음 화면을 닫았습니다.','AbortError'));
  const timer=setTimeout(fail,30000);
  function end(error,output){
   clearTimeout(timer);
   signal.removeEventListener('abort',cancel);
   worker.onmessage=worker.onerror=worker.onmessageerror=null;
   if(error)reject(error);else resolve(output);
  }
  worker.onmessage=({data})=>{
   if(!data?.dubbing||!(data.samples instanceof Float32Array)||data.samples.length*2+44!==take.bytes.length)return fail();
   end(null,data.samples);
  };
  worker.onerror=worker.onmessageerror=fail;
  signal.addEventListener('abort',cancel,{once:true});
  try{worker.postMessage({dubbing:true,join,sampleRate:48000,samples,mix:settings},[samples.buffer]);}
  catch{fail();}
 });
}
class VideoDubVocals {
 constructor(){this.select('original');}
 get enabled(){return this.mix.preset!=='original';}
 select(id,strength){
  this.base=id;
  this.mix=AifectKaraoke.recordingPresetMix({tone:0,noise:0},id,strength);
  this.cache=new WeakMap();
 }
 change(key,value){
  if(key==='strength')return this.select(this.base,value);
  this.mix=AifectKaraoke.editVocalMix(this.mix,key,value);
  this.cache=new WeakMap();
 }
 // Only the actor's new takes enter here. A continuous take may have been
 // split for upload. Carry the same processor across those boundaries only.
 async render(files,signal,context,progress){
  if(!this.enabled)return files;
  let worker,previous,first,count=0;
  const ordered=[...files].sort((a,b)=>a.start-b.start);
  const runs=[];
  for(const take of ordered){
   if(!previous||previous.session!==take.session||previous.role!==take.role||
     previous.start+(previous.bytes.length-44)/96!==take.start)runs.push([]);
   runs.at(-1).push(take);
   previous=take;
  }
  try{
   for(const run of runs){
    first=run[0];
    if(run.every(t=>this.cache.get(t)?.first===first)){count+=run.length;continue;}
    worker??=new Worker('/vocal-render-worker.js?v=20261220-dub');
    for(const take of run){
     signal.throwIfAborted();
     progress?.(count,files.length);
     const samples=await videoVocalChunk(worker,take,this.mix,take!==first,signal);
     videoApplyLevel(samples,48000,1);
     const bytes=AifectKaraoke.encodeWav([samples],48000);
     // An upload ID belongs to one rendered waveform. Never let an earlier
     // partial upload stand in for a new effect or a new recording.
     this.cache.set(take,{first,file:{...take,bytes,buffer:undefined,id:undefined}});
     count++;
    }
   }
   signal.throwIfAborted();
   return files.map(take=>{
    const {file}=this.cache.get(take);
    if(!context)return file;
    // Materialize preview buffers only while listening. Decode the exact
    // saved waveform so even a 44.1 kHz device hears the uploaded take.
    const samples=videoTakeSamples(file.bytes);
    const buffer=context.createBuffer(1,samples.length,48000);
    buffer.copyToChannel(samples,0);
    return {...take,buffer,bytes:file.bytes,id:file.id};
   });
  }finally{worker?.terminate();}
 }
}

class VideoDubClock {
 constructor(video,tick=()=>{}){
  this.video=video;this.tick=tick;this.layers=[];this.voices=[];this.aborter=new AbortController();
  const on=(el,k,f)=>el.addEventListener(k,f,{signal:this.aborter.signal});
  for(const k of ['waiting','seeking','pause','ended'])on(video,k,()=>{
   // Audition uses the recorded PCM clock. A late video frame, early
   // video end or a buffered seek cannot truncate or restart the sound.
   if(this.audition)return;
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
   if(this.audition){
    this.advanceAudition();
    this.frame=requestAnimationFrame(frame);return;
   }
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
 static async decodeBuffer(url,signal,context){
  const r=await fetch(url,{signal,cache:'no-store'});
  if(!r.ok)throw Error('음성 파일을 이용할 수 없습니다.');
  const bytes=await r.arrayBuffer();
  if(signal.aborted)throw new DOMException('화면이 닫혔습니다.','AbortError');
  return context().decodeAudioData(bytes);
 }
 decode(url,signal=this.aborter.signal){
  return VideoDubClock.decodeBuffer(url,signal,()=>this.context());
 }
 protectCast(ms){
  this.castCurve=videoCastHeadroom(this.layers,ms);
 }
 silence(){
  this.castBus?.disconnect();this.castBus=null;
  this.anchor=null;for(const {src,gain} of this.voices){src.stop();src.disconnect();gain.disconnect();}this.voices=[];
 }
 align(){
  if(this.audition)return;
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
  const curve=this.castCurve,first=Math.floor(t*200);
  if(curve&&first<curve.length-1){
   const bus=this.castBus=ctx.createGain();
   bus.gain.setValueCurveAtTime(curve.subarray(first),wall,(curve.length-1-first)/200/rate);
   bus.connect(ctx.destination);
  }
  for(const layer of this.layers){
   const start=(layer.start+(layer.offset||0))/1000,elapsed=t-start;
   if(!layer.buffer||elapsed>=layer.buffer.duration)continue;
   const src=ctx.createBufferSource(),gain=ctx.createGain();
   src.buffer=layer.buffer;src.playbackRate.value=rate;gain.gain.value=layer.volume??1;
   src.connect(gain).connect(this.castBus||ctx.destination);
   // Do not seek past a line at time zero on the first video paint.
   // If an older count-in crosses another speaker, skip only its
   // overlapping samples. Keep the word at its original video timestamp.
   const skip=(layer.skipMs||0)/1000;
   const offset=!skip&&!this.capture&&start===0&&t<.06?0:Math.max(skip,elapsed);
   src.start(wall+Math.max(0,skip-elapsed)/rate,offset);
   this.voices.push({src,gain,layer});
  }
 }
 volume(layer,value){
  layer.volume=value;for(const v of this.voices)if(v.layer===layer)v.gain.gain.setTargetAtTime(value,this.ctx.currentTime,.015);
 }
 async seek(from){
  const v=this.video;
  if(Math.abs(v.currentTime-from/1000)>.001)v.currentTime=from/1000;
  if(!v.seeking)return;
  await new Promise((ok,bad)=>{
   const signal=this.aborter.signal;
   const finish=()=>{
    clearTimeout(timer);v.removeEventListener('seeked',finish);
    signal.removeEventListener('abort',finish);ok();
   };
   const timer=setTimeout(()=>{
    v.removeEventListener('seeked',finish);signal.removeEventListener('abort',finish);
    bad(Error('영상 위치를 이동할 수 없습니다.'));
   },8000);
   v.addEventListener('seeked',finish,{once:true});
   signal.addEventListener('abort',finish,{once:true});
  });
 }
 // Schedule the full chosen take from sample zero, exactly once. Video is
 // muted by the caller and follows the audio, even for a cue at movie time 0.
 beginAudition(from,end,layers,done){
  const ctx=this.ctx,at=ctx.currentTime+.3;
  const starts=layers.map(x=>x.start+(x.offset||0));
  const first=Math.min(from,...starts);
  const review=this.audition={at,first,end,done,started:false};
  // Run the output graph during the brief lead-in while the device wakes.
  const warm=ctx.createBufferSource();
  warm.buffer=ctx.createBuffer(1,Math.ceil(ctx.sampleRate*.3),ctx.sampleRate);
  warm.connect(ctx.destination);warm.start();
  review.warm=warm;
  for(const [i,layer] of layers.entries()){
   const src=ctx.createBufferSource(),gain=ctx.createGain();
   src.buffer=layer.buffer;gain.gain.value=layer.volume??1;
   src.connect(gain).connect(ctx.destination);
   src.start(at+(starts[i]-first)/1000,0);
   this.voices.push({src,gain,layer});
   review.end=Math.max(review.end,starts[i]+layer.buffer.duration*1000);
  }
 }
 advanceAudition(){
  const r=this.audition,v=this.video;
  const elapsed=(this.ctx.currentTime-r.at)*1000;
  if(elapsed<0)return;
  const t=r.first+elapsed;
  if(t>=r.end+35){
   this.stop();r.done();return;
  }
  if(t>=0&&!r.started){
   r.started=true;
   // Continue the voice check even if the muted picture cannot autoplay.
   void v.play().catch(()=>{});
  }
  if(r.started&&!v.paused&&!v.seeking&&!v.ended&&Math.abs(v.currentTime*1000-t)>120&&t<v.duration*1000)v.currentTime=t/1000;
  this.tick(Math.max(0,Math.min(t,r.end)));
 }
 async play(from,end,layers,speed,done,check=false){
  const v=this.video,epoch=this.playEpoch=(this.playEpoch||0)+1;
  await this.unlock();
  if(this.closed||epoch!==this.playEpoch)return;
  this.silence();v.playbackRate=speed;
  await this.seek(from);
  if(this.closed||epoch!==this.playEpoch)return;
  if(check){this.beginAudition(from,end,layers,done);return;}
  this.layers=layers;this.until=end;this.onDone=done;
  await v.play();if(epoch===this.playEpoch&&!this.anchor&&!this.closed)this.align();
 }
 async arm(check,settings={}){
  const ready=this.unlock();check?.prepare();
  if(!navigator.mediaDevices?.getUserMedia)throw Error('보안 연결에서 마이크를 허용해 주세요.');
  // Solo raw takes silence all playback before opening the mic. Keep echo
  // cancellation for guide takes and every room path.
  const raw=settings.raw===true;
  const stream=await navigator.mediaDevices.getUserMedia({audio:{
   echoCancellation:!raw,noiseSuppression:!raw&&settings.noise===true,autoGainControl:false,
   ...(settings.device?{deviceId:{exact:settings.device}}:{})
  }});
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
    if(data.d){cap.peak=data.peak||0;cap.ready?.();}
    if(data==='done')cap.done?.();
    else if(data.d)videoAppendChunk(cap,data);
   };
   stream.getTracks().forEach(t=>t.onended=()=>this.interrupt?.());
   // A granted permission does not guarantee the device has delivered
   // its first frame. A silent frame is enough, speaking is not required.
   if(settings.waitForInput)await new Promise((ok,bad)=>{
    const timer=setTimeout(()=>bad(Error('마이크 입력을 시작할 수 없습니다. 입력 장치를 확인해 주세요.')),3500);
    cap.ready=()=>{clearTimeout(timer);cap.ready=null;ok();};
   });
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
  this.capture=null;cap.ready?.();const {node,stream,mic,mute,check}=cap;
  if(lines.length)await new Promise(ok=>{cap.done=ok;node.port.postMessage('stop');setTimeout(ok,400);});
  check?.detach(stream);stream.getTracks().forEach(t=>t.stop());mic.disconnect();cap.inputGain.disconnect();node.disconnect();mute.disconnect();
  if(!lines.length)return [];
  if(!cap.started||!cap.chunks.length)throw Error('마이크 입력이 끊겼습니다. 다시 녹음해 주세요.');
  const rate=this.ctx.sampleRate;
  // Keep every sample from the final count, including very soft attacks
  // and pauses. No thresholding, time compression or shift of later cues.
  const starts=lines.map(l=>l.start-(l.leadMs||0));
  const parts=lines.map((l,i)=>AifectKaraoke.placeChunks(cap.chunks,cap.zero+starts[i]/1000,rate,Math.round((l.end-starts[i])*rate/1000)));
  const earlyOverflow=new Set();
  for(let i=0;i<lines.length;i++){
   if(lines[i].leadMs||lines[i].protectPrevious)continue;
   const l=lines[i],gap=i?l.start-lines[i-1].end:Infinity;
   // A joined take already contains the audio up to its next cue.
   const start=cap.zero+l.start/1000,step=Math.round(rate*.01);
   const available=Math.floor((start-cap.chunks[0].t)*rate/step+1e-6);
   const frames=Math.min(110,Math.floor(gap/10),available);
   if(frames<5)continue;
   const size=frames*step;
   const before=AifectKaraoke.placeChunks(cap.chunks,start-size/rate,rate,size);
   if(videoRecoverOnset(parts[i],before,rate)===false)earlyOverflow.add(i);
  }
  const ref=autoLevel&&guide?.sampleRate===rate?guide.getChannelData(0):null;
  const reference=ref?lines.map(l=>ref.subarray(Math.round(l.start*rate/1000),Math.round(l.end*rate/1000))):[];
  // The extra second must not drive the automatic gain of the dialogue.
  const level=autoLevel?videoVoiceLevel(parts.map((a,i)=>lines[i].leadMs?
   a.subarray(Math.round(lines[i].leadMs*rate/1000)):a),rate,cap.inputGain.gain?.value,reference):null;
  return Promise.all(lines.map(async (l,i)=>{
   const n=l.end-starts[i];
   let samples=parts[i];parts[i]=null;
   if(level)videoApplyLevel(samples,rate,level.gain);
   const buffer=this.ctx.createBuffer(1,samples.length,rate);buffer.copyToChannel(samples,0);
   if(rate!==48000){
    const out=new OfflineAudioContext(1,n*48,48000),src=out.createBufferSource();
    src.buffer=buffer;src.connect(out.destination);src.start();samples=(await out.startRendering()).getChannelData(0);
   }
   return {line:l.id,role:l.role,start:starts[i],leadMs:l.leadMs||0,earlyOverflow:earlyOverflow.has(i),level,buffer,bytes:AifectKaraoke.encodeWav([samples],48000),volume:1,offset:0};
  }));
 }
 stop(){
  this.playEpoch=(this.playEpoch||0)+1;
  if(this.audition){this.audition.warm.disconnect();this.audition=null;}
  this.until=0;this.onDone=null;this.layers=[];this.silence();this.video.pause();this.video.playbackRate=1;
 }
 close(){
  if(this.closed)return;
  this.closed=true;this.interrupt=null;this.aborter.abort();this.stop();cancelAnimationFrame(this.frame);
  void this.finish();void this.ctx?.close();this.video.removeAttribute('src');this.video.load();
 }
}
