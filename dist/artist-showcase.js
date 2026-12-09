const artistSettingsTabs=[['basic','기본 정보'],['featured','대표 콘텐츠'],['social','SNS 링크']];

function artistSettingsTabList(tabs=artistSettingsTabs,label='아티스트 설정',prefix='as'){
 return `<div class="artist-settings-tabs" role="tablist" aria-label="${label}">`+tabs.map(([key,title])=>
  `<button type="button" role="tab" id="${prefix}-tab-${key}" aria-controls="${prefix}-${key}" data-settings-tab="${key}">${title}</button>`).join('')+'</div>';
}
function artistSettingsPanel(key,body,prefix='as'){
 return `<section class="artist-settings-panel" id="${prefix}-${key}" role="tabpanel" aria-labelledby="${prefix}-tab-${key}"${key==='basic'?'':' hidden'}>${body}</section>`;
}

function artistModePreview(mode){
 const gallery=`<g fill="#45566c"><rect x="44" y="46" width="43" height="43" rx="4"/><rect x="121" y="46" width="43" height="43" rx="4"/></g>
  <path fill="#78849b" d="m45 79 17-19 17 15v13H48q-3 0-3-3zm87-4 16-18 15 16v12q0 3-3 3h-28z"/>
  <rect x="75" y="38" width="58" height="58" rx="5" fill="#a5b0c5"/><circle cx="117" cy="52" r="6" fill="#e7d4bb"/>
  <path d="m76 78 20-21 18 19 8-9 10 12v12q0 4-4 4H80q-4 0-4-4z" fill="#536777"/>
  <path d="m30 63-5 5 5 5m148-10 5 5-5 5" fill="none" stroke="#aab5c5" stroke-width="2"/>
  <rect x="93" y="102" width="10" height="3" rx="1.5" fill="#b9b7d7"/><g fill="#596577"><circle cx="109" cy="103.5" r="1.5"/><circle cx="115" cy="103.5" r="1.5"/></g>`;
 const video=`<rect x="48" y="38" width="112" height="63" rx="5" fill="#43536b"/>
  <path d="m49 85 32-32 22 22 15-12 41 29v4q0 4-4 4H53q-4 0-4-4z" fill="#324051"/>
  <circle cx="104" cy="69" r="12" fill="#17202c"/><path d="m101 63 9 6-9 6z" fill="#e3e8ef"/>
  <path d="M55 95h98" stroke="#6c798b" stroke-width="2"/><path d="M55 95h31" stroke="#d4c6e6" stroke-width="2"/>`;
 return `<svg class="artist-mode-preview" viewBox="0 0 208 116" aria-hidden="true" focusable="false">
  <rect width="208" height="116" rx="6" fill="#192330"/>
  <circle cx="26" cy="20" r="10" fill="#56667a"/><circle cx="26" cy="17" r="3" fill="#ccd4dc"/><path d="M20 25q1-8 6-6 5-2 6 6" fill="#ccd4dc"/>
  <rect x="43" y="14" width="49" height="4" rx="2" fill="#c1cad6"/><rect x="43" y="23" width="32" height="3" rx="1.5" fill="#788698"/>
  ${mode==='gallery'?gallery:video}<path d="M14 111h180" stroke="#35414e"/>
 </svg>`;
}
function artistModeCard(mode,title,description,selected){
 return `<button type="button" class="artist-mode" data-feature-mode="${mode}" aria-pressed="${selected===mode}">
  ${artistModePreview(mode)}<span class="artist-mode-copy"><strong>${title}</strong><span>${description}</span></span>
  <span class="artist-mode-check" aria-hidden="true">${icon('check',14)}</span></button>`;
}
function artistVideoField(value='',featured=false,hidden=false){
 return `<div class="artist-video-field" data-video-fields ${hidden?'hidden':''}>
  <label class="form-field">유튜브 영상 URL<input type="url" inputmode="url" data-video-url value="${esc(value)}" placeholder="https://www.youtube.com/watch?v=…" aria-describedby="${featured?'artist-url-help ':''}artist-url-error"></label>
  ${featured?'<p id="artist-url-help">대표로 표시할 유튜브 영상의 주소를 입력해 주세요.</p>':''}
  <p class="form-error" id="artist-url-error" role="alert"></p><div data-video-preview role="status"></div></div>`;
}
function artistMediaEditorHTML(showcase){
 const mode=showcase.featured_type, featured=showcase.videos.find(v=>v.id===showcase.featured_video_id);
 return artistSettingsPanel('featured',`<div class="artist-modes" role="group" aria-label="대표 콘텐츠 유형">
  ${artistModeCard('gallery','갤러리 슬라이드','등록된 사진을 슬라이드로 표시',mode)}
  ${artistModeCard('video','유튜브 대표 영상','유튜브 영상 한 편을 표시',mode)}</div>
  ${artistVideoField(featured?.url,true,mode!=='video')}`)+artistSettingsPanel('social',profileSocialFields(showcase.social_links));
}
const artistVideoThumb=v=>`<img src="${esc(v.thumbnail_url)}" alt="" decoding="async">`;
const artistShowcaseDraft=state=>({...state,videos:state.videos.map(({id,display_title})=>({id,display_title}))});

