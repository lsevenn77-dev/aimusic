const artistSettingsTabs=[['basic','기본 정보'],['featured','대표 콘텐츠'],['social','SNS 링크'],['videos','영상 관리']];

function artistSettingsTabList(){
 return '<div class="artist-settings-tabs" role="tablist" aria-label="아티스트 설정">'+artistSettingsTabs.map(([key,title])=>
  `<button type="button" role="tab" id="as-tab-${key}" aria-controls="as-${key}" data-settings-tab="${key}">${title}</button>`).join('')+'</div>';
}
function artistSettingsPanel(key,body){
 return `<section class="artist-settings-panel" id="as-${key}" role="tabpanel" aria-labelledby="as-tab-${key}" hidden>${body}</section>`;
}
function artistMediaEditorHTML(showcase){
 return artistSettingsPanel('featured','<div data-featured-editor></div>')+
  artistSettingsPanel('social',profileSocialFields(showcase.social_links))+
  artistSettingsPanel('videos',`<label class="form-field">YouTube 영상 URL<input type="url" data-video-url inputmode="url" placeholder="https://www.youtube.com/watch?v=…"></label>
  <button type="button" class="small-button" data-video-lookup>영상 정보 확인</button><div data-video-preview aria-live="polite"></div><div data-video-list></div>`);
}

