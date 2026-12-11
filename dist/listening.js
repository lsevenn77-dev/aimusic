const listeningAssetRoot='/assets/listening/v1/';
const listeningCoverFallback=listeningAssetRoot+'cover.webp';
const listeningDevices={
 'turntable-v1':'turntable',
 'projector-v1':'projector',
};


async function stageWorkPhoto(path,file){
 const image=await optimizeUploadImage(file,{allowFallback:true});
 const response=await fetch(path+'?stage=1',{method:'PUT',credentials:'same-origin',headers:{'Content-Type':image.type},body:image});
 const result=await response.json();
 if(!response.ok||!result.version)throw new Error(result.error||'커버사진을 저장하지 못했습니다.');
 return result.version;
}
async function optimizeSceneFile(file){
 if(!file.type){
  const bytes=new Uint8Array(await file.slice(0,12).arrayBuffer());
  const tag=(start,end)=>String.fromCharCode(...bytes.slice(start,end));
  const type=tag(0,4)==='RIFF'&&tag(8,12)==='WEBP'?'image/webp':bytes[0]===255&&bytes[1]===216?'image/jpeg':
   bytes[0]===137&&tag(1,4)==='PNG'?'image/png':'';
  if(type)file=new File([file],file.name,{type,lastModified:file.lastModified});
 }
 return optimizeUploadImage(file);
}
function scenePhotoEditorHTML(){
 return '<fieldset class="scene-settings" data-scene-settings hidden><legend>장면 사진 <span data-scene-count>0/10</span></legend>'+
  '<button type="button" class="small-button scene-add" data-scene-add>+ 사진 추가</button><input hidden data-scene-input type="file" accept="image/jpeg,image/png,image/webp" multiple>'+
  '<ol data-scene-list></ol><small class="field-help">JPG · PNG · WebP · 사진당 최대 5MB</small><p role="status" class="field-help" data-scene-status></p></fieldset>';
}

function sceneCropStyle(crop){
 if(!crop)return '';
 const align=crop.x*100+'% '+crop.y*100+'%';
 return 'object-fit:cover;object-position:'+align+';transform-origin:'+align+';transform:scale('+crop.zoom+')';
}

function bindScenePhotoEditor(form,settings,onPhotos){
 const panel=form.querySelector('[data-scene-settings]'),list=panel.querySelector('ol'),input=panel.querySelector('input');
 const add=panel.querySelector('[data-scene-add]'),status=panel.querySelector('[data-scene-status]');
 const items=(settings.photos||[]).map(p=>({...p})),urls=new Map();
 const lifetime=new AbortController();
 let selected=-1,replace=-1,processing=false;
 const photoURL=p=>{
  if(!p.file)return p.url;
  if(!urls.has(p.file))urls.set(p.file,URL.createObjectURL(p.file));
  return urls.get(p.file);
 };
 const observer=new MutationObserver(()=>{
  if(form.isConnected)return;
  observer.disconnect();lifetime.abort();for(const src of urls.values())URL.revokeObjectURL(src);
 });
 observer.observe(document.getElementById('main')||document.body,{childList:true,subtree:true});
 function draw(){
  for(const [file,url] of urls)if(!items.some(p=>p.file===file)){URL.revokeObjectURL(url);urls.delete(file);}
  panel.querySelector('[data-scene-count]').textContent=items.length+'/10';
  add.disabled=processing||items.length>=10;
  list.innerHTML=items.map((p,i)=>{
   const control=(action,label,iconName,disabled=false)=>'<button type="button" data-scene-act="'+action+'" aria-label="'+(i+1)+'번 '+label+'" title="'+label+'"'+(disabled?' disabled':'')+'>'+icon(iconName,15)+'</button>';
   const url=esc(photoURL(p));
   const thumb='<i class="scene-thumb">'+(p.crop?'':'<img class="scene-blur" alt="" loading="lazy" src="'+url+'">')+'<img alt="" loading="lazy" src="'+url+'" style="'+esc(sceneCropStyle(p.crop))+'"></i>';
   return '<li data-index="'+i+'"><button type="button" data-scene-act="preview" aria-pressed="'+(selected===i)+'">'+thumb+'<span>'+String(i+1).padStart(2,'0')+' · '+esc(p.name)+'</span></button><div>'+
    control('crop','사진 크롭','crop')+control('up','위로 이동','chevron',!i)+control('down','아래로 이동','chevron',i===items.length-1)+control('replace','사진 교체','image')+control('remove','사진 삭제','trash')+'</div></li>';
  }).join('');
  onPhotos(items.map(p=>({url:photoURL(p),crop:p.crop})),selected);
 }
 function changed(){
  form._scenesChanged=true;
  settings.onScenes?.(items.map(p=>({...p})));
  draw();
 }
 function pick(at){
  if(processing||form._busy)return;
  replace=at;input.multiple=at<0;input.click();
 }
 add.onclick=()=>pick(-1);
 const pausePreview=()=>{
  const toggle=form.querySelector('.listening-toggle[aria-pressed="true"]');
  if(toggle)toggle.click();
 };
 const edit=(file,p,index,total)=>cropPhotoEditor(file,{signal:lifetime.signal,scene:{crop:p.crop,name:p.name,index,total}});
 list.onclick=async event=>{
  const button=event.target.closest('[data-scene-act]');
  if(!button||processing||form._busy)return;
  const i=Number(button.closest('li').dataset.index),action=button.dataset.sceneAct;
  if(action==='preview'){selected=i;draw();return;}
  if(action==='replace'){pick(i);return;}
  if(action==='crop'){
   const p=items[i];processing=form._scenePending=true;pausePreview();add.disabled=true;
   try{
    let file=p.file;
    if(!file){
     const response=await fetch(p.url,{credentials:'same-origin',signal:lifetime.signal});
     if(!response.ok)throw new Error('장면 사진을 열지 못했습니다. 다시 시도해 주세요.');
     file=await response.blob();
    }
    const {crop}=await edit(file,p,1,1);
    items[i]={...p,crop};selected=i;status.textContent='';changed();
   }catch(error){if(error.name!=='AbortError')status.textContent=error.message;}
   finally{processing=form._scenePending=false;if(form.isConnected)draw();}
   return;
  }
  if(action==='remove'){items.splice(i,1);selected=Math.min(i,items.length-1);}
  else {const to=action==='up'?i-1:i+1;items.splice(to,0,items.splice(i,1)[0]);selected=to;}
  changed();
 };
 input.onchange=async()=>{
  const files=Array.from(input.files||[]);input.value='';
  if(!files.length||processing)return;
  const target=replace,errors=[],total=Math.min(files.length,target<0?10-items.length:1);
  processing=true;form._scenePending=true;add.disabled=true;pausePreview();
  try{
   for(const [index,file] of files.entries()){
    if(target<0&&items.length===10){errors.push('사진은 최대 10장까지 등록할 수 있습니다.');break;}
    try{
     const optimized=await optimizeSceneFile(file);
     if(!optimized?.size||optimized.type!=='image/webp')throw new Error('JPG·PNG·WebP 사진을 선택해 주세요.');
     if(!form.isConnected)return;
     const entry={name:file.name.slice(0,180),file:optimized};
     const {crop}=await edit(optimized,entry,index+1,total);
     const at=target<0?items.length:target;
     items.splice(at,target<0?0:1,{...entry,crop});
     selected=at;changed();
    }catch(error){if(error.name==='AbortError')break;errors.push(file.name+' · '+error.message);}
   }
  }finally{processing=false;form._scenePending=false;status.textContent=errors.join(' ');draw();}
 };
 form._scenePayload=async()=>{
  if(processing)throw new Error('장면 사진을 확인하고 있습니다. 잠시 뒤 다시 저장해 주세요.');
  const errors=[],sent=new Map();
  for(const p of items){
   if(!p.file)continue;
   // Keep successful uploads across a partially failed save. Drafts retain the optimized file.
   if(p.id&&p.stagedAt>Date.now()-20*3600000)continue;
   try{
    const bytes=await p.file.arrayBuffer();
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    if(!sent.has(digest)){
     const res=await fetch('/api/listening/photos',{method:'PUT',credentials:'same-origin',headers:{'Content-Type':'image/webp'},body:p.file});
     const reply=await res.json();
     if(!res.ok||reply.id!==digest)throw new Error(reply.error||'사진을 업로드하지 못했습니다.');
     sent.set(digest,reply.id);
    }
    p.id=sent.get(digest);p.stagedAt=Date.now();
   }catch(error){errors.push(p.name+' · '+error.message);}
  }
  if(errors.length){status.textContent=errors.join(' ');throw new Error('다시 저장하면 실패한 장면 사진만 재시도합니다. '+status.textContent);}
  return items.map(({id,name,crop})=>({id,name,crop:crop??null}));
 };
 const sync=template=>{panel.hidden=template!=='scene-v1';if(!panel.hidden)draw();};
 return sync;
}

