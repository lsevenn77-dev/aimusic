(() => {
 const {loungeCategories:categories,loungeLimits:limits,loungeSearchScopes:searchScopes,loungeBody,loungeImage,loungeImageURL,loungeVideoURL,renderLoungeDocument,loungeCategoryBadge,loungeTeamByline,unavailableTrack,loungeActions,loungeReasons,loungeMemberHref,loungeSanctionHref}=AifectLoungeCore;
 const moderation=AifectLoungeModeration;
 const endpoint='/api/lounge',listRoute='#lounge',scrollPositions=new Map();
 const sorts={new:'최신글',popular:'인기글'},filterDefaults={category:'',sort:'new',scope:'all'};
 let editor,mountedList,activeListReturn='';
 const labelDate=time=>new Date(time*1000).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'short',timeStyle:'short'});
 const dayFormat=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'short'});
 const date=(time,dayOnly=false)=>{
  const timestamp=new Date(time*1000),full=labelDate(time);
  return `<time datetime="${timestamp.toISOString()}"${dayOnly?' title="'+esc(full)+'"':''}>${esc(dayOnly?dayFormat.format(timestamp):full)}</time>`;
 };
 const select=(items,value)=>Object.entries(items).map(([k,label])=>`<option value="${esc(k)}"${k===value?' selected':''}>${esc(label)}</option>`).join('');
 const query=(raw)=>new URLSearchParams(raw.split('?')[1]||'');
 const listQuery=raw=>new URLSearchParams([...query(raw)].filter(([key])=>['category','sort','scope','q','page'].includes(key)));
 const canonical=(id='')=>'/lounge'+(id?'/'+encodeURIComponent(id):'');
 const go=route=>{
  if(location.hash===route){void render();return;}
  rememberListScroll();
  location.hash=route;
 };
 const board=(inner)=>'<section class="lounge-content">'+inner+'</section>';
 const titleBar=(title,desc='',actions='')=>`<header class="lounge-header"><div><h1>${esc(title)}</h1>${desc?'<p>'+esc(desc)+'</p>':''}</div>${actions}</header>`;
 const link=(hash,text,style='small-button',real='')=>`<a class="${style}" href="${esc(real||hash)}"${real?' data-lounge-route="'+esc(hash)+'"':''}>${esc(text)}</a>`;
 const noticeLink=()=>link('#support/new','1:1 문의','lounge-text-link','/support/new');
 const staff=()=>!!me&&!!authConfig.admin;
 const memberLabels={share:'링크 복사',report:'신고하기',edit:'수정하기',remove:'삭제하기'};
 const menuSlot=(item,kind,actions=[])=>actions.length||staff()?`<span class="lounge-operator">
  <span data-lounge-operator data-kind="${kind}" data-id="${esc(item.id)}" data-actions="${actions.join(' ')}"></span></span>`:'';
 const stateTag=item=>item.state&&item.state!=='public'?`<span class="lounge-status">${moderation.states[item.state]}</span>`:'';
 function mountMenus(root,perform,changed=render){
  for(const slot of root.querySelectorAll('[data-lounge-operator]:not([data-mounted])')){
   const {kind,id,actions}=slot.dataset;
   slot.dataset.mounted='1';
   const isPost=kind==='lounge_post',ownActions=actions?actions.split(' '):[];
   const choices=ownActions.map(value=>({value,label:memberLabels[value]}));
   const item=staff()?JSON.parse(slot.closest('[data-lounge-managed]').dataset.loungeManaged):null;
   if(item){
    choices.push(...moderation.actions({...item,kind}).map(value=>({
     value,label:['hide','delete','restore'].includes(value)?(isPost?'게시글 ':'댓글 ')+loungeActions[value]:loungeActions[value]
    })));
    if(moderation.removable(item))choices.push({value:'member',label:'작성자 회원 관리'},{value:'history',label:'작성자 제재 이력'});
   }
   if(!choices.length)continue;
   const dropdown=AifectDropdown.mount(slot,{options:choices,value:'','aria-label':perform?(isPost?'게시글 더보기':'댓글 더보기'):'게시글 관리',width:32,
    renderIcon:value=>value===''?(perform?'<span class="lounge-ellipsis" aria-hidden="true">⋯</span>':icon('more')):'',onChange:async value=>{
     dropdown.set({value:''});
     if(value==='member'||value==='history'){
      window.open(loungeMemberHref(item.user_id)+(value==='history'?'#lounge-history':''),'_blank','noopener');
      return;
     }
     try{
      if(ownActions.includes(value)){
       if(value==='remove')dropdown.set({disabled:true});
       try{await perform(value,slot,dropdown.button);}
       finally{if(value==='remove')dropdown.set({disabled:false});}
       return;
      }
      const data=await api('/api/admin/lounge/'+kind+'/'+encodeURIComponent(id),'GET',undefined,{fresh:true});
      if(!slot.isConnected||!staff())return;
      if(!moderation.actions(data.item).includes(value)){toast('대상의 상태가 변경되었습니다.');await render();return;}
      moderation.open({kind,id,version:data.item.version,title:data.item.title||'라운지 댓글',action:value,
       allowRestriction:moderation.removable(data.item),allowService:data.can_restrict_service,
       popup:AifectSupport.popup,request:(path,body)=>api(path,'POST',body),saved:async()=>{
        invalidateReads();
        toast('조치를 기록했습니다.');
        await changed(kind,slot);
       }});
     }catch(error){toast(error.message);}
    }});
  }
 }
 const managed=item=>staff()?' data-lounge-managed="'+esc(JSON.stringify({
  id:item.id,category:item.category,pinned:item.pinned,state:item.state,admin_deleted:item.admin_deleted,user_id:item.user_id,notice_from:item.notice_from
 }))+'"':'';
 const authorRoute=row=>row.profile_id?'#producer/'+encodeURIComponent(row.profile_id):row.public_id?'#member/'+encodeURIComponent(row.public_id):'';
 const authorPhoto=row=>avatarImage({id:row.profile_id,image_version:row.image_version,name:row.author},'producer',false,false);
 const author=(row)=> {
  if(row.category==='notice')return loungeTeamByline;
  const inside=authorPhoto(row)+'<span>'+esc(row.author)+'</span>',route=authorRoute(row);
  return route?'<a class="lounge-author" href="'+route+'">'+inside+'</a>':'<span class="lounge-author">'+inside+'</span>';
 };
 const imageGrid=(p)=>p.images.length?`<div class="lounge-images">${p.images.map((image,i)=>{
  const src=loungeImageURL(p.id,image),alt='게시글 첨부 이미지 '+(i+1);
  return `<button type="button" class="lounge-zoom"><img src="${esc(src)}" alt="${esc(alt)}" loading="lazy"></button>`;
 }).join('')}</div>`:'';
 const trackKind=t=>t.kind==='original'?'제작곡':t.cover_mode==='duet'?'듀엣 커버곡':'솔로 커버곡';
 const trackArtist=t=>t.kind==='cover'?t.artist.replace(/ · (?:커버|듀엣)$/,''):t.artist;
 const music=(t,mode,controls='')=>t?`<div class="lounge-music${mode==='inline'?' lounge-music-card':''}">${cover(t)}<div class="lounge-music-meta"><strong>${esc(t.title)}</strong><span>${esc(trackArtist(t))} · ${trackKind(t)}</span></div>
  <button type="button" class="${mode==='inline'?'lounge-tool':'small-button'}" data-lounge-play="${esc(t.id)}" aria-label="${esc(t.title)} 재생" title="재생">${icon('play',17)}${mode==='inline'?'':'재생'}</button>
  ${mode==='detail'?link('#song/'+encodeURIComponent(t.id),'곡 감상'):mode==='pick'?'<button type="button" class="small-button" data-lounge-select="'+esc(t.id)+'">첨부</button>':controls}
 </div>`:`<div class="lounge-music lounge-music-card"><div class="lounge-music-meta lounge-track-unavailable">${unavailableTrack}</div>${controls}</div>`;
 const videoTitles=new Map(),videoFallback='유튜브 영상 제목을 확인할 수 없습니다.';
 function videoCard({id,short},editControls=''){
  const source='https://i.ytimg.com/vi/'+encodeURIComponent(id)+'/hqdefault.jpg';
  const cover=`<img src="${source}" alt="" loading="lazy" draggable="false"><span>${icon('play',24)}</span>`;
  return `<figure class="lounge-video${short?' lounge-video-short':''}" data-lounge-video="${esc(id)}">
   <div class="lounge-video-screen">
    ${editControls?`<div class="lounge-video-cover">${cover}</div>`:`<button type="button" class="lounge-video-cover" data-lounge-video-play aria-label="유튜브 영상 재생">${cover}</button>`}
   </div>
   <figcaption><div class="lounge-video-caption"><strong data-lounge-video-title>${videoFallback}</strong><span>YouTube</span></div>
    ${editControls||`<a class="text-link" href="${loungeVideoURL(id)}" target="_blank" rel="noopener noreferrer ugc nofollow">YouTube에서 보기</a>`}
    <p class="lounge-video-status" role="status"></p>
   </figcaption>
  </figure>`;
 }
 async function hydrateVideo(card){
  const thumb=card.querySelector('img');
  if(thumb.complete&&!thumb.naturalWidth)thumb.hidden=true;
  else thumb.addEventListener('error',()=>{thumb.hidden=true;},{once:true});
  const id=card.dataset.loungeVideo;
  let title=videoTitles.get(id);
  if(!title){
   title=api(endpoint+'/youtube?'+new URLSearchParams({id}),'GET',undefined,{fresh:true})
    .then(value=>value.title).catch(()=>null);
   videoTitles.set(id,title);
   if(videoTitles.size>50)videoTitles.delete(videoTitles.keys().next().value);
  }
  const text=await title;
  if(text&&card.isConnected)card.querySelector('[data-lounge-video-title]').textContent=text;
 }
 let youtubeAPI;
 function loadYouTube(){
  if(window.YT?.Player)return Promise.resolve(window.YT);
  return youtubeAPI??=new Promise((resolve,reject)=>{
   const script=document.createElement('script'),previous=window.onYouTubeIframeAPIReady;
   function finish(){
    clearTimeout(timer);
    if(window.onYouTubeIframeAPIReady===ready)window.onYouTubeIframeAPIReady=previous;
    if(window.YT?.Player){resolve(window.YT);return;}
    script.remove();reject(Error('유튜브 플레이어를 불러오지 못했습니다.'));
   }
   const ready=()=>{try{previous?.();}finally{finish();}};
   const timer=setTimeout(finish,10000);
   window.onYouTubeIframeAPIReady=ready;
   script.src='https://www.youtube.com/iframe_api';script.async=true;script.onerror=finish;
   document.head.append(script);
  }).catch(error=>{youtubeAPI=null;throw error;});
 }
 function bindVideos(root){
  let active;
  const pause=()=>active?.player?.pauseVideo?.();
  function clear(){
   if(!active)return;
   const {player,frame,button,status,timer}=active;
   active=null;clearTimeout(timer);player?.destroy?.();frame?.remove();
   button.hidden=false;button.disabled=false;status.textContent='';
  }
  for(const card of root.querySelectorAll('[data-lounge-video]'))void hydrateVideo(card);
  audio.addEventListener('play',pause);
  window.addEventListener('aifect-ad-start',pause);
  registerRouteCleanup(()=>{
   audio.removeEventListener('play',pause);window.removeEventListener('aifect-ad-start',pause);clear();
  });
  return async button=>{
   clear();
   const card=button.closest('[data-lounge-video]'),status=card.querySelector('.lounge-video-status');
   const entry={button,status};
   active=entry;button.disabled=true;status.textContent='유튜브 플레이어를 불러오고 있습니다.';
   function fail(message){
    if(active!==entry)return;
    clear();status.textContent=message;
   }
   try{
    const youtube=await loadYouTube();
    if(active!==entry||!card.isConnected)return;
    const frame=entry.frame=document.createElement('iframe');
    const playerParams=new URLSearchParams({autoplay:'0',playsinline:'1',enablejsapi:'1',origin:location.origin});
    frame.src='https://www.youtube.com/embed/'+encodeURIComponent(card.dataset.loungeVideo)+'?'+playerParams;
    frame.title=card.querySelector('[data-lounge-video-title]').textContent;
    frame.referrerPolicy='strict-origin-when-cross-origin';frame.allow='encrypted-media; picture-in-picture; fullscreen';
    frame.allowFullscreen=true;
    button.after(frame);button.hidden=true;
    entry.timer=setTimeout(()=>fail('유튜브 플레이어를 불러오지 못했습니다.'),15000);
    entry.player=new youtube.Player(frame,{events:{
     onReady:()=>{clearTimeout(entry.timer);if(active===entry){status.textContent='';frame.focus({preventScroll:true});}},
     onStateChange:({data,target})=>{
      if(active!==entry||data!==youtube.PlayerState.PLAYING)return;
      if(window.AifectAudioAds?.active){target.pauseVideo();return;}
      audio.pause();
     },
     onError:({data})=>fail(data===100?'삭제되었거나 비공개된 영상입니다.':
      [101,150].includes(data)?'이 영상은 YouTube에서 감상할 수 있습니다.':'영상을 재생할 수 없습니다.')
    }});
   }catch(error){fail(error.message);}
  };
 }
 const pager=(q,page,more,base=listRoute)=>page===1&&!more?'':`<nav class="lounge-pagination" aria-label="페이지 이동">
  ${page>1?link(withParams(q,{page:page-1},base),'이전'):''}<span>${page} 페이지</span>${more?link(withParams(q,{page:page+1},base),'다음'):''}</nav>`;
 function withParams(current,changes,base=listRoute){
  const q=new URLSearchParams(current);
  for(const [key,value] of Object.entries(changes)){
   if(value&&value!==1)q.set(key,value);else q.delete(key);
  }
  return base+(q.size?'?'+q:'');
 }
 function listResults(data,q){
  const rows=data.items.map(p=>{
   const notice=p.category==='notice',pinLabel=p.pinned?'상단 고정':'공지';
   return `<tr class="lounge-board-row${notice?' lounge-board-row-notice':''}"${managed(p)}>
   <td class="lounge-board-pin-cell">${notice?`<span class="lounge-board-pin" role="img" aria-label="${pinLabel}" title="${pinLabel}">${icon('dmPin',16)}</span>`:''}</td>
   <td class="lounge-board-title"><div class="lounge-board-title-line">
    <span class="lounge-board-category">${loungeCategoryBadge(p.category)}</span>
    <a href="${esc(canonical(p.id))}" data-lounge-route="#lounge/${esc(p.id)}">${esc(p.title)}</a>
    ${!notice&&p.comment_count?`<span class="lounge-board-count" aria-label="댓글 ${p.comment_count}개">(${p.comment_count})</span>`:''}
    ${p.has_images?`<span class="lounge-board-attachment" title="이미지 첨부" aria-label="이미지 첨부">${icon('image',14)}</span>`:''}
    ${p.has_music?`<span class="lounge-board-attachment" title="음악 첨부" aria-label="음악 첨부">${icon('music',14)}</span>`:''}
   </div></td>
   <td class="lounge-board-author">${author(p)}</td>
   <td class="lounge-board-date">${date(p.created,true)}</td>
   <td class="lounge-board-metric"><span class="lounge-board-mobile-stat">${icon('heart',14)}<span class="sr-only">좋아요 </span></span>${number(p.likes)}${menuSlot(p,'lounge_post')}</td>
   </tr>`;
  }).join('');
  const blank=q.get('q')?AifectMessages.searchEmpty:q.get('category')?'이 말머리에 게시글이 없습니다.':'아직 게시글이 없습니다.';
  return `<table class="lounge-board-table" aria-label="라운지 게시글">
   <thead><tr><td class="lounge-board-pin-cell" aria-hidden="true"></td><th scope="col">제목</th><th class="lounge-board-author" scope="col">작성자</th>
    <th class="lounge-board-date" scope="col">작성일</th><th class="lounge-board-metric" scope="col">좋아요</th></tr></thead>
   <tbody>${rows||`<tr class="lounge-board-empty"><td class="lounge-empty" colspan="5">${blank}</td></tr>`}</tbody></table>${pager(q,data.page,data.more)}`;
 }
 function listMarkup(data,q){
  return `<section class="lounge-content lounge-board"><header class="lounge-board-header"><h1>라운지</h1>
   <form class="lounge-board-tools" data-lounge-search role="search" aria-label="라운지 게시글 검색">
    <select name="category" data-dropdown="md" aria-label="말머리">${select({'':'말머리 전체',...categories},q.get('category')||'')}</select>
    <select name="sort" data-dropdown="md" aria-label="정렬">${select(sorts,q.get('sort')||'new')}</select>
    <select name="scope" data-dropdown="md" aria-label="검색 범위">${select(searchScopes,q.get('scope')||'all')}</select>
    <div class="lounge-board-search"><label class="sr-only" for="lounge-search">게시글 검색</label>
     <input type="search" id="lounge-search" name="q" maxlength="100" data-plain-search placeholder="게시글 검색" value="${esc(q.get('q')||'')}">
     <button type="submit" aria-label="검색">${icon('search',17)}</button></div>
   </form><a class="lounge-board-write" href="/lounge/write" data-lounge-route="#lounge/write">${icon('plus',17)}글쓰기</a></header>
   <div data-lounge-results>${listResults(data,q)}</div>
   <footer class="lounge-footer">서비스 이용 문의와 개선 건의는 고객센터 ${noticeLink()}로 보내 주세요.</footer></section>`;
 }
 function rememberListScroll(){
  const list=mountedList,hash=list?.root.dataset.loungeList;
  if(hash!==location.hash||list.results.hasAttribute('aria-busy'))return;
  // Fragment updates can hide the outgoing list before hashchange fires.
  scrollPositions.set(hash,scrollY);
  if(scrollPositions.size>30)scrollPositions.delete(scrollPositions.keys().next().value);
 }
 function restoreListScroll(hash,top=scrollPositions.get(hash)||0){
  requestAnimationFrame(()=>{if(location.hash===hash)scrollTo(0,top);});
 }
 function canRefreshList(raw){
  return /^lounge(?:\?|$)/.test(raw)&&!!mountedList?.root.isConnected&&mountedList.account===(me?.id||'');
 }
 async function refreshList(raw,read,ready){
  const list=mountedList,{root,form,results}=list,hash='#'+raw,q=listQuery(hash),previous=listQuery(root.dataset.loungeList);
  const changed=root.dataset.loungeList!==hash,top=scrollPositions.get(hash)||0;
  for(const [name,fallback] of Object.entries(filterDefaults)){
   const field=form.elements[name],value=q.get(name)||fallback;
   if(field.value!==value)field.value=value;
  }
  if(q.get('q')!==previous.get('q'))form.elements.q.value=q.get('q')||'';
  root.dataset.loungeList=hash;
  $('#main').dataset.route=raw;
  results.setAttribute('aria-busy','true');
  ready?.();
  const current=()=>mountedList===list&&location.hash===hash&&read.current();
  try{
   const data=await read(endpoint+'?'+q);
   if(current()){
    results.innerHTML=listResults(data,q);
    mountMenus(results);
    if(changed)restoreListScroll(hash,top);
   }
  }catch(error){
   if(current())results.innerHTML=`<div class="lounge-empty"><p role="alert">${esc(error.status?error.message:'게시글을 불러오지 못했습니다.')}</p>
    <button type="button" class="small-button" data-lounge-retry>다시 시도</button></div>`;
  }finally{if(current())results.removeAttribute('aria-busy');}
 }
 const leaveEditor=()=>{editor=null;};
 const draftPrefix='aifect-lounge-draft:';
 function readDraft(key){try{return JSON.parse(sessionStorage.getItem(key)||'null');}catch{return null;}}
 function discard(key){try{sessionStorage.removeItem(key);}catch{}}
 function clearDrafts(){
  leaveEditor();
  try{Object.keys(sessionStorage).filter(key=>key.startsWith(draftPrefix)).forEach(discard);}catch{}
 }
 function loginGate(label){
  return {html:board(titleBar(label)+`<p>로그인 후 이용할 수 있습니다.</p><button class="primary-button" type="button" data-lounge-login>로그인</button>`),lounge:{type:'gate'}};
 }
 function errorView(error,title='라운지'){
  const status=error.status===404||error.status===410;
  return {html:board(titleBar(title)+`<div class="lounge-empty"><p>${esc(error.message)}</p>
   ${status?(title==='라운지'?link(listRoute,'라운지 목록'):link('#support/inquiries','내 문의 내역')):'<button type="button" class="small-button" data-lounge-retry>다시 시도</button>'}</div>`),lounge:{type:'error'}};
 }
 async function editorView(post,read){
  const composer=await import('/lounge-editor.js');
  if(!read.current())throw Object.assign(Error('이전 화면의 요청입니다.'),{name:'AbortError'});
  const state=await composer.loadEditor({member:me.id,post,readTrack:id=>read(endpoint+'/music?'+new URLSearchParams({id}))});
  return {html:board(composer.editorMarkup(state,noticeLink())),lounge:{type:'editor',composer,...state},tracks:[]};
 }
 function commentForm(mode='root'){
  const label=mode==='edit'?'댓글 수정':mode==='reply'?'답글을 남겨 주세요.':'댓글을 남겨 주세요.';
  return `<form class="lounge-comment-form song-comment-compose-row" data-lounge-comment-form data-comment-reveal>
   ${mode==='edit'?'':`<span class="comment-avatar profile-avatar">${avatarImage(me||{},'producer',false)}</span>`}
   <div class="lounge-compose-field"><textarea data-comment-input name="body" rows="1" maxlength="${limits.comment}" required
    aria-label="${label}" placeholder="${label}"${me?'':' readonly'}></textarea>
    <div class="lounge-compose-actions">${mode==='root'?'':`<button class="text-link" type="button" data-lounge-cancel aria-label="취소">${icon('x',16)}</button>`}
     <button class="primary-button song-comment-submit" ${me?'type="submit" disabled':'type="button" data-lounge-login'}>${me?(mode==='edit'?'저장':'등록'):'로그인'}</button></div></div>
   <p role="alert" class="form-error"></p></form>`;
 }
 const moreComments=label=>`<button type="button" class="text-link lounge-comments-more" data-lounge-more hidden>${label}</button>`;
 function commentRow(c,{restricted,privatePost}){
  const child=!!c.parent_id,visible=!c.deleted&&(!c.state||c.state==='public')&&!privatePost,replyable=visible&&!restricted;
  const choices=c.own?[...(visible&&!restricted?['edit']:[]),'remove']:visible?['report']:[];
  const route=authorRoute(c),authorName=`<strong class="comment-author">${route?`<a href="${route}">${esc(c.author)}</a>`:esc(c.author)}</strong>`;
  const count=c.reply_count||0;
  return `<article class="lounge-comment live-comment${child?' is-reply':''}${c.deleted?' lounge-deleted':''}" id="lounge-comment-${esc(c.id)}"
    data-lounge-comment="${esc(c.id)}" data-version="${c.version||''}" data-state="${esc(c.state||'')}" data-replyable="${replyable}"${managed(c)}>
   ${child?'<span class="song-reply-icon" aria-hidden="true">'+icon('corner-down-right')+'</span>':''}
   <span class="comment-avatar profile-avatar">${c.deleted?avatarImage({},'producer',false,false):authorPhoto(c)}</span>
   <div class="lounge-comment-copy">${c.deleted?'<p class="song-comment-body">삭제된 댓글입니다.</p>':`
    ${commentMetaHTML(c,authorName,{className:'song-comment-meta',extra:stateTag(c)})}
    <p class="song-comment-body" data-lounge-comment-body>${esc(c.body)}</p>`}
    <div class="inline-actions song-comment-actions">
     ${replyable?`<button type="button" class="text-link" data-lounge-reply aria-expanded="false" aria-controls="lounge-reply-form-${esc(c.parent_id||c.id)}">${icon('message',16)}<span>답글</span></button>`:''}
     ${child?'':`<button type="button" class="text-link" data-lounge-show-replies data-count="${count}" aria-controls="lounge-replies-${esc(c.id)}" aria-expanded="false"${count?'':' hidden'}>답글 ${number(count)}개 보기</button>`}</div>
    ${c.deleted?'':menuSlot(c,'lounge_comment',choices)}
   </div></article>`;
 }
 function commentThread(c,context){
  return `<div class="song-comment-thread" data-lounge-thread="${esc(c.id)}">${commentRow(c,context)}
   <div class="lounge-reply-compose" id="lounge-reply-form-${esc(c.id)}"></div>
   <div class="song-comment-replies" id="lounge-replies-${esc(c.id)}" hidden><div data-lounge-replies></div>${moreComments('답글 더 보기')}</div></div>`;
 }
 function postView(p,comments,q,permissions){
  const returnRoute=activeListReturn||listRoute;
  const privatePost=p.state!=='public',notice=p.category==='notice',reason=p.restriction_reason;
  const choices=privatePost?[]:['share'];
  if(!notice){
   if(p.own){if(!privatePost&&!permissions.post)choices.push('edit');choices.push('remove');}
   else if(!privatePost)choices.push('report');
  }
  const tracks=new Map((p.tracks||[]).map(track=>[track.id,track]));
  const body=p.document?renderLoungeDocument(p.document,{
   copy:true,image:id=>loungeImage(loungeImageURL(p.id,id),'게시글 첨부 사진',{zoom:true}),
   music:({id})=>music(tracks.get(id),'inline'),youtube:attrs=>videoCard(attrs)
  }):loungeBody(p.body,{copy:true,notice});
  return {html:board(`<div class="lounge-back"><a class="lounge-back-link" href="${esc(returnRoute)}">${icon('chevron-left',18)}<span>목록</span></a></div>
   <article class="lounge-post"${managed(p)}>
   <header class="lounge-post-heading"><div class="lounge-post-title">${loungeCategoryBadge(p.category)}<h1>${esc(p.title)}</h1></div>
   ${menuSlot(p,'lounge_post',choices)}</header>
   <div class="lounge-post-meta">${author(p)}${date(p.created)}${stateTag(p)}</div>
   ${privatePost?`<div class="lounge-restriction"><strong>${moderation.states[p.state]} 처리된 게시글입니다.</strong>
    ${reason?`<p>${esc(loungeReasons[reason.reason])}${reason.public_note?' · '+esc(reason.public_note):''}</p><a href="${esc(loungeSanctionHref(reason.id))}">제재 안내 보기</a>`:''}</div>`:''}
   <div class="lounge-body${p.document?' lounge-rich-body':''}">${body}</div>
   ${p.document?'':imageGrid(p)+(p.track?music(p.track,'detail'):p.has_music?'<p class="lounge-track-unavailable">'+unavailableTrack+'</p>':'')}
   ${privatePost?'':`<div class="lounge-post-actions"><button type="button" class="small-button" data-lounge-like aria-pressed="${!!p.liked}">
    ${icon('heart',18)}<span>좋아요</span><span data-lounge-like-count>${number(p.likes)}</span></button></div>`}</article>
   ${notice?'':`<div class="lounge-discussion"><section class="comments-panel lounge-comments" aria-labelledby="lounge-comments-heading">
    <header class="section-heading"><h2 id="lounge-comments-heading">댓글 <span data-lounge-comment-count aria-live="polite">${number(p.comment_count)}</span></h2></header>
    ${privatePost?'':permissions.comment?moderation.restrictionInfo(permissions.comment):commentForm()}
    <div data-lounge-comment-list data-pages="1">${comments.items.map(c=>commentThread(c,{restricted:!!permissions.comment,privatePost})).join('')}</div>
    <p class="quiet lounge-comments-empty" data-lounge-empty${privatePost||comments.items.length?' hidden':''}>아직 댓글이 없습니다.</p>
    ${moreComments('댓글 더 보기')}<button type="button" class="text-link lounge-comments-more" data-lounge-retry-comments hidden>댓글 다시 불러오기</button>
   </section></div>`}`),lounge:{type:'detail',post:p,q,permissions,commentsMore:comments.more},tracks:[]};
 }
 async function view(base,param,raw,read){
  if(base!=='lounge')return null;
  try{
   if((param==='write'||raw.split('?')[0].endsWith('/edit'))&&!me)return loginGate('라운지');
   if(!param){
    const q=listQuery(raw);
    const data=await read(endpoint+'?'+q);
    return {html:listMarkup(data,q),lounge:{type:'list',hash:'#'+raw}};
   }
   const editing=raw.split('?')[0].endsWith('/edit');
   const permissions=me?await read(endpoint+'/permissions','GET',undefined,{fresh:true}):{};
   if((param==='write'||editing)&&permissions.post)return {html:board(titleBar(editing?'게시글 수정':'글쓰기')+
    moderation.restrictionInfo(permissions.post)+link(listRoute,'라운지 목록')),lounge:{type:'limited'}};
   if(param==='write')return await editorView(null,read);
   const {post}=await read(endpoint+'/'+encodeURIComponent(param));
   if(editing){
    if(!post.own||post.category==='notice'||post.state!=='public')return errorView(Object.assign(Error('공개된 본인 게시글만 수정할 수 있습니다.'),{status:404}));
    return await editorView(post,read);
   }
   const q=query(raw),params=new URLSearchParams(q);if(staff())params.set('manage','1');
   const comments=post.category!=='notice'&&(post.state==='public'||staff())?await read(endpoint+'/'+encodeURIComponent(param)+'/comments?'+params):{items:[]};
   return postView(post,comments,q,permissions);
  }catch(error){return errorView(error);}
 }
 function guard(route){
  const outgoing=document.querySelector('.lounge-content');
  if(outgoing?.dataset.loungeList&&outgoing.dataset.loungeList!==route){
   activeListReturn=outgoing.dataset.loungeList;
  }
  if(!editor||editor.hash===route)return false;
  if(editor.dirty&&(editor.form._busy||!confirm('작성 중인 글을 임시 저장하고 이동하시겠습니까?'))){
   history.replaceState(history.state,'',editor.hash);return true;
  }
  return false;
 }
 const clipboard=async(text,done)=>{
  try{await navigator.clipboard.writeText(text);toast(done);}
  catch{toast('복사하지 못했습니다. 브라우저의 클립보드 권한을 확인해 주세요.');}
 };
 async function playMusic(tid,post){
  if(post){
   const {track}=await api(endpoint+'/'+encodeURIComponent(post)+'/music/'+encodeURIComponent(tid),'GET',undefined,{fresh:true});
   if(track.id!==tid)throw Object.assign(Error(unavailableTrack),{status:404});
  }else{
   try{await api(endpoint+'/music?'+new URLSearchParams({id:tid}),'GET',undefined,{fresh:true});}
   catch{throw Error(unavailableTrack);}
  }
  if(current?.id===tid){$('#play-toggle').click();return;}
  await play(tid);
 }
 function openPicker(onPick){
  const modal=AifectSupport.popup('아이펙트 음악 첨부',`<form class="lounge-picker-search">
   <label>곡 또는 아티스트<input type="search" name="q" maxlength="100" data-plain-search placeholder="곡 제목·아티스트 검색"></label>
   <label>음악 유형<select name="kind" data-dropdown="md" aria-label="음악 유형"><option value="">전체</option><option value="original">제작곡</option><option value="cover">커버곡</option></select></label>
   <button type="submit" class="small-button">검색</button></form><div data-lounge-music-results aria-live="polite"></div>`);
  const form=modal.querySelector('form'),results=modal.querySelector('[data-lounge-music-results]');
  AifectDropdown.mount(form.elements.kind);
  let page=1,serial=0;
  async function search(){
   const ticket=++serial;
   results.textContent='음악을 불러오는 중입니다.';
   try{
    const q=new URLSearchParams(new FormData(form));q.set('page',page);
    const data=await api(endpoint+'/music?'+q);
    if(ticket!==serial||!modal.open||!results.isConnected)return;
    results.innerHTML=data.items.map(t=>music(t,'pick')).join('')||'<p>조건에 맞는 공개 음악이 없습니다.</p>';
    if(page>1)results.insertAdjacentHTML('beforeend','<button class="small-button" type="button" data-lounge-music-page="-1">이전</button>');
    if(data.more)results.insertAdjacentHTML('beforeend','<button class="small-button" type="button" data-lounge-music-page="1">다음</button>');
    results.onclick=async e=>{
     const button=e.target.closest('button');if(!button)return;
     if(button.hasAttribute('data-lounge-music-page')){page+=Number(button.dataset.loungeMusicPage);void search();}
     const picked=data.items.find(t=>t.id===button.dataset.loungeSelect);
     if(picked){onPick(picked);modal.close();}
     if(button.dataset.loungePlay){
      button.disabled=true;
      try{await playMusic(button.dataset.loungePlay);}
      catch(error){toast(error.message);}finally{button.disabled=false;}
     }
    };
    icons();
   }catch(error){if(ticket===serial)results.textContent=error.message;}
  }
  form.onsubmit=e=>{e.preventDefault();page=1;void search();};
  void search();
  return modal;
 }
 function bindEditor(root,state){
  const {post,composer}=state;
  editor=composer.mountEditor(root,state,{
   cancel:()=>go(activeListReturn||listRoute),
   submit:body=>api(endpoint+(post?'/'+encodeURIComponent(post.id):''),post?'PATCH':'POST',body),
   complete:result=>{leaveEditor();toast(post?'게시글을 수정했습니다.':'게시글을 등록했습니다.');go('#lounge/'+result.id);},
   openPicker,renderMusic:(track,controls)=>music(track,'inline',controls),playMusic,renderVideo:videoCard,hydrateVideo
  });
  const mounted=editor;
  registerRouteCleanup(()=>{if(editor===mounted)leaveEditor();});
 }
 function bindComments(panel,path,{post,q,permissions,commentsMore},mount){
  const list=panel.querySelector('[data-lounge-comment-list]'),count=panel.querySelector('[data-lounge-comment-count]');
  const empty=panel.querySelector('[data-lounge-empty]'),retry=panel.querySelector('[data-lounge-retry-comments]'),moreRoots=panel.querySelector(':scope > [data-lounge-more]');
  const context={restricted:!!permissions.comment,privatePost:post.state!=='public'};
  const target=q.get('comment')||'',threadOf=node=>node.closest('[data-lounge-thread]');
  const asNode=html=>{
   const template=document.createElement('template');
   template.innerHTML=html;
   return template.content.firstElementChild;
  };
  moreRoots.hidden=!commentsMore;
  let pending=Promise.resolve();
  const queue=work=>{
   const next=pending.then(()=>panel.isConnected&&work());
   pending=next.catch(()=>{});
   return next;
  };
  function paintThread(thread,replyCount,expanded){
   const button=thread.firstElementChild.querySelector('[data-lounge-show-replies]');
   const container=thread.querySelector('[data-lounge-replies]').parentElement;
   button.dataset.count=replyCount;
   button.hidden=!replyCount;
   container.hidden=!replyCount||!expanded;
   button.setAttribute('aria-expanded',String(!container.hidden));
   button.textContent='답글 '+number(replyCount)+'개 '+(container.hidden?'보기':'접기');
  }
  function paintRows(holder,items,append,parent){
   const key=parent?'loungeComment':'loungeThread',focus=document.activeElement;
   const rows=new Map([...holder.children].map(node=>[node.dataset[key],node]));
   let before=append?null:holder.firstElementChild;
   for(const c of new Map(items.map(item=>[item.id,item])).values()){
    let node=rows.get(c.id);
    if(append&&node)continue;
    rows.delete(c.id);
    const row=parent?node:node?.firstElementChild;
    if(!node)node=asNode(parent?commentRow(c,context):commentThread(c,context));
    else if(row.dataset.version!==String(c.version||'')||row.dataset.state!==(c.state||'')){
     const replacement=asNode(commentRow(c,context));
     row.replaceWith(replacement);
     if(parent){if(before===row)before=replacement;node=replacement;}
    }
    if(node!==before)holder.insertBefore(node,before);
    before=node.nextElementSibling;
    if(!parent)paintThread(node,c.reply_count||0,!node.querySelector('[data-lounge-replies]').parentElement.hidden);
   }
   if(!append)for(const node of rows.values())node.remove();
   if(focus!==document.activeElement&&holder.contains(focus))focus.focus({preventScroll:true});
   mount(holder);
  }
  async function loadRows(holder,{append=false}={}){
   const parent=holder===list?'':threadOf(holder).dataset.loungeThread;
   const loaded=Number(holder.dataset.pages||0);
   const pages=append?[loaded+1]:Array.from({length:Math.max(1,loaded)},(_,i)=>i+1);
   const loadedPages=await Promise.all(pages.map(page=>{
    const params=new URLSearchParams(parent?{parent,replies:page}:{comments:page});
    if(target)params.set('comment',target);
    if(staff())params.set('manage','1');
    return api(path+'/comments?'+params,'GET',undefined,{fresh:true});
   }));
   if(!holder.isConnected)return;
   const last=loadedPages.at(-1);
   paintRows(holder,loadedPages.flatMap(page=>page.items),append,parent);
   holder.dataset.pages=pages.at(-1);
   const more=parent?holder.nextElementSibling:moreRoots;
   more.hidden=!last.more;
   count.textContent=number(last.comment_count);
   if(!parent)empty.hidden=context.privatePost||!!list.childElementCount;
  }
  const dirty=new Set();
  async function refresh(thread){
   dirty.add(list);
   const replies=thread?.querySelector('[data-lounge-replies]');
   if(replies?.dataset.pages)dirty.add(replies);
   try{
    for(const holder of dirty){if(holder.isConnected)await loadRows(holder);dirty.delete(holder);}
    retry.hidden=true;
   }catch{retry.hidden=false;}
  }
  function focusComment(){
   const node=document.getElementById('lounge-comment-'+target);
   if(!panel.contains(node))return false;
   node.tabIndex=-1;node.scrollIntoView({block:'center'});node.focus({preventScroll:true});
   return true;
  }
  async function toggleReplies(thread,show,reload=true){
   const holder=thread.querySelector('[data-lounge-replies]'),toggle=thread.firstElementChild.querySelector('[data-lounge-show-replies]');
   if(show&&reload)await loadRows(holder);
   if(thread.isConnected)paintThread(thread,Number(toggle.dataset.count),show);
  }
  if(target)requestAnimationFrame(()=>{
   if(!panel.isConnected||focusComment())return;
   const thread=list.firstElementChild;
   if(!thread?.querySelector('[data-lounge-show-replies]:not([hidden])'))return;
   void queue(async()=>{await toggleReplies(thread,true);focusComment();}).catch(error=>toast(error.message));
  });
  function setupForm(form,mode,row=null,trigger=null){
   const thread=row&&threadOf(row),id=mode==='edit'?row.dataset.loungeComment:thread?.dataset.loungeThread;
   const uid=me.id,key=draftPrefix+uid+':comment:'+post.id+':'+mode+':'+(id||'');
   const input=form.elements.body,submit=form.querySelector('[type=submit]'),cancel=form.querySelector('[data-lounge-cancel]');
   const body=mode==='edit'?row.querySelector('[data-lounge-comment-body]'):null;
   let draft=readDraft(key)||{};
   input.value=draft.text??body?.textContent??'';
   if(body)body.hidden=true;
   const persist=()=>{try{sessionStorage.setItem(key,JSON.stringify(draft));}catch{}};
   const remember=()=>{
    const text=input.value;
    if(draft.text?.trim()!==text.trim())draft.requestId=null;
    draft.text=text;
    persist();
   };
   const update=()=>{submit.disabled=form._busy||!input.value.trim();};
   const finish=()=>{
    const latest=readDraft(key);
    if(form.isConnected||latest?.text===draft.text&&latest?.requestId===draft.requestId)discard(key);
    if(mode==='root'){draft={};form.reset();return;}
    const restore=form.contains(document.activeElement)||document.activeElement===document.body;
    if(body)body.hidden=false;
    form.remove();
    if(mode==='reply')trigger?.setAttribute('aria-expanded','false');
    if(restore)trigger?.focus({preventScroll:true});
   };
   input.oninput=()=>{remember();update();};
   if(cancel)cancel.onclick=finish;
   if(cancel)form.onkeydown=e=>{if(e.key==='Escape'&&!e.isComposing&&!form._busy){e.preventDefault();finish();}};
   const send=busyForm(form,fd=>queue(async()=>{
    if(!form.isConnected||uid!==me?.id)return;
    const text=String(fd.get('body')||'').trim();
    if(mode==='edit'){
     const version=Number(row.dataset.version);
     await api(path+'/comments/'+encodeURIComponent(id),'PATCH',{body:text,version});
     if(row.isConnected){
      row.dataset.version=version+1;body.textContent=text;
      const meta=row.querySelector('.comment-meta');
      if(!meta.querySelector('.comment-edited'))meta.insertAdjacentHTML('beforeend','<span class="comment-edited">· 수정됨</span>');
     }
     finish();
    }else{
     draft.text=input.value;draft.requestId||=crypto.randomUUID();persist();
     await api(path+'/comments','POST',{body:text,request_id:draft.requestId,parent_id:id||null});
     finish();
     if(!panel.isConnected)return;
     if(thread){
      const holder=thread.querySelector('[data-lounge-replies]');
      holder.dataset.pages||='1';
     }
     await refresh(thread);
     if(thread?.isConnected&&!dirty.size)await toggleReplies(thread,true,false);
     if(typeof refreshActivityBadge==='function')void refreshActivityBadge();
    }
    if(panel.isConnected)toast(mode==='edit'?'댓글을 수정했습니다.':mode==='reply'?'답글을 등록했습니다.':'댓글을 등록했습니다.');
   }));
   form.onsubmit=async event=>{
    event.preventDefault();
    if(form._busy||!input.value.trim())return;
    input.readOnly=true;if(cancel)cancel.disabled=true;
    try{await send(event);}
    finally{input.readOnly=false;if(cancel)cancel.disabled=false;update();}
   };
   update();sizeCommentInput(input);
  }
  if(me){const form=panel.querySelector('[data-lounge-comment-form]');if(form)setupForm(form,'root');}
  function openForm(mode,row,trigger){
   if(!me){askLogin();return;}
   const holder=mode==='reply'?threadOf(row).querySelector('.lounge-reply-compose'):row.querySelector('.lounge-comment-copy');
   let form=holder.querySelector('[data-lounge-comment-form]');
   if(!form){
    form=asNode(commentForm(mode));
    if(mode==='edit')row.querySelector('[data-lounge-comment-body]').after(form);
    else{holder.append(form);trigger.setAttribute('aria-expanded','true');}
    setupForm(form,mode,row,trigger);
   }
   form.elements.body.focus();
  }
  panel.onclick=async e=>{
   const button=e.target.closest('button');
   if(!button||button.disabled)return;
   if(button.hasAttribute('data-lounge-reply')){openForm('reply',button.closest('[data-lounge-comment]'),button);return;}
   const thread=threadOf(button),show=button.hasAttribute('data-lounge-show-replies');
   if(!show&&!button.hasAttribute('data-lounge-more')&&button!==retry)return;
   button.disabled=true;
   try{
    await queue(()=>show?toggleReplies(thread,button.getAttribute('aria-expanded')!=='true'):
     button===retry?refresh():loadRows(thread?thread.querySelector('[data-lounge-replies]'):list,{append:true}));
   }catch(error){toast(error.message);}
   finally{button.disabled=false;}
  };
  return {
   edit:(row,trigger)=>openForm('edit',row,trigger),
   remove:row=>queue(async()=>{
    if(!row.isConnected||!confirm('댓글을 삭제하시겠습니까?'))return;
    await api(path+'/comments/'+encodeURIComponent(row.dataset.loungeComment),'DELETE',{version:Number(row.dataset.version)});
    await refresh(threadOf(row));toast('댓글을 삭제했습니다.');
   }),
   changed:row=>queue(()=>refresh(threadOf(row)))
  };
 }
 function bindDetail(root,state){
  const {post}=state,path=endpoint+'/'+encodeURIComponent(post.id);
  const showVideo=bindVideos(root);
  if(!post.own&&post.state==='public')void api(path+'/views','POST',{}).catch(()=>{});
  const panel=root.querySelector('.lounge-comments');
  const comments=panel&&bindComments(panel,path,state,holder=>mountMenus(holder,perform,changed));
  function changed(kind,slot){return kind==='lounge_comment'?comments.changed(slot):render();}
  async function perform(value,slot,trigger){
   const {kind,id}=slot.dataset,row=slot.closest('[data-lounge-comment]');
   if(value==='share')return clipboard(new URL(canonical(post.id),location.origin).href,'링크가 복사되었습니다.');
   if(value==='report')return AifectSupport.report(kind,id);
   if(value==='edit')return row?comments.edit(row,trigger):go('#lounge/'+post.id+'/edit');
   if(row)return comments.remove(row);
   if(!confirm('게시글을 삭제하시겠습니까?'))return;
   await api(path,'DELETE',{version:post.version});go(activeListReturn||listRoute);
  }
  mountMenus(root,perform,changed);
  root.onclick=async e=>{
   const button=e.target.closest('button');if(!button||button.disabled)return;
   if(button.hasAttribute('data-lounge-video-play')){await showVideo(button);return;}
   if(button.hasAttribute('data-lounge-login')){askLogin();return;}
   if(button.classList.contains('lounge-zoom')){const img=button.querySelector('img');photoLightbox(img.src,img.alt);return;}
   if(button.hasAttribute('data-lounge-copy')){await clipboard(button.parentElement.querySelector('code').textContent,'텍스트를 복사했습니다.');return;}
   if(!button.hasAttribute('data-lounge-like')&&!button.dataset.loungePlay)return;
   button.disabled=true;
   try{
    if(button.hasAttribute('data-lounge-like')){
     if(!me){askLogin();return;}
     const result=await api(path+'/like',button.getAttribute('aria-pressed')==='true'?'DELETE':'PUT');
     button.setAttribute('aria-pressed',String(result.liked));button.querySelector('[data-lounge-like-count]').textContent=number(result.likes);
    }else{
     try{await playMusic(button.dataset.loungePlay,post.id);}
     catch(error){if(![403,404].includes(error.status))throw error;const message=document.createElement('p');message.className='lounge-track-unavailable';message.textContent=unavailableTrack;button.closest('.lounge-music').replaceWith(message);}
    }
   }catch(error){toast(error.message);}finally{button.disabled=false;}
  };
 }
 function bind(state){
  if(!state)return;
  const root=document.querySelector('.lounge-content');
  if(state.type==='detail'){bindDetail(root,state);return;}
  mountMenus(root);
  if(state.type==='editor'){bindEditor(root,state);return;}
  if(state.type==='list'){
   const form=root.querySelector('[data-lounge-search]'),results=root.querySelector('[data-lounge-results]');
   mountedList={root,form,results,account:me?.id||''};
   window.addEventListener('scroll',rememberListScroll,{passive:true});
   registerRouteCleanup(()=>{window.removeEventListener('scroll',rememberListScroll);mountedList=null;});
   root.dataset.loungeList=state.hash;
   for(const field of form.querySelectorAll('select[data-dropdown]'))window.AifectDropdown.mount(field);
   form.onsubmit=e=>{e.preventDefault();go(withParams(listQuery(location.hash),{q:form.elements.q.value.trim(),page:1}));};
   form.onchange=e=>{
    const {name,value}=e.target;
    if(Object.hasOwn(filterDefaults,name))go(withParams(listQuery(location.hash),{[name]:value===filterDefaults[name]?'':value,page:1}));
   };
   results.onclick=e=>{
    if(e.target.closest('[data-lounge-retry]'))void render();
    if(e.target.closest('a[href]'))rememberListScroll();
   };
   if(scrollPositions.has(state.hash))restoreListScroll(state.hash);
   return;
  }
  root.querySelector('[data-lounge-login]')?.addEventListener('click',()=>askLogin());
  root.querySelector('[data-lounge-retry]')?.addEventListener('click',()=>render());
 }
 document.addEventListener('click',e=>{
  const link=e.target.closest?.('a[data-lounge-route]');
  if(!link||e.defaultPrevented||e.button||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
  e.preventDefault();go(link.dataset.loungeRoute);
 });
 if(/^\/(?:lounge(?:\/|$)|support\/(?:new|inquiries)(?:\/|$))/.test(location.pathname)&&!location.hash)
  history.replaceState(history.state,'','/#'+location.pathname.slice(1)+location.search);
 window.AifectLounge={view,bind,guard,canRefreshList,refreshList,loginGate,errorView,withParams,pager,link,board,titleBar,labelDate,clearDrafts};
})();
