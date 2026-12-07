(() => {
 const {loungeCategories:categories,loungeLimits:limits,loungeSearchScopes:searchScopes,loungeBody,loungeCategoryBadge,loungeTeamByline,unavailableTrack,loungeActions,loungeReasons,loungeMemberHref,loungeSanctionHref}=AifectLoungeCore;
 const moderation=AifectLoungeModeration;
 const endpoint='/api/lounge',listRoute='#lounge',draftPrefix='aifect-lounge-draft:',draftFiles=new Map(),scrollPositions=new Map();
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
 const imgURL=(post,image)=>`${endpoint}/${encodeURIComponent(post)}/images/${encodeURIComponent(image)}`;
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
 const menuSlot=(item,kind)=>staff()?`<span class="lounge-operator"><span data-lounge-operator data-kind="${kind}" data-id="${esc(item.id)}"></span></span>`:'';
 const stateTag=item=>item.state&&item.state!=='public'?`<span class="lounge-status">${moderation.states[item.state]}</span>`:'';
 function mountManagement(root){
  if(!staff())return;
  for(const slot of root.querySelectorAll('[data-lounge-operator]:not([data-mounted])')){
   const {kind,id}=slot.dataset;
   slot.dataset.mounted='1';
   const isPost=kind==='lounge_post';
   const item=JSON.parse(slot.closest('[data-lounge-managed]').dataset.loungeManaged);
   const acts=moderation.actions({...item,kind});
   const choices=acts.map(value=>({value,label:['hide','delete','restore'].includes(value)?(isPost?'게시글 ':'댓글 ')+loungeActions[value]:loungeActions[value]}));
   if(moderation.removable(item))choices.push({value:'member',label:'작성자 회원 관리'},{value:'history',label:'작성자 제재 이력'});
   if(!choices.length)continue;
   const dropdown=AifectDropdown.mount(slot,{options:choices,value:'','aria-label':isPost?'게시글 관리':'댓글 관리',width:32,
    renderIcon:value=>value===''?icon('more'):'',onChange:async value=>{
     dropdown.set({value:''});
     if(value==='member'||value==='history'){
      window.open(loungeMemberHref(item.user_id)+(value==='history'?'#lounge-history':''),'_blank','noopener');
      return;
     }
     try{
      const data=await api('/api/admin/lounge/'+kind+'/'+encodeURIComponent(id),'GET',undefined,{fresh:true});
      if(!slot.isConnected||!staff())return;
      if(!moderation.actions(data.item).includes(value)){toast('대상의 상태가 변경되었습니다.');await render();return;}
      moderation.open({kind,id,version:data.item.version,title:data.item.title||'라운지 댓글',action:value,
       allowRestriction:moderation.removable(data.item),allowService:data.can_restrict_service,
       popup:AifectSupport.popup,request:(path,body)=>api(path,'POST',body),saved:async()=>{
        invalidateReads();
        toast('조치를 기록했습니다.');
        await render();
       }});
     }catch(error){toast(error.message);}
    }});
  }
 }
 const managed=item=>staff()?' data-lounge-managed="'+esc(JSON.stringify({
  id:item.id,category:item.category,pinned:item.pinned,state:item.state,admin_deleted:item.admin_deleted,user_id:item.user_id
 }))+'"':'';
 const author=(row)=> {
  if(row.category==='notice'||row.official)return loungeTeamByline;
  const p={id:row.profile_id,image_version:row.image_version};
  const inside=avatarImage(p,'producer',false,false)+'<span>'+esc(row.author)+'</span>';
  const route=row.profile_id?'#producer/'+encodeURIComponent(row.profile_id):row.public_id?'#member/'+encodeURIComponent(row.public_id):'';
  return route?'<a class="lounge-author" href="'+route+'">'+inside+'</a>':'<span class="lounge-author">'+inside+'</span>';
 };
 const imageGrid=(p)=>p.images.length?`<div class="lounge-images">${p.images.map((image,i)=>{
  const src=imgURL(p.id,image),alt='게시글 첨부 이미지 '+(i+1);
  return `<button type="button" class="lounge-zoom"><img src="${esc(src)}" alt="${esc(alt)}" loading="lazy"></button>`;
 }).join('')}</div>`:'';
 const trackKind=t=>t.kind==='original'?'제작곡':t.cover_mode==='duet'?'듀엣 커버':'솔로 커버';
 const music=(t,mode)=>`<div class="lounge-music">${cover(t)}<div><strong>${esc(t.title)}</strong><span>${esc(t.artist)} · ${trackKind(t)}</span></div>
  <button type="button" class="small-button" data-lounge-play="${esc(t.id)}" aria-label="${esc(t.title)} 재생"><i data-icon="play"></i>재생</button>
  ${mode==='detail'?link('#song/'+encodeURIComponent(t.id),'곡 감상'):mode==='pick'?'<button type="button" class="small-button" data-lounge-select="'+esc(t.id)+'">첨부</button>':'<button type="button" class="small-button" data-lounge-remove-track>삭제</button>'}
 </div>`;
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
  let position=(data.page-1)*limits.page;
  const rows=data.items.map(p=>{
   const notice=p.category==='notice',pinLabel=p.pinned?'상단 고정':'공지';
   return `<tr class="lounge-board-row${notice?' lounge-board-row-notice':''}"${managed(p)}>
   <td class="lounge-board-number">${notice?`<span class="lounge-board-pin" role="img" aria-label="${pinLabel}" title="${pinLabel}">${icon('dmPin',16)}</span>`:++position}</td>
   <td class="lounge-board-title"><div class="lounge-board-title-line">
    ${loungeCategoryBadge(p.category)}
    <a href="${esc(canonical(p.id))}" data-lounge-route="#lounge/${esc(p.id)}">${esc(p.title)}</a>
    ${p.comment_count?`<span class="lounge-board-count" aria-label="댓글 ${p.comment_count}개">(${p.comment_count})</span>`:''}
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
   <thead><tr><th class="lounge-board-number" scope="col">No.</th><th scope="col">제목</th><th class="lounge-board-author" scope="col">작성자</th>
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
    mountManagement(results);
    if(changed)restoreListScroll(hash,top);
   }
  }catch(error){
   if(current())results.innerHTML=`<div class="lounge-empty"><p role="alert">${esc(error.status?error.message:'게시글을 불러오지 못했습니다.')}</p>
    <button type="button" class="small-button" data-lounge-retry>다시 시도</button></div>`;
  }finally{if(current())results.removeAttribute('aria-busy');}
 }
 const draftKey=id=>draftPrefix+me.id+':'+(id||'new');
 function readDraft(key){try{return JSON.parse(sessionStorage.getItem(key)||'null');}catch{return null;}}
 function discard(key){
  try{sessionStorage.removeItem(key);}catch{}
  if(draftFiles.has(key))AifectCaseImages.clear(draftFiles.get(key));
  draftFiles.delete(key);
 }
 function clearDrafts(){
  editor=null;
  for(const key of draftFiles.keys())discard(key);
  try{Object.keys(sessionStorage).filter(k=>k.startsWith(draftPrefix)).forEach(k=>sessionStorage.removeItem(k));}catch{}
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
  const id=post?.id,key=draftKey(id),draft=readDraft(key);
  const saved=draft&&draft.version===(post?.version||0)?draft:null;
  const values=saved?{...saved,track:null}:{category:post?.category||'free',title:post?.title||'',body:post?.body||'',track:post?.track||null,keep:post?.images||[],trackUnavailable:post?.has_music&&!post?.track};
  if(saved?.track_id){
   try{values.track=(await read(endpoint+'/music?'+new URLSearchParams({id:saved.track_id}))).track;}
   catch(error){if(![403,404].includes(error.status))throw error;values.trackUnavailable=true;}
  }
  const tools=[['bold','굵게'],['quote','인용'],['list','목록'],['link','링크'],['block','텍스트 블록']];
  const markup=titleBar(id?'게시글 수정':'글쓰기')+`<form class="lounge-form" data-lounge-editor>
   <div class="lounge-title-fields"><label class="form-field">말머리<select class="lounge-editor-category" name="category" data-lounge-category="${esc(values.category)}">${select(Object.fromEntries(Object.entries(categories).filter(([k])=>k!=='notice')),values.category)}</select></label>
    <label class="form-field">제목<input name="title" required maxlength="${limits.title}" value="${esc(values.title)}"></label></div>
   <label for="lounge-body-input">본문</label><div class="lounge-edit-tools" aria-label="본문 서식">
    ${tools.map(([k,v])=>`<button type="button" class="small-button" data-lounge-format="${k}">${v}</button>`).join('')}</div>
   <textarea id="lounge-body-input" name="body" required maxlength="${limits.body}" rows="10">${esc(values.body)}</textarea>
   ${AifectCaseImages.input(5,limits.images)}<div class="lounge-editor-track"><strong>아이팩트 음악</strong>
    <button type="button" class="small-button" data-lounge-picker-open>공개 음악 검색</button><div data-lounge-picked></div></div>
   <p>서비스 문의와 개선 건의는 고객센터 ${noticeLink()}를 이용해 주세요.</p>
   <p class="form-error" role="alert"></p><div class="lounge-actions">
   <button class="primary-button" type="submit">${id?'저장':'등록'}</button>${link(id?'#lounge/'+id:activeListReturn||listRoute,'취소')}</div></form>`;
  return {html:board(markup),lounge:{type:'editor',post,values,key,saved},tracks:[]};
 }
 function commentForm(parent='',text='',version=0){
  return `<form class="lounge-comment-form" data-lounge-comment-form data-parent="${esc(parent)}" data-version="${version}">
   <label>${version?'댓글 수정':parent?'답글 작성':'댓글 작성'}<textarea name="body" rows="2" maxlength="${limits.comment}" required>${esc(text)}</textarea></label>
   <p role="alert" class="form-error"></p><div class="lounge-actions"><button class="small-button" type="submit">${version?'저장':'등록'}</button>
   ${parent?'<button type="button" class="small-button" data-lounge-close-form>취소</button>':''}</div></form>`;
 }
 function commentRows(rows,reply=false,restricted=false,postPrivate=false){
  return rows.map(c=>`<article class="lounge-comment comment${reply?' lounge-reply':''}" id="lounge-comment-${esc(c.id)}" data-lounge-comment="${esc(c.id)}" data-version="${c.version||''}"${managed(c)}>
   ${c.deleted?'<p class="lounge-deleted">삭제된 댓글입니다.</p>':`<div class="comment-meta lounge-comment-meta">${author(c)}${date(c.created)}${stateTag(c)}${c.edited?'<span>수정됨</span>':''}${menuSlot(c,'lounge_comment')}</div>
   <p class="lounge-comment-body">${esc(c.body)}</p>
   <div class="lounge-comment-actions">${!reply&&!restricted&&!postPrivate&&(!c.state||c.state==='public')?'<button class="small-button" type="button" data-lounge-reply>답글</button>':''}
    ${c.own?(!restricted&&!postPrivate&&(!c.state||c.state==='public')?'<button class="small-button" type="button" data-lounge-edit-comment>수정</button>':'')+'<button class="small-button" type="button" data-lounge-delete-comment>삭제</button>':
     !postPrivate&&(!c.state||c.state==='public')?AifectSupport.reportMenu('lounge_comment',c.id,false):''}</div>`}
   ${!reply&&c.has_replies?'<button type="button" class="small-button" data-lounge-show-replies>답글 보기</button>':''}
   ${!reply?'<div data-lounge-replies></div>':''}
   </article>`).join('');
 }
 function postView(p,comments,q,permissions){
  const returnRoute=activeListReturn||listRoute;
  const privatePost=p.state!=='public',reason=p.restriction_reason;
  const edit=p.own?(p.category!=='notice'&&!privatePost&&!permissions.post?link('#lounge/'+p.id+'/edit','수정'):'')+
   (p.category!=='notice'?'<button type="button" class="small-button" data-lounge-delete-post>삭제</button>':''):
   !privatePost&&p.category!=='notice'?AifectSupport.reportMenu('lounge_post',p.id,false):'';
  return {html:board(`<div class="lounge-back">${link(returnRoute,'목록','small-button')}</div>
   <article class="lounge-post"${managed(p)}>${loungeCategoryBadge(p.category)} ${stateTag(p)}
   ${titleBar(p.title,'',menuSlot(p,'lounge_post'))}<div class="lounge-post-meta">${author(p)}${date(p.created)}
   <div class="lounge-actions lounge-post-tools">${privatePost?'':'<button type="button" class="small-button" data-lounge-share>링크 복사</button>'}${edit}</div></div>
   ${privatePost?`<div class="lounge-restriction"><strong>${moderation.states[p.state]} 처리된 게시글입니다.</strong>
    ${reason?`<p>${esc(loungeReasons[reason.reason])}${reason.public_note?' · '+esc(reason.public_note):''}</p><a href="${esc(loungeSanctionHref(reason.id))}">제재 안내 보기</a>`:''}</div>`:''}
   <div class="lounge-body">${loungeBody(p.body,{copy:true})}</div>${imageGrid(p)}
   ${p.track?music(p.track,'detail'):p.has_music?'<p class="lounge-track-unavailable">'+unavailableTrack+'</p>':''}
   ${privatePost?'':`<div class="lounge-actions"><button type="button" class="small-button" data-lounge-like aria-pressed="${!!p.liked}"><i data-icon="heart"></i>좋아요 <span>${p.likes}</span></button></div>`}</article>
   <section class="comments-panel lounge-comments"><h2>댓글 <span>${p.comment_count}</span></h2>
   ${privatePost?'':me?permissions.comment?moderation.restrictionInfo(permissions.comment):commentForm():'<button class="small-button" type="button" data-lounge-login>로그인하고 댓글 쓰기</button>'}
   <div data-lounge-comment-list>${commentRows(comments.items,false,!!permissions.comment,privatePost)||(privatePost?'':'<p>아직 댓글이 없습니다.</p>')}</div>
   ${comments.more?'<button type="button" class="small-button" data-lounge-more-comments>댓글 더 보기</button>':''}</section>`),lounge:{type:'detail',post:p,q,permissions},tracks:[]};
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
   const comments=post.state==='public'||staff()?await read(endpoint+'/'+encodeURIComponent(param)+'/comments?'+params):{items:[]};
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
   const {track}=await api(endpoint+'/'+encodeURIComponent(post)+'/music','GET',undefined,{fresh:true});
   if(track.id!==tid)throw Object.assign(Error(unavailableTrack),{status:404});
  }else{
   try{await api(endpoint+'/music?'+new URLSearchParams({id:tid}),'GET',undefined,{fresh:true});}
   catch{throw Error(unavailableTrack);}
  }
  if(current?.id===tid){$('#play-toggle').click();return;}
  await play(tid);
 }
 function openPicker(onPick){
  const modal=AifectSupport.popup('아이팩트 음악 첨부',`<form class="lounge-picker-search">
   <label>곡 또는 아티스트<input type="search" name="q" maxlength="100" data-plain-search placeholder="곡 제목·아티스트 검색"></label>
   <label>음악 유형<select name="kind"><option value="">전체</option><option value="original">제작곡</option><option value="cover">커버곡</option></select></label>
   <button type="submit" class="small-button">검색</button></form><div data-lounge-music-results aria-live="polite"></div>`);
  const form=modal.querySelector('form'),results=modal.querySelector('[data-lounge-music-results]');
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
 }
 function bindEditor(root,state){
  const {post,values,key,saved}=state,form=root.querySelector('[data-lounge-editor]'),picked=root.querySelector('[data-lounge-picked]');
  const files=draftFiles.get(key)||[];draftFiles.set(key,files);
  const existing=values.keep.map(id=>({id,src:imgURL(post.id,id)}));
  const local={form,hash:location.hash,dirty:!!saved,track:values.track,trackUnavailable:!!values.trackUnavailable,request:saved?.request||crypto.randomUUID()};
  editor=local;
  const persist=()=>{
   local.dirty=true;local.request=crypto.randomUUID();
   const draft={category:form.elements.category.value,title:form.elements.title.value,body:form.elements.body.value,track_id:local.track?.id||null,
    trackUnavailable:local.trackUnavailable,keep:existing.map(i=>i.id),version:post?.version||0,request:local.request};
   try{sessionStorage.setItem(key,JSON.stringify(draft));}catch{}
  };
  const encodeImages=AifectCaseImages.mount(form,{files,existing,change:persist});
  const paintTrack=()=>{
   picked.innerHTML=local.track?music(local.track,'edit'):local.trackUnavailable?`<p>${unavailableTrack} <button class="small-button" type="button" data-lounge-remove-track>첨부 제거</button></p>`:'';
   icons();
  };
  paintTrack();
  form.oninput=e=>{
   if(e.target===form.elements.category)e.target.dataset.loungeCategory=e.target.value;
   if(e.target.matches('[name]'))persist();
  };
  form.onclick=e=>{
   const button=e.target.closest('button');if(!button)return;
   if(button.hasAttribute('data-lounge-picker-open'))openPicker(t=>{local.track=t;local.trackUnavailable=false;paintTrack();persist();});
   if(button.hasAttribute('data-lounge-remove-track')){local.track=null;local.trackUnavailable=false;paintTrack();persist();}
   if(button.dataset.loungePlay){
    button.disabled=true;
    void playMusic(button.dataset.loungePlay).catch(error=>toast(error.message)).finally(()=>{button.disabled=false;});
   }
   const format=button.dataset.loungeFormat;
   if(format){
    const field=form.elements.body,from=field.selectionStart,to=field.selectionEnd,s=field.value.slice(from,to);
    const fence=String.fromCharCode(96).repeat(3);
    const insert={bold:'**'+(s||'강조할 문장')+'**',quote:(s||'인용할 문장').split('\n').map(t=>'> '+t).join('\n'),
     list:(s||'항목').split('\n').map(t=>'- '+t).join('\n'),link:'['+(s||'링크 이름')+'](https://example.com)',
     block:fence+'\n'+(s||'')+'\n'+fence};
    const block=['quote','list','block'].includes(format);
    const text=block?(from&&field.value[from-1]!=='\n'?'\n':'')+insert[format]+(to<field.value.length&&field.value[to]!=='\n'?'\n':''):insert[format];
    if(field.value.length-(to-from)+text.length>limits.body)return;
    field.setRangeText(text,from,to,'end');field.focus();if(format==='block'&&!s){const middle=from+text.indexOf(fence)+fence.length+1;field.setSelectionRange(middle,middle);}
    persist();
   }
  };
  const warn=e=>{if(local.dirty){e.preventDefault();e.returnValue='';}};
  window.addEventListener('beforeunload',warn);
  registerRouteCleanup(()=>{window.removeEventListener('beforeunload',warn);if(editor===local)editor=null;});
  form.onsubmit=busyForm(form,async values=>{
   const outgoing={request_id:local.request,category:values.get('category'),title:values.get('title'),body:values.get('body'),
    track_id:local.track?.id||null,keep_images:existing.map(i=>i.id),...(post?{version:post.version}:{})};
   outgoing.images=await encodeImages();
   // An existing unavailable attachment stays attached until the author explicitly removes it.
   if(post&&local.trackUnavailable)delete outgoing.track_id;
   const saved=await api(endpoint+(post?'/'+encodeURIComponent(post.id):''),post?'PATCH':'POST',outgoing);
   discard(key);editor=null;toast(post?'게시글을 수정했습니다.':'게시글을 등록했습니다.');go('#lounge/'+saved.id);
  });
 }
 function bindDetail(root,{post,q,permissions}){
  const path=endpoint+'/'+encodeURIComponent(post.id),commentList=root.querySelector('[data-lounge-comment-list]'),comment=q.get('comment')||'';
  let commentPage=1;
  if(!post.own&&post.state==='public')void api(path+'/views','POST',{}).catch(()=>{});
  const load=async params=>api(path+'/comments?'+new URLSearchParams({...params,...(staff()?{manage:'1'}:{})}));
  const rows=(items,reply)=>commentRows(items,reply,!!permissions.comment,post.state!=='public');
  const replies=async (row,page=1,scroll=false)=>{
   const container=row.querySelector('[data-lounge-replies]');
   const response=await load({parent:row.dataset.loungeComment,replies:page,comment});
   if(page===1)container.replaceChildren();
   container.querySelector('[data-lounge-more-replies]')?.remove();
   container.insertAdjacentHTML('beforeend',rows(response.items,true)+(response.more?`<button class="small-button" type="button" data-lounge-more-replies="${page+1}">답글 더 보기</button>`:''));
   mountManagement(container);
   icons();
   if(scroll)focusComment();
  };
  const focusComment=()=>{const node=document.getElementById('lounge-comment-'+comment);if(node){node.tabIndex=-1;node.scrollIntoView({block:'center'});node.focus({preventScroll:true});return true;}return false;};
  if(comment)requestAnimationFrame(()=>{
   if(focusComment())return;
   const row=commentList.querySelector('[data-lounge-comment]');
   if(row?.querySelector('[data-lounge-show-replies]'))void replies(row,1,true).catch(()=>{});
  });
  const localForms=new WeakMap();
  function setupComment(form){
   let key=crypto.randomUUID();
   form.oninput=()=>{key=crypto.randomUUID();};
   form.onsubmit=busyForm(form,async fd=>{
    const parent=form.dataset.parent,version=Number(form.dataset.version);
    const body={body:fd.get('body'),request_id:key};
    if(version)await api(path+'/comments/'+encodeURIComponent(parent),'PATCH',{...body,version});
    else{
     const saved=await api(path+'/comments','POST',{...body,parent_id:parent||null});
     go('#lounge/'+post.id+'?comment='+encodeURIComponent(saved.id));return;
    }
    go('#lounge/'+post.id+'?comment='+encodeURIComponent(parent));
   });
  }
  const initial=root.querySelector('[data-lounge-comment-form]');if(initial)setupComment(initial);
  root.onclick=async e=>{
   const button=e.target.closest('button');if(!button||button.disabled)return;
   const row=button.closest('[data-lounge-comment]');
   if(button.hasAttribute('data-lounge-login')){askLogin();return;}
   if(button.classList.contains('lounge-zoom')){const img=button.querySelector('img');photoLightbox(img.src,img.alt);return;}
   if(button.hasAttribute('data-lounge-copy')){await clipboard(button.parentElement.querySelector('code').textContent,'텍스트를 복사했습니다.');return;}
   if(button.hasAttribute('data-lounge-share')){await clipboard(new URL(canonical(post.id),location.origin).href,'게시글 링크를 복사했습니다.');return;}
   if(button.hasAttribute('data-lounge-close-form')){button.closest('form').remove();return;}
   if(button.hasAttribute('data-lounge-edit-comment')||button.hasAttribute('data-lounge-reply')){
    if(!me){askLogin();return;}
    if(localForms.get(row)?.isConnected){localForms.get(row).querySelector('textarea').focus();return;}
    const edit=button.hasAttribute('data-lounge-edit-comment');
    const box=document.createElement('div');
    box.innerHTML=commentForm(row.dataset.loungeComment,edit?row.querySelector('.lounge-comment-body').textContent:'',edit?Number(row.dataset.version):0);
    const form=box.firstElementChild;row.append(form);localForms.set(row,form);setupComment(form);form.querySelector('textarea').focus();return;
   }
   const remove=button.hasAttribute('data-lounge-delete-post')||button.hasAttribute('data-lounge-delete-comment');
   if(remove&&!confirm(row?'댓글을 삭제하시겠습니까?':'게시글을 삭제하시겠습니까?'))return;
   button.disabled=true;
   try{
    if(button.hasAttribute('data-lounge-like')){
     if(!me){askLogin();return;}
     const result=await api(path+'/like',button.getAttribute('aria-pressed')==='true'?'DELETE':'PUT');
     button.setAttribute('aria-pressed',String(result.liked));button.querySelector('span').textContent=result.likes;
    }else if(button.dataset.loungePlay){
     try{await playMusic(button.dataset.loungePlay,post.id);}
     catch(error){if(![403,404].includes(error.status))throw error;const message=document.createElement('p');message.className='lounge-track-unavailable';message.textContent=unavailableTrack;button.closest('.lounge-music').replaceWith(message);}
    }else if(remove){
     if(row){
      await api(path+'/comments/'+encodeURIComponent(row.dataset.loungeComment),'DELETE',{version:Number(row.dataset.version)});
      go('#lounge/'+post.id);
     }else{await api(path,'DELETE',{version:post.version});go(activeListReturn||listRoute);}
    }else if(button.hasAttribute('data-lounge-more-comments')){
     const page=await load({comments:commentPage+1,comment});commentPage++;
     commentList.insertAdjacentHTML('beforeend',rows(page.items,false));mountManagement(commentList);if(!page.more)button.remove();icons();
    }else if(button.hasAttribute('data-lounge-show-replies')){
     if(button.getAttribute('aria-expanded')==='true'){row.querySelector('[data-lounge-replies]').replaceChildren();button.setAttribute('aria-expanded','false');}
     else {await replies(row);button.setAttribute('aria-expanded','true');}
    }else if(button.hasAttribute('data-lounge-more-replies'))await replies(row,Number(button.dataset.loungeMoreReplies));
   }catch(error){toast(error.message);}finally{button.disabled=false;}
  };
 }
 function bind(state){
  if(!state)return;
  const root=document.querySelector('.lounge-content');
  mountManagement(root);
  if(state.type==='editor'){bindEditor(root,state);return;}
  if(state.type==='detail'){bindDetail(root,state);return;}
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