function bindSceneFrames(scene,host,cover){
 let sources=[],manual=-1,lastTime=0,lastPlaying=false,frame=0,disposed=false;
 const failed=new Set(),layers=new Map(),reduce=matchMedia('(prefers-reduced-motion: reduce)');
 const fallback={url:cover||listeningCoverFallback},defaultCover={url:listeningCoverFallback};
 function layer(photo){
  if(!layers.has(photo)){
   const {url,crop}=photo;
   const el=document.createElement('div'),front=new Image(),blur=new Image();
   el.className='scene-frame';el.dataset.sceneLayer='';front.alt=blur.alt='';front.decoding='async';blur.className='scene-blur';
   if(!crop)el.append(blur);
   front.style.cssText=sceneCropStyle(crop);el.append(front);layers.set(photo,el);
   front.onload=()=>{if(disposed)return;if(!crop)blur.src=url;draw();};
   front.onerror=()=>{if(disposed)return;failed.add(url);draw();};
   front.src=url;
  }
  return layers.get(photo);
 }
 function draw(){
  if(disposed||!scene.isConnected||scene._sceneVisible===false||document.hidden)return;
  const at=scene._sceneTime?scene._sceneTime():lastTime;
  const live=sources.filter(photo=>!failed.has(photo.url));
  if(!live.length)live.push(failed.has(fallback.url)?defaultCover:fallback);
  const point=AifectListening.sceneAt(at,live.length);
  const focused=manual>=0?live.indexOf(sources[manual]):-1;
  const index=focused<0?point.index:focused,src=live[index];
  const progress=focused>=0||reduce.matches?1:point.progress;
  const previous=live[point.previous],next=live[(index+1)%live.length];
  const front=layer(src);
  let back=null;
  if(progress<1&&previous!==src)back=layer(previous);
  if(front.lastChild.complete&&front.lastChild.naturalWidth){
   if(back&&back!==front){if(host.firstElementChild!==back)host.prepend(back);back.removeAttribute('style');}
   if(host.lastElementChild!==front)host.append(front);
   for(const child of [...host.children])if(child!==front&&child!==back)child.remove();
   const t=1-progress,effect=point.effect;
   front.style.opacity=String(effect==='wipe'?1:progress);
   front.style.transform=t&&effect==='left'?'translateX('+t*100+'%)':t&&effect==='right'?'translateX('+(-t*100)+'%)':
    t&&effect==='up'?'translateY('+t*100+'%)':t&&effect==='zoomIn'?'scale('+(1-.07*t)+')':t&&effect==='zoomOut'?'scale('+(1+.07*t)+')':'';
   front.style.clipPath=t&&effect==='wipe'?'inset(0 '+t*100+'% 0 0)':'';
  }else if(!host.children.length)host.append(front);
  if(next!==src)layer(next);
  for(const [key,el] of layers)if(key!==src&&key!==next&&el!==back&&!host.contains(el)){
   el.lastChild.onload=el.lastChild.onerror=null;layers.delete(key);
  }
 }
 function animate(){
  frame=0;if(disposed||!scene.isConnected||document.hidden||scene._sceneVisible===false)return;
  draw();
  if(scene.hasAttribute('data-listening-playing')&&scene._sceneTime&&!reduce.matches&&sources.length>1)frame=requestAnimationFrame(animate);
 }
 return {
  photos(list,at){sources=list;manual=at;draw();},
  paint(time,playing,scrubbing){if(playing&&!lastPlaying||scrubbing||Math.abs(time-lastTime)>1)manual=-1;lastTime=time;lastPlaying=playing;draw();},
  motion(){if(!frame)animate();},
  close(){disposed=true;cancelAnimationFrame(frame);for(const el of layers.values())el.lastChild.onload=el.lastChild.onerror=null;layers.clear();}
 };
}

function listeningArtworkHTML(template,photo){
 const mode=AifectListening.displayListeningTemplate(template),device=listeningDevices[mode];
 if(mode==='scene-v1')return '';
 const image='<img class="listening-photo" src="'+esc(photo||listeningCoverFallback)+'" alt="" decoding="async">';
 if(!device)return image;
 const src=listeningAssetRoot+device;
 const motion=device==='turntable'
  ?'<div class="listening-rain" aria-hidden="true">'+Array.from({length:10},()=>'<i></i>').join('')+'</div>'
  :'<div class="listening-reel reel-upper"><i></i></div><div class="listening-reel reel-lower"><i></i></div><div class="listening-beam" aria-hidden="true"></div><div class="listening-film" aria-hidden="true"></div>';
 return '<img class="listening-device" src="'+src+'-512.webp" srcset="'+src+'-512.webp 512w, '+src+'-1024.webp 1024w" sizes="(max-width: 800px) 94vw, 480px" alt="" decoding="async">'+
  '<div class="listening-photo-mask">'+image+'</div>'+motion;
}