function mountArtistVideoField(form,aid,videos,signal,adding=false){
 const fields=form.querySelector('[data-video-fields]'),url=fields.querySelector('input');
 const error=fields.querySelector('[role=alert]'),preview=fields.querySelector('[data-video-preview]');
 let timer,lookup,selected=null;
 function clear(){
  clearTimeout(timer);selected=null;preview.replaceChildren();error.textContent='';url.removeAttribute('aria-invalid');
 }
 function invalid(message){
  error.textContent=message;url.setAttribute('aria-invalid','true');
 }
 async function resolve(required=false){
  clearTimeout(timer);
  const value=url.value.trim(),id=AifectProfileLinks.parseLoungeVideo(value)?.id;
  if(!id){if(value||required)invalid('올바른 유튜브 영상 주소를 입력해 주세요.');return null;}
  const existing=videos.find(v=>v.id===id);
  if(adding&&existing){invalid('이미 등록된 영상입니다.');return null;}
  const current=()=>!signal.aborted&&!fields.hidden&&value===url.value.trim();
  try{
   if(!existing&&lookup?.id!==id){
    lookup={id,promise:api('/api/artists/'+encodeURIComponent(aid)+'/fanpage/youtube?id='+encodeURIComponent(id),'GET',undefined,{signal,fresh:true})};
   }
   const video=existing||(await lookup.promise).video;
   if(!current())return null;
   error.textContent='';url.removeAttribute('aria-invalid');
   if(selected?.id!==id&&!fields.closest('[hidden]')){
    preview.innerHTML=`<div class="artist-video-summary">${artistVideoThumb(video)}<strong>${esc(video.display_title||video.original_title)}</strong>
     ${adding?'<button type="button" class="small-button" data-add-video>영상 추가</button>':''}</div>`;
   }
   selected=video;return video;
  }catch(err){
   if(lookup?.id===id)lookup=null;
   if(current())invalid(err.message);
   return null;
  }
 }
 function update(){
  clear();
  if(!fields.hidden&&url.value.trim())timer=setTimeout(()=>void resolve(),220);
 }
 url.oninput=update;
 signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
 return {fields,url,update,resolve,get selected(){return selected;}};
}

function bindSettingsTabs(modal,onActivate){
 const buttons=[...modal.querySelectorAll('[data-settings-tab]')],count=buttons.length;
 const chooseTab=(key,focus=false)=>{
  for(const b of buttons){
   const selected=b.dataset.settingsTab===key;
   b.setAttribute('aria-selected',String(selected));b.tabIndex=selected?0:-1;
   modal.querySelector('#'+b.getAttribute('aria-controls')).hidden=!selected;
   if(selected&&focus)b.focus();
  }
  modal.querySelector('.artist-settings-body').scrollTop=0;
 };
 const activate=(button,focus=false)=>{
  const key=button.dataset.settingsTab;chooseTab(key,focus);onActivate?.(key);
 };
 for(const [i,b] of buttons.entries()){
  b.onclick=()=>activate(b);
  b.onkeydown=e=>{
   const indices={ArrowLeft:(i+count-1)%count,ArrowRight:(i+1)%count,Home:0,End:count-1};
   if(!Object.hasOwn(indices,e.key))return;
   e.preventDefault();activate(buttons[indices[e.key]],true);
  };
 }
 chooseTab('basic');
 return chooseTab;
}
function confirmSettingsDiscard(modal,discard){
 if(modal.querySelector('.directory-discard'))return;
 const restoreFocus=document.activeElement,controls=[...modal.children].filter(el=>!el.inert);
 const confirmation=document.createElement('div');
 confirmation.className='directory-discard';confirmation.setAttribute('role','alertdialog');confirmation.setAttribute('aria-label','저장하지 않은 변경 사항');
 confirmation.innerHTML='<p>저장하지 않은 변경 사항이 있습니다. 저장하지 않고 닫을까요?</p><div><button type="button" class="small-button" data-keep-editing>계속 수정</button><button type="button" class="small-button" data-discard>저장 없이 닫기</button></div>';
 controls.forEach(el=>el.inert=true);modal.append(confirmation);
 const keep=confirmation.querySelector('[data-keep-editing]');
 keep.onclick=()=>{controls.forEach(el=>el.inert=false);confirmation.remove();(modal.contains(restoreFocus)?restoreFocus:modal.querySelector('.dialog-close')).focus();};
 confirmation.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();keep.click();}};
 confirmation.querySelector('[data-discard]').onclick=discard;
 keep.focus();
}