function mountArtistMediaEditor(modal,aid,stored,initialTab,signal){
 const form=modal.querySelector('form'), error=formError(form);
 const state={...stored,videos:stored.videos.map(v=>({...v}))};
 const buttons=[...modal.querySelectorAll('[data-settings-tab]')], url=form.querySelector('[data-video-url]');
 let pending=null,lookupSerial=0,loading=false;
 const action=(attr,label,disabled=false)=>`<button type="button" class="small-button" ${attr} ${disabled?'disabled':''}>${label}</button>`;
 const thumb=v=>`<img src="${esc(v.thumbnail_url)}" alt="" decoding="async">`;
 const title=v=>esc(v.display_title||v.original_title);
 const chooseTab=(key,focus=false)=>{
  for(const b of buttons){
   const selected=b.dataset.settingsTab===key;
   b.setAttribute('aria-selected',String(selected));b.tabIndex=selected?0:-1;
   modal.querySelector('#as-'+b.dataset.settingsTab).hidden=!selected;
   if(selected&&focus)b.focus();
  }
  modal.querySelector('.artist-settings-body').scrollTop=0;
 };
 for(const [i,b] of buttons.entries()){
  b.onclick=()=>chooseTab(b.dataset.settingsTab);
  b.onkeydown=e=>{
   const indices={ArrowLeft:(i+3)%4,ArrowRight:(i+1)%4,Home:0,End:3};
   if(!Object.hasOwn(indices,e.key))return;
   e.preventDefault();chooseTab(buttons[indices[e.key]].dataset.settingsTab,true);
  };
 }
 function paintFeatured(){
  const options=[['gallery','갤러리 슬라이드'],['video','유튜브 대표 영상']];
  const previews=options.map(([mode,label])=>`<button type="button" class="artist-mode" data-feature-mode="${mode}" aria-pressed="${state.featured_type===mode}"><span class="artist-mode-preview preview-${mode}" aria-hidden="true">${mode==='video'?icon('play',18):'<i></i><i></i><i></i>'}</span>${label}</button>`).join('');
  const choices=state.videos.map(v=>`<button type="button" class="artist-feature-choice" data-choose-feature="${esc(v.id)}" aria-pressed="${state.featured_video_id===v.id}">${thumb(v)}<span>${title(v)}</span></button>`).join('');
  form.querySelector('[data-featured-editor]').innerHTML=`<div class="artist-modes">${previews}</div>${state.videos.length?(state.featured_type==='video'?'<div class="artist-feature-list">'+choices+'</div>':''):'<p>등록된 영상이 없습니다.</p>'+action('data-open-video-tab','영상 등록하기')}`;
 }
 function paintVideos(){
  form.querySelector('[data-video-list]').innerHTML=state.videos.map((v,i)=>`<article class="artist-managed-video" data-edit-video="${esc(v.id)}">
   ${thumb(v)}<div><strong>${esc(v.original_title)}</strong>
   <label class="form-field">표시 제목<input data-display-title maxlength="200" value="${esc(v.display_title)}" placeholder="${esc(v.original_title)}"></label>
   <div class="artist-video-actions">${action('data-video-up aria-label="위로 이동"','위로',i===0)}${action('data-video-down aria-label="아래로 이동"','아래로',i===state.videos.length-1)}${action('data-video-feature aria-pressed="'+(state.featured_video_id===v.id)+'"',state.featured_video_id===v.id?'대표 영상':'대표 지정')}${action('data-video-delete','삭제')}</div></div></article>`).join('')||'<p class="fan-empty">아직 등록된 영상이 없습니다.</p>';
  paintFeatured();
 }
 function resetLookup(){
  lookupSerial++;pending=null;loading=false;form.querySelector('[data-video-preview]').replaceChildren();
  form.querySelector('[data-video-lookup]').disabled=false;
 }
 url.oninput=resetLookup;
 url.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();form.querySelector('[data-video-lookup]').click();}};
 form.querySelector('[data-video-lookup]').onclick=async e=>{
  resetLookup();error.textContent='';
  const parsed=AifectProfileLinks.parseLoungeVideo(url.value.trim());
  if(!parsed){error.textContent='올바른 YouTube 영상 주소를 입력해 주세요.';return;}
  if(state.videos.some(v=>v.id===parsed.id)){error.textContent='이미 등록된 영상입니다.';return;}
  const serial=lookupSerial,button=e.currentTarget;button.disabled=true;loading=true;
  try{
   const {video}=await api('/api/artists/'+encodeURIComponent(aid)+'/fanpage/youtube?id='+encodeURIComponent(parsed.id),'GET',undefined,{signal,fresh:true});
   if(signal.aborted||serial!==lookupSerial)return;
   pending=video;
   form.querySelector('[data-video-preview]').innerHTML=`<div class="artist-feature-choice">${thumb(video)}<span>${title(video)}</span>${action('data-add-video','영상 추가')}</div>`;
  }catch(err){if(!signal.aborted&&serial===lookupSerial)error.textContent=err.message;}
  finally{if(serial===lookupSerial){loading=false;button.disabled=false;}}
 };
 form.addEventListener('input',e=>{
  if(e.target.matches('[data-display-title]')){
   const video=state.videos.find(v=>v.id===e.target.closest('[data-edit-video]').dataset.editVideo);
   video.display_title=e.target.value;paintFeatured();
  }
 });
 form.addEventListener('click',e=>{
  const b=e.target.closest('button[type=button]');if(!b||form._busy)return;
  const row=b.closest('[data-edit-video]'),index=row?state.videos.findIndex(v=>v.id===row.dataset.editVideo):-1;
  if(b.hasAttribute('data-open-video-tab')){chooseTab('videos',true);url.focus();return;}
  if(b.hasAttribute('data-add-video')&&pending){
   state.videos.push({...pending,display_title:''});url.value='';resetLookup();error.textContent='';
  }else if(b.dataset.featureMode){
   if(b.dataset.featureMode==='video'&&!state.videos.length){chooseTab('videos',true);url.focus();return;}
   state.featured_type=b.dataset.featureMode;
   if(state.featured_type==='video'&&!state.featured_video_id)state.featured_video_id=state.videos[0].id;
  }else if(b.dataset.chooseFeature){state.featured_video_id=b.dataset.chooseFeature;}
  else if(index>=0&&b.hasAttribute('data-video-feature')){state.featured_video_id=row.dataset.editVideo;state.featured_type='video';}
  else if(index>=0&&b.hasAttribute('data-video-delete')){
   state.videos.splice(index,1);
   if(state.featured_video_id===row.dataset.editVideo){state.featured_video_id='';state.featured_type='gallery';}
  }else if(index>=0&&(b.hasAttribute('data-video-up')||b.hasAttribute('data-video-down'))){
   const next=index+(b.hasAttribute('data-video-up')?-1:1);
   if(next<0||next>=state.videos.length)return;
   [state.videos[index],state.videos[next]]=[state.videos[next],state.videos[index]];
  }else return;
  paintVideos();
 });
 const draft=()=>({featured_type:state.featured_type,featured_video_id:state.featured_video_id,
  videos:state.videos.map(({id,display_title})=>({id,display_title})),social_links:readProfileSocial(form)});
 paintVideos();chooseTab(initialTab||'basic');
 return {draft,dirty:()=>JSON.stringify([state.featured_type,state.featured_video_id,state.videos,url.value,...form.querySelectorAll('[data-social-field]')].map(v=>v instanceof HTMLInputElement?v.value:v)),
  validate(){if(loading||url.value.trim()){chooseTab('videos');throw Error(loading?'영상 정보를 확인하고 있습니다.':'확인한 영상을 추가하거나 입력한 URL을 지워 주세요.');}
   try{return draft();}catch(error){chooseTab('social');throw error;}}};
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
 const videos=d.videos||[];
 if(!videos.length)return;
 let popup=null;
 const close=()=>{if(popup?.open)popup.close();};
 const player=bindYouTubePlayer({stopOutside:true,onLeave:close,
  onStart(card){
   if(unavailableFeaturedVideo(d.aid,card.dataset.youtubeId))try{sessionStorage.removeItem('aifect.featured-error.'+d.aid);}catch{}
   profileEvent('artist',d.aid,card.dataset.videoPlacement==='featured'?'featured_video_start':'video_start',card.dataset.youtubeId);},
  onError(card,code,message){
   card.querySelector('[data-video-external]').hidden=false;
   if([100,101,150].includes(code))try{
    sessionStorage.setItem('aifect.featured-error.'+d.aid,JSON.stringify({id:card.dataset.youtubeId,until:Date.now()+300000}));
   }catch{}
   const featured=root.querySelector('[data-featured-stage]');
   if(featured?.dataset.featuredStage===card.dataset.youtubeId){
    featured.hidden=true;root.querySelector('[data-gallery-stage]').hidden=false;
    const fallback=root.querySelector('[data-featured-fallback]');fallback.hidden=false;
    fallback.querySelector('[role=status]').textContent=message;
    root.dispatchEvent(new Event('fan-gallery-revealed'));
   }
  }});
 root.addEventListener('click',e=>{
  const b=e.target.closest('[data-artist-video-play]');if(!b)return;
  const card=b.closest('[data-youtube-id]'),placement=card.dataset.videoPlacement;
  if(placement==='featured'){void player.open(b);return;}
  player.clear();close();
  const v=videos.find(item=>item.id===card.dataset.youtubeId);if(!v)return;
  const dialog=document.createElement('dialog');popup=dialog;
  dialog.id='artist-video-dialog';dialog.className='compact-popup artist-video-dialog';dialog.setAttribute('aria-label',v.display_title||v.original_title);
  dialog.innerHTML='<header><button type="button" class="dialog-close" aria-label="닫기">×</button></header>'+artistVideoCard(v,placement);
  dialog.querySelector('.dialog-close').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{if(popup===dialog){player.clear();popup=null;}dialog.remove();if(b.isConnected)b.focus({preventScroll:true});},{once:true});
  document.body.append(dialog);dialog.showModal();
  const play=dialog.querySelector('[data-artist-video-play]');play.onclick=()=>void player.open(play);void player.open(play);
 },{signal});
 signal.addEventListener('abort',()=>{player.clear();close();},{once:true});
}