function listeningTransportIcon(playing){
 const path=playing?'M6 4h4v16H6zm8 0h4v16h-4z':'M7 3.5v17l14-8.5z';
 return '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="'+path+'"/></svg>';
}

function listeningSceneHTML(template,photo,duration=0,playable=true){
 const mode=AifectListening.displayListeningTemplate(template);
 return '<div class="listening-scene" data-listening-scene data-template="'+mode+'"><div class="listening-artwork" aria-hidden="true">'+listeningArtworkHTML(mode,photo)+'</div>'+
  '<p class="listening-caption" hidden></p><div class="listening-transport">'+
  '<button class="listening-toggle" type="button" aria-label="재생" aria-pressed="false"'+(playable?'':' disabled')+'>'+listeningTransportIcon(false)+'</button>'+
  '<span data-listening-elapsed>0:00</span><input type="range" aria-label="재생 위치" min="0" max="'+(Number(duration)||0)+'" value="0" step=".1"'+(playable?'':' disabled')+'><span data-listening-duration>'+time(duration)+'</span></div></div>';
}

function bindListeningArtwork(scene,template,photo,photos=[]){
 let urls=photos,selected=-1;
 const host=scene.querySelector('.listening-artwork');
 const draw=(choice,coverSource,render)=>{
  const mode=AifectListening.displayListeningTemplate(choice);
  scene._frames?.close();scene._frames=null;
  scene.dataset.template=mode;
  if(mode==='scene-v1'){
   host.replaceChildren();scene._frames=bindSceneFrames(scene,host,coverSource);
   scene._frames.photos(urls,selected);scene._frames.motion();return;
  }
  if(render)host.innerHTML=listeningArtworkHTML(mode,coverSource);
  const device=host.querySelector('.listening-device'),cover=host.querySelector('.listening-photo');
  const badDevice=()=>{if(device.isConnected)draw(AifectListening.defaultListeningTemplate,coverSource,true);};
  const badPhoto=()=>{
   if(!cover.isConnected)return;
   if(mode!==AifectListening.defaultListeningTemplate)draw(AifectListening.defaultListeningTemplate,listeningCoverFallback,true);
   else if(cover.getAttribute('src')!==listeningCoverFallback)cover.src=listeningCoverFallback;
  };
  if(device){device.onerror=badDevice;if(device.complete&&!device.naturalWidth){badDevice();return;}}
  cover.onerror=badPhoto;
  if(cover.complete&&!cover.naturalWidth)badPhoto();
 };
 draw(template,photo,false);
 scene._setScenePhotos=(list,index)=>{urls=list;selected=index;scene._frames?.photos(list,index);};
 return (choice,coverSource)=>draw(choice,coverSource,true);
}

function listeningEditorHTML(template,photo,photoField,duration=0,playable=false,{afterPreview='',fields='',previewTitle=false}={}){
 const mode=AifectListening.displayListeningTemplate(template);
 const choices=AifectListening.listeningTemplates.map(({id,label})=>{
  const sample=id==='scene-v1'?'scene':listeningDevices[id]||'cover';
  return '<button class="listening-choice" type="button" data-listening-template="'+id+'" aria-pressed="'+(id===mode)+'">'+
   '<img src="'+listeningAssetRoot+sample+'-thumb.webp?v=ae09414d" width="76" height="76" loading="lazy" alt=""><span>'+label+'</span><span class="listening-choice-check" aria-hidden="true">'+icon('check',12)+'</span></button>';
 }).join('');
 return '<div class="listening-editor"><div class="listening-preview">'+(previewTitle?'<h3>미리보기</h3>':'')+
  listeningSceneHTML(template,photo,duration,playable)+afterPreview+'</div><div class="listening-editor-fields">'+
  photoField+'<fieldset><legend>감상 화면 템플릿</legend><div class="listening-choices">'+choices+'</div></fieldset>'+scenePhotoEditorHTML()+fields+'</div></div>';
}

function bindListeningEditor(form,settings){
 const scene=form?.querySelector('[data-listening-scene]');
 if(!scene)return;
 const buttons=[...form.querySelectorAll('[data-listening-template]')];
 let selected=settings.template,photo=settings.photo;
 form._listeningTemplate=AifectListening.isListeningTemplate(selected)?selected:undefined;
 const paintArtwork=bindListeningArtwork(scene,selected,photo,settings.photos);
 const syncPhotos=bindScenePhotoEditor(form,settings,(urls,index)=>scene._setScenePhotos(urls,index));
 syncPhotos(selected);
 for(const choice of buttons)choice.onclick=()=>{
  selected=choice.dataset.listeningTemplate;
  form._listeningTemplate=selected;
  for(const button of buttons)button.setAttribute('aria-pressed',String(button===choice));
  paintArtwork(selected,photo);
  syncPhotos(selected);
  settings.onTemplate?.(selected);
 };
 bindWorkPhoto(form,settings.photoSession,{
  selectedFile:settings.selectedFile,
  onChange:settings.onPhotoChange,
  onPhoto(src){photo=src;paintArtwork(selected,photo);},
 });
 return scene;
}

function listeningSceneState(scene){
 const toggle=scene.querySelector('.listening-toggle'),range=scene.querySelector('input[type=range]'),
  elapsed=scene.querySelector('[data-listening-elapsed]'),duration=scene.querySelector('[data-listening-duration]'),caption=scene.querySelector('.listening-caption');
 return {toggle,range,paint(position,length,playing,line,scrubbing=false){
  if(toggle.getAttribute('aria-pressed')!==String(playing)){
   toggle.setAttribute('aria-pressed',String(playing));
   toggle.setAttribute('aria-label',playing?'일시정지':'재생');
   toggle.innerHTML=listeningTransportIcon(playing);
  }
  if(!scrubbing){range.max=length;range.value=position;}
  range.style.setProperty('--listening-progress',(Number(range.value)*100/Math.max(1,Number(range.max)))+'%');
  const shown=time(scrubbing?range.value:position),total=!length&&scene.hasAttribute('data-duration-unknown')?'–:––':time(length);
  if(elapsed.textContent!==shown)elapsed.textContent=shown;
  if(duration.textContent!==total)duration.textContent=total;
  if(caption.textContent!==(line||''))caption.textContent=line||'';
  caption.hidden=!line;
  scene._frames?.paint(scrubbing?Number(range.value):position,playing,scrubbing);
 },motion(running){
  scene.toggleAttribute('data-listening-playing',running);
  scene._frames?.motion();
 }};
}

