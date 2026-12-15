function trackEditorTitle(index,title){
 return `<span class="upload-step" aria-hidden="true">${String(index).padStart(2,'0')}</span>${title}`;
}
function trackEditorNav(titles){
 return `<details class="track-editor-jump" open><summary>입력 항목 이동</summary><nav class="track-editor-nav" aria-label="입력 항목">${titles.map((title,i)=>title?
  `<button type="button" data-editor-jump="${i+1}"><span>${trackEditorTitle(i+1,title)}</span><small data-section-state></small></button>`:'').join('')}</nav></details>`;
}
function trackEditorSection(index,title,body,summary=null){
 const heading=trackEditorTitle(index,title),id='track-section-'+index;
 if(summary!==null)return `<details class="track-editor-section" id="${id}" data-editor-section${index===1?' open':''}><summary><span class="track-section-title">${heading}</span><small data-editor-summary>${esc(summary)}</small></summary><div class="track-section-body">${body}</div></details>`;
 return `<section class="track-editor-section" id="${id}" data-editor-section><h2 tabindex="-1">${heading}</h2>${body}</section>`;
}
function trackConsentSettingHTML({id,title,checkbox,details,required=false}){
 return `<div class="track-consent-setting">
  <label class="track-consent-label">${checkbox}<span><strong id="${id}-label">${title}</strong> <small class="track-consent-kind${required?' track-consent-required':''}">(${required?'필수':'선택'})</small></span></label>
  <button type="button" class="track-consent-toggle" aria-expanded="false" aria-controls="${id}" aria-labelledby="${id}-toggle ${id}-label">
   <span id="${id}-toggle">상세보기</span>${icon('chevron',12)}
  </button>
  <div class="track-consent-details" id="${id}" hidden>${details}</div>
 </div>`;
}
function trackEditorActions(upload){
 return `<footer class="track-editor-actions" data-editor-actions>
  <p class="track-action-state" role="status" data-editor-state></p>
  <div class="upload-progress" hidden><progress aria-label="파일 전송 진행률" max="100"></progress><p role="status"></p></div>
  <div class="track-action-buttons">${upload?'':`<button type="button" class="small-button" data-check-save hidden>저장 상태 확인</button><button type="button" class="small-button" data-editor-cancel>취소</button>`}
  <button type="submit" class="primary-button"${upload?' id="upload-submit"':' disabled'}>${upload?'음원 등록':'변경사항 저장'}</button></div>
 </footer>`;
}
function trackEditorDescription(value=''){
 return `<label class="form-field track-counted"><span>곡 소개 <small class="upload-optional">선택</small></span><textarea name="description" maxlength="4000" aria-describedby="track-description-count" placeholder="곡을 만든 계기나 가사에 담은 이야기를 소개해 주세요.">${esc(value||'')}</textarea><small id="track-description-count" data-editor-count></small></label>`;
}
function trackEditorTitleField(value=''){
 return `<div class="track-counted">${formField(`<span>곡 제목${uploadRequiredMark}</span>`,'title','text',value,'required maxlength="120" placeholder="곡 제목을 입력해 주세요" aria-describedby="track-title-count"')}<small id="track-title-count" data-editor-count></small></div>`;
}
function trackEditorFilePicker(input,label){
 return `<span class="track-file-picker small-button"><span data-file-pick-label aria-hidden="true">${label}</span>${input}</span>`;
}
function trackAudioField(name,label,help,{required=false}={}){
 const input=`<input name="${name}" type="file" accept=".wav,.flac,.mp3" aria-label="${label}" aria-describedby="${name}-help" ${required?'required':''}>`;
 return `<div class="track-audio-field" data-track-file>
 <label class="form-field"><span>${label}${required?uploadRequiredMark:''}</span>${trackEditorFilePicker(input,'파일 선택')}<small class="field-help" id="${name}-help">${help}</small></label>
 <div class="track-file-selection"><p data-file-info class="track-file-info" hidden></p><button type="button" class="text-link" data-clear-track-file hidden>선택 해제</button></div>
 ${trackPreviewHTML(label+' 미리듣기')}
 <p class="field-help" data-file-note role="status"></p></div>`;
}
function trackPreviewHTML(label,src=''){
 return `<div class="upload-preview" data-upload-preview role="group" aria-label="${esc(label)}" ${src?'':'hidden'}>
  <audio preload="metadata" hidden${src?` src="${esc(src)}"`:''}></audio>
  <button type="button" data-preview-toggle aria-label="미리듣기 재생">${icon('play',20)}</button>
  <span data-preview-current>0:00</span>
  <input type="range" data-preview-seek aria-label="재생 위치" min="0" max="0" step="0.01" value="0" disabled>
  <span data-preview-duration>0:00</span>
  <button type="button" data-preview-mute aria-label="음소거" aria-pressed="false">${icon('volume',17)}</button>
  <input type="range" data-preview-volume aria-label="볼륨" min="0" max="1" step="0.01" value="1">
 </div>`;
}
function bindTrackPreview(player,note,{retry=false}={}){
 const media=player.querySelector('audio');
 const toggle=player.querySelector('[data-preview-toggle]'),seek=player.querySelector('[data-preview-seek]');
 const currentTime=player.querySelector('[data-preview-current]'),duration=player.querySelector('[data-preview-duration]');
 const mute=player.querySelector('[data-preview-mute]'),volume=player.querySelector('[data-preview-volume]');
 const AudioContextClass=window.AudioContext||window.webkitAudioContext;
 let previousVolume=1,context,gain;
 media.volume=.5;
 const needsGain=media.volume!==.5;
 media.volume=1;
 function paintTime(){
  const seconds=Number.isFinite(media.duration)?media.duration:0;
  seek.max=String(seconds);seek.disabled=!seconds;seek.value=String(media.currentTime);
  seek.style.setProperty('--range-fill',(seconds?media.currentTime/seconds*100:0)+'%');
  seek.setAttribute('aria-valuetext',time(media.currentTime)+' / '+time(seconds));
  currentTime.textContent=time(media.currentTime);duration.textContent=time(seconds);
 }
 function paintPlayback(){
  const playing=!media.paused&&!media.ended;
  toggle.disabled=!retry&&!!media.error;
  toggle.innerHTML=icon(playing?'pause':'play',20);
  toggle.setAttribute('aria-label',retry&&media.error?'재생 재시도':playing?'미리듣기 일시정지':'미리듣기 재생');
 }
 function setVolume(level){
  volume.value=String(level);if(level>0)previousVolume=level;
  if(gain)gain.gain.value=level;
  else if(!needsGain)media.volume=level;
  media.muted=level===0;
  volume.style.setProperty('--range-fill',level*100+'%');
  volume.setAttribute('aria-valuetext',Math.round(level*100)+'%');
  mute.innerHTML=icon(level===0?'volume-off':'volume',17);
  mute.setAttribute('aria-pressed',String(level===0));
 }
 toggle.onclick=async()=>{
  if(!media.paused){media.pause();return;}
  try{
   if(retry&&media.error)media.load();
   if(retry)note.textContent='';
   if(needsGain&&AudioContextClass){
    if(!context){context=new AudioContextClass();gain=context.createGain();context.createMediaElementSource(media).connect(gain).connect(context.destination);setVolume(Number(volume.value));}
    await Promise.all([context.resume(),media.play()]);
   }else await media.play();
  }catch{note.textContent='음원을 재생하지 못했습니다. 파일을 확인해 주세요.';}
 };
 seek.oninput=()=>{media.currentTime=Number(seek.value);paintTime();};
 volume.oninput=()=>setVolume(Number(volume.value));
 mute.onclick=()=>setVolume(Number(volume.value)===0?previousVolume:0);
 for(const event of ['loadedmetadata','durationchange','timeupdate','emptied'])media.addEventListener(event,paintTime);
 for(const event of ['play','pause','ended','emptied','loadstart','error'])media.addEventListener(event,paintPlayback);
 if(retry)media.addEventListener('error',()=>{note.textContent='음원을 재생하지 못했습니다. 재생 버튼을 눌러 다시 시도해 주세요.';});
 setVolume(1);paintTime();paintPlayback();
 return ()=>{media.pause();if(context)void context.close().catch(()=>{});};
}
const trackAudioExtension=file=>file?.name.split('.').pop().toLowerCase();
function trackAudioError(file,original){
 if(!file?.size||original&&file.size<100||file.size>80*1024*1024||!['wav','flac','mp3'].includes(trackAudioExtension(file)))
  return `80MB 이하 WAV·FLAC·MP3 ${original?'음원':'반주'} 파일을 선택해 주세요.`;
 return '';
}
async function trackWavDuration(file){
 const header=new DataView(await file.slice(0,65536).arrayBuffer());
 if(header.byteLength<44||header.getUint32(0)!==0x52494646||header.getUint32(8)!==0x57415645)return 0; // RIFF/WAVE
 let bytesPerSecond=0;
 for(let offset=12;offset+8<=header.byteLength;){
  const type=header.getUint32(offset),size=header.getUint32(offset+4,true),body=offset+8;
  if(type===0x666d7420&&size>=16&&body+16<=header.byteLength){ // fmt
   const format=header.getUint16(body,true),sampleRate=header.getUint32(body+4,true),blockSize=header.getUint16(body+12,true);
   if(format===1||format===3)bytesPerSecond=sampleRate*blockSize;
  }
  if(type===0x64617461&&bytesPerSecond&&size<=file.size-body)return size/bytesPerSecond; // data
  offset=body+size+(size%2);
 }
 return 0;
}
function trackAudioDuration(url,signal){
 return new Promise(resolve=>{
  const probe=new Audio();
  const finish=()=>{
   clearTimeout(timer);signal.removeEventListener('abort',finish);
   probe.onloadedmetadata=probe.onerror=null;
   const value=probe.duration;probe.removeAttribute('src');probe.load();
   resolve(Number.isFinite(value)&&value>0?value:0);
  };
  const timer=setTimeout(finish,5000);
  probe.onloadedmetadata=probe.onerror=finish;signal.addEventListener('abort',finish,{once:true});
  probe.preload='metadata';probe.src=url;probe.load();
 });
}
function bindTrackAudio(input){
 const region=input.closest('[data-track-file]'),form=input.form,preview=region.querySelector('audio');
 const note=region.querySelector('[data-file-note]'),info=region.querySelector('[data-file-info]'),clear=region.querySelector('[data-clear-track-file]');
 const player=region.querySelector('[data-upload-preview]'),dispose=bindTrackPreview(player,note);
 const original=input.name==='audio';
 let file=null,url='',pending=null,dispatching=false;
 preview.addEventListener('error',()=>{
  if(file&&preview.error){note.textContent='이 브라우저에서 선택한 파일을 미리 듣지 못했습니다.';}
 });
 const restore=()=>{
  const transfer=new DataTransfer();if(file)transfer.items.add(file);input.files=transfer.files;
 };
 const notify=()=>form.dispatchEvent(new Event('track-editor-change'));
 function commit(next,nextURL='',seconds=0){
  preview.pause();preview.removeAttribute('src');preview.load();if(url)URL.revokeObjectURL(url);
  file=next;url=nextURL;input._trackDuration=seconds;restore();
  player.hidden=!url;info.hidden=clear.hidden=!file;
  region.querySelector('[data-file-pick-label]').textContent=file?'파일 변경':'파일 선택';
  if(file){
   preview.src=url;
   info.textContent=[file.name,trackAudioExtension(file).toUpperCase(),(file.size/1048576).toFixed(2)+' MB',seconds?time(seconds):'재생 시간 확인 불가'].join(' · ');
  }
  note.textContent='';
  dispatching=true;input.dispatchEvent(new Event('change',{bubbles:true}));dispatching=false;
 }
 async function select(next){
  if(!next||form._busy)return;
  pending?.abort();pending=null;
  const error=trackAudioError(next,original);
  if(error){note.textContent=error;region.removeAttribute('data-file-pending');notify();return;}
  const controller=pending=new AbortController(),candidate=URL.createObjectURL(next);
  region.setAttribute('data-file-pending','');note.textContent='파일을 확인하고 있습니다.';notify();
  const known=trackAudioExtension(next)==='wav'?await trackWavDuration(next).catch(()=>0):0;
  const seconds=known||(!controller.signal.aborted&&await trackAudioDuration(candidate,controller.signal));
  if(controller.signal.aborted){URL.revokeObjectURL(candidate);return;}
  pending=null;region.removeAttribute('data-file-pending');
  if(original&&seconds&&(seconds<5||seconds>1200)){
   URL.revokeObjectURL(candidate);note.textContent='재생 시간이 5초~20분인 음원을 선택해 주세요.';
  }else{
   commit(next,candidate,seconds);
   if(!seconds)note.textContent='이 브라우저에서 재생 시간을 확인하지 못했습니다.';
  }
  notify();
 }
 input.addEventListener('change',e=>{
  if(dispatching)return;
  e.stopImmediatePropagation();const picked=input.files[0];restore();void select(picked);
 },true);
 clear.onclick=()=>{pending?.abort();pending=null;region.removeAttribute('data-file-pending');commit(null);notify();input.focus();};
 input._clearTrackFile=()=>commit(null);
 function drag(e){
  if(!e.dataTransfer?.types.includes('Files'))return;
  e.preventDefault();region.toggleAttribute('data-file-hover',e.type==='dragover'&&!input.disabled);
  if(e.type==='drop'&&!input.disabled)void select(e.dataTransfer.files[0]);
 }
 if(original)for(const event of ['dragover','dragleave','drop'])region.addEventListener(event,drag);
 const restored=input.files[0];if(restored){restore();void select(restored);}
 registerRouteCleanup(()=>{pending?.abort();dispose();preview.removeAttribute('src');preview.load();if(url)URL.revokeObjectURL(url);});
}
function revealTrackEditorField(field){
 for(let node=field?.parentElement;node;node=node.parentElement){
  if(node.tagName==='DETAILS')node.open=true;
  if(node.matches('.track-editor-workspace'))break;
 }
}
function bindTrackEditorUI(form){
 const rail=form.querySelector('.track-editor-rail'),footer=form.querySelector('[data-editor-actions]');
 for(const button of form.querySelectorAll('.track-consent-toggle')){
  const panel=form.querySelector('#'+button.getAttribute('aria-controls'));
  button.addEventListener('click',()=>{
   const expanded=panel.hidden;
   panel.hidden=!expanded;
   button.setAttribute('aria-expanded',String(expanded));
  });
 }
 const upload=form.id==='upload-form';
 const nav=[...rail.querySelectorAll('[data-editor-jump]')],sections=nav.map(button=>form.querySelector('#track-section-'+button.dataset.editorJump));
 const jump=rail.querySelector('.track-editor-jump'),mobile=matchMedia('(max-width:800px)');
 const syncJump=()=>{jump.open=!mobile.matches;};
 syncJump();mobile.addEventListener('change',syncJump);
 const player=$('.player'),header=$('.topbar');
 const top=()=>Math.max(0,header?.getBoundingClientRect().bottom||0);
 const mark=index=>nav.forEach((button,i)=>{if(i===index)button.setAttribute('aria-current','location');else button.removeAttribute('aria-current');});
 nav.forEach((button,index)=>{button.onclick=()=>{
  const target=sections[index];
  if(target.tagName==='DETAILS')target.open=true;
  const offset=window.scrollY+target.getBoundingClientRect().top-top()-12;
  window.scrollTo({top:offset,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  target.querySelector('h2,summary')?.focus({preventScroll:true});
  mark(index);
 };});
 function geometry(){
  const bottom=player?.offsetHeight?player.offsetHeight+Math.max(0,parseFloat(getComputedStyle(player).bottom)||0):0;
  form.style.setProperty('--editor-top',top()+12+'px');
  form.style.setProperty('--editor-player',bottom+'px');
 }
 let frame=0;
 function active(){
  frame=0;
  const line=top()+72,scroller=document.scrollingElement;
  let visible=-1;
  sections.forEach((section,i)=>{if(section.getBoundingClientRect().top<=line)visible=i;});
  if(window.scrollY>0&&scroller.scrollHeight-window.scrollY-window.innerHeight<=3)visible=sections.length-1;
  mark(visible);
 }
 const onScroll=()=>{if(!frame)frame=requestAnimationFrame(active);};
 const onResize=()=>{geometry();onScroll();};
 const resize=new ResizeObserver(onResize);
 for(const element of [form,header,player])if(element)resize.observe(element);
 window.addEventListener('scroll',onScroll,{passive:true});window.addEventListener('resize',onResize);
 const onPreview=e=>{
  if(e.target.tagName!=='AUDIO'||e.target.paused)return;
  pauseTrackPreviews(e.target);
  ++playSerial;window.AifectAudioAds?.cancel();audio.pause();
 };
 const pauseTrackPreviews=except=>{for(const media of form.querySelectorAll('audio'))if(media!==except)media.pause();};
 const onPlayer=()=>pauseTrackPreviews();
 form.addEventListener('play',onPreview,true);audio.addEventListener('play',onPlayer);
 if(upload)window.addEventListener('aifect-ad-start',onPlayer);
 form.addEventListener('toggle',e=>{
  if(!e.target.open&&e.target.tagName==='DETAILS')for(const media of e.target.querySelectorAll('audio'))media.pause();
  onScroll();
 },true);
 form.addEventListener('invalid',e=>revealTrackEditorField(e.target),true);
 registerRouteCleanup(()=>{
  resize.disconnect();cancelAnimationFrame(frame);mobile.removeEventListener('change',syncJump);
  window.removeEventListener('scroll',onScroll);window.removeEventListener('resize',onResize);audio.removeEventListener('play',onPlayer);
  if(upload)window.removeEventListener('aifect-ad-start',onPlayer);
 });
 const counts=[...form.querySelectorAll('.track-counted')].map(field=>[field.querySelector('input,textarea'),field.querySelector('[data-editor-count]')]);
 for(const input of form.querySelectorAll('[data-track-file] input[type=file]'))bindTrackAudio(input);
 const registered=form.querySelector('[data-registered-preview]');
 if(registered)registerRouteCleanup(bindTrackPreview(registered.querySelector('[data-upload-preview]'),registered.querySelector('[data-file-note]'),{retry:true}));
 const update=()=>{
  for(const [input,count] of counts)count.textContent=input.value.length.toLocaleString()+' / '+input.maxLength.toLocaleString()+'자';
  form._updateEditorState?.();
 };
 form._lockWorkspace=locked=>{
  rail.inert=locked;
  if(upload){
   for(const section of sections.slice(0,-1))section.inert=locked;
   form.querySelector('[data-upload-consent-all]').disabled=locked;
   form.querySelector('[data-upload-consents]').inert=locked;
  }else form.querySelector('.track-editor-fields').inert=locked;
  const cancel=footer.querySelector('[data-editor-cancel]');if(cancel)cancel.disabled=locked;
  update();
 };
 for(const event of ['input','change','track-editor-change'])form.addEventListener(event,update);
 form._updateWorkspace=update;
 onResize();update();
}
