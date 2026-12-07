(() => {
 const {loungeCategories:categories,loungeLimits:limits,loungeIntro,loungeBody,unavailableTrack}=AifectLoungeCore;
 const endpoint='/api/lounge',listRoute='#lounge',draftPrefix='aifect-lounge-draft:',draftFiles=new Map(),scrollPositions=new Map();
 let editor,activeListReturn='';
 const labelDate=time=>new Date(time*1000).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'short',timeStyle:'short'});
 const date=time=>`<time datetime="${new Date(time*1000).toISOString()}">${esc(labelDate(time))}</time>`;
 const select=(items,value)=>Object.entries(items).map(([k,label])=>`<option value="${esc(k)}"${k===value?' selected':''}>${esc(label)}</option>`).join('');
 const query=(raw)=>new URLSearchParams(raw.split('?')[1]||'');
 const canonical=(id='')=>'/lounge'+(id?'/'+encodeURIComponent(id):'');
 const imgURL=(post,image)=>`${endpoint}/${encodeURIComponent(post)}/images/${encodeURIComponent(image)}`;
 const go=route=>{if(location.hash===route)void render();else location.hash=route;};
 const board=(inner)=>'<section class="lounge-content">'+inner+'</section>';
 const titleBar=(title,desc='',actions='')=>`<header class="lounge-header"><div><h1>${esc(title)}</h1>${desc?'<p>'+esc(desc)+'</p>':''}</div>${actions}</header>`;
 const link=(hash,text,style='small-button',real='')=>`<a class="${style}" href="${esc(real||hash)}"${real?' data-lounge-route="'+esc(hash)+'"':''}>${esc(text)}</a>`;
 const noticeLink=()=>link('#support/new','1:1 문의','lounge-text-link','/support/new');
 const author=(row)=> {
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
 function listMarkup(data,q){
  const term=q.get('q')||'',category=q.get('category')||'',mine=q.get('mine')==='1';
  const tabs=Object.entries({'':'전체',...categories}).map(([k,name])=>
   `<a href="${esc(withParams(q,{category:k,page:1}))}"${k===category?' aria-current="page"':''}>${name}</a>`).join('');
  const rows=data.items.map(p=>`<li class="lounge-row">
   <span class="lounge-category">${p.pinned?'<i data-icon="dmPin"></i>':''}${categories[p.category]}</span>
   <div class="lounge-row-title"><a href="${esc(canonical(p.id))}" data-lounge-route="#lounge/${esc(p.id)}">${esc(p.title)}</a>
    ${p.comment_count?`<span class="lounge-replies" aria-label="댓글 ${p.comment_count}개">${p.comment_count}</span>`:''}
    ${p.has_images?'<span title="이미지 첨부" aria-label="이미지 첨부"><i data-icon="image"></i></span>':''}
    ${p.has_music?'<span title="음악 첨부" aria-label="음악 첨부"><i data-icon="music"></i></span>':''}</div>
   <div class="lounge-row-meta">${author(p)}${date(p.created)}
    <span title="조회수">조회 ${p.views}</span>
    <span title="좋아요"><i data-icon="heart"></i><span class="sr-only">좋아요 </span>${p.likes}</span></div>
   </li>`).join('');
  const blank=term?'검색 결과가 없습니다.':mine?'내가 작성한 글이 없습니다.':category?'이 말머리에 게시글이 없습니다.':'아직 게시글이 없습니다. 첫 이야기를 남겨 보세요.';
  return board(titleBar('라운지',loungeIntro,link('#lounge/write','글쓰기','primary-button','/lounge/write'))+
   `<nav class="lounge-tabs" aria-label="말머리">${tabs}</nav><div class="lounge-list-tools">
   <form data-lounge-search><label class="sr-only" for="lounge-search">제목, 본문, 작성자 검색</label>
    <input type="search" id="lounge-search" name="q" maxlength="100" data-plain-search placeholder="게시글 검색" value="${esc(term)}">
    <button class="small-button" type="submit">검색</button></form>
   <label><span class="sr-only">정렬</span><select data-lounge-sort>${select({new:'최신글',popular:'인기글'},q.get('sort')||'new')}</select></label>
   ${link(withParams(q,{mine:mine?'':'1',page:1}),mine?'전체 회원 글':'내가 작성한 글')}</div>
   ${rows?'<ul class="lounge-list">'+rows+'</ul>':`<div class="lounge-empty"><p>${blank}</p>${!term?link('#lounge/write','글쓰기','small-button','/lounge/write'):''}</div>`}
   ${pager(q,data.page,data.more)}<footer class="lounge-footer">서비스 이용 문의와 개선 건의는 고객센터 ${noticeLink()}로 보내 주세요.</footer>`);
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
   <div class="lounge-title-fields"><label class="form-field">말머리<select name="category">${select(Object.fromEntries(Object.entries(categories).filter(([k])=>k!=='notice')),values.category)}</select></label>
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
 function commentRows(rows,reply=false){
  return rows.map(c=>`<article class="lounge-comment comment${reply?' lounge-reply':''}" id="lounge-comment-${esc(c.id)}" data-lounge-comment="${esc(c.id)}" data-version="${c.version||''}">
   ${c.deleted?'<p class="lounge-deleted">삭제된 댓글입니다.</p>':`<div class="comment-meta lounge-comment-meta">${author(c)}${date(c.created)}${c.edited?'<span>수정됨</span>':''}</div>
   <p class="lounge-comment-body">${esc(c.body)}</p>
   <div class="lounge-comment-actions">${!reply?'<button class="small-button" type="button" data-lounge-reply>답글</button>':''}
    ${c.own?'<button class="small-button" type="button" data-lounge-edit-comment>수정</button><button class="small-button" type="button" data-lounge-delete-comment>삭제</button>':AifectSupport.reportMenu('lounge_comment',c.id,false)}</div>`}
   ${!reply&&c.has_replies?'<button type="button" class="small-button" data-lounge-show-replies>답글 보기</button>':''}
   ${!reply?'<div data-lounge-replies></div>':''}
   </article>`).join('');
 }
 function postView(p,comments,q){
  const returnRoute=activeListReturn||listRoute;
  const edit=p.category==='notice'?'':p.own?link('#lounge/'+p.id+'/edit','수정')+'<button type="button" class="small-button" data-lounge-delete-post>삭제</button>':AifectSupport.reportMenu('lounge_post',p.id,false);
  return {html:board(`<div class="lounge-back">${link(returnRoute,'목록','small-button')}</div>
   <article class="lounge-post"><div class="lounge-category">${categories[p.category]}</div>
   ${titleBar(p.title)}<div class="lounge-post-meta">${author(p)}${date(p.created)}<span data-lounge-views>조회 ${p.views}</span>
   <div class="lounge-actions lounge-post-tools"><button type="button" class="small-button" data-lounge-share>링크 복사</button>${edit}</div></div>
   <div class="lounge-body">${loungeBody(p.body,{copy:true})}</div>${imageGrid(p)}
   ${p.track?music(p.track,'detail'):p.has_music?'<p class="lounge-track-unavailable">'+unavailableTrack+'</p>':''}
   <div class="lounge-actions"><button type="button" class="small-button" data-lounge-like aria-pressed="${!!p.liked}"><i data-icon="heart"></i>좋아요 <span>${p.likes}</span></button></div></article>
   <section class="comments-panel lounge-comments"><h2>댓글 <span>${p.comment_count}</span></h2>
   ${me?commentForm():'<button class="small-button" type="button" data-lounge-login>로그인하고 댓글 쓰기</button>'}
   <div data-lounge-comment-list>${commentRows(comments.items)||'<p>아직 댓글이 없습니다.</p>'}</div>
   ${comments.more?'<button type="button" class="small-button" data-lounge-more-comments>댓글 더 보기</button>':''}</section>`),lounge:{type:'detail',post:p,q},tracks:[]};
 }
 async function view(base,param,raw,read){
  if(base!=='lounge')return null;
  const q=query(raw);
  try{
   if((param==='write'||q.get('mine')==='1'||raw.split('?')[0].endsWith('/edit'))&&!me)return loginGate('라운지');
   if(!param){
    const data=await read(endpoint+'?'+q);
    return {html:listMarkup(data,q),lounge:{type:'list',q,hash:'#'+raw}};
   }
   if(param==='write')return await editorView(null,read);
   const {post}=await read(endpoint+'/'+encodeURIComponent(param));
   if(raw.split('?')[0].endsWith('/edit')){
    if(!post.own||post.category==='notice')return errorView(Object.assign(Error('작성자만 게시글을 수정할 수 있습니다.'),{status:404}));
    return await editorView(post,read);
   }
   const comments=await read(endpoint+'/'+encodeURIComponent(param)+'/comments?'+q);
   return postView(post,comments,q);
  }catch(error){return errorView(error);}
 }
 function guard(route){
  const outgoing=document.querySelector('.lounge-content');
  if(outgoing?.dataset.loungeList&&outgoing.dataset.loungeList!==route){
   scrollPositions.set(outgoing.dataset.loungeList,scrollY);
   if(scrollPositions.size>30)scrollPositions.delete(scrollPositions.keys().next().value);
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
  form.oninput=e=>{if(e.target.matches('[name]'))persist();};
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
 function bindDetail(root,{post,q}){
  const path=endpoint+'/'+encodeURIComponent(post.id),commentList=root.querySelector('[data-lounge-comment-list]'),comment=q.get('comment')||'';
  let commentPage=1;
  if(!post.own)void api(path+'/views','POST',{}).then(result=>{
   const count=root.querySelector('[data-lounge-views]');if(count&&result.counted)count.textContent='조회 '+(post.views+1);
  }).catch(()=>{});
  const load=async params=>api(path+'/comments?'+new URLSearchParams(params));
  const replies=async (row,page=1,scroll=false)=>{
   const container=row.querySelector('[data-lounge-replies]');
   const response=await load({parent:row.dataset.loungeComment,replies:page,comment});
   if(page===1)container.replaceChildren();
   container.querySelector('[data-lounge-more-replies]')?.remove();
   container.insertAdjacentHTML('beforeend',commentRows(response.items,true)+(response.more?`<button class="small-button" type="button" data-lounge-more-replies="${page+1}">답글 더 보기</button>`:''));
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
     commentList.insertAdjacentHTML('beforeend',commentRows(page.items));if(!page.more)button.remove();icons();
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
  if(state.type==='editor'){bindEditor(root,state);return;}
  if(state.type==='detail'){bindDetail(root,state);return;}
  if(state.type==='list'){
   root.dataset.loungeList=state.hash;
   root.querySelector('[data-lounge-search]').onsubmit=e=>{e.preventDefault();go(withParams(state.q,{q:e.currentTarget.elements.q.value.trim(),page:1}));};
   root.querySelector('[data-lounge-sort]').onchange=e=>go(withParams(state.q,{sort:e.target.value,page:1}));
   if(scrollPositions.has(state.hash))requestAnimationFrame(()=>scrollTo(0,scrollPositions.get(state.hash)));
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
 window.AifectLounge={view,bind,guard,loginGate,errorView,withParams,pager,link,board,titleBar,labelDate,clearDrafts};
})();