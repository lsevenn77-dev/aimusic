// Desktop composition reuses existing routes, media, playback and social actions.
let myPageState=null,myPendingTabFocus='',myWorkSearchObserver=null;
let myWorkReturnProfile=null;
const myPageRevision=()=>typeof apiRevision==='number'?apiRevision:0;
function myPageRouteSelection(raw=''){
 raw=raw.replace(/^#\/?/,'');
 const alias=typeof menuAlias==='function'?menuAlias('#'+raw):null;if(alias)raw=alias.slice(1);
 if(!/^profile(?:\?|$)/.test(raw))return null;
 const q=new URLSearchParams(raw.split('?')[1]||'');
 if(['covers','originals'].includes(q.get('section')))return null;
 return ['library','activity'].includes(q.get('view'))?q.get('view'):'works';
}
function canRefreshMyPageRoute(raw){
 const s=myPageState,main=$('#main');
 if(!s?.own||s.account!==me?.id||!main?.querySelector('.mp-dashboard.mp-own')||!myPageRouteSelection(raw))return false;
 const previous=main.dataset.route||'';
 if(['covers','originals'].includes(new URLSearchParams(previous.split('?')[1]||'').get('section')))return false;
 return !!myPageRouteSelection(previous)||previous.split('?')[0]==='producer/'+s.d.profile?.id;
}
function myPageTargetId(raw){try{return decodeURIComponent(raw.replace(/^#/,''));}catch{return new URLSearchParams('r='+raw.replace(/^#/,'').replaceAll('+','%2B').replaceAll('&','%26')).get('r');}}
function myPageRouteTargetsHTML(raw){
 const routes=new Set([raw,'profile',...['works','library','activity'].map(tab=>myTabHref(tab,raw).slice(1))]);
 return '<div hidden aria-hidden="true" data-mypage-route-targets>'+[...routes].map(route=>'<span data-mypage-route-target id="'+esc(myPageTargetId(route))+'"></span>').join('')+'</div>';
}
function rememberMyPageRouteTarget(raw){
 if(!myPageRouteSelection(raw))return;
 const host=$('#main')?.querySelector('[data-mypage-route-targets]');if(!host)return;
 const id=myPageTargetId(raw);
 if([...host.children].some(node=>node.id===id))return;
 const target=document.createElement('span');target.setAttribute('data-mypage-route-target','');target.id=id;host.append(target);
}
function refreshMyPageProfile(){
 // Profile edits must refresh the shared gallery/artists/header too. Ordinary
 // tab navigation retains them; explicit successful edits use the full view.
 myWorkReturnProfile=null;
 if(myPageState?.own){myPageState.request=(myPageState.request||0)+1;myPageState=null;}
 return render();
}
// Keep only enough content height to prevent the browser clamping the current
// scroll position when a long tab is replaced by a loader or a shorter result.
function holdMyPageViewport(node,pending=false,shrinkOnly=false){
 if(!node?.style||!node.getBoundingClientRect)return;
 const reserved=parseFloat(node.style.minHeight)||0;
 if(shrinkOnly&&!reserved)return;
 const before=node.getBoundingClientRect(),scale=node.offsetHeight?before.height/node.offsetHeight:1;
 const height=Math.max(pending?before.height:0,(window.scrollY||0)>0?(window.innerHeight||0)-before.top:0);
 const minimum=Math.ceil(height/(scale||1)),next=shrinkOnly?Math.min(reserved,minimum):minimum;
 node.style.minHeight=next>0?next+'px':'';
}
const myDate=n=>n?new Date(n*1000).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'}):'';
const myEmpty=text=>`<p class="mp-empty">${esc(text)}</p>`;
const myLoading=()=>'<p class="mp-empty" role="status">불러오는 중…</p>';
function mySection(title,content,link='',count=null,cls=''){
 return `<section class="mp-card ${cls}"><div class="mp-section-head"><h2>${title}${count===null?'':` <span>${number(count)}</span>`}</h2>${link}</div>${content}</section>`;
}
const myAll=(href,label='전체보기')=>`<a class="mp-all" href="${esc(href)}">${label} ${icon('chevron')}</a>`;
function isMyProfile(p){return !!me?.id&&me.id===p.user_id;}

function myProfileStats(d,own){
 if(d.followers==null)return '';
 if(own){
  const followers=d.followers;
  return `<div class="mp-stats">
   <a href="#follow?tab=followers">팔로워 <b>${number(followers)}</b></a>
   <a href="#follow?tab=following">팔로잉 <b>${number(d.following_count??0)}</b></a>
   <span title="공개된 원곡·커버·듀엣·완성 더빙">작품 <b data-mp-work-total="profile_work_count">${number(d.profile_work_count??0)}</b></span>
   <span title="내가 등록한 원곡 · 삭제 제외">제작곡 <b data-mp-work-total="produced_track_count">${number(d.produced_track_count??(d.tracks||[]).length)}</b></span></div>`;
 }
 const publicSongs=d.public_track_count??[...(d.tracks||[]),...(d.covers||[])].filter(t=>!t.status||t.status==='published').length;
 return `<div class="mp-stats">
  <a href="#follow?tab=followers&amp;user=${encodeURIComponent(d.profile.user_id)}" data-followers="producer/${esc(d.profile.id)}" data-count="${Number(d.followers)}">팔로워 <b data-follow-count>${number(d.followers)}</b>${d.ai_followers?` · AI ${number(d.ai_followers)} 포함`:''}</a>
  <a href="#follow?tab=following&amp;user=${encodeURIComponent(d.profile.user_id)}">팔로잉 <b>${number(d.following_count||0)}</b></a><span>공개곡 <b>${number(publicSongs)}</b></span></div>`;
}

function myProfileHeader(d){
 const p=d.profile,own=isMyProfile(p),c=d.crew,bio=p.bio?.trim();
 const crewName=c?(own&&usesCrewNameBadges()?crewNameWithBadgeHTML(c):
  (c.image_version?`<img src="/media/crew/${esc(c.id)}?v=${esc(c.image_version)}" alt="">`:icon('users'))+esc(c.name)):'';
 const frame={profile_frame:p.profile_frame,profile_frame_artwork:p.profile_frame_artwork};
 const photo=p.id&&p.image_version?'/media/producer/'+encodeURIComponent(p.id)+'?v='+encodeURIComponent(p.image_version):'';
 const banner=p.id&&p.banner_version?'/media/banner/'+encodeURIComponent(p.id)+'?v='+encodeURIComponent(p.banner_version):'';
 const background=`<div class="mp-header-background" aria-hidden="true">${banner||photo?`<img src="${esc(banner||photo)}"${banner&&photo?` data-fallback="${esc(photo)}"`:''} alt="">`:''}</div>`;
 const tools=`<div class="mp-header-tools">
  <button type="button" class="fan-icon" data-mp-share popovertarget="mp-profile-share" aria-haspopup="dialog" aria-label="프로필 공유" title="프로필 공유">${icon('share',20)}</button>
  ${own?`<button type="button" class="fan-icon" data-mp-settings aria-label="프로필 설정" title="프로필 설정" aria-controls="mp-settings-menu" aria-expanded="false">${icon('settings',20)}</button>`:(globalThis.AifectSupport?.reportMenu('member',p.user_id,p.user_id)||'')}
 </div>`;
 const settings=own?`<nav id="mp-settings-menu" class="fan-settings-menu mp-settings-menu" aria-label="프로필 설정" hidden>
  <a href="#membership">${icon('ticket',18)}구독·이용권 관리</a>
  <a href="#studio/payouts">${icon('wallet',18)}정산내역</a>
  <a href="#account">${icon('settings',18)}계정설정</a>
  <a href="#follow?tab=blocks">${icon('lock',18)}차단관리</a>
  <button type="button" data-quick-logout>${icon('logout',18)}로그아웃</button>
 </nav>`:'';
 const actions=own?`<div class="mp-header-actions mp-owner-actions">
  <a class="primary-button" href="#profile/edit">프로필 수정</a><a class="small-button" href="#studio">스튜디오</a>
 </div>`:d.followers!=null&&p.id?`<div class="mp-header-actions mp-social-actions">
  <button class="primary-button" data-follow-presentation="profile" data-follows-viewer="${!!d.follows_viewer}" data-follow="producer/${esc(p.id)}" aria-pressed="${followed('producer',p.id)}">${followed('producer',p.id)?(d.follows_viewer?'맞팔중':'팔로우중'):d.follows_viewer?'맞팔로우':'팔로우'}</button>
  <a class="small-button" href="#dm/${esc(p.id)}">메시지</a><button type="button" class="small-button" data-profile-gift="${esc(p.id)}">선물하기</button>
 </div>`:'';
 return `<div class="mp-profile-area"><header class="mp-profile">${background}
  <div class="mp-avatar-space"><div class="mp-avatar${playerAvatarClass(frame)}">${avatarImage(p)}${playerBadgeHTML(frame)}</div></div>
  <div class="mp-identity"><div class="mp-byline">${tools}<h2><span${premiumNameAttribute(p.id,p.user_id)} data-profile-preview="${esc(p.id||(own?'self':'member:'+p.user_id))}" role="button" tabindex="0" aria-haspopup="dialog">${esc(p.name)}</span>${p.account_type==='ai_bot'?'<span class="ai-account-badge" title="공식 AI 응원 계정">AI</span>':''}</h2>
   ${p.account_type==='ai_bot'?'<p class="field-help">공식 AI 응원 계정</p>':''}
   ${p.public_id?`<p class="mp-public-id">ID · ${esc(p.public_id)} <button type="button" class="text-link" data-copy-public-id="${esc(p.public_id)}" aria-label="고유 ID 복사"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg></button></p>`:''}
   ${c?`<div class="mp-crew-line"><a href="#crew/${esc(c.id)}">${crewName}</a></div>`:''}
   </div>${settings}${bio&&bio!=='-'?`<p class="mp-profile-bio">${esc(bio)}</p>`:''}${myProfileStats(d,own)}
  </div>${actions}</header>
  <div id="mp-profile-share" popover="auto" role="dialog" aria-label="프로필 공유"></div></div>`;
}

function bindMemberHeader(profile){
 const header=document.querySelector('.mp-profile');
 if(!header)return;
 const image=header.querySelector('.mp-header-background img');
 if(image){
  const fallback=()=>{
   if(image.dataset.fallback){image.src=image.dataset.fallback;delete image.dataset.fallback;}
   else image.remove();
  };
  image.addEventListener('error',fallback);
  if(image.complete&&!image.naturalWidth)fallback();
 }
 const share=header.parentElement.querySelector('#mp-profile-share');
 share.onbeforetoggle=event=>{
  if(event.newState==='open'&&share.getAttribute('aria-busy')==='true'){
   event.preventDefault();toast('프로필을 전송 중입니다.');
  }
 };
 share.ontoggle=event=>{
  if(event.newState==='open')void shareMemberProfile(profile,share);
 };
 registerRouteCleanup(()=>{if(share.matches(':popover-open'))share.hidePopover();});
 const trigger=header.querySelector('[data-mp-settings]'),menu=header.querySelector('.mp-settings-menu');
 if(!trigger||!menu)return;
 const events=new AbortController();
 const setOpen=open=>{
  if(open){const anchor=trigger.getBoundingClientRect(),bounds=header.getBoundingClientRect();menu.style.top=(anchor.bottom-bounds.top+4)+'px';menu.style.right=Math.max(0,bounds.right-anchor.right)+'px';}
  menu.hidden=!open;trigger.setAttribute('aria-expanded',String(open));
 };
 trigger.onclick=()=>{
  setOpen(menu.hidden);
  if(!menu.hidden)menu.querySelector('a').focus({preventScroll:true});
 };
 document.addEventListener('click',e=>{
  if(!menu.hidden&&!trigger.contains(e.target)&&!menu.contains(e.target))setOpen(false);
 },{capture:true,signal:events.signal});
 menu.addEventListener('click',e=>{
  const link=e.target.closest('a[href^="#"]');
  if(link){e.preventDefault();const href=link.getAttribute('href');setOpen(false);if(location.hash===href)void render();else location.hash=href;}
  else if(e.target.closest('button'))queueMicrotask(()=>setOpen(false));
 },{signal:events.signal});
 document.addEventListener('focusin',e=>{
  if(!menu.hidden&&!menu.contains(e.target)&&e.target!==trigger)setOpen(false);
 },{signal:events.signal});
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!menu.hidden){setOpen(false);trigger.focus();e.preventDefault();}
 },{signal:events.signal});
 registerRouteCleanup(()=>{events.abort();setOpen(false);});
}

function myMoments(d){
 const photos=d.gallery||[],pid=d.profile.id,own=isMyProfile(d.profile);
 const thumbnails=photos.slice(0,4).map((p,i)=>`<button type="button" data-gallery-photo="${esc(p.url)}" data-case-photo="${esc(p.id)}" data-case-owner="${esc(d.profile.user_id||'')}" data-photo-label="${esc(d.profile.name)} 사진 ${i+1}" aria-label="사진 ${i+1} 크게 보기"><img src="${esc(p.url)}" alt="${esc(d.profile.name)}의 순간 ${i+1}" loading="${i<5?'eager':'lazy'}"></button>`).join('');
 const slot=own?`<button type="button" class="mp-photo-add" data-profile-photo-add="${esc(pid||'')}" aria-label="갤러리 사진 등록">${icon('plus',24)}</button>`:'<span class="mp-moment-placeholder" aria-hidden="true"></span>';
 const placeholders=slot.repeat(Math.max(0,4-photos.length));
 const grid=`<div class="mp-moments">${thumbnails}${placeholders}</div>`;
 const empty=photos.length?'':myEmpty(own?'빈칸을 눌러 첫 사진을 등록하세요.':'공개된 사진이 없습니다.');
 return mySection('갤러리',grid+empty,pid?myAll('#profile-gallery/'+encodeURIComponent(pid)):myAll('#profile/edit'),photos.length,'mp-moments-card');
}
function myStudioBanner(){return `<section class="mp-card mp-studio"><h2>스튜디오</h2><p>나만의 음악과 더빙을<br>제작하고 관리해 보세요.</p><a class="primary-button" href="#studio">스튜디오 바로가기 ${icon('arrow')}</a></section>`;}
function myArtists(d){
 const artists=d.artists||[],own=isMyProfile(d.profile);
 const slots=artists.slice(0,3).map(a=>`<a class="artist-ui-card mp-artist-card" href="#artist/${esc(a.id)}"><div class="artist-avatar-wrapper">${portrait(a,'artist')}</div><strong title="${esc(a.name)}">${esc(a.name)}</strong></a>`);
 while(own&&slots.length<3)slots.push(`<button type="button" class="artist-ui-card mp-artist-add" data-mp-artist-add aria-label="아티스트 추가">${icon('plus')}</button>`);
 return mySection('소속 아티스트',slots.length?`<div class="mp-artists">${slots.join('')}</div>`:myEmpty('등록된 아티스트가 없습니다.'),myAll('#profile-artists/'+encodeURIComponent(d.profile.id)),artists.length,'mp-artists-card');
}
function myArtistAddDialog(){
 if(!me||(!myPageState?.own&&!document.querySelector('.artist-directory[data-can-manage="true"]')))return;
 dialog(`<div class="mypage-dialog"><h2>아티스트 추가</h2><form id="mp-artist-create" class="upload-form">${formField('아티스트 이름','name','text','','required maxlength="60"')}${bioField('소개','bio')}${genreField()}${imageField('프로필 사진','image')}<button type="submit" class="primary-button">아티스트 추가</button><p class="form-error" role="alert"></p></form></div>`);
 bindImageInputs();
 const form=$('#mp-artist-create');
 form.onsubmit=busyForm(form,async fd=>{
  await validateImage(fd.get('image'));
  const {id}=await api('/api/studio/artists','POST',textFields(fd));
  if(fd.get('image')?.size)await uploadFile('/api/studio/artists/'+id+'/image',fd.get('image'));
  $('#dialog').close();await refreshMyPageProfile();toast('아티스트를 추가했습니다.');
 });
}

const profileWorkTypes={
 all:{label:'전체 유형',path:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'},
 original:{label:'제작곡',color:'#8EDDD2',path:'<path d="M9 18V6l11-3v12M9 9l11-3"/><ellipse cx="6" cy="18" rx="3" ry="2.5"/><ellipse cx="17" cy="15" rx="3" ry="2.5"/>'},
 solo:{label:'솔로',color:'#C4B5FD',path:'<circle cx="12" cy="7.5" r="3.5"/><path d="M4.5 21v-2a7.5 7.5 0 0 1 15 0v2"/>'},
 duet:{label:'듀엣',color:'#F3A6CF',path:'<circle cx="8" cy="8" r="3"/><circle cx="17" cy="8" r="2.7"/><path d="M2 20v-1a6 6 0 0 1 12 0v1m2-6a5 5 0 0 1 6 5v1"/>'},
 dubbing:{label:'더빙',color:'#8BCFF3',path:'<path d="m3 8 17-5 1 4-17 5zM4 12h17v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM7 7l3 3m3-5 3 3"/>'},
 script:{label:'대본',color:'#F2D477',path:'<path d="M5 3h9l5 5v13H5zM14 3v6h5M8 13h8m-8 4h6"/>'}
};
const profileWorkTabs={
 all:{label:'전체',types:Object.keys(profileWorkTypes)},original:{label:'제작곡',types:['original']},
 complete:{label:'완성곡',types:['all','solo','duet','dubbing']},recruit:{label:'모집중',types:['all','duet','dubbing','script']}
};
function profileWorkIcon(type,tooltip=false){
 const {label,color,path}=profileWorkTypes[type];
 const svg=`<svg class="mp-type-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${color?' style="color:'+color+'"':''}>${path}</svg>`;
 return tooltip?`<span class="mp-type-tip" tabindex="0" role="img" aria-label="${label}" data-label="${label}">${svg}</span>`:svg;
}
function profileWorkCatalog(d){
 const works=new Map();
 for(const t of [...(d.tracks||[]),...(d.covers||[]),...(d.dubbings||[])]){
  const dub=t.kind==='dubbing',finished=dub?!!t.work_finished:!!t.work_public;
  const type=dub?(!t.root_id&&!finished?'script':'dubbing'):t.kind==='original'?'original':t.cover_mode==='duet'?'duet':'solo';
  let section=null;
  if(type==='original')section='original';
  else if(dub){if(finished)section='complete';else if(t.work_open)section='recruit';}
  else if(finished){
   if(type==='solo'||(t.duet_parent_id&&!t.duet_open))section='complete';
   else if(t.recruiting)section='recruit';
  }
  const mine=!!me&&me.id===(dub?t.owner_id:t.user_id);
  // Supplemental duet parents are returned for context. Only actual performers own the work.
  if(!dub&&t.producer_id!==d.profile.id&&t.duet_partner_id!==d.profile.id)continue;
  const key=(dub?'dubbing:':'track:')+t.id;
  works.set(key,{key,t,type,section,mine,nickname:dub?t.owner_name:t.work_nickname,date:Number(t.published_at||t.created)||0});
 }
 return [...works.values()].sort((a,b)=>b.date-a.date||(a.key<b.key?-1:a.key>b.key?1:0));
}
function profileWorksHref(d,tab='all',type='',query=''){
 const base=isMyProfile(d.profile)?'#profile/works':'#profile-works/'+encodeURIComponent(d.profile.id);
 const params=new URLSearchParams({tab});
 if(type&&type!=='all'&&profileWorkTabs[tab].types.includes(type))params.set('type',type);
 if(query)params.set('q',query);
 return base+'?'+params;
}
// These flags come from the authenticated profile projection, never from card type alone.
function profileWorkJoin({t,section,mine}){
 if(section!=='recruit')return null;
 const dub=t.kind==='dubbing';
 if(!(dub?t.work_open:t.recruiting))return {reason:'모집이 마감되었습니다.'};
 if(mine)return {reason:'본인 작품에는 참여할 수 없습니다.'};
 if(!me)return {reason:'로그인 후 참여할 수 있습니다.'};
 if(dub&&t.viewer_claimed)return {reason:'이미 참여 중인 작품입니다.'};
 if(!t.can_join)return {reason:'현재 이 작품에 참여할 권한이 없습니다.'};
 if(!dub&&!t.original_id)return {reason:'원곡을 확인할 수 없습니다.'};
 return {href:dub?(t.casting_combo||!t.root_id
  ?'#karaoke/dubbing?tab=discover&project='+encodeURIComponent(t.root_id||t.id)+'&target='+encodeURIComponent(t.id)
  :null):'#sing/'+encodeURIComponent(t.original_id)+'?duet='+encodeURIComponent(t.id)};
}
function profileWorkCard({t,type,section,mine,nickname,key},{showManagement=false}={}){
 const id=encodeURIComponent(t.id),title=esc(t.title),dub=t.kind==='dubbing';
 const canPlay=dub?!!(t.work_finished&&t.audio_ready):!!t.work_public;
 const detail=dub?'#dubbing/'+id:canPlay?'#song/'+id:'#manage/'+id;
 const art=dub?`<img class="mp-dub-cover" loading="lazy" src="${esc(t.posterUrl||AifectDubbing.dubbingGenreArtwork(t.genres||[]))}" alt="">`:cover(t,'mp-track-cover');
 const privateWork=dub?t.visibility==='private':!!t.status&&t.status!=='published';
 const mark=privateWork?`<span class="mp-private-state" aria-label="비공개" title="비공개">${icon('lock',14)}</span>`:'';
 const join=profileWorkJoin({t,section,mine}),reasonId='mp-join-'+(dub?'dubbing-':'track-')+id;
 return `<article class="mp-catalog-card" data-work-kind="${type}"><div class="album-art-wrap mp-card-art"><a href="${detail}" aria-label="${title} 상세보기">${art}${mark}</a>
  ${canPlay?`<button type="button" class="card-play" ${dub?'data-mp-dubbing-play':'data-play'}="${esc(t.id)}" aria-label="${title} 재생">${icon('ui-play-action',36)}</button>`:''}</div>
  <div class="mp-card-title">${profileWorkIcon(type,true)}<a href="${detail}" title="${title}">${title}</a>
  ${!dub&&canPlay&&(!mine||showManagement)?`<button type="button" class="card-more" data-track-menu="${esc(t.id)}" aria-label="${title} 더보기">${icon('ui-menu-action')}</button>`:''}</div>
  <small class="mp-card-nick" title="${esc(nickname||'')}">${dub?userNickname(nickname,{userId:t.owner_id}):trackPerformers(t)}</small>
  <div class="mp-card-actions">${mine&&showManagement?`<a class="mp-card-action" href="${dub?detail:'#manage/'+id}">관리</a>`:''}
  ${join?`<button type="button" class="mp-card-action mp-card-join" data-mp-work-join="${esc(key||(dub?'dubbing:':'track:')+t.id)}" ${join.reason?`disabled aria-describedby="${reasonId}"`:''}>참여하기</button><small id="${reasonId}" class="mp-join-reason" role="status">${esc(join.reason||'')}</small>`:''}</div></article>`;
}
function bindProfileWorkJoins(root,d){
 root.querySelectorAll('[data-mp-work-join]:not(:disabled)').forEach(button=>button.onclick=async()=>{
  const route=location.hash,status=button.parentElement.querySelector('.mp-join-reason');
  button.disabled=true;status.textContent='참여 가능 여부를 확인하고 있습니다.';
  try{
   const current=await api('/api/producers/'+encodeURIComponent(d.profile.id)+'?dashboard=1&work_list=1','GET',undefined,{fresh:true});
   if(!button.isConnected||location.hash!==route)return;
   const work=profileWorkCatalog(current).find(w=>w.key===button.dataset.mpWorkJoin);
   const join=work&&profileWorkJoin(work);
   if(!join||join.reason){status.textContent=join?.reason||'모집이 마감되었거나 작품을 이용할 수 없습니다.';return;}
   if(join.href){location.hash=join.href;return;}
   // Legacy dubbings claim an empty role through their existing API, then record.
   const {project:p}=await api('/api/dubbing/projects/'+encodeURIComponent(work.t.id),'GET',undefined,{fresh:true});
   if(!button.isConnected||location.hash!==route)return;
   if(p.removed||p.isOwner||!p.recordingAvailable||p.visibility!=='public'||!['recruiting','recording'].includes(p.state)||p.roles.some(r=>r.mine)||!p.roles.some(r=>!r.claimed)){
    status.textContent='현재 참여할 수 있는 배역이 없습니다.';return;
   }
   dialog(`<div class="mypage-dialog"><h2>참여할 배역 선택</h2><p>${esc(p.title)}</p><div class="mp-join-roles">${p.roles.filter(r=>!r.claimed).map(r=>`<button type="button" class="small-button" data-mp-join-role="${esc(r.id)}">${esc(r.name)}</button>`).join('')}</div><p class="mp-join-feedback" role="status"></p></div>`);
   $('#dialog').querySelectorAll('[data-mp-join-role]').forEach(choice=>choice.onclick=async()=>{
    const choices=$('#dialog').querySelectorAll('[data-mp-join-role]'),feedback=$('#dialog .mp-join-feedback');
    choices.forEach(b=>b.disabled=true);
    try{await api('/api/dubbing/projects/'+encodeURIComponent(p.id)+'/claims/'+encodeURIComponent(choice.dataset.mpJoinRole),'POST',{revision:p.revision});$('#dialog').close();location.hash='dubbing/'+encodeURIComponent(p.id)+'?record=1';}
    catch(error){feedback.textContent=error.message;status.textContent=error.message;}
   });
   status.textContent='';button.disabled=false;
  }catch(error){if(button.isConnected){status.textContent=error.message||'참여 권한을 확인하지 못했습니다.';button.disabled=true;}}
 });
}
function myWorksHTML(d,column='all'){
 const catalog=profileWorkCatalog(d);
 const section=(tab,limit)=>{
  const works=catalog.filter(w=>w.section===tab);
  return mySection(profileWorkTabs[tab].label,works.length?`<div class="mp-catalog-grid">${works.slice(0,limit).map(w=>profileWorkCard(w)).join('')}</div>`:myEmpty('아직 작품이 없습니다.'),myAll(profileWorksHref(d,tab)),works.length,'mp-catalog-section mp-catalog-'+tab);
 };
 const own=isMyProfile(d.profile);
 if(column==='aside')return section('recruit',4);
 return `<div class="mp-work-shelves">
  <div>${section('original',4)}${section('complete',3)}</div>
  <div>${section('recruit',4)}${own?'':myStudioBanner()}</div>
 </div>`;
}
function profileWorksPage(d,q){
 const catalog=profileWorkCatalog(d),tab=Object.hasOwn(profileWorkTabs,q.get('tab'))?q.get('tab'):'all';
 const types=profileWorkTabs[tab].types,type=types.includes(q.get('type'))?q.get('type'):types[0];
 const own=isMyProfile(d.profile),back=own?'#profile':'#producer/'+encodeURIComponent(d.profile.id);
 return {profileWorks:{d,catalog,tab,type,query:q.get('q')||''},tracks:[...(d.tracks||[]),...(d.covers||[])],
  html:`<section class="mp-catalog-page"><header class="mp-catalog-heading"><a class="mp-back" href="${back}" aria-label="${esc(d.profile.name||'회원')} 프로필로 돌아가기">${icon('arrow',18)}</a><h1>${esc(d.profile.name||'회원')}의 작품</h1></header>
  <div class="mp-catalog-tools">
  <nav class="mp-catalog-tabs" aria-label="작품 상태">${Object.entries(profileWorkTabs).map(([key,{label}])=>`<a data-work-tab="${key}" href="${esc(profileWorksHref(d,key,type,q.get('q')))}" ${key===tab?'aria-current="page"':''}>${label} <span>${number(key==='all'?catalog.length:catalog.filter(w=>w.section===key).length)}</span></a>`).join('')}</nav>
  <button type="button" class="mp-search-toggle icon-button" aria-label="작품 검색 열기" aria-expanded="false" aria-controls="mp-work-search">${icon('search',18)}</button>
  <div class="mp-search-panel" id="mp-work-search"><label class="brand-search mp-work-search">${icon('search',18)}<input type="search" aria-label="${own?'내 작품':'작품'} 검색" placeholder="작품 검색" value="${esc(q.get('q')||'')}"></label><button type="button" class="mp-search-close icon-button" aria-label="작품 검색 닫기">${icon('plus',18)}</button></div>
  <select data-mp-types aria-label="작품 유형">${types.map(k=>`<option value="${k}" ${k===type?'selected':''}>${profileWorkTypes[k].label}</option>`).join('')}</select></div><div class="mp-catalog-results" aria-live="polite"></div></section>`};
}
function bindProfileWorks(s){
 const root=document.querySelector('.mp-catalog-page'),search=root.querySelector('input'),select=root.querySelector('[data-mp-types]');
 const toggle=root.querySelector('.mp-search-toggle');
 const expand=open=>{root.classList.toggle('mp-search-open',open);toggle.setAttribute('aria-expanded',String(open));toggle.setAttribute('aria-label',open?'작품 검색 닫기':'작품 검색 열기');if(open)search.focus();else toggle.focus();};
 toggle.onclick=()=>expand(toggle.getAttribute('aria-expanded')!=='true');
 root.querySelector('.mp-search-close').onclick=()=>expand(false);
 search.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();expand(false);}};
 // Read the shared search control; do not change the top bar or its responsive rules.
 const globalSearch=document.querySelector('#global-search');
 const sizeSearch=()=>{const height=globalSearch?.getBoundingClientRect().height;root.style.setProperty('--mp-control-height',(height||42)+'px');};
 sizeSearch();
 const searchSize=myWorkSearchObserver=new ResizeObserver(()=>{if(!root.isConnected){searchSize.disconnect();return;}sizeSearch();});
 if(globalSearch)searchSize.observe(globalSearch);
 const paint=(updateURL=true)=>{
  const scoped=s.catalog.filter(w=>s.tab==='all'||w.section===s.tab),query=search.value.trim().toLocaleLowerCase();
  const items=scoped.filter(w=>(s.type==='all'||s.type===w.type)&&(!query||[w.t.title,w.nickname,w.t.original_title].some(v=>v?.toLocaleLowerCase().includes(query))));
  root.querySelector('.mp-catalog-results').innerHTML=items.length?`<div class="mp-catalog-grid">${items.map(w=>profileWorkCard(w,{showManagement:true})).join('')}</div>`:myEmpty(scoped.length?'검색 조건에 맞는 작품이 없습니다.':'아직 작품이 없습니다.');
  for(const link of root.querySelectorAll('[data-work-tab]'))link.href=profileWorksHref(s.d,link.dataset.workTab,s.type,search.value);
  if(updateURL){
   const href=profileWorksHref(s.d,s.tab,s.type,search.value);
   history.replaceState(history.state,'',href);$('#main').dataset.route=href.slice(1);window.AifectRender?.syncTarget();
  }
  icons();paintInteractions();bindProfileWorkJoins(root,s.d);
 };
 window.AifectDropdown.mount(select,{renderIcon:profileWorkIcon});
 select.onchange=()=>{s.type=select.value;paint();};
 search.oninput=()=>paint();paint(false);
}

function mySegment(active){return `<div class="mp-segment aifect-main-tabs" role="tablist" aria-label="마이페이지" data-active="${active}"><span class="mp-segment-slide" aria-hidden="true"></span>${[['works','내 작품'],['library','내 보관함'],['activity','내 활동']].map(([key,label],index)=>`<button type="button" role="tab" id="mp-tab-${key}" aria-controls="mp-content" aria-selected="${active===key}" tabindex="${active===key?0:-1}" data-mp-tab="${key}" data-tab-tone="${['pink','mint','purple'][index]}">${label}</button>`).join('')}</div>`;}
function myWorksBanner(tab='works'){
 const copy={works:['음악의 시작부터 완성까지, ','나의 모든 작품을 한눈에.'],library:['좋아하는 음악과 다시 듣고 싶은 순간을 ','한곳에.'],activity:['아이팩트에서 함께한 ','활동과 기록을 한눈에.']}[tab]||['',''];
 return `<div class="mp-works-banner">${icon('sparkles',16)}<span>${copy[0]}<span class="mp-works-banner-accent">${copy[1]}</span></span></div>`;
}
function myProfileDashboardPath(id,feedShell=false){
 return '/api/producers/'+encodeURIComponent(id)+'?dashboard=1&work_list=1'+(feedShell?'&feed_shell=1':'');
}
function takeMyWorkReturnProfile(raw){
 if(myPageRouteSelection(raw)!=='works')return null;
 const saved=myWorkReturnProfile;myWorkReturnProfile=null;
 return saved&&saved.account===me?.id&&saved.until>Date.now()?saved.data:null;
}
async function myPageView(base,param,raw,readApi=api){
 if(base==='member'){
  const {profile}=await readApi('/api/members/'+encodeURIComponent(param));
  return {memberHeader:profile,html:`<div class="mypage-layout mp-member-page">${myProfileHeader({profile})}<p class="field-help">아직 공개한 음악이 없습니다.</p></div>`};
 }
 if(base==='profile-gallery')return myGalleryView(param,readApi);
 if(base==='relations')return myRelationsView(readApi);
 if(base==='gift-inventory')return myGiftInventoryView(readApi);
 const full=(base==='profile'&&param==='works')||base==='profile-works';
 if(!full&&!((base==='profile'&&param!=='edit')||base==='producer'))return null;
 if(base==='profile'&&!me){returnRoute=location.hash;return {html:gate()};}
 const q=new URLSearchParams(raw.split('?')[1]||'');
 const legacyLibrary=['covers','originals'].includes(q.get('section'));
 const useFeedShell=!full&&!legacyLibrary;
 let d=base==='profile'&&useFeedShell?takeMyWorkReturnProfile(raw):null;
 if(!d&&base==='profile'){
  const self=me.profile_id?{profile:{id:me.profile_id}}:await readApi('/api/me/profile','GET',undefined,{fresh:true});
  d=self.profile.id?await readApi(myProfileDashboardPath(self.profile.id,useFeedShell),'GET',undefined,{fresh:true}):{profile:self.profile,followers:self.follower_count,following_count:self.following_count,tracks:[],covers:[],dubbings:[],artists:[],gallery:[]};
 }else if(!d)d=await readApi(myProfileDashboardPath(param,useFeedShell&&param===me?.profile_id),'GET',undefined,{fresh:true});
 const own=isMyProfile(d.profile),tab=own&&['activity','library'].includes(q.get('view'))?q.get('view'):'works';
 if(full)return profileWorksPage(d,q);
 const collection=own&&tab==='library'?await myLibraryView(raw,readApi):own&&tab==='works'&&legacyLibrary?await browseView('library',q.get('section'),raw,true,readApi):null;
 const state={d,own,tab,account:me?.id||'',activity:null,worksRevision:myPageRevision(),worksUntil:Date.now()+30000,loadedTab:tab==='activity'?null:tab,loadedRevision:myPageRevision(),libraryRoute:tab==='library'?menuHref('profile',{},raw).slice(1):null};
 return {mypage:state,musicLibrary:collection?.musicLibrary,tracks:collection?.tracks||[...(d.tracks||[]),...(d.covers||[])],
  html:`<div class="mypage-layout mp-member-page mp-dashboard ${own?'mp-own':''}" data-mp-view="${tab}">${own?myPageRouteTargetsHTML(raw):''}${myProfileHeader(d)}
   <div class="mp-profile-collections">${myMoments(d)}${myArtists(d)}</div>
   ${own?mySegment(tab)+myWorksBanner(tab):''}<div class="mp-main"><div id="mp-content" ${own?'role="tabpanel" aria-labelledby="mp-tab-'+tab+'"':''}>${collection?collection.html:tab==='works'?(own?workFeedHTML({label:'내 작품'}):myWorksHTML(d)):myLoading()}</div></div>
   ${own?`<aside class="mp-aside" id="mp-aside"><div id="mp-aside-content">${collection?.libraryAside??(tab==='activity'?myLoading():legacyLibrary?myWorksHTML(d,'aside'):'')}</div>${myStudioBanner()}</aside>`:''}
   </div>`};
}
async function myActivityData(readApi=api){
 const paths={wallet:'/api/gold/balance',player:'/api/me/player',activity:'/api/me/profile?section=activity',inventory:'/api/me/gift-inventory'};
 return Object.fromEntries(await Promise.all(Object.entries(paths).map(async([key,path])=>{try{return [key,await readApi(path,'GET',undefined,{fresh:true})];}catch(e){if(e.name==='AbortError'||e.status===401||e.status===403)throw e;return [key,{error:e.message}];}})));
}
function myError(d){return d?.error?`<p class="mp-empty" role="alert">${esc(d.error)} <button class="text-link" data-mp-retry>다시 시도</button></p>`:'';}
function myInventoryPreviewHTML(a){
 const owned=a.player?.inventory||[],groups=inventoryGiftGroups(a.inventory?.items||[]);
 const decorations=[...(a.player?.stored_decorations||[]),...(a.player?.decorations||[])];
 const preview=[...owned.map(i=>`<a href="#inventory"><img src="${esc(i.artwork)}" alt="${esc(i.name)}"><small>${i.equipped?'사용 중':i.available?'사용 가능':'사용 제한'}</small></a>`),...decorations.map(i=>`<a href="#inventory"><img src="${esc(i.product.assetPaths.thumbnail||i.product.assetPaths.roomCard)}" alt="${esc(i.product.name)}"><small>${i.stored?'사용 전 보관':i.available?'사용 가능':'기간 만료'}</small></a>`),...groups.map(i=>`<a href="#inventory"><img src="${esc(i.image)}" alt="${esc(i.gift_name)}"><strong>× ${i.quantity}</strong></a>`)];
 return mySection('인벤토리',myError(a.inventory)+myError(a.player)+(preview.length?`<div class="mp-items">${preview.slice(0,4).join('')}</div>`:!a.inventory?.error&&!a.player?.error?myEmpty('보유한 상품이 없습니다.'):'') ,myAll('#inventory'),null,'mp-activity-panel mp-inventory-card');
}
function myActivityHTML(a,d={}){
 const p=a.player?.player,c=d.crew;
 const balance=(label,v,unit,href)=>`<a class="mp-asset" href="${href}"><span><small>${label}</small><strong data-wallet-currency="${unit}">${shopPrice(v,unit,20)}</strong></span>${icon('chevron')}</a>`;
 return `<div class="mp-activity-grid">${mySection('보유 자산',`<div class="mp-assets">${balance('보유 골드',a.wallet?.balance,'G','#gold')}${balance('보유 실버',a.wallet?.silver_balance,'S','#rewards')}</div>${myError(a.wallet)}`,'',null,'mp-activity-panel mp-assets-card')}
 ${mySection('내 레벨',p?`<div class="mp-level"><strong>Lv.${p.level}</strong><span>${number(p.xp)} / ${p.next_xp===null?'MAX':number(p.next_xp)} XP</span></div><progress value="${p.progress}" max="1" aria-label="내 레벨 경험치"></progress>`:myError(a.player),myAll('#inventory','상세'),null,'mp-activity-panel mp-level-card')}
 ${myInventoryPreviewHTML(a)}
 ${mySection('내 크루',c?`<a class="mp-my-crew" href="#crew/${esc(c.id)}">${crewPicture(c,'crew-circle')}<span class="mp-crew-copy"><strong title="${esc(c.name)}">${crewNameHTML(c)}</strong><small>크루 멤버 ${number(c.members)}명</small></span>${icon('chevron')}</a><p class="mp-muted">${esc(c.description||'음악을 함께 나누는 우리 크루')}</p>`:myEmpty('현재 소속된 크루가 없습니다.'),myAll(c?'#crew/'+c.id:'#community/crews?browse=1'),null,'mp-activity-panel mp-crew-card')}
 ${mySection('계정 관리',`<nav class="mp-account-links" aria-label="계정 관리"><a href="#membership">${icon('ticket')}<span>구독 · 이용권 관리</span>${icon('chevron')}</a><a href="#payouts">${icon('wallet')}<span>정산 내역</span>${icon('chevron')}</a></nav>`,'',null,'mp-activity-panel mp-account-card')}</div>`;
}
function myRelationsRows(items,publicView=false){return items.length?`<div class="mp-relations">${items.map(r=>`<a class="mp-relation" href="${publicView?'#producer/'+esc(r.profile_id):'#relations'}"><span class="mp-mini-avatar">${avatarImage({id:r.profile_id,name:r.name,image_version:r.image_version})}</span><span><strong>${memberNickname(r)} ${icon('heart')}</strong><small>Lv.${r.level} · ${number(r.xp)} / ${r.next_xp===null?'MAX':number(r.next_xp)} XP</small><progress value="${r.progress}" max="1" aria-label="${esc(r.name)} 관계 경험치"></progress></span></a>`).join('')}</div>`:myEmpty('관계를 맺은 회원이 없습니다. 프로필에서 관계를 신청해 보세요.');}
function myActivityAside(a){
 const received=a.activity?.received||[];
 const rows=items=>`<div class="mp-activity-rows">${items.join('')}</div>`;
 return `<div class="mp-activity-aside">${mySection('받은 선물',myError(a.activity)||(received.length?rows(received.slice(0,3).map(g=>`<a href="${g.sender_profile_id?'#producer/'+esc(g.sender_profile_id):'#notifications?filter=gifts'}"><span class="mp-mini-avatar">${avatarImage({id:g.sender_profile_id,name:g.sender_name,image_version:g.image_version})}</span><span class="mp-gift-copy"><strong>${userNickname(g.sender_name,{profileId:g.sender_profile_id,userId:g.sender_id})}</strong><small>${esc(g.gift_name||'선물')} × ${g.quantity}</small><time>${myDate(g.created)}</time></span>${icon('chevron')}</a>`)):myEmpty('아직 받은 선물이 없습니다.')),myAll('#notifications?filter=gifts'),null,'mp-activity-panel mp-received-card')}</div>`;
}
async function mySelectTab(tab,updateURL=true,readApi=api,force=false){
 const s=myPageState;if(!s?.own||s.account!==me?.id||!['works','library','activity'].includes(tab))return;
 if(updateURL){
  if(s.tab===tab&&myPageRouteSelection(location.hash)===tab)return;
  const href=tab==='library'&&myPageRouteSelection(s.libraryRoute||'')==='library'?'#'+s.libraryRoute:myTabHref(tab);
  rememberMyPageRouteTarget(href);location.hash=href;return;
 }
 const content=$('#mp-content'),aside=$('#mp-aside-content');if(!content||!aside)return;
 const raw=location.hash.slice(1),ticket=renderId,revision=myPageRevision(),request=s.request=(s.request||0)+1;
 const mounted=()=>myPageState===s&&s.request===request&&s.tab===tab&&s.account===me?.id&&content.isConnected&&ticket===renderId&&location.hash.slice(1)===raw;
 const current=()=>mounted()&&!readApi.signal?.aborted&&(!readApi.current||readApi.current());
 s.tab=tab;s.pending=true;s.loadedTab=null;
 holdMyPageViewport(content,true);holdMyPageViewport(aside,true);
 s.feedCleanup?.();s.feedCleanup=null;
 const page=$('.mp-dashboard');
 if(page){
  page.dataset.mpView=tab;
  const banner=page.querySelector('.mp-works-banner>span');
  // The banner and icon remain mounted; only their tab-specific copy changes.
  if(banner){const template=document.createElement('template');template.innerHTML=myWorksBanner(tab);banner.innerHTML=template.content.querySelector('.mp-works-banner>span').innerHTML;}
 }
 const segment=$('.mp-segment');if(segment){segment.dataset.active=tab;segment.querySelectorAll('[role="tab"]').forEach(b=>{const active=b.dataset.mpTab===tab;b.setAttribute('aria-selected',active);b.tabIndex=active?0:-1;});}
 content.setAttribute('aria-labelledby','mp-tab-'+tab);
 const finish=()=>{s.pending=false;content.removeAttribute('aria-busy');aside.removeAttribute('aria-busy');holdMyPageViewport(content);holdMyPageViewport(aside);};
 const paint=result=>{
  if(tab==='works'){
   if(result.crew&&s.d.crew?.id===result.crew.id&&s.d.crew.badge_url!==result.crew.badge_url){
    const badge=page?.querySelector('.mp-crew-line .crew-name-badge');
    if(badge)badge.src=crewNameBadgeSrc(result.crew);
   }
   s.d=result;content.innerHTML=workFeedHTML({label:'내 작품'});aside.innerHTML='';
   s.feedCleanup=mountMyWorkFeed(content,false);syncSongCoverPlayback();
  }else if(tab==='library'){
   content.innerHTML=result.html;aside.innerHTML=result.libraryAside;remember(result.tracks||[]);bindMusicLibrary(result.musicLibrary);s.libraryRoute=raw;
  }else{s.activity=result;content.innerHTML=myActivityHTML(result,s.d);aside.innerHTML=myActivityAside(result);routeTracks=[];}
  s.loadedTab=tab;s.loadedRevision=revision;finish();icons();paintInteractions();
  if(tab==='activity'&&typeof paintWalletBalances==='function')paintWalletBalances();
 };
 const showError=message=>{
  s.loadedTab=null;content.innerHTML='<div role="alert">'+myEmpty(message)+'<button type="button" class="small-button" data-mp-tab-retry="'+tab+'">다시 시도</button></div>';aside.innerHTML='';finish();
 };
 if(tab==='works'&&!force&&s.worksRevision===revision&&s.worksUntil>Date.now()){paint(s.d);return;}
 content.setAttribute('aria-busy','true');aside.setAttribute('aria-busy','true');content.innerHTML=myLoading();aside.innerHTML=myLoading();
 let timedOut=false,timer;
 const scopedRead=async(...args)=>{
  const check=()=>{if(!current()||timedOut)throw Object.assign(new Error('이전 마이페이지의 요청입니다.'),{name:'AbortError'});};
  check();const result=await readApi(...args);check();return result;
 };
 scopedRead.signal=readApi.signal;scopedRead.current=()=>current()&&!timedOut;
 const timeout=new Promise(resolve=>{timer=setTimeout(()=>{if(current()){timedOut=true;showError('연결이 지연되고 있습니다. 다시 시도해 주세요.');}resolve();},20000);});
 try{
  const load=async()=>{
   if(tab==='works'){
    const id=s.d.profile?.id;
    if(id)return scopedRead(myProfileDashboardPath(id,true),'GET',undefined,{fresh:true});
    const self=await scopedRead('/api/me/profile','GET',undefined,{fresh:true});
    return self.profile.id?scopedRead(myProfileDashboardPath(self.profile.id,true),'GET',undefined,{fresh:true}):{...s.d,profile:self.profile};
   }
   return tab==='library'?myLibraryView(raw,scopedRead):myActivityData(scopedRead);
  };
  const result=await Promise.race([load(),timeout]);
  if(!current()||timedOut)return;
  if(revision!==myPageRevision()){void render();return;}
  if(tab==='works'){s.worksRevision=revision;s.worksUntil=Date.now()+30000;}
  paint(result);
 }catch(e){
  if(current()&&!timedOut){
   if(revision!==myPageRevision()&&e.status!==401&&e.status!==403)void render();
   else if(e.name!=='AbortError')showError(e.message);
  }
 }finally{clearTimeout(timer);if(mounted())s.pending=false;}
}
async function refreshMyPageRoute(raw,ticket,readApi=api,showCurrentTab){
 if(!canRefreshMyPageRoute(raw))return false;
 const s=myPageState,main=$('#main'),tab=myPageRouteSelection(raw),previous=main.dataset.route;
 if(myPageRouteSelection(previous)==='library')s.libraryRoute=previous;
 rememberMyPageRouteTarget(raw);main.dataset.route=raw;
 const fresh=tab==='works'?s.worksRevision===myPageRevision()&&s.worksUntil>Date.now():s.loadedRevision===myPageRevision();
 const pending=s.tab===tab&&!s.pending&&s.loadedTab===tab&&fresh?Promise.resolve():mySelectTab(tab,false,readApi);
 // Presentation is ready as soon as the content-local loading state exists.
 // Profile/header bindings and the global player stay attached throughout.
 if(ticket===renderId)showCurrentTab?.();
 await pending;
 if(ticket===renderId){if(myPendingTabFocus===tab)$('#mp-tab-'+tab)?.focus({preventScroll:true});myPendingTabFocus='';}
 return true;
}
const profileMobileLayout=window.matchMedia?.('(max-width: 800px)');
function placeProfileArtists(){
 const page=document.querySelector('.mp-dashboard');
 if(!page)return;
 const artists=page.querySelector('.mp-artists-card'),studio=page.querySelector('.mp-studio');
 if(!artists||!studio)return;
 // Move the existing section so cards and delegated actions keep their identity.
 if(profileMobileLayout.matches){
  if(artists.nextElementSibling!==studio)studio.before(artists);
 }else{
  const collections=page.querySelector('.mp-profile-collections');
  if(artists.parentElement!==collections)collections.append(artists);
 }
}
profileMobileLayout?.addEventListener('change',placeProfileArtists);
function bindMyPage(view){
 myWorkSearchObserver?.disconnect();myWorkSearchObserver=null;
 const s=myPageState=view?.mypage||null,profile=s?.d.profile||view?.memberHeader;
 if(profile)bindMemberHeader(profile);
 if(view?.profileWorks)bindProfileWorks(view.profileWorks);
 if(!s){myPendingTabFocus='';return;}
 if(s.own){
  for(const tab of ['works','library','activity'])rememberMyPageRouteTarget(myTabHref(tab));
  const content=$('#mp-content'),aside=$('#mp-aside-content');
  if(s.tab==='works')s.feedCleanup=mountMyWorkFeed(content,true);
  // Scrolling may release a tab-change reservation, never grow the page or
  // keep pushing the studio banner below the viewport.
  const scroll=()=>{if(myPageState===s&&!s.pending&&content?.isConnected){holdMyPageViewport(content,false,true);holdMyPageViewport(aside,false,true);}};
  const inventoryReads={player:0,inventory:0};
  const refreshStock=async event=>{
   const kind=event.detail?.kind;if(!kind||s.tab!=='activity'||!s.activity||s.account!==me?.id)return;
   const key=kind==='gifts'?'inventory':'player',request=s.request,ticket=++inventoryReads[key];
   try{
    const data=await api(key==='inventory'?'/api/me/gift-inventory':'/api/me/player','GET',undefined,{fresh:true});
    if(myPageState!==s||s.account!==me?.id||s.tab!=='activity'||s.request!==request||inventoryReads[key]!==ticket)return;
    s.activity[key]=data;
    const card=content?.querySelector('.mp-inventory-card');if(card)card.outerHTML=myInventoryPreviewHTML(s.activity);
   }catch{/* Keep the last confirmed inventory summary. */}
  };
  window.addEventListener('scroll',scroll,{passive:true});
  window.addEventListener('aifect:inventory-changed',refreshStock);
  registerRouteCleanup(()=>{
   s.request=(s.request||0)+1;
   window.removeEventListener('scroll',scroll);
   window.removeEventListener('aifect:inventory-changed',refreshStock);
   const destination=location.hash;
   if(s.tab==='works'&&s.account===me?.id&&/^#(?:manage|dubbing)\//.test(destination)&&
      new URLSearchParams(destination.split('?')[1]||'').get('from')==='works'){
    myWorkReturnProfile={account:s.account,data:s.d,until:Date.now()+300000};
   }
  });
 }
 bindProfileWorkJoins(document.querySelector('.mp-dashboard'),s.d);
 if(profileMobileLayout)placeProfileArtists();
 if(s.tab==='activity')void mySelectTab('activity',false);
 if(view.musicLibrary)bindMusicLibrary(view.musicLibrary);
 if(myPendingTabFocus===s.tab)$('#mp-tab-'+s.tab)?.focus({preventScroll:true});
 myPendingTabFocus='';
}
document.addEventListener('keydown',e=>{
 const b=e.target.closest('[data-mp-tab]');if(!b||e.ctrlKey||e.metaKey||e.altKey||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const tabs=['works','library','activity'],i=tabs.indexOf(b.dataset.mpTab),key=tabs[e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length];myPendingTabFocus=key;$('[data-mp-tab="'+key+'"]').focus({preventScroll:true});void mySelectTab(key);
});
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-mp-artist-add],[data-mp-tab],[data-mp-retry],[data-mp-tab-retry],[data-mp-artists],[data-mp-recent],[data-mp-dubbing-play]');if(!b)return;e.preventDefault();
 if(b.hasAttribute('data-mp-artist-add')){myArtistAddDialog();return;}
 if(b.dataset.mpTab){void mySelectTab(b.dataset.mpTab);return;}
 if(b.dataset.mpTabRetry){void mySelectTab(b.dataset.mpTabRetry,false,api,true);return;}
 if(b.hasAttribute('data-mp-retry')){void mySelectTab('activity',false);return;}
 if(b.hasAttribute('data-mp-artists')){dialog('<div class="mypage-dialog"><h2>소속 아티스트</h2>'+identityCards(myPageState.d.artists||[],'artist')+'</div>');return;}
 if(b.dataset.mpDubbingPlay){b.disabled=true;try{await playDubbingEdition(b.dataset.mpDubbingPlay);}catch(err){toast(err.message);}finally{b.disabled=false;}}
});
document.addEventListener('click',e=>{if(e.target.closest('#dialog .mypage-dialog a[href^="#"]'))$('#dialog').close();});