function bindListeningMotion(scene,controls,isPlaying,stopSignal){
 let visible=!('IntersectionObserver' in window);
 const paint=()=>{scene._sceneVisible=visible&&!document.hidden;controls.motion(scene._sceneVisible&&isPlaying());};
 const observer=visible?null:new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;paint();},{threshold:.01});
 observer?.observe(scene);
 document.addEventListener('visibilitychange',paint,{signal:stopSignal});
 stopSignal?.addEventListener('abort',()=>{observer?.disconnect();controls.motion(false);scene._frames?.close();},{once:true});
 return paint;
}

let listeningPlayback=null;
// The existing owner-only preview serves fast-start M4A. Read its movie header
// for legacy covers with no stored length, without opening another player or play session.
async function coverEditMediaDuration(id,signal){
 const response=await fetch('/api/studio/tracks/'+encodeURIComponent(id)+'/lyrics/audio',{signal});
 if(!response.ok||!response.body)return 0;
 const reader=response.body.getReader(),prefix=new Uint8Array(8192),header=new DataView(prefix.buffer);
 let used=0,offset=0;
 try{
  while(used<prefix.length){
   const {done,value}=await reader.read();if(done)break;
   const chunk=value.subarray(0,prefix.length-used);prefix.set(chunk,used);used+=chunk.length;
   while(offset+8<=used){
    const size=header.getUint32(offset),type=String.fromCharCode(...prefix.subarray(offset+4,offset+8));
    if(size<8)return 0;
    if(type==='moov'){offset+=8;continue;}
    if(type==='mvhd'){
     if(offset+40>used)break;
     const version=prefix[offset+8];if(version>1)return 0;
     const scale=header.getUint32(offset+(version?28:20));
     const ticks=version?Number(header.getBigUint64(offset+32)):header.getUint32(offset+24);
     return scale&&Number.isSafeInteger(ticks)?ticks/scale:0;
    }
    offset+=size;
   }
  }
 }finally{await reader.cancel().catch(()=>{});}
 return 0;
}
function mountListeningPlayback(track,region){
 listeningPlayback?.abort.abort();
 listeningPlayback=null;
 const scene=region.querySelector('.work-listening [data-listening-scene],#cover-edit-form [data-listening-scene]');
 if(!track||!scene)return;
 const dubbing=track.kind==='dubbing',abort=new AbortController(),signal=abort.signal;
 const state=listeningSceneState(scene),matches=()=>current?.id===track.id&&current.kind===track.kind;
 const active=()=>matches()&&!window.AifectAudioAds?.active;
 const playing=()=>active()&&!audio.paused&&!audio.ended;
 const artwork=dubbing?dubbingListeningArtwork(track):trackArtworkPath(track);
 if(!scene.closest('#cover-edit-form'))bindListeningArtwork(scene,track.listening_template,artwork,track.scene_photos);
 const paintMotion=bindListeningMotion(scene,state,()=>playing()&&audio.readyState>=3&&!audio.seeking,signal);
 const transcript=dubbing?dubbingListeningCues(track):[];
 const captionAt=at=>{
  if(dubbing)return (current.listeningCues||transcript).find(line=>at>=line.start&&at<line.end)?.text||'';
  if(current?.lyrics_mode!=='synced')return '';
  if(hasFullLyrics(current))return currentCues[AifectLyrics.activeCueIndex(currentCues,at)]?.text||'';
  return lineAtTime(at)?.text||'';
 };
 let fileDuration=0;
 const length=()=>{
  const mediaLength=active()&&audio.readyState>0&&Number.isFinite(audio.duration)?audio.duration:0;
  const total=mediaLength||Number(track.duration)||fileDuration;
  return !dubbing&&!me?Math.min(60,total):total;
 };
 const position=()=>active()?(audio.readyState?audio.currentTime:restoredPosition):0;
 let scrubbing=false,busy=false;
 scene._sceneTime=()=>scrubbing?Number(state.range.value):position();
 const paint=()=>{
  if(!scene.isConnected){abort.abort();if(listeningPlayback?.abort===abort)listeningPlayback=null;return;}
  const at=position(),total=length()||0;
  state.paint(at,total,playing(),active()?captionAt(scrubbing?Number(state.range.value):at):'',scrubbing);
  paintMotion();
 };
 listeningPlayback={abort,paint,operate};
 async function operate(seekTo){
  if(busy)return;
  const seeking=seekTo!==undefined;
  if(window.AifectAudioAds?.active){
   if(!seeking)window.AifectAudioAds.toggle();
   else toast('광고가 끝나면 곡의 재생 위치를 바꿀 수 있습니다.');
   paint();return;
  }
  busy=true;state.toggle.setAttribute('aria-busy','true');
  try{
   if(matches()&&(dubbing?(!current.listeningPreview||!track.recording?.final?.audioUrl):playSession&&preview===!me)){
    if(seeking){
     restoredPosition=Math.min(seekTo,length());audio.currentTime=restoredPosition;
    }else if(dubbing)await toggleDubbingPlayback();
    else if(audio.ended)await play(track.id);
    else if(audio.paused)await playTrackAudio();
    else audio.pause();
   }else if(dubbing&&track.recording?.final?.audioUrl)await playDubbingEdition(track.id,track,null,seekTo||0);
   else if(dubbing)await playDubbingListeningPreview(track,seekTo||0,signal);
   else await play(track.id,null,seekTo??(matches()?restoredPosition:0));
  }catch(error){if(scene.isConnected)toast(error.message);}
  finally{busy=false;state.toggle.removeAttribute('aria-busy');paint();}
 }
 state.toggle.onclick=()=>operate();
 state.range.oninput=()=>{scrubbing=true;paint();};
 state.range.onchange=()=>{const to=Number(state.range.value);scrubbing=false;void operate(to);};
 state.range.onpointercancel=state.range.onblur=()=>{scrubbing=false;paint();};
 for(const event of ['timeupdate','play','playing','waiting','stalled','pause','seeking','seeked','loadedmetadata','durationchange','ended','emptied'])audio.addEventListener(event,paint,{signal});
 if(!Number(track.duration)&&scene.closest('#cover-edit-form')){
  scene.setAttribute('data-duration-unknown','');
  coverEditMediaDuration(track.id,signal).then(seconds=>{
   if(signal.aborted)return;
   fileDuration=seconds;paint();
  }).catch(()=>{});
 }
 paint();
}

function refreshListeningCaptions(){listeningPlayback?.paint();}