function mountArtistMediaEditor(modal,aid,stored,signal){
 const form=modal.querySelector('form');
 const field=mountArtistVideoField(form,aid,stored.videos,signal);
 let mode=stored.featured_type;
 const chooseTab=bindSettingsTabs(modal,key=>{if(key==='featured')field.update();});
 const cards=[...form.querySelectorAll('[data-feature-mode]')];
 for(const card of cards)card.onclick=()=>{
  if(mode===card.dataset.featureMode)return;
  mode=card.dataset.featureMode;
  for(const b of cards)b.setAttribute('aria-pressed',String(b===card));
  field.fields.hidden=mode!=='video';field.update();
 };
 return {
  dirty:()=>JSON.stringify([mode,mode==='video'?field.url.value:'',...Array.from(form.querySelectorAll('[data-social-field]'),f=>f.value)]),
  async validate(){
   const state={...stored,featured_type:mode};
   if(mode==='video'){
    const video=await field.resolve(true);
    if(!video){chooseTab('featured');return null;}
    state.featured_video_id=video.id;
    if(!stored.videos.some(v=>v.id===video.id))state.videos=[...stored.videos,{...video,display_title:''}];
   }
   try{state.social_links=readProfileSocial(form);}catch(err){chooseTab('social');throw err;}
   return artistShowcaseDraft(state);
  }
 };
}

function mountArtistVideoManager(form,aid,stored,signal){
 const state={...stored,videos:stored.videos.map(v=>({...v}))};
 const field=mountArtistVideoField(form,aid,state.videos,signal,true);
 const action=(attr,label,disabled=false)=>`<button type="button" class="small-button" ${attr} ${disabled?'disabled':''}>${label}</button>`;
 function paintVideos(){
  form.querySelector('[data-video-list]').innerHTML=state.videos.map((v,i)=>`<article class="artist-managed-video" data-edit-video="${esc(v.id)}">
   ${artistVideoThumb(v)}<div><strong>${esc(v.original_title)}</strong>
   <label class="form-field">표시 제목<input data-display-title maxlength="200" value="${esc(v.display_title)}" placeholder="${esc(v.original_title)}"></label>
   <div class="artist-video-actions">${action('data-video-up aria-label="위로 이동"','위로',i===0)}${action('data-video-down aria-label="아래로 이동"','아래로',i===state.videos.length-1)}${action('data-video-feature aria-pressed="'+(state.featured_video_id===v.id)+'"',state.featured_video_id===v.id?'대표 영상':'대표 지정')}${action('data-video-delete','삭제')}</div></div></article>`).join('')||'<p class="fan-empty">아직 등록된 영상이 없습니다.</p>';
 }
 form.addEventListener('input',e=>{
  if(e.target.matches('[data-display-title]')){
   state.videos.find(v=>v.id===e.target.closest('[data-edit-video]').dataset.editVideo).display_title=e.target.value;
  }
 });
 form.addEventListener('click',e=>{
  const b=e.target.closest('button[type=button]');if(!b||form._busy)return;
  const row=b.closest('[data-edit-video]'),index=row?state.videos.findIndex(v=>v.id===row.dataset.editVideo):-1;
  if(b.hasAttribute('data-add-video')&&field.selected){
   state.videos.push({...field.selected,display_title:''});field.url.value='';field.update();
  }else if(index>=0&&b.hasAttribute('data-video-feature')){
   state.featured_video_id=row.dataset.editVideo;state.featured_type='video';
  }else if(index>=0&&b.hasAttribute('data-video-delete')){
   state.videos.splice(index,1);
   if(state.featured_video_id===row.dataset.editVideo){state.featured_video_id='';state.featured_type='gallery';}
  }else if(index>=0&&(b.hasAttribute('data-video-up')||b.hasAttribute('data-video-down'))){
   const next=index+(b.hasAttribute('data-video-up')?-1:1);
   if(next<0||next>=state.videos.length)return;
   [state.videos[index],state.videos[next]]=[state.videos[next],state.videos[index]];
  }else return;
  paintVideos();
 });
 paintVideos();
 return {dirty:()=>JSON.stringify([state,field.url.value]),validate(){
  if(field.url.value.trim())throw Error('확인한 영상을 추가하거나 입력한 URL을 지워 주세요.');
  return artistShowcaseDraft(state);
 }};
}

function artistVideoCard(v,placement){
 const title=esc(v.display_title||v.original_title);
 return `<figure class="artist-video-card" data-youtube-id="${esc(v.id)}" data-video-placement="${placement}">
  <div class="artist-video-screen"><button type="button" data-artist-video-play aria-label="${title} 재생"><img src="${esc(v.thumbnail_url)}" alt="" loading="lazy" decoding="async"><span>${icon('play',24)}</span></button></div>
  <figcaption><strong data-youtube-title>${title}</strong><span data-youtube-status role="status"></span>
  <a data-video-external href="${esc(v.url)}" target="_blank" rel="noopener noreferrer ugc nofollow" hidden>YouTube에서 보기</a></figcaption></figure>`;
}

function unavailableFeaturedVideo(artist,id){
 try{
  const item=JSON.parse(sessionStorage.getItem('aifect.featured-error.'+artist)||'null');
  return item?.id===id && item.until>Date.now();
 }catch{return false;}
}
function bindArtistVideos(root,d,signal){
 let popup=null,featuredButton=null;
 const close=()=>{if(popup?.open)popup.close();};
 function started(card,mode){
   if(unavailableFeaturedVideo(d.aid,card.dataset.youtubeId))try{sessionStorage.removeItem('aifect.featured-error.'+d.aid);}catch{}
   const event=card.dataset.videoPlacement!=='featured'?'video_start':mode==='auto'?'featured_video_autoplay':'featured_video_start';
   profileEvent('artist',d.aid,event,card.dataset.youtubeId);
 }
 function failed(card,code,message){
   card.querySelector('[data-video-external]').hidden=false;
   if([100,101,150].includes(code))try{
    sessionStorage.setItem('aifect.featured-error.'+d.aid,JSON.stringify({id:card.dataset.youtubeId,until:Date.now()+300000}));
   }catch{}
   const featured=root.querySelector('[data-featured-stage]');
   if(featured?.contains(card)){
    featured.hidden=true;root.querySelector('[data-gallery-stage]').hidden=false;
    const fallback=root.querySelector('[data-featured-fallback]');fallback.hidden=false;
    fallback.querySelector('[role=status]').textContent=message;
    root.dispatchEvent(new Event('fan-gallery-revealed'));
   }
  }
 const feature=bindYouTubePlayer({featured:true,signal,onStart(card,mode){if(popup?.open)feature.pause();else started(card,mode);},onError:failed});
 const player=bindYouTubePlayer({stopOutside:true,signal,onLeave:close,onStart(card){feature.pause();started(card);},onError:failed});
 function syncFeatured(){
  const button=root.querySelector('[data-featured-stage]:not([hidden]) [data-artist-video-play]');
  if(button===featuredButton)return;
  featuredButton=button;
  if(button)void feature.open(button);else feature.clear();
 }
 syncFeatured();
 root.addEventListener('click',e=>{
  const b=e.target.closest('[data-artist-video-play]');if(!b)return;
  const card=b.closest('[data-youtube-id]'),placement=card.dataset.videoPlacement;
  if(placement==='featured'){void feature.open(b);return;}
  feature.pause();player.clear();close();
  const v=d.videos.find(item=>item.id===card.dataset.youtubeId);if(!v)return;
  const dialog=document.createElement('dialog');popup=dialog;
  dialog.id='artist-video-dialog';dialog.className='compact-popup artist-video-dialog';dialog.setAttribute('aria-label',v.display_title||v.original_title);
  dialog.innerHTML='<header><button type="button" class="dialog-close" aria-label="닫기">×</button></header>'+artistVideoCard(v,placement);
  dialog.querySelector('.dialog-close').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{if(popup===dialog){player.clear();popup=null;}dialog.remove();if(b.isConnected)b.focus({preventScroll:true});},{once:true});
  document.body.append(dialog);dialog.showModal();
  const play=dialog.querySelector('[data-artist-video-play]');play.onclick=()=>void player.open(play);void player.open(play);
 },{signal});
 window.addEventListener('pagehide',()=>{feature.clear();featuredButton=null;player.clear();close();},{signal});
 window.addEventListener('pageshow',event=>{if(event.persisted)syncFeatured();},{signal});
 signal.addEventListener('abort',close,{once:true});
 return {syncFeatured};
}