function listeningBackHTML(fallback){
 return '<a class="text-link listening-back" data-listening-back href="'+fallback+'">'+icon('chevron')+' 돌아가기</a>';
}

function bindListeningPage(region,work){
 const panel=region.querySelector('.work-listening');
 if(!panel)return;
 bindCollaborationConsent(panel,work);
 const back=panel.querySelector('[data-listening-back]');
 back.onclick=event=>{
  const previous=window.navigation?.entries().find(entry=>entry.index===window.navigation.currentEntry.index-1);
  if(previous?.url&&new URL(previous.url).origin===location.origin){event.preventDefault();history.back();}
 };
 const add=panel.querySelector('[data-listening-add]');
 if(add)add.onclick=async()=>{
  if(!me){askLogin();return;}
  if(add.disabled)return;
  const account=me.id;
  add.disabled=true;
  try{
   if(!add.isConnected||account!==me?.id)return;
   await selectPlaylistForItem({kind:work.kind,content_id:work.id,content:work});
  }catch(error){if(add.isConnected)toast(error.message);}
  finally{if(add.isConnected)add.disabled=false;}
 };
 const comment=panel.querySelector('[data-listening-comment]');
 if(comment){
  const form=panel.querySelector('#comment-form,#dubbing-comment-form');
  comment.onclick=()=>{
   const expanded=comment.getAttribute('aria-expanded')!=='true';
   comment.setAttribute('aria-expanded',String(expanded));
   form.classList.toggle('listening-comment-open',expanded);
   if(expanded){form.scrollIntoView({block:'nearest'});form.querySelector('textarea')?.focus({preventScroll:true});}
  };
 }
 const join=panel.querySelector('[data-listening-join]');
 if(join)join.onclick=async()=>{
  if(!me){askLogin();return;}
  if(join.disabled)return;
  const account=me.id,id=encodeURIComponent(work.id);
  join.disabled=true;
  try{
   if(work.kind==='dubbing'){
    const {project}=await api('/api/dubbing/projects/'+id,'GET',undefined,{fresh:true});
    if(!join.isConnected||me?.id!==account)return;
    if(!project.canParticipate)throw new Error('참여할 수 있는 배역이 없거나 모집이 마감되었습니다.');
    if(project.casting?.isRoot||project.casting?.combination){
     const root=encodeURIComponent(project.rootId);
     const casting=await api('/api/dubbing/casting/'+root,'GET',undefined,{fresh:true});
     if(!join.isConnected||me?.id!==account)return;
     const joiningCombination=project.id!==project.rootId;
     const combo=joiningCombination&&casting.combinations.find(item=>item.id===project.id&&item.state!=='complete');
     if(!casting.canStart||joiningCombination&&(!combo||combo.count>=casting.root.roleCount||combo.members.some(member=>member.user_id===account)))
      throw new Error('참여할 수 있는 배역이 없거나 모집이 마감되었습니다.');
     location.hash=playHref('dubbing','join')+'&project='+root+(joiningCombination?'&target='+id:'');
    }else location.hash='dubbing/'+id+'?script=1&join=1';
   }else{
    const {track,duet}=await api('/api/duets/'+id,'GET',undefined,{fresh:true});
    if(!join.isConnected||me?.id!==account||duet.parent_id!==work.id)return;
    location.hash='sing/'+encodeURIComponent(track.id)+'?duet='+id;
   }
  }catch(error){if(join.isConnected&&me?.id===account)toast(error.message);}
  finally{if(join.isConnected)join.disabled=false;}
 };
}

function listeningActionHTML({label,symbol,attributes,extra='',cls=''}) {
 return '<button type="button" class="small-button listening-action '+cls+'" '+attributes+'>'+
  songActionIcon(symbol)+'<span>'+label+'</span>'+extra+'</button>';
}

const collaborationVoiceVersion='collaboration-voice-v1';
const collaborationVoiceText='내 녹음이 포함된 완성 공동작품을 회원 탈퇴 후에도 AIFECT 웹·앱에서 계속 재생하도록 허용합니다.';
function collaborationConsentField(){
 return '<label class="checkbox-line" data-voice-consent><input type="checkbox" name="collaboration_voice_consent" value="'+collaborationVoiceVersion+'"><span>'+collaborationVoiceText+'</span></label>';
}
function collaborationConsentButton(work){
 return work.collaboration?.can_consent?'<button type="button" class="text-link" data-existing-voice-consent>이 작품의 탈퇴 후 음성 이용 동의</button>':'';
}
function bindCollaborationConsent(panel,work){
 const button=panel.querySelector('[data-existing-voice-consent]');
 if(!button)return;
 button.onclick=async()=>{
  if(!confirm('「'+work.title+'」 작품에 한해 동의하시겠습니까?\n'+collaborationVoiceText))return;
  button.disabled=true;
  try{
   await api('/api/collaborations/'+(work.kind==='dubbing'?'dubbing':'duet')+'/'+encodeURIComponent(work.id)+'/voice-consent','PUT',{version:collaborationVoiceVersion});
   work.collaboration.can_consent=false;
   button.remove();toast('이 작품에 대한 동의를 저장했습니다.');
  }catch(error){button.disabled=false;toast(error.message);}
 };
}
function collaborationProfile(person,photo=false,caption=''){
 const withdrawn=person.withdrawn,href=person.profile_id?'#producer/'+encodeURIComponent(person.profile_id):
  person.public_id?'#member/'+encodeURIComponent(person.public_id):'';
 const image=photo?(withdrawn?blindProfileHTML(person,'photo'):avatarImage(person,'producer',false,!!href)):'';
 const name=withdrawn?blindProfileHTML(person,'name'):'<span'+(href?premiumNameAttribute(person.profile_id,person.user_id):'')+'>'+esc(person.name)+'</span>';
 const body=image+'<span class="collaboration-identity">'+name+(caption?'<small>'+esc(caption)+'</small>':'')+'</span>';
 return href?'<a class="collaboration-profile" href="'+esc(href)+'">'+body+'</a>':'<span class="collaboration-profile">'+body+'</span>';
}
function collaborationCast(collaboration){
 const {participants,recruiter}=collaboration;
 const cast=participants.map(p=>collaborationProfile(p,true,[p.recruiter?'모집자':'',...p.roles].filter(Boolean).join(' · '))).join('');
 return '<div class="listening-credit collaboration-cast">'+cast+'</div>'+
  (participants.some(p=>p.recruiter)?'':'<div class="listening-credit">모집자 '+collaborationProfile(recruiter)+'</div>');
}
function coverListeningHTML(t,comments,gifts,count=t.comments){
 const id=esc(t.id),on=liked(t.id);
 const type=t.cover_mode==='duet'?'듀엣':'커버';
 const action=listeningActionHTML;
 const buttons=[
  action({label:'좋아요',symbol:'heart',attributes:'data-like="'+id+'" aria-pressed="'+on+'"',cls:on?'is-active':'',extra:'<span class="sr-only" data-like-count>'+number(t.likes||0)+'</span>'}),
  action({label:'댓글',symbol:'message',attributes:'data-listening-comment aria-controls="comment-form" aria-expanded="false"',cls:'listening-mobile-action'}),
  action({label:'담기',symbol:'plus',attributes:'data-listening-add="'+id+'" aria-haspopup="dialog"'}),
  t.gift_block_reason?'':action({label:'선물',symbol:'gift',attributes:'data-gift="'+id+'" aria-haspopup="dialog"'}),
  action({label:'공유',symbol:'share-2',attributes:'data-song-share="'+id+'" aria-haspopup="dialog"'}),
 ];
 return '<article class="work-listening" data-listening-track="'+id+'">'+listeningBackHTML('#play')+'<section class="listening-hero">'+
  listeningSceneHTML(t.listening_template,trackArtworkPath(t),t.duration)+
  '<div class="listening-work-info"><div class="listening-title"><h1>'+esc(t.title)+'</h1><span>'+type+'</span></div>'+
  (t.collaboration?collaborationCast(t.collaboration):'<div class="listening-credit"><a class="listening-author" href="#producer/'+esc(t.producer_id)+'">'+
   avatarImage({profile_id:t.producer_id,name:t.producer,image_version:t.producer_image_version},'producer',false)+userNickname(t.producer,{profileId:t.producer_id})+'</a></div>')+
  collaborationConsentButton(t)+(t.description?.trim()?'<p class="listening-note">'+esc(t.description)+'</p>':'')+
  (t.duet_joinable?'<div class="listening-participation"><button type="button" class="small-button" data-listening-join>참여하기</button></div>':'')+
  '<div class="listening-actions">'+buttons.join('')+'</div>'+(globalThis.AifectSupport?.reportButton('track',t.id,t.user_id)||'')+'</div></section>'+
  '<div class="listening-detail"><div class="song-main-column">'+songDetailLyricsHTML()+
  '<section class="surface comments-panel"><div class="section-heading"><h2 data-engagement-track="'+id+'">댓글 <span data-engagement-comments>'+number(count||0)+'</span></h2></div>'+songCommentComposerHTML()+
  '<div id="comments" data-track="'+id+'">'+commentsHTML(comments,t)+'</div></section></div>'+
  '<aside class="song-sidebar">'+giftsPanelHTML(gifts,'응원 순위',{track:t})+'</aside></div></article>';
}

function dubbingListeningArtwork(project){
 return project.posterUrl||AifectDubbing.dubbingGenreArtwork(project.script.genres);
}

function dubbingListeningPlayable(project){
 return !!(project.recording?.final?.audioUrl||project.sound?.state==='ready'&&project.sound.audioUrl);
}

function dubbingListeningCues(project){
 if(!project.recording?.final?.audioUrl)return [];
 if(project.recording.final.captions?.length)return project.recording.final.captions;
 const script=project.script,offsets=project.casting?.combination?.offsets||{};
 const text=new Map(script.lines.map(line=>[line.id,line.text]));
 const timeline=AifectListening.dubbingRecordingWindows(script);
 return timeline.lines.map(line=>{
  const offset=offsets[line.id]||0;
  return {id:line.id,start:Math.max(0,line.start+offset),end:Math.min(timeline.duration,line.recordEnd+offset),text:text.get(line.id)};
 }).sort((a,b)=>a.start-b.start);
}

let dubbingListeningObjectUrl=null;
async function playDubbingListeningPreview(project,start,signal){
 if(!dubbingListeningPlayable(project))return;
 if(typeof typedPlaylistPlayback!=='undefined'&&typedPlaylistPlayback)clearTypedPlaylist();
 const serial=++playSerial,id=encodeURIComponent(project.id);
 let url=project.sound.audioUrl,cues=[],temporary=false;
 if(project.casting?.isRoot||project.casting?.combination){
  const detail=await api('/api/dubbing/casting/'+id+'/lines','GET',undefined,{fresh:true,signal});
  const takes=detail.lines.filter(line=>line.audioUrl);
  if(takes.length){
   const sampleRate=32000,ctx=new OfflineAudioContext(2,Math.ceil(detail.duration*sampleRate),sampleRate);
   const mix=async(url,from,until)=>{
    const response=await fetch(url,{credentials:'same-origin',signal});
    if(!response.ok)throw new Error('미리 듣기 음원을 불러오지 못했습니다.');
    const buffer=await ctx.decodeAudioData(await response.arrayBuffer());
    const length=Math.min(until-from,buffer.duration);
    if(length<=0)return;
    const source=ctx.createBufferSource();source.buffer=buffer;
    source.connect(ctx.destination);source.start(from,0,length);
   };
   await mix(detail.backgroundUrl,0,detail.duration);
   for(const line of takes){
    if(serial!==playSerial||signal.aborted)return;
    const offset=detail.offsets[line.id]||0,from=Math.max(0,line.start+offset);
    const until=Math.min(detail.duration,line.recordEnd+offset,from+line.duration);
    await mix(line.audioUrl,from,until);
    cues.push({start:from,end:until,text:line.text});
   }
   const result=await ctx.startRendering();
   if(serial!==playSerial||signal.aborted)return;
   const wav=AifectKaraoke.encodeWav([result.getChannelData(0),result.getChannelData(1)],sampleRate);
   url=URL.createObjectURL(new Blob([wav],{type:'audio/wav'}));
   temporary=true;
  }
 }
 if(serial!==playSerial||signal.aborted){if(temporary)URL.revokeObjectURL(url);return;}
 window.AifectAudioAds?.cancel();countAdListening();audio.pause();void report();
 stopCastingPreview();stopCastingAudio();
 if(temporary){
  if(dubbingListeningObjectUrl)URL.revokeObjectURL(dubbingListeningObjectUrl);
  dubbingListeningObjectUrl=url;
  const release=()=>{
   if(audio.getAttribute('src')===url)return;
   URL.revokeObjectURL(url);
   if(dubbingListeningObjectUrl===url)dubbingListeningObjectUrl=null;
   audio.removeEventListener('emptied',release);
   audio.removeEventListener('loadstart',release);
  };
  audio.addEventListener('emptied',release);
  audio.addEventListener('loadstart',release);
 }
 loadDubbingPlayer(project,start,{url,cues,label:cues.length?'참여 더빙 미리 듣기':'배경 오디오'});
 await toggleDubbingPlayback();
}

function paintSingInheritedStatus(s){
 if(sing!==s)return;
 const status=$('[data-inherited-photo-status]');
 if(!status)return;
 status.hidden=!s.inheritedCoverRequest&&!s.inheritedCoverError;
 status.querySelector('span').textContent=s.inheritedCoverError||'참여할 작품의 커버사진을 확인하고 있습니다.';
 status.querySelector('button').hidden=!s.inheritedCoverError;
}

function loadSingInheritedPhoto(s){
 if(!s.parent||s.inheritedCoverFile)return;
 if(s.inheritedCoverRequest)return s.inheritedCoverRequest;
 const partner=s.data.duet.partner;
 const path=partner.artwork_id?trackArtworkPath(partner):listeningCoverFallback;
 const abort=new AbortController();
 s.inheritedCoverAbort=abort;
 s.inheritedCoverError='';
 const pending=(async()=>{
  try{
   const response=await fetch(path,{credentials:'same-origin',signal:AbortSignal.any([abort.signal,AbortSignal.timeout(12000)])});
   if(!response.ok)throw new Error();
   const blob=await response.blob();
   const file=new File([blob],'작품 커버사진',{type:blob.type});
   await optimizeUploadImage(file,{allowFallback:true});
   if(sing!==s)return;
   s.inheritedCoverFile=file;
   $('#sing-upload-form')?._paintInheritedPhoto?.();
  }catch{
   if(sing===s)s.inheritedCoverError='커버사진을 불러오지 못했습니다. 다시 시도하거나 사용할 사진을 선택해 주세요.';
  }finally{
   if(s.inheritedCoverRequest===pending)s.inheritedCoverRequest=null;
   if(s.inheritedCoverAbort===abort)s.inheritedCoverAbort=null;
   paintSingInheritedStatus(s);
  }
 })();
 s.inheritedCoverRequest=pending;
 paintSingInheritedStatus(s);
 return pending;
}

async function ensureSingListeningPhoto(s){
 if(s.parent&&!s.coverFile&&!s.inheritedCoverFile){
  await loadSingInheritedPhoto(s);
  if(!s.inheritedCoverFile&&sing===s)throw new Error(s.inheritedCoverError||'커버사진을 불러오지 못했습니다.');
 }
}

function bindSingListening(s,scene){
 s.listeningMotion?.abort();
 if(!scene)return;
 const abort=new AbortController(),state=listeningSceneState(scene);
 const motion=bindListeningMotion(scene,state,()=>s.state==='playing',abort.signal);
 s.listeningMotion=abort;
 s.listeningControls={state,motion};
 const stop=()=>{stopPreview();updateTransport();drawLyrics(s.cursor);};
 state.toggle.onclick=()=>{
  if(sing!==s||singBusy(s)||s.modeSwitchPending)return;
  if(s.state==='playing'){stop();return;}
  const start=s.crop?.start||0,end=s.crop?.end??reviewDuration(s);
  void previewMix(s.cursor>=end-.05?start:Math.max(start,s.cursor),end,{fade:!!s.crop});
 };
 const move=()=>{
  if(sing!==s||singBusy(s))return;
  const playing=s.state==='playing',from=Number(state.range.value)+(s.crop?.start||0);
  if(playing)stopPreview();
  s.cursor=from;
  drawLyrics(from);
  if(playing)void previewMix(from,s.crop?.end??reviewDuration(s),{fade:!!s.crop});
 };
 state.range.oninput=()=>state.paint(Number(state.range.value),Number(state.range.max),s.state==='playing',null,true);
 state.range.onchange=move;
 paintSingListening(s,s.cursor);
}

function paintSingListening(s,t){
 if(!s.listeningControls||$('#sing-upload-form')?.hidden)return;
 const start=s.crop?.start||0,end=s.crop?.end??reviewDuration(s);
 const cues=s.data.words||[],index=K().wordAt(cues,t).line,line=cues[index];
 const until=line?.e??line?.w?.at(-1)?.e??cues[index+1]?.s??end;
 const text=line&&t>=line.s&&t<until?line.w.map(word=>word.t).join(' '):'';
 s.listeningControls.state.paint(Math.min(Math.max(0,t-start),end-start),end-start,s.state==='playing',text);
 s.listeningControls.motion();
}

function dubbingListeningHTML(p,gifts){
 const id=esc(p.id),action=listeningActionHTML,on=!!p.community?.liked;
 const canPlay=dubbingListeningPlayable(p),showSave=p.state==='complete'&&!!p.recording?.final?.audioUrl;
 const actions=[
  action({label:'좋아요',symbol:'heart',attributes:'id="dubbing-like" aria-pressed="'+on+'"',cls:on?'is-active':'',extra:'<span class="sr-only" data-like-count>'+number(p.community?.likes||0)+'</span>'}),
  action({label:'댓글',symbol:'message',attributes:'data-listening-comment aria-controls="dubbing-comment-form" aria-expanded="false"',cls:'listening-mobile-action'}),
  action({label:'담기',symbol:'plus',attributes:showSave?'data-listening-add aria-haspopup="dialog"':'disabled title="완성된 더빙을 담을 수 있습니다."'}),
  gifts.gift_block_reason?'':action({label:'선물',symbol:'gift',attributes:'data-dubbing-listening-gift aria-haspopup="dialog"'}),
  action({label:'공유',symbol:'share-2',attributes:'data-dubbing-listening-share aria-haspopup="dialog"'}),
 ];
 const occupied=p.roles.filter(role=>role.claimed||role.participant).length;
 const participation=p.canParticipate?'<div class="listening-participation"><span>참여 '+occupied+'/'+p.roles.length+'개 배역</span>'+
  '<button type="button" class="small-button" data-listening-join>참여하기</button></div>':'';
 const cast=p.collaboration?collaborationCast(p.collaboration):'<div class="listening-credit">'+userNickname(p.ownerName,{userId:p.ownerId})+'</div>';
 const manage='#dubbing/'+id+'?manage=1';
 return '<article class="work-listening">'+listeningBackHTML('#karaoke/dubbing?tab=discover')+
  '<section class="listening-hero">'+listeningSceneHTML(p.listening_template,dubbingListeningArtwork(p),p.duration,canPlay)+
  '<div class="listening-work-info"><div class="listening-title"><h1>'+esc(p.title)+'</h1><span>더빙</span></div>'+
  cast+collaborationConsentButton(p)+(p.listening_description?.trim()?'<p class="listening-note">'+esc(p.listening_description)+'</p>':'')+
  participation+'<div class="listening-actions">'+actions.join('')+'</div><div class="inline-actions listening-work-links">'+
  (p.isOwner?'<a class="text-link" href="'+manage+'">작품 관리</a>':'<button type="button" class="text-link support-report-button" data-support-type="dub_final" data-support-target="'+id+'">신고하기</button>')+
  '<a class="text-link listening-mobile-action" href="'+manage+'">대본 보기</a></div></div></section>'+
  '<div class="listening-detail"><div class="song-main-column">'+dubbingCommunityHTML(p,{listening:true})+'</div>'+
  '<aside class="song-sidebar"><section class="surface song-support-rank" data-dubbing-gift-ranking="'+id+'">'+songSupportRankingHTML(gifts,'작품')+'</section>'+
  songSupportCardsHTML()+'</aside></div></article>';
}

function bindDubbingListeningPage(region,p){
 const panel=region.querySelector('.work-listening');
 if(!panel)return;
 bindCollaborationConsent(panel,p);
 const share=panel.querySelector('[data-dubbing-listening-share]');
 share.onclick=()=>shareWorkByMessage({...p,kind:'dubbing',genres:p.script.genres,artist:p.ownerName});
 const gift=panel.querySelector('[data-dubbing-listening-gift]');
 if(gift)gift.onclick=async()=>{
  if(!me){askLogin();return;}
  if(gift.disabled)return;
  const account=me.id;
  gift.disabled=true;
  try{
   const data=await api('/api/dubbing/projects/'+encodeURIComponent(p.id)+'/gifts','GET',undefined,{fresh:true});
   if(!gift.isConnected||me?.id!==account)return;
   if(data.gift_block_reason)throw new Error(data.gift_block_reason);
   await giftDialog(data.recipient_profile_id,{dubbingId:p.id},true);
  }catch(error){if(gift.isConnected)toast(error.message);}
  finally{if(gift.isConnected)gift.disabled=false;}
 };
 bindDubbingCommunity(p,panel);
}

async function refreshDubbingGiftRanking(id){
 const panel=$('[data-dubbing-gift-ranking]'),account=me?.id;
 if(panel?.dataset.dubbingGiftRanking!==id)return;
 const ticket=panel._readTicket=(panel._readTicket||0)+1;
 try{
  const data=await api('/api/dubbing/projects/'+encodeURIComponent(id)+'/gifts','GET',undefined,{fresh:true});
  if(panel.isConnected&&me?.id===account&&panel._readTicket===ticket)panel.innerHTML=songSupportRankingHTML(data,'작품');
 }catch{/* Keep showing the most recent confirmed ranking. */}
}

function dubbingListeningSettingsHTML(p,{recorder=false}={}){
 const photo=dubbingListeningArtwork(p);
 return '<form class="dubbing-listening-settings" data-dubbing-listening-settings>'+
  (recorder?'':'<h3>감상 화면</h3>')+
  listeningEditorHTML(p.listening_template,photo,workPhotoField(photo),p.duration,recorder||dubbingListeningPlayable(p),{fields:
   '<label class="form-field">한마디 (선택)<textarea name="listening_description" maxlength="1000" rows="2" placeholder="감상 화면에 남길 한마디를 적어 주세요.">'+esc(p.listening_description||'')+'</textarea></label>'})+
  '<p class="form-error" role="alert"></p>'+
  (recorder?'':'<button type="submit" class="small-button">감상 설정 저장</button>')+'</form>';
}

function bindDubbingListeningSettings(form,p,onChange){
 if(!form)return null;
 const scene=bindListeningEditor(form,{template:p.listening_template,photos:p.scene_photos,photo:dubbingListeningArtwork(p),onTemplate:onChange,onPhotoChange:onChange,onScenes:onChange});
 form.elements.listening_description.oninput=()=>onChange?.();
 const submit=async(fields=new FormData(form))=>{
  if(form._photoPending)throw new Error('커버사진을 확인하고 있습니다. 잠시 뒤 다시 저장해 주세요.');
  const note=fields.get('listening_description')||'';
  if(!form._scenesChanged&&!form._photo&&note===p.listening_description&&(!form._listeningTemplate||form._listeningTemplate===p.listening_template))return;
  const route='/api/dubbing/projects/'+encodeURIComponent(p.id);
  const photos=form._scenesChanged?await form._scenePayload():undefined;
  const version=form._photo?await stageWorkPhoto(route+'/poster',form._photo):undefined;
  const {project}=await api(route+'/listening','PUT',{revision:p.revision,listening_template:form._listeningTemplate,listening_description:note,scene_photos:photos,work_photo_version:version});
  Object.assign(p,project);form._scenesChanged=false;
  if(version){form.querySelector('.work-photo-preview').dataset.savedSrc=p.posterUrl;form._clearWorkPhoto();}
  if(typeof markMyWorkChanged==='function')markMyWorkChanged('dubbing:'+p.id);
  if(current?.kind==='dubbing'&&current.id===p.id){
   current.posterUrl=p.posterUrl;renderPlayerActions(current);
  }
 };
 form._saveListening=submit;
 form.onsubmit=busyForm(form,async fields=>{await submit(fields);toast('감상 설정을 저장했습니다.');});
 return scene;
}

function bindDubbingListeningSettingsPreview(scene,p){
 if(!scene||!dubbingListeningPlayable(p))return;
 const state=listeningSceneState(scene),abort=new AbortController(),signal=abort.signal;
 const isCurrent=()=>current?.id===p.id&&current.kind==='dubbing';
 const isPlaying=()=>isCurrent()&&!audio.paused&&!audio.ended;
 scene._sceneTime=()=>isCurrent()?audio.currentTime:0;
 const cadence=bindListeningMotion(scene,state,isPlaying,signal);
 const cues=dubbingListeningCues(p);
 const paint=()=>{
  if(!scene.isConnected){abort.abort();return;}
  const position=isCurrent()?audio.currentTime:0;
  const cue=(current?.listeningCues||cues).find(line=>position>=line.start&&position<line.end);
  state.paint(position,p.duration,isPlaying(),isCurrent()?cue?.text:'');
  cadence();
 };
 const observer=new MutationObserver(()=>{if(!scene.isConnected)abort.abort();});
 observer.observe($('#main'),{childList:true,subtree:true});
 signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
 const run=async to=>{
  try{
   if(isCurrent()){
    if(to===undefined)await toggleDubbingPlayback();
    else audio.currentTime=to;
   }else if(p.recording?.final?.audioUrl)await playDubbingEdition(p.id,p,null,to||0);
   else await playDubbingListeningPreview(p,to||0,signal);
  }catch(error){if(scene.isConnected)toast(error.message);}
 };
 state.toggle.onclick=()=>run();
 state.range.onchange=()=>run(Number(state.range.value));
 for(const event of ['timeupdate','play','pause','seeked','ended','emptied'])audio.addEventListener(event,paint,{signal});
 paint();
}
