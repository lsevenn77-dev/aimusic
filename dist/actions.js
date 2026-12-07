function bindSearchForms(){
 for(const form of [$('#search-form'),$('#global-search')].filter(Boolean))form.onsubmit=e=>{e.preventDefault();const q=String(new FormData(form).get('q')||'').trim();if(!q){form.elements.q.focus();return;}const target='#search/'+encodeURIComponent(q);if(location.hash===target)void render();else location.hash=target;};
}
// The shell search must work before a route has finished loading, including home.
bindSearchForms();
function formError(form){return form.querySelector(':scope > .form-error')||form.querySelector('.form-error');}
function uploadStage(form,label,value=null,state='working'){
 const panel=form.querySelector('.upload-progress');if(!panel)return;
 panel.hidden=false;panel.dataset.state=state;panel.querySelector('p').textContent=label;
 const bar=panel.querySelector('progress');bar.hidden=state==='error';
 if(value===null)bar.removeAttribute('value');else bar.value=value;
}
function busyForm(form,work){return async ev=>{
 ev.preventDefault();if(form._busy)return;
 const button=ev.submitter||form.querySelector('button[type="submit"],button.primary-button:not([type="button"])'),error=formError(form),label=button?.innerHTML,isUpload=!!form.querySelector('.upload-progress');
 form._busy=true;form._lockWorkspace?.(true);if(button){button.disabled=true;button.setAttribute('aria-busy','true');if(isUpload)button.textContent='업로드 준비 중…';}if(error)error.textContent='';
 uploadStage(form,'입력한 정보와 파일을 확인하고 있습니다.');
 const warn=e=>{e.preventDefault();e.returnValue='';};if(isUpload)window.addEventListener('beforeunload',warn);
 try{await work(new FormData(form));}
 catch(e){if(isUpload)window.AifectUploadAds?.cancel();if(error)error.textContent=e.message;else toast(e.message);uploadStage(form,'업로드를 완료하지 못했습니다. 아래 내용을 확인해 주세요.',null,'error');
  if(e.field){const field=form.querySelector(e.field);form._lockWorkspace?.(false);if(form._updateWorkspace)revealTrackEditorField(field);field?.setAttribute('aria-invalid','true');field?.focus();field?.scrollIntoView({block:'center',behavior:'smooth'});if(!e.inlineLyrics)toast(e.message);}else error?.scrollIntoView({block:'nearest',behavior:'smooth'});
 }finally{form._busy=false;if(button){button.disabled=false;button.removeAttribute('aria-busy');button.innerHTML=label;}form._lockWorkspace?.(false);window.removeEventListener('beforeunload',warn);}
};}
function bindUploadForm(form,work){
 form.onsubmit=busyForm(form,work);
 form.addEventListener('invalid',e=>{
  const field=e.target;
  if(form.id==='upload-form')e.preventDefault();
  if(form._invalidCycle)return;
  form._invalidCycle=true;setTimeout(()=>form._invalidCycle=false,0);
  const required={audio:'음원 파일을 선택해 주세요.',cover:'커버 이미지를 선택해 주세요.',title:'곡 제목을 입력해 주세요.',producer:'제작자 이름을 입력해 주세요.',artist:'아티스트 이름을 입력해 주세요.',lyrics_source:'가사를 입력해 주세요.',upload_consent_version:'음원 이용허락에 동의해 주세요.'};
  const error=formError(form),message=field.validity.valueMissing?(required[field.name]||(field.id==='lyrics-source'?'가사를 입력하거나 가사 파일을 불러와 주세요.':field.validationMessage)):field.validationMessage;
  if(error)error.textContent=message;
  uploadStage(form,'입력한 정보를 확인해 주세요.',null,'error');
  if(form.id==='upload-form'){
   const lyricError=field.id==='auto-lyrics-source'?'#alignment-error':field.id==='lyrics-source'?'#lyrics-editor-error':null;
   if(lyricError)form.querySelector(lyricError).textContent=message;
   if(form._updateWorkspace)revealTrackEditorField(field);
   field.setAttribute('aria-invalid','true');field.focus({preventScroll:true});field.scrollIntoView({block:'center'});
   toast(message);
  }
 },true);
 if(form.id==='upload-form')for(const event of ['input','change'])form.addEventListener(event,e=>e.target.removeAttribute('aria-invalid'));
}
function bindForms(base,param){
 bindSearchForms();
 if($('#auth-form')){
  const form=$('#auth-form');$('#auth-switch').onclick=()=>{const signup=form.dataset.mode!=='register';form.dataset.mode=signup?'register':'login';$('#signup-name').hidden=!signup;form.elements.name.required=signup;form.elements.name.disabled=!signup;form.elements.name.setCustomValidity('');$('#auth-submit').disabled=false;form.elements.password.autocomplete=signup?'new-password':'current-password';$('#auth-title').textContent=signup?'무료 회원가입':'이메일로 로그인';$('#auth-submit').textContent=signup?'가입하고 음악 듣기':'로그인';$('#auth-switch').textContent=signup?'이미 회원이신가요? 로그인':'처음 오셨나요? 무료 회원가입';};
  form.onsubmit=busyForm(form,async fd=>{const d=await api('/api/auth/'+form.dataset.mode,'POST',Object.fromEntries(fd));me=d.user;await refreshAuthState();await refreshLibrary();updateAccount();toast('반갑습니다! 이제 전체곡을 들을 수 있습니다.');try{await resumeAfterLogin();}catch(e){toast(e.message);}if(location.hash===returnRoute)await render();else location.hash=returnRoute;});
  if(authConfig.googleClientId)prepareGoogle().catch(e=>toast(e.message));
 }
 if($('#logout'))$('#logout').onclick=logoutAccount;
 if(base==='song')syncSongListen();
 if($('#comment-form')){
  const form=$('#comment-form');form.onsubmit=busyForm(form,async fd=>{if(!me){askLogin();return;}const ts=fd.has('with_time')&&current?.id===param?Math.floor(audio.currentTime):null;await api(`/api/tracks/${param}/comments`,'POST',{body:fd.get('body'),timestamp:ts});form.reset();await reloadComments(param,true);toast('댓글을 등록했습니다.');});
 }
 if($('#new-playlist'))$('#new-playlist').onclick=()=>playlistDialog().catch(e=>toast(e.message));
 if($('#upload-form'))bindUploadForm($('#upload-form'),upload);
 if($('#cover-upload-form'))bindUploadForm($('#cover-upload-form'),uploadCover);
 bindStudioForms();bindMoodFields();bindLyricsPanel();if(base==='sing')bindSing(param);
}
let googleScriptPromise;
async function prepareGoogle(){
 const old=document.querySelector('.social-login.google');let host=$('#google-signin');if(!old&&!host)return;
 if(old){host=document.createElement('div');host.id='google-signin';old.replaceWith(host);}else host.replaceChildren();
 const {nonce}=await api('/api/auth/google/nonce','POST');
 googleScriptPromise ||=new Promise((resolve,reject)=>{if(window.google?.accounts?.id)return resolve();const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.async=true;script.onload=resolve;script.onerror=()=>{googleScriptPromise=null;reject(new Error('Google 로그인 버튼을 불러오지 못했습니다.'));};document.head.appendChild(script);});
 await googleScriptPromise;if(!host.isConnected)return;
 google.accounts.id.initialize({client_id:authConfig.googleClientId,nonce,auto_select:false,callback:async result=>{try{saveResume();const d=await api('/api/auth/google/token','POST',{credential:result.credential});me=d.user;await refreshAuthState();await refreshLibrary();updateAccount();await resumeAfterLogin();location.hash=returnRoute;await render();toast('Google 계정으로 로그인했습니다.');}catch(e){toast(e.message);await prepareGoogle();}}});
 google.accounts.id.renderButton(host,{theme:'outline',size:'large',type:'standard',text:'continue_with',width:Math.min(host.parentElement.clientWidth-60,340),locale:'ko',click_listener:saveResume});
}
async function reloadComments(tid,refreshCount=false){
 const list=$('#comments');
 if(!list||list.dataset.track!==tid)return;
 const request=String(Number(list.dataset.request||0)+1);list.dataset.request=request;
 const replyRevision=list.dataset.replyRevision;
 const editRevision=commentEditRevision;
 if(refreshCount&&!songDetailIsWeb)list.dataset.countPending='true';
 const [{comments},detail]=await Promise.all([
  api('/api/tracks/'+tid+'/comments'),
  list.dataset.countPending?api('/api/tracks/'+tid):null
 ]);
 if(!list.isConnected||list.dataset.request!==request)return;
 if(list.dataset.replyRevision!==replyRevision||editRevision!==commentEditRevision)return reloadComments(tid,refreshCount);
 const track=trackMap.get(tid);
 const form=list.querySelector('.song-reply-form'),focus=form?.contains(document.activeElement)?document.activeElement:null;
 replaceCommentRows(list,commentsHTML(comments,track));
 if(form){
  const card=list.querySelector('[data-comment-id="'+CSS.escape(form.dataset.replyTo)+'"]');
  if(card){placeSongReply(form,card);focus?.focus({preventScroll:true});}
 }
 if(songDetailIsWeb)updateSongCommentCount(track,list.querySelectorAll('[data-comment-card]').length);
 else if(detail){
  delete list.dataset.countPending;
  updateSongCommentCount(track,detail.track.comments);
 }
}
function updateSongCommentCount(track,count){
 if(!songDetailIsWeb)track.comments=count;
 const metric=document.querySelector('[data-song-comment-count]');
 if(!metric)return;
 const value=number(count);metric.setAttribute('aria-label','댓글 '+value+'개');
 if(songDetailIsWeb)metric.querySelector('[data-song-comment-value]').textContent=value;
 else metric.innerHTML=icon('ui-comment')+value;
}
const songReplyDrafts=new WeakMap();
function placeSongReply(form,card){
 card.after(form);
 const trigger=card.querySelector('[data-reply]');
 trigger.setAttribute('aria-expanded','true');trigger.setAttribute('aria-controls',form.id);
}
function closeSongReply(form,restoreFocus){
 const trigger=form.previousElementSibling?.querySelector('[data-reply]');
 form.remove();
 trigger?.setAttribute('aria-expanded','false');trigger?.removeAttribute('aria-controls');
 if(restoreFocus)trigger?.focus({preventScroll:true});
}
function insertSongReply(list,reply,track){
 const thread=list.querySelector('[data-comment-thread="'+CSS.escape(reply.parent_id)+'"]');
 const holder=thread?.querySelector('.song-comment-replies');
 if(!holder||holder.querySelector('[data-comment-id="'+CSS.escape(reply.id)+'"]'))return;
 const before=[...holder.children].find(row=>row.hasAttribute('data-comment-card')&&
  compareCommentChronology(reply,{id:row.dataset.commentId,created:Number(row.dataset.commentCreated)})<0);
 (before||holder).insertAdjacentHTML(before?'beforebegin':'beforeend',songCommentRowHTML(reply,track));
}
function toggleSongReply(button){
 if(!me)return askLogin();
 const list=button.closest('#comments'),card=button.closest('[data-comment-card]');
 if(!list||!card)return;
 const active=list.querySelector('.song-reply-form'),target=card.dataset.commentId;
 if(active?._busy)return;
 if(active){closeSongReply(active,active.dataset.replyTo===target);if(active.dataset.replyTo===target)return;}
 if(!songReplyDrafts.has(list))songReplyDrafts.set(list,new Map());
 const drafts=songReplyDrafts.get(list),draft=drafts.get(target)||{text:'',submitted:'',requestId:null};
 const form=document.createElement('form');
 form.className='song-reply-form song-comment-compose-row';form.id='song-reply-'+target;form.dataset.replyTo=target;
 form.innerHTML='<textarea data-comment-input name="body" rows="1" maxlength="2000" required aria-describedby="'+esc(form.id)+'-error"></textarea><div class="song-reply-actions"><button type="button" class="small-button">취소</button><button type="submit" class="primary-button song-comment-submit">답글 등록</button></div><p id="'+esc(form.id)+'-error" class="form-error" role="alert"></p>';
 const input=form.elements.body,cancel=form.querySelector('[type=button]'),submit=form.querySelector('[type=submit]');
 const label=button.dataset.replyAuthor+'님에게 답글 남기기',tid=list.dataset.track,parent=button.dataset.reply,uid=me.id;
 input.placeholder=label;input.setAttribute('aria-label',label);input.value=draft.text;
 submit.disabled=!draft.text.trim();
 input.oninput=()=>{draft.text=input.value;drafts.set(target,draft);submit.disabled=!draft.text.trim()||!!form._busy;};
 cancel.onclick=()=>{drafts.delete(target);closeSongReply(form,true);};
 const send=busyForm(form,async data=>{
  const text=String(data.get('body')||'').trim();
  if(!text||!list.isConnected||uid!==me?.id)return;
  if(draft.submitted!==text){draft.submitted=text;draft.requestId=crypto.randomUUID();drafts.set(target,draft);}
  const {reply,comment_count}=await api('/api/tracks/'+encodeURIComponent(tid)+'/comments','POST',{body:text,parent_id:parent,request_id:draft.requestId});
  if(!list.isConnected||uid!==me?.id)return;
  drafts.delete(target);
  const scroll=window.scrollY;
  const restoreFocus=form.contains(document.activeElement)||document.activeElement===document.body;
  closeSongReply(form,restoreFocus);
  list.dataset.replyRevision=String(Number(list.dataset.replyRevision||0)+1);
  const track=trackMap.get(tid);
  if(reply)insertSongReply(list,reply,track);
  updateSongCommentCount(track,songDetailIsWeb?list.querySelectorAll('[data-comment-card]').length:comment_count);
  window.scrollTo({top:scroll,behavior:'instant'});
  toast('답글을 등록했습니다.');
 });
 form.onsubmit=async event=>{
  event.preventDefault();
  if(form._busy||!input.value.trim())return;
  cancel.disabled=true;input.readOnly=true;
  try{await send(event);}
  finally{cancel.disabled=false;input.readOnly=false;submit.disabled=!input.value.trim();}
 };
 placeSongReply(form,card);
 input.focus();
}
async function uploadRequest(path,method='GET',body){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60000);
 try{const r=await fetch(path,{method,credentials:'same-origin',signal:controller.signal,headers:body?{'content-type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined});let data;try{data=await r.json();}catch{throw Error('서버 응답을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.');}if(!r.ok)throw Object.assign(Error(data.error||'업로드 요청을 처리하지 못했습니다.'),{status:r.status});return data;}
 catch(e){if(e.name==='AbortError')throw Error('서버 응답이 늦어지고 있습니다. 스튜디오에서 등록 여부를 확인한 뒤 다시 시도해 주세요.');throw e;}
 finally{clearTimeout(timer);}
}
async function existingUploadSubmitted(form,fingerprint){
 if(form._draft?.fingerprint!==fingerprint)return false;
 const {profile,uploaded}=await uploadRequest(`/api/studio/tracks/${form._draft.id}?uploaded=1`);
 if(uploaded){if(!uploaded.audio)delete form._draft.sentAudio;if(!uploaded.cover)delete form._draft.sentCover;}
 if(['queued','processing','published','hidden'].includes(profile.status)){form._submitted=true;toast('이미 전송이 완료된 곡입니다. 스튜디오에서 진행 상태를 확인해 주세요.');location.hash='studio';return true;}
 if(profile.status!=='uploading')throw Error('이 곡의 상태가 바뀌었습니다. 스튜디오에서 확인해 주세요.');return false;
}
async function upload(fd){
 const form=$('#upload-form');applyLyrics(fd);
 const file=fd.get('audio'),image=fd.get('cover');
 const invalid=(name,message)=>Object.assign(Error(message),{field:`[name="${name}"]`});
 const ext=file?.name?.split('.').pop().toLowerCase();
 if(!file?.size)throw invalid('audio','음원 파일을 선택해 주세요.');
 if(file.size<100||file.size>80*1024*1024||!['wav','flac','mp3'].includes(ext))throw invalid('audio','80MB 이하 WAV·FLAC·MP3 음원을 선택해 주세요.');
 if(!image?.size)throw invalid('cover','커버 이미지를 선택해 주세요.');
 for(const name of ['cover','artist_image','producer_image']){
  try{await validateImage(fd.get(name));}catch(error){throw invalid(name,error.message);}
 }
 for(const [name,label] of [['title','곡 제목'],['producer','제작자 이름'],['artist','아티스트 이름']]){
  if(fd.has(name)&&!String(fd.get(name)).trim())throw invalid(name,`${label}을 입력해 주세요.`);
 }
 if(!fd.getAll('genres').length)throw Object.assign(Error('장르를 추가해 주세요.'),{field:'#upload-genre-search'});
 const consent=fd.get('upload_consent_version');
 if(consent!==AifectSite.ORIGINAL_UPLOAD_TERMS_VERSION)throw invalid('upload_consent_version','음원 권리 확인 및 이용허락에 동의해 주세요.');
 const body={...textFields(fd),participation:fd.getAll('participation').join(', '),...productionCreditPayload(fd),rights:true,karaoke:true,upload_consent_version:consent,promo_consent:fd.has('promo_consent'),extension:ext,bytes:file.size};
 uploadStage(form,'1 / 3 · 곡 정보와 프로필을 저장하고 있습니다.');form.querySelector('#upload-submit').textContent='업로드 중…';
 const audioKey=JSON.stringify([file.name,file.size,file.lastModified]);
 const fingerprint=JSON.stringify([body,file.name,file.lastModified]);
 if(form._draft?.completing&&await existingUploadSubmitted(form,form._draft.fingerprint))return;
 if(form._draft)form._draft.completing=false;
 if(form._draft?.audioKey===audioKey&&form._draft.fingerprint!==fingerprint){
  if(await existingUploadSubmitted(form,form._draft.fingerprint))return;
  const prior=form._draft;
  const updated=await uploadRequest('/api/uploads','POST',{...body,request_id:form._request.id,resume:true,expected_revision:prior.revision||0});
  Object.assign(prior,updated,{fingerprint});form._request.fingerprint=fingerprint;
 }else if(await existingUploadSubmitted(form,fingerprint))return;
 let draft=form._draft;
 if(!draft||draft.fingerprint!==fingerprint){
  if(form._request?.audioKey!==audioKey)form._request={fingerprint,audioKey,id:crypto.randomUUID()};
  const {id:requestId}=form._request;
  const created=await uploadRequest('/api/uploads','POST',{...body,request_id:requestId});
  draft={...created,fingerprint,audioKey};form._draft=draft;
  if(['queued','processing','published','hidden'].includes(draft.status)){form._submitted=true;toast('이미 전송이 완료된 곡입니다.');location.hash='studio';return;}
  if(created.status==='uploading'&&form._request.fingerprint!==fingerprint){
   const {profile}=await uploadRequest('/api/studio/tracks/'+draft.id);
   draft.fingerprint=form._request.fingerprint;draft.revision=profile.classification_revision;
   Object.assign(draft,await uploadRequest('/api/uploads','POST',{...body,request_id:requestId,resume:true,expected_revision:draft.revision}),{fingerprint});
  }
  form._request.fingerprint=fingerprint;
 }
 const {id,producer_id}=draft;
 const producer=JSON.stringify([body.producer,body.producer_bio]);
 if(form._producerBaseline!==producer){
  await uploadRequest('/api/studio/profile','PUT',{name:body.producer,bio:body.producer_bio});form._producerBaseline=producer;
 }
 for(const [name,kind,entityId] of [['producer_image','producers',producer_id]]){if(entityId&&fd.get(name)?.size&&draft[name]!==entityId+':'+[fd.get(name).name,fd.get(name).size,fd.get(name).lastModified].join(':')){uploadStage(form,'1 / 3 · 프로필 사진을 올리고 있습니다.');await uploadFile(`/api/studio/${kind}/${entityId}/image`,fd.get(name));draft[name]=entityId+':'+[fd.get(name).name,fd.get(name).size,fd.get(name).lastModified].join(':');}}
 window.AifectUploadAds?.duringOriginalUpload(id,form);
 const direct=fd.get('initial_mr');
 if(direct?.size&&draft.sentMr!==direct){
  const ext=direct.name.split('.').pop().toLowerCase();
  try{
   if(!['wav','flac','mp3'].includes(ext)||direct.size>80*1024*1024)throw Error('직접 반주는 80MB 이하 WAV·FLAC·MP3를 선택해 주세요.');
   uploadStage(form,'노래방 반주를 전송하고 있습니다.');
   await uploadFile('/api/studio/tracks/'+id+'/karaoke/mr?'+new URLSearchParams({ext,name:direct.name}),direct,p=>uploadStage(form,'노래방 반주를 전송하고 있습니다.',p));draft.sentMr=direct;
  }catch(error){throw invalid('initial_mr','노래방 반주 · '+error.message+' 파일을 다시 올리거나 선택을 해제해 주세요.');}
 }
 await sendUploadFiles(form,id,file,image);
}
async function uploadCover(fd){
 const form=$('#cover-upload-form'),file=fd.get('audio'),image=form._photo;
 if(!file?.size)throw new Error('커버 녹음 파일을 선택해 주세요.');if(file.size>80*1024*1024)throw new Error('녹음 파일은 80MB 이하로 올려 주세요.');await validateImage(image);
 if(form._photoPending)throw new Error('커버사진을 확인하고 있습니다. 잠시 뒤 다시 게시해 주세요.');
 const choice=fd.get('cover_kind');if(!['solo','duet'].includes(choice))throw new Error('공개할 종류를 선택해 주세요.');
 if(choice==='duet'&&!fd.has('duet_consent'))throw new Error('듀엣 참여 모집은 다른 사람이 이어 부르는 것에 동의해 주세요.');
 if(choice==='duet'&&fd.get('collaboration_voice_consent')!=='collaboration-voice-v1')throw new Error('완성 공동작품의 탈퇴 후 음성 이용에 별도로 동의해 주세요.');
 const body={...(choice==='duet'?{collaboration_voice_consent:fd.get('collaboration_voice_consent')}:{}),original_id:form.dataset.original,publish_as:choice==='solo'?'solo':'duet_invitation',cover_mode:choice,duet_slot:choice==='solo'?'':'first',duet_consent:choice==='duet'&&fd.has('duet_consent'),description:fd.get('description')||'',own_voice:fd.has('own_voice'),rights:fd.has('rights'),extension:file.name.split('.').pop().toLowerCase(),bytes:file.size};
 uploadStage(form,'1 / 3 · 커버곡 정보를 저장하고 있습니다.');
 const draft=await uploadRequest('/api/covers','POST',{...body,listening_template:form._listeningTemplate,scene_photos:await form._scenePayload?.(),request_id:form._publishRequest??=crypto.randomUUID()});
 if(draft.cover_mode!==body.cover_mode||draft.publish_as!==body.publish_as||draft.duet_parent_id)throw new Error('저장된 공개 종류가 선택과 달라 업로드를 중단했습니다. 선택한 파일은 유지됩니다.');
 if(['published','processing','queued'].includes(draft.status)){location.hash='studio';return;}
 if(!image?.size&&draft.has_cover)await api(`/api/studio/tracks/${draft.id}/image`,'DELETE');
 await sendUploadFiles(form,draft.id,file,image);
}
async function sendUploadFiles(form,id,file,image){
 uploadStage(form,'2 / 3 · 음원 전송을 시작하고 있습니다.',0);
 const draft=form._draft||{};
 if(draft.sentAudio!==file){await uploadFile(`/api/uploads/${id}/audio`,file,value=>uploadStage(form,value>=100?'2 / 3 · 전송 100% · 서버에 파일을 저장하고 있습니다.':`2 / 3 · 음원 전송 ${Math.floor(value)}% · 화면을 닫지 마세요.`,value));draft.sentAudio=file;}
 if(image?.size&&draft.sentCover!==image){uploadStage(form,'2 / 3 · 앨범 이미지를 올리고 있습니다.');const saved=await uploadFile(`/api/uploads/${id}/cover`,image);draft.sentCover=image;form._rememberAlbumCover?.(image,id,saved?.version);}
 uploadStage(form,'3 / 3 · 전송한 파일을 확인하고 음원 변환을 요청하고 있습니다.');
 draft.completing=true;
 const completed=await uploadRequest(`/api/uploads/${id}/complete`,'POST',form.id==='upload-form'?{require_cover:true}:undefined);form._submitted=true;uploadStage(form,'업로드 완료 · 음원 변환이 끝나면 공개됩니다.',100,'done');
 toast('전송 완료! 음원 변환은 화면을 닫아도 계속됩니다. 스튜디오에서 상태를 확인해 주세요.');location.hash='studio';if(completed.show_upload_ad)window.AifectUploadAds?.afterCoverUpload(id);
}
function deleteTrackDialog(id,title,kind,onDeleted){
 dialog(`<p class="popup-prompt">이 곡을 삭제하시겠습니까?</p><p>공개 목록과 내 스튜디오에서 삭제되며, 다시 공개할 수 없습니다.${kind==='original'?' 이 곡의 노래방과 연결된 커버곡도 다른 이용자가 재생할 수 없게 됩니다.':''}</p><p class="field-help">이미 받은 선물과 정산 내역은 유지됩니다.</p><form id="delete-track-form"><div class="inline-actions"><button type="button" class="small-button" data-close-dialog>취소</button><button type="submit" class="primary-button danger-button">곡 삭제</button></div><p class="form-error" role="alert"></p></form>`);
 const form=$('#delete-track-form');form.onsubmit=busyForm(form,async()=>{
  await uploadRequest('/api/uploads/'+id,'DELETE');
  if(kind==='cover'&&location.hash.split('?')[0]==='#song/'+id){
   const original=trackMap.get(id)?.original_id;
   history.replaceState(history.state,'',original?'#song/'+encodeURIComponent(original):'#studio');
  }
  clearDeletedStudioTracks(new Set([id]));$('#dialog').close();toast('곡이 삭제되었습니다.');
  if(onDeleted){await onDeleted();return;}
  if(typeof markMyWorkChanged==='function')markMyWorkChanged('track:'+id);
  await refreshLibrary(true);await render();
 });
}
function clearDeletedStudioTracks(removed){
  invalidateReads();
  const affected=t=>removed.has(t.id)||removed.has(t.original_id);
  const resumeAffected=pendingResume&&(removed.has(pendingResume.id)||removed.has(trackMap.get(pendingResume.id)?.original_id));
  if(current&&affected(current))closePlayer();
  queue=queue.filter(tid=>!removed.has(tid)&&!removed.has(trackMap.get(tid)?.original_id));
  for(const [tid,t] of trackMap)if(affected(t))trackMap.delete(tid);
  routeTracks=routeTracks.filter(t=>!affected(t));library.likes=library.likes.filter(t=>!affected(t));
  if(resumeAffected){pendingResume=null;sessionStorage.removeItem('aifect-player-resume');try{localStorage.removeItem('aifect-player-resume');}catch{}}
  saveQueue();
}
async function uploadFile(url,file,onprogress=()=>{},imageOptions){if(!imageOptions?.preserveAspectRatio&&/\/api\/(?:studio\/(?:artists|producers)\/[^/]+\/image|(?:producers|artists)\/[^/]+\/gallery)$/.test(url))file=await cropPhoto(file,{shape:/\/image$/.test(url)?'circle':'square'});file=await optimizeUploadImage(file,imageOptions);invalidateReads();try{return await new Promise((resolve,reject)=>{
 const xhr=new XMLHttpRequest();let idle,stalled=false;const heartbeat=()=>{clearTimeout(idle);idle=setTimeout(()=>{stalled=true;xhr.abort();},120000);};
 xhr.open('PUT',url);xhr.timeout=15*60*1000;xhr.setRequestHeader('Content-Type',file.type||'application/octet-stream');
 const signal=imageOptions?.signal,abort=()=>xhr.abort();if(signal?.aborted){reject(new Error('파일 전송이 취소되었습니다.'));return;}
 if(signal){signal.addEventListener('abort',abort,{once:true});xhr.addEventListener('loadend',()=>signal.removeEventListener('abort',abort));}
 xhr.upload.onprogress=e=>{heartbeat();if(e.lengthComputable)onprogress(e.loaded/e.total*100);};xhr.onloadend=()=>clearTimeout(idle);
 xhr.onload=()=>{if(xhr.status>=200&&xhr.status<300){let result;try{result=JSON.parse(xhr.responseText);}catch{}resolve(result);}else{let message='업로드에 실패했습니다. 선택한 파일을 유지한 채 다시 시도해 주세요.';try{message=JSON.parse(xhr.responseText).error||message;}catch{}reject(new Error(message));}};
 xhr.onerror=()=>reject(new Error('연결이 끊어졌습니다. 인터넷 연결을 확인하고 다시 업로드해 주세요.'));
 xhr.ontimeout=()=>reject(new Error('파일 전송 시간이 초과되었습니다. 연결 상태를 확인하고 다시 시도해 주세요.'));
 xhr.onabort=()=>reject(new Error(stalled?'파일 전송이 멈췄습니다. 선택한 파일은 유지되어 있으니 연결 상태를 확인하고 다시 시도해 주세요.':'파일 전송이 취소되었습니다.'));
 heartbeat();xhr.send(file);
});}finally{invalidateReads();}}
async function playlistDialog(existing=null,initialTrack=null,{canOpen=()=>true,onCreated}={}){
 const ticket=renderId;if(!me)return askLogin();const account=me.id;
 const current=()=>ticket===renderId&&me?.id===account;
 await refreshLibrary();if(!current()||!canOpen())return;
 if(!existing&&!canCreatePlaylist())return;
 if(globalThis.AifectUnifiedPlaylists)return unifiedPlaylistEditor({id:existing?.id,initial:initialTrack,canOpen,onCreated});
 const detail=existing?await api('/api/playlists/'+existing.id,'GET',undefined,{fresh:true}):null;
 if(detail)existing=detail.playlist;
 const initial=typeof initialTrack==='string'?(trackMap.get(initialTrack)||(await api('/api/tracks/'+encodeURIComponent(initialTrack))).track):initialTrack;
 if(!current()||!canOpen())return;
 const tracks=detail?.tracks||(initial?[initial]:[]);
 dialog(`<h2${existing?'':' class="popup-title-clearance"'}>${existing?'플레이리스트 설정':'새 플레이리스트'}</h2><form id="playlist-form" class="playlist-editor"><div id="playlist-design-preview" inert aria-label="추천 플레이리스트 표시 미리보기"></div>${imageField('대표 이미지','image',existing?playlistImageURL(existing):'')}${existing?.image_version?'<label class="checkbox-line"><input type="checkbox" name="remove_image">기본 커버로 되돌리기</label>':''}${formField('제목','name','text',existing?.name||'','required maxlength="80"')}<label class="form-field">소개<textarea name="description" maxlength="600" placeholder="어떤 순간에 들으면 좋을까요?">${esc(existing?.description||'')}</textarea></label><label class="checkbox-line"><input name="is_public" type="checkbox" ${existing?.is_public?'checked':''}> 링크로 누구나 볼 수 있게 공개</label><button class="primary-button">저장</button><p class="form-error" role="alert"></p></form>`);
 const form=$('#playlist-form');bindImageInputs(form);let targetId=existing?.id,previewURL='';
 const preview=()=>{
  const p={...existing,id:targetId||'',name:form.elements.name.value||'플레이리스트 제목',description:form.elements.description.value,owner_name:me.display_name||me.name,user_id:me.id,owner_profile_id:me.profile_id,tracks:tracks.length,covers:tracks.slice(0,4)};
  if(form.elements.remove_image?.checked)p.image_version='';
  const host=$('#playlist-design-preview');host.innerHTML=recommendedPlaylistCard(p);
  if(previewURL){const art=host.querySelector('.public-playlist-cover');art.className='public-playlist-cover collage collage-1';art.innerHTML='<img src="'+esc(previewURL)+'" alt="선택한 대표 이미지">';}
 };
 form.elements.name.addEventListener('input',preview);form.elements.description.addEventListener('input',preview);
 form.addEventListener('change',e=>{if(e.target.name==='image'){if(previewURL)URL.revokeObjectURL(previewURL);previewURL=e.target.files?.[0]?URL.createObjectURL(e.target.files[0]):'';}preview();});
 const reset=form.querySelector('[data-reset-image]');reset?.addEventListener('click',()=>{if(previewURL)URL.revokeObjectURL(previewURL);previewURL='';preview();});
 $('#dialog').addEventListener('close',()=>{if(previewURL)URL.revokeObjectURL(previewURL);},{once:true});preview();
 const request_id=crypto.randomUUID();
 const active=()=>current()&&form.isConnected&&$('#dialog').open;
 form.onsubmit=busyForm(form,async fd=>{
  await validateImage(fd.get('image'));
  if(!active())return;
  const data=await api(targetId?`/api/playlists/${targetId}`:'/api/playlists',targetId?'PATCH':'POST',{
   name:fd.get('name'),description:fd.get('description'),is_public:fd.has('is_public'),request_id,
   ...(existing?{revision:existing.revision}:{}),...(!existing&&initial?{track_ids:[initial.id]}:{})
  });
  targetId=targetId||data.id;
  if(fd.get('image')?.size)await uploadFile(`/api/playlists/${targetId}/image`,fd.get('image'));
  else if(fd.has('remove_image'))await api(`/api/playlists/${targetId}/image`,'DELETE');
  if(!active())return;
  if(onCreated){
   toast('플레이리스트가 저장되었습니다.');
   await onCreated();
   return;
  }
  $('#dialog').close();await refreshLibrary(true);location.hash='playlist/'+targetId;await render();
 });
}
async function addToPlaylist(tid){const ticket=renderId;if(!me)return askLogin();await refreshLibrary();if(ticket!==renderId)return;return contentSaveMenu(tid);}
async function playlistOrderDialog(pid){const ticket=renderId;
 if(globalThis.AifectUnifiedPlaylists)return unifiedPlaylistEditor({id:pid,focusItems:true});
 const data=await api('/api/playlists/'+pid);let tracks=[...data.tracks];if(!tracks.length){toast('플레이리스트에 곡을 먼저 담아 주세요.');return;}
 if(ticket!==renderId)return;dialog(`<h2>재생 순서 편집</h2><p>${esc(data.playlist.name)} · 화살표로 순서를 바꾸고 저장하세요.</p><form id="playlist-order-form"><div id="playlist-order-rows" class="playlist-order-rows"></div><button class="primary-button">순서 저장</button><p class="form-error" role="alert"></p></form>`);
 const rows=$('#playlist-order-rows'),paint=()=>{rows.innerHTML=tracks.map((t,i)=>`<div data-list-row class="playlist-order-row"><span>${i+1}</span><div><strong>${esc(t.title)}</strong><small>${trackNickname(t)}</small></div><button type="button" class="list-action small-button" data-order-index="${i}" data-direction="-1" title="${esc(t.title)} 위로" aria-label="${esc(t.title)} 위로" ${i===0?'disabled':''}>↑</button><button type="button" class="list-action small-button" data-order-index="${i}" data-direction="1" title="${esc(t.title)} 아래로" aria-label="${esc(t.title)} 아래로" ${i===tracks.length-1?'disabled':''}>↓</button></div>`).join('');};paint();
 rows.onclick=e=>{const button=e.target.closest('[data-order-index]');if(!button||button.disabled)return;const i=Number(button.dataset.orderIndex),j=i+Number(button.dataset.direction);if(j<0||j>=tracks.length)return;[tracks[i],tracks[j]]=[tracks[j],tracks[i]];paint();};
 const form=$('#playlist-order-form');form.onsubmit=busyForm(form,async()=>{await api(`/api/playlists/${pid}/order`,'PUT',{track_ids:tracks.map(t=>t.id)});$('#dialog').close();await render();toast('플레이리스트 재생 순서를 저장했습니다.');});
}
// Comment editors can appear in a route, a reply thread or a modal.
function sizeCommentInput(box){
 if(!box?.matches?.('textarea[data-comment-input]'))return;
 const style=getComputedStyle(box),border=box.offsetHeight-box.clientHeight;
 const max=parseFloat(style.maxHeight);
 box.style.height='0px';
 const needed=box.value?box.scrollHeight+border:parseFloat(style.minHeight);
 box.style.height=Math.min(needed,max)+'px';
 box.style.overflowY=needed>max?'auto':'hidden';
}
document.addEventListener('input',event=>sizeCommentInput(event.target));
document.addEventListener('focusin',event=>sizeCommentInput(event.target));
document.addEventListener('reset',event=>{
 const box=event.target.querySelector('textarea[data-comment-input]');
 if(box)requestAnimationFrame(()=>sizeCommentInput(box));
});
window.addEventListener('resize',()=>document.querySelectorAll('textarea[data-comment-input]').forEach(sizeCommentInput));

const commentEditors=new WeakMap();
let commentEditRevision=0;

function mountCommentEditor(editor,trigger){
 const body=trigger.closest('[data-comment-card]').querySelector('[data-comment-body]');
 editor.body=body;
 editor.trigger=trigger;
 body.hidden=true;
 body.closest('p').after(editor.form);
}

function replaceCommentRows(list,html){
 const editors=[...list.querySelectorAll('.comment-edit-form')].map(form=>commentEditors.get(form));
 const focus=document.activeElement;
 list.innerHTML=html;
 for(const editor of editors){
  const card=list.querySelector('[data-comment-id="'+CSS.escape(editor.id)+'"]');
  const trigger=card?.querySelector('[data-comment-action="edit"]');
  if(!trigger||trigger.closest('[data-comment-card]')!==card)continue;
  mountCommentEditor(editor,trigger);
  if(editor.form.contains(focus))focus.focus({preventScroll:true});
 }
}

function openCommentEditor(trigger,save){
 const card=trigger.closest('[data-comment-card]');
 const active=card.querySelector('.comment-edit-form');
 if(active?.closest('[data-comment-card]')===card){active.elements.body.focus({preventScroll:true});return;}
 const form=document.createElement('form');
 form.className='comment-edit-form';
 const errorId='comment-edit-error-'+card.dataset.commentId;
 form.innerHTML=`<textarea name="body" data-comment-input rows="1" maxlength="2000" required aria-label="댓글 수정" aria-describedby="${esc(errorId)}"></textarea>
  <p class="form-error" role="alert" id="${esc(errorId)}"></p>
  <div class="comment-edit-actions"><button type="button" class="small-button">취소</button><button type="submit" class="primary-button">저장</button></div>`;
 const input=form.elements.body,cancel=form.querySelector('[type=button]'),submit=form.querySelector('[type=submit]');
 const editor={form,id:card.dataset.commentId};
 commentEditors.set(form,editor);
 mountCommentEditor(editor,trigger);
 input.value=editor.body.textContent;
 const updateSave=()=>{submit.disabled=form._busy||!input.value.trim();};
 const finish=()=>{
  const restore=form.contains(document.activeElement)||document.activeElement===document.body;
  editor.body.hidden=false;
  form.remove();
  form.dispatchEvent(new Event('comment-edit-closed'));
  if(restore){
   const target=editor.trigger.getClientRects().length?editor.trigger:editor.trigger.closest('[data-comment-card]');
   target?.focus({preventScroll:true});
  }
 };
 updateSave();
 input.oninput=updateSave;
 cancel.onclick=finish;
 form.onkeydown=event=>{if(event.key==='Escape'&&!event.isComposing&&!form._busy){event.preventDefault();finish();}};
 const send=busyForm(form,async()=>{
  const text=input.value.trim();
  await save(text);
  commentEditRevision++;
  if(!form.isConnected)return;
  editor.body.textContent=text;
  const meta=editor.trigger.closest('[data-comment-card]').querySelector('.comment-meta');
  if(meta&&!meta.querySelector('.comment-edited'))meta.insertAdjacentHTML('beforeend','<span class="comment-edited">· 수정됨</span>');
  finish();
 });
 form.onsubmit=async event=>{
  event.preventDefault();
  if(form._busy||!input.value.trim())return;
  cancel.disabled=true;
  input.readOnly=true;
  try{await send(event);}
  finally{input.readOnly=false;cancel.disabled=false;updateSave();}
 };
 input.setSelectionRange(input.value.length,input.value.length);
 input.focus({preventScroll:true});
}

// The visual viewport shrinks above the mobile keyboard even when the page height stays fixed.
const commentRevealForm='.comment-edit-form,[data-comment-reveal]';
function revealFocusedCommentEditor(){
 const form=document.activeElement?.closest(commentRevealForm);
 if(!form||!window.matchMedia('(max-width:800px), (pointer:coarse)').matches)return;
 const viewport=window.visualViewport;
 const offset=viewport?.offsetTop||0;
 const viewportBottom=offset+(viewport?.height||window.innerHeight);
 const headerBottom=document.querySelector('.page-wrap > .topbar')?.getBoundingClientRect().bottom||0;
 const top=Math.max(offset,headerBottom)+12,bottom=viewportBottom-12;
 const covered=Math.max(0,document.documentElement.clientHeight-viewportBottom);
 form.closest('#main')?.style.setProperty('--comment-edit-scroll-room',covered+'px');
 const rect=form.getBoundingClientRect();
 const field=rect.height>bottom-top?form.elements.body.getBoundingClientRect():rect;
 const delta=field.top<top?field.top-top:Math.max(0,field.bottom-bottom);
 if(delta)window.scrollBy({top:delta,behavior:'instant'});
}
let commentEditorFrame;
function scheduleCommentEditorReveal(){
 if(commentEditorFrame||!document.activeElement?.closest(commentRevealForm))return;
 commentEditorFrame=requestAnimationFrame(()=>{commentEditorFrame=0;revealFocusedCommentEditor();});
}
document.addEventListener('focusin',scheduleCommentEditorReveal);
document.addEventListener('input',scheduleCommentEditorReveal);
window.visualViewport?.addEventListener('resize',scheduleCommentEditorReveal);
window.addEventListener('resize',scheduleCommentEditorReveal);

const pendingCoverPhotos=new Set();
document.addEventListener('change',async event=>{
 const input=event.target;
 if(!input.matches?.('input[data-cover-photo]'))return;
 const id=input.dataset.coverPhoto,file=input.files[0],button=input.previousElementSibling;
 if(!file||pendingCoverPhotos.has(id))return;
 pendingCoverPhotos.add(id);button.disabled=true;button.textContent='변경 중…';
 try{
  if(!file.size)throw Error('빈 파일은 사용할 수 없습니다.');
  await validateImage(file);
  const {version}=await uploadFile('/api/studio/tracks/'+encodeURIComponent(id)+'/image',file,undefined,{allowFallback:true});
  const profile={id,artwork_id:id,cover_version:version,has_cover:1,work_cover_version:version,work_has_cover:1};
  applyWorkPhoto(profile);
  const active=document.querySelector('input[data-cover-photo]');
  if(active?.dataset.coverPhoto===id)active.parentElement.querySelector('img').src=trackArtworkPath(profile);
  toast('커버사진을 저장했습니다.');
 }catch(err){toast(err.message,'error');}
 finally{pendingCoverPhotos.delete(id);input.value='';button.disabled=false;button.textContent='사진 변경';}
});

function syncSongListen(){
 const button=document.querySelector('.song-detail-refined .song-action-listen');
 if(!button)return;
 const playing=current?.id===button.dataset.play&&!audio.paused&&!audio.ended&&!window.AifectAudioAds?.active;
 if(button.getAttribute('aria-pressed')===String(playing))return;
 button.setAttribute('aria-pressed',String(playing));
 button.setAttribute('aria-label',playing?'일시정지':'노래 듣기');
 button.querySelector('svg').outerHTML=songActionIcon(playing?'pause':'play');
}
for(const event of ['play','pause','ended','emptied','loadedmetadata'])audio.addEventListener(event,()=>{
 syncSongListen();syncDubbingListen();
});

document.addEventListener('click',async ev=>{
 const el=ev.target.closest('button,a');if(!el||el.disabled)return;
 try{
  if(el.matches('[data-play],[data-play-all],[data-like],[data-follow],[data-add],[data-seek]')){el.setAttribute('aria-busy','true');await accountReady;}
  let playedPlaylist='';
  if(/^#playlist\//.test(location.hash)&&(el.hasAttribute('data-play-all')||el.hasAttribute('data-play')&&routeTracks.some(t=>t.id===el.dataset.play))){
   const ticket=renderId,pid=location.hash.split('/')[1].split('?')[0],fresh=await api('/api/playlists/'+pid,'GET',undefined,{fresh:true});if(ticket!==renderId)return;
   routeTracks=fresh.tracks;remember(routeTracks);if(el.hasAttribute('data-play')&&!routeTracks.some(t=>t.id===el.dataset.play))throw Error('이 곡은 플레이리스트에서 변경되었습니다. 다시 열어 주세요.');playedPlaylist=pid;
  }
  if(el.hasAttribute('data-play')){if($('#dialog').open)$('#dialog').close();if(el.hasAttribute('data-community-toggle')||el.closest('.cover-actions'))await playCommunityTrack(el.dataset.play);else await play(el.dataset.play,routeTracks.some(t=>t.id===el.dataset.play)?routeTracks:null);if(playedPlaylist&&me)void api('/api/playlists/'+playedPlaylist+'/played','POST').catch(()=>{});}
  else if(el.hasAttribute('data-play-all')){if(routeTracks.length){await play(routeTracks[0].id,routeTracks);if(playedPlaylist&&me)void api('/api/playlists/'+playedPlaylist+'/played','POST').catch(()=>{});}else toast('먼저 곡을 추가해 주세요.');}
  else if(el.dataset.giftShop){await chooseGiftRecipient(el.dataset.giftShop);}
  else if(el.dataset.gift){await giftDialog(el.dataset.gift,el.dataset.giftType);}
  else if(el.dataset.songShare){shareSongByMessage(el.dataset.songShare);}
  else if(el.dataset.profileGift){await profileGiftDialog(el.dataset.profileGift);}
  else if(el.dataset.closePeriod){if(confirm(`${el.dataset.closePeriod} 정산을 마감할까요? 마감한 달은 되돌릴 수 없습니다.`)){const r=await api('/api/admin/payouts/close','POST',{period:el.dataset.closePeriod});toast(`선물 수익 ${r.credited}건을 다이아로 확정했습니다.`);location.hash='admin/'+r.period;await render();}}
  else if(el.dataset.revealPayout){const ticket=renderId,uid=me?.id,a=await api(`/api/admin/payouts/${el.dataset.revealPayout}/account`);if(ticket!==renderId||uid!==me?.id||!el.isConnected)return;dialog(`<h2>정산 계좌</h2><p>이 조회는 기록됩니다.</p><dl class="business-details"><div><dt>예금주</dt><dd>${esc(a.holder)}</dd></div><div><dt>은행</dt><dd>${esc(a.bank)}</dd></div><div><dt>계좌번호</dt><dd>${esc(a.account)}</dd></div><div><dt>주민등록번호</dt><dd>${esc(a.resident_number)}</dd></div></dl>`);}
  else if(el.dataset.payStatement){dialog(`<h2>지급 완료 기록</h2><form id="pay-form"><label class="form-field">이체 메모 (선택)<input name="ref" maxlength="100" placeholder="예: 국민 이체 3/10"></label><button class="primary-button">지급 완료로 기록</button><p class="form-error" role="alert"></p></form>`);const form=$('#pay-form'),sid=el.dataset.payStatement;form.onsubmit=busyForm(form,async fd=>{await api(`/api/admin/payouts/${sid}/paid`,'POST',{ref:fd.get('ref')||''});$('#dialog').close();toast('지급 완료로 기록했습니다.');await render();});}
  else if(el.dataset.like)await toggleLike(el);
  else if(el.dataset.follow)await toggleFollow(el);
  else if(el.dataset.add)await contentSaveMenu(el.dataset.add);
  else if(el.dataset.saveTrack){await api(`/api/playlists/${el.dataset.playlist}/tracks/${el.dataset.saveTrack}`,'PUT');$('#dialog').close();toast('플레이리스트에 추가했습니다.');}
  else if(el.dataset.removeTrack){await api(`/api/playlists/${el.dataset.playlist}/tracks/${el.dataset.removeTrack}`,'DELETE');await render();}
  else if(el.hasAttribute('data-organize-likes'))await playlistFromLikes();
  else if(el.dataset.pickPlaylist)await trackPicker(el.dataset.pickPlaylist);
  else if(el.dataset.orderPlaylist)await playlistOrderDialog(el.dataset.orderPlaylist);
  else if(el.dataset.editPlaylist){if(globalThis.AifectUnifiedPlaylists)await unifiedPlaylistEditor({id:el.dataset.editPlaylist});else{const d=await api('/api/playlists/'+el.dataset.editPlaylist);await playlistDialog(d.playlist);}}
  else if(el.dataset.deletePlaylist){if(confirm('이 플레이리스트를 삭제할까요?')){await api('/api/playlists/'+el.dataset.deletePlaylist,'DELETE');if($('#dialog').open)$('#dialog').close();const target='#profile?view=library&section=playlists';if(location.hash===target)await render();else location.hash=target;}}
  else if(el.dataset.commentLike){if(!me)return askLogin();await api(`/api/comments/${el.dataset.commentLike}/like`,el.dataset.liked==='true'?'DELETE':'PUT');await reloadComments(location.hash.split('/')[1]?.split('?')[0]);}
  else if(el.dataset.deleteComment){if(confirm('댓글을 삭제할까요?')){await api('/api/comments/'+el.dataset.deleteComment,'DELETE');await reloadComments(el.closest('[data-track]')?.dataset.track,true);}}
  else if(el.dataset.editComment){if(!me)return askLogin();openCommentEditor(el,text=>api('/api/comments/'+el.dataset.editComment,'PATCH',{body:text}));}
  else if(el.dataset.reply&&!inApp)toggleSongReply(el);
  else if(el.dataset.reply){if(!me)return askLogin();dialog('<h2>답글 남기기</h2><form id="reply-form"><textarea data-comment-input rows="1" name="body" required maxlength="2000" aria-label="답글"></textarea><button class="primary-button">등록</button><p class="form-error" role="alert"></p></form>');const form=$('#reply-form');sizeCommentInput(form.elements.body);form.onsubmit=busyForm(form,async fd=>{await api(`/api/tracks/${el.dataset.track}/comments`,'POST',{body:fd.get('body'),parent_id:el.dataset.reply||null});$('#dialog').close();await reloadComments(el.dataset.track,true);});}
  else if(el.hasAttribute('data-seek')){if(window.AifectAudioAds?.active){toast('광고가 끝나면 곡의 재생 위치를 바꿀 수 있습니다.');return;}if(current?.id!==el.dataset.track)await play(el.dataset.track);if(el.hasAttribute('data-lyric-index')&&!hasFullLyrics(current)){refreshLyricsPanel();toast('전체 싱크 가사는 Premium에서 이용할 수 있습니다.');return;}const seconds=Number(el.dataset.seek);if(preview&&seconds>=60){askLogin();return;}audio.currentTime=seconds;await playTrackAudio();}
  else if(el.matches('.detail-photo-change')){const input=el.nextElementSibling;if(!pendingCoverPhotos.has(input.dataset.coverPhoto))input.click();}
  else if(el.dataset.deleteTrack)deleteTrackDialog(el.dataset.deleteTrack,el.dataset.trackTitle,el.dataset.trackKind);
  else if(el.dataset.hideTrack){if(confirm('이 곡을 비공개로 전환할까요?')){await api(`/api/uploads/${el.dataset.hideTrack}/unpublish`,'POST');await render();}}
  else if(el.dataset.karaokeTrack){if(!$('#karaoke-accept')?.checked){toast('동의 항목을 먼저 체크해 주세요.');return;}await api(`/api/uploads/${el.dataset.karaokeTrack}/karaoke`,'POST',{accept:true});toast('노래방 MR 제공 · 커버 허락에 동의했습니다.');const form=el.closest('#track-edit-form');
   if(form&&form._acceptKaraoke){await form._acceptKaraoke();}else await render();}

  else if(el.dataset.retryTrack){await api(`/api/uploads/${el.dataset.retryTrack}/retry`,'POST');await render();}
  else if(el.hasAttribute('data-share')){await navigator.clipboard.writeText(el.dataset.share?new URL('/music/'+encodeURIComponent(el.dataset.share),location.origin).href:location.href);toast('공개 링크를 복사했습니다.');}
  else if(el.dataset.playerAction&&['shuffle','repeat','previous'].includes(el.dataset.playerAction)){
   $('#'+el.dataset.playerAction).click();
   if(el.dataset.playerAction==='shuffle')el.textContent=shuffle?'셔플 켜짐':'셔플 끔';
   if(el.dataset.playerAction==='repeat')el.textContent=['반복 끔','전체 반복','한 곡 반복'][repeatMode];
   if(el.closest('.queue-panel'))queueDialog();
  }
  else if(el.hasAttribute('data-oauth')){
   try{if(location.hash==='#account/delete')sessionStorage.setItem('aifect-delete-return','1');else sessionStorage.removeItem('aifect-delete-return');}catch{}
   saveResume();
  }
 }catch(e){toast(e.message);}finally{el.disabled=false;el.removeAttribute('aria-busy');}
});
audio.addEventListener('playing',()=>{
 if(current?.kind==='dubbing'&&current.countPlay&&!current.playCounted){
  current.playCounted=true;
  api('/api/dubbing/projects/'+encodeURIComponent(current.id)+'/plays','POST',{requestId:crypto.randomUUID()})
   .then(()=>{if(typeof dubCache!=='undefined')dubCache.clear();}).catch(()=>{});
 }
});
audio.ontimeupdate=()=>{if(window.AifectAudioAds?.active)return;$('#elapsed').textContent=time(audio.currentTime);if(!window.AifectPlayerShell?.scrubbing)$('#seek').value=audio.currentTime;};
audio.onplay=()=>{if(window.AifectAudioAds?.active)return;if(!current||(!playSession&&current.kind!=='dubbing')){audio.pause();return;}setPlayerVisible(true);lastTick=performance.now();$('#play-toggle').innerHTML=icon('player-pause');$('#play-toggle').setAttribute('aria-label','일시정지');};
audio.onpause=()=>{if(window.AifectAudioAds?.active)return;countAdListening();$('#play-toggle').innerHTML=icon('player-play');$('#play-toggle').setAttribute('aria-label','재생');report();};
audio.onended=()=>{if(window.AifectAudioAds?.active||!current)return;if(current.kind==='dubbing'){current.playCounted=false;if(typeof typedPlaylistPlayback!=='undefined'&&typedPlaylistPlayback){void nextTrack(1,true).catch(e=>toast(e.message));return;}if(repeatMode){audio.currentTime=0;audio.play().catch(e=>toast(e.message));}return;}if(!playSession)return;report();countAdListening();if(preview&&current.duration>=60){setPlayerVisible(false);saveResume();dialog('<p class="popup-prompt">무료 회원가입 후 60초 지점부터 이어 들으세요.</p><a class="primary-button" href="#account" id="preview-login">무료 회원가입 후 전체곡 듣기</a>');$('#preview-login').onclick=()=>{$('#dialog').close();returnRoute='#song/'+current.id;};return;}if(repeatMode===2&&!(typeof typedPlaylistPlayback!=='undefined'&&typedPlaylistPlayback))play(current.id).catch(e=>toast(e.message));else nextTrack(1,true).catch(e=>toast(e.message));};
audio.onerror=()=>{if(window.AifectAudioAds?.active||memberTransport?.pending)return;if(audio.src)toast('음원을 불러오지 못했습니다. 재생을 다시 눌러 주세요.');};
setInterval(()=>{if(!window.AifectAudioAds?.active&&!audio.paused&&!audio.seeking&&audio.readyState>=3){const n=performance.now();if(lastTick)heard+=Math.min((n-lastTick)/1000,1.1);lastTick=n;}else lastTick=0;},1000);
setInterval(report,10000);
$('#play-toggle').onclick=async()=>{try{if(window.AifectAudioAds?.active){window.AifectAudioAds.toggle();return;}if(current?.kind==='dubbing'){await toggleDubbingPlayback();return;}if(!current){if(queue.length)await play(queue[0]);else if(routeTracks.length)await play(routeTracks[0].id,routeTracks);else toast('먼저 음악을 선택해 주세요.');}else if(!playSession||preview!==!me)await play(current.id,null,playSession?audio.currentTime:restoredPosition);else if(audio.ended)await play(current.id);else if(audio.paused)await playTrackAudio();else audio.pause();}catch(e){toast(e.message);}};
$('#next').onclick=()=>nextTrack(1).catch(e=>toast(e.message));$('#previous').onclick=()=>{if(audio.currentTime>3)audio.currentTime=0;else nextTrack(-1).catch(e=>toast(e.message));};
$('#shuffle').onclick=()=>{shuffle=!shuffle;const button=$('#shuffle'),label=shuffle?'섞어 듣기 켜짐':'섞어 듣기 꺼짐';button.classList.toggle('is-active',shuffle);button.setAttribute('aria-pressed',String(shuffle));button.setAttribute('aria-label',label);button.title=label;window.AifectPlayerShell?.paintModes();saveResume();};
$('#repeat').onclick=()=>{repeatMode=(repeatMode+1)%3;$('#repeat').classList.toggle('is-active',!!repeatMode);$('#repeat').setAttribute('aria-pressed',String(!!repeatMode));const label=['반복 끔','전체 반복','한 곡 반복'][repeatMode];$('#repeat').setAttribute('aria-label',label);window.AifectPlayerShell?.paintModes();saveResume();};
$('#seek').oninput=e=>{if(current&&!window.AifectAudioAds?.active){restoredPosition=Number(e.target.value);audio.currentTime=restoredPosition;}};
$('#queue-toggle').onclick=queueDialog;
$('#player-close').onclick=closePlayer;
$('#dialog-close').onclick=()=>$('#dialog').close();
const mobileMenuQuery=window.matchMedia('(max-width:800px)');
function setMobileMenu(open){
 const shown=Boolean(open&&mobileMenuQuery.matches),sidebar=$('#sidebar'),toggle=$('#menu-toggle');
 sidebar.classList.toggle('open',shown);sidebar.inert=mobileMenuQuery.matches&&!shown;
 $('#menu-backdrop').hidden=!shown;document.body.classList.toggle('mobile-menu-open',shown);
 toggle.setAttribute('aria-expanded',String(shown));toggle.setAttribute('aria-label',shown?'메뉴 닫기':'메뉴 열기');
}
$('#menu-toggle').onclick=()=>setMobileMenu(!$('#sidebar').classList.contains('open'));
$('#menu-backdrop').onclick=()=>setMobileMenu(false);
document.getElementById?.('skip-content')?.addEventListener('click',event=>{event.preventDefault();document.getElementById('main')?.focus();});
$('#sidebar').addEventListener('click',e=>{if(e.target.closest('a'))setMobileMenu(false);});
document.addEventListener('pointerdown',e=>{if($('#sidebar').classList.contains('open')&&!e.target.closest('#sidebar,#menu-toggle'))setMobileMenu(false);});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('#sidebar').classList.contains('open')){setMobileMenu(false);$('#menu-toggle').focus();}});
mobileMenuQuery.addEventListener('change',()=>setMobileMenu(false));setMobileMenu(false);
window.addEventListener('hashchange',render);window.addEventListener('pagehide',()=>{countAdListening();saveResume();});
// Unqualified singing links now navigate to the song entry page.
async function boot(){
 const startupAccount=me?.id||'guest';
 accountReady=(async()=>{try{authConfig=await api('/api/me?state=1');me=authConfig.user;if(authConfig.interaction_state){library.likes=authConfig.interaction_state.likes;library.follows=authConfig.interaction_state.follows;}setMembership(authConfig.membership);}catch(e){toast(e.message);}finally{updateAccount();paintInteractions();}})();
 let firstRender=render();await accountReady;
 if(startupAccount!==(me?.id||'guest')){invalidateReads();if((location.hash.slice(1)||'home')==='home'){firstRender.catch(()=>{});firstRender=render();}}
 if(typeof updateHomeAccount==='function')updateHomeAccount();
 if(me)refreshLibrary().catch(e=>toast(e.message));
 if(pendingResume)try{await resumeAfterLogin();}catch(e){toast(e.message);}
 await firstRender;
}
window.AifectRender?.connect(()=>render());
icons();boot();

async function reviewTrackDialog(id){const ticket=renderId;
 const d=await api('/api/admin/track-review/'+id),t=d.track,removed=t.status==='removed';
 if(ticket!==renderId)return;dialog('<h2>'+esc(t.title)+'</h2><p>'+esc(t.producer)+' · '+(removed?'운영자 제거됨':'공개 중')+'</p>'+(t.kind==='original'?promoReviewLine(t,esc)+promoReviewDetails(t,esc,d.promo_history):'')+'<p>'+number(t.report_count)+'명의 음원 신고</p>'+(t.status==='published'?'<a class="small-button" href="#song/'+esc(t.id)+'" data-close-dialog>곡 확인</a>':'')+'<div style="max-height:240px;overflow:auto">'+(d.reports.length?d.reports.map(r=>'<article><strong>음원 문제 · '+new Date(r.created*1000).toLocaleDateString('ko-KR')+'</strong><p>'+esc(r.details||'추가 설명 없음')+'</p></article>').join(''):'<p class="field-help">신고 내역이 없습니다.</p>')+'</div><form id="track-visibility-form"><label class="form-field">운영자 메모<textarea name="note" maxlength="500"></textarea></label><p class="field-help">'+(removed?'다시 공개하면 감상과 노래방 이용이 가능해집니다.':'제거하면 공개 목록과 재생에서 제외됩니다. 원본과 정산 기록은 보존하며 운영자가 다시 공개할 수 있습니다. 원곡에 연결된 커버도 재생할 수 없게 됩니다.')+'</p><button class="primary-button" '+(['published','removed'].includes(t.status)?'':'disabled')+'>'+(removed?'다시 공개':'음원 제거')+'</button><p class="form-error" role="alert"></p></form>');
 const form=$('#track-visibility-form');form.onsubmit=busyForm(form,async fd=>{await api('/api/admin/track-review/'+id+'/visibility','POST',{action:removed?'restore':'remove',note:fd.get('note')||''});if(!removed&&(current?.id===id||current?.original_id===id))closePlayer();$('#dialog').close();toast(removed?'다시 공개했습니다.':'공개 목록과 재생에서 제거했습니다.');location.hash='admin/track-review?view='+(!removed?'removed':'all');await render();});
}
document.addEventListener('click',async e=>{
 const report=e.target.closest('[data-report-track]'),review=e.target.closest('[data-review-track]');
 try{
  if(review){e.preventDefault();if(review.dataset.pending)return;review.dataset.pending='1';await reviewTrackDialog(review.dataset.reviewTrack);}
  else if(report){e.preventDefault();if(!me)return askLogin();dialog('<h2>음원 문제 신고</h2><p>재생 오류, 반주에 남은 보컬·잡음, 악기 소리 손상, 가사 싱크 등 문제가 들리는 구간을 알려 주세요.</p><form id="report-track-form"><label class="form-field">문제 설명 (선택)<textarea name="details" maxlength="500" placeholder="예: 1분 20초부터 소리가 크게 깨집니다."></textarea></label><button class="primary-button">신고 접수</button><p class="form-error" role="alert"></p></form>');const form=$('#report-track-form');form.onsubmit=busyForm(form,async fd=>{await api('/api/tracks/'+report.dataset.reportTrack+'/report','POST',{reason:'low_quality',details:fd.get('details')||''});$('#dialog').close();toast('신고를 접수했습니다. 같은 계정의 중복 신고는 집계하지 않습니다.');});}
 }catch(err){toast(err.message);}finally{if(review)delete review.dataset.pending;}
});

async function refreshAuthState(){const d=await api("/api/me");authConfig=d;me=d.user;setMembership(d.membership);}

async function logoutAccount(){try{await api('/api/auth/logout','POST');window.AifectLounge?.clearDrafts();++playSerial;window.AifectAudioAds?.cancel();audio.pause();audio.removeAttribute('src');me=null;authConfig={...authConfig,admin:false,track_moderator:false,user:null};playSession=null;memberTransport=null;library={likes:[],playlists:[],follows:[]};setMembership(null);current=null;setCurrentLyrics(null);setPlayerVisible(false);sessionStorage.removeItem('aifect-player-resume');try{localStorage.removeItem('aifect-player-resume');}catch{}pendingResume=null;updateAccount();void refreshMessageBadge();if(location.hash==='#account')await render();else location.hash='account';toast('로그아웃했습니다.');}catch(e){toast(e.message);}}

async function deleteAllCoversDialog(){const ticket=renderId;
 const d=await api('/api/admin/track-review/covers/purge');
 if(ticket!==renderId)return;dialog('<p class="popup-prompt">사이트 전체 커버곡을 삭제하시겠습니까?</p><p>삭제하면 복구할 수 없습니다. 다른 회원의 곡을 포함한 커버곡 '+d.count+'곡이 대상입니다. 원곡과 더빙 대본, 정산 기록은 유지됩니다.</p><div class="dialog-list">'+d.tracks.map(t=>'<p>'+esc(t.title)+' · '+esc(t.status)+'</p>').join('')+'</div><form id="purge-covers-form"><button class="primary-button danger-button" '+(!d.count?'disabled':'')+'>확인한 커버곡 '+d.count+'곡 삭제</button><p class="form-error" role="alert"></p></form>');
 const form=$('#purge-covers-form');form.onsubmit=busyForm(form,async()=>{
  const result=await api('/api/admin/track-review/covers/purge','POST',{snapshot:d.snapshot,count:d.count,confirm:'DELETE_ALL_COVERS'});
  if(current?.kind==='cover')closePlayer();queue=queue.filter(tid=>trackMap.get(tid)?.kind!=='cover');saveQueue();clearNavigationSnapshots();$('#dialog').close();toast(result.deleted+'곡을 삭제했습니다.');await render();
 });
}
document.addEventListener('click',e=>{if(e.target.closest('[data-purge-all-covers]'))deleteAllCoversDialog().catch(err=>toast(err.message));});

/* Touch menus forward to the same controls as the desktop action row. */
(function installCommentLongPressActions(){
 const mobile=()=>window.matchMedia('(max-width:767px)').matches;
 let press=null,activeSheet=null;
 const clearPress=()=>{if(press){clearTimeout(press.timer);press=null;}};
 const interactive='button,a,input,textarea,select,[role="button"]';
 function openActions(card){
  if(!mobile()||!card?.isConnected||activeSheet)return;
  const sources=[...card.querySelectorAll('[data-comment-action]')].filter(button=>
   button.closest('[data-comment-card]')===card&&!button.disabled&&(me||button.dataset.postAction==='reply'));
  if(!sources.length)return;
  const sheet=document.createElement('dialog');
  sheet.className='comment-context-dialog compact-popup';
  sheet.setAttribute('aria-label','댓글 메뉴');
  sheet.innerHTML='<div class="comment-context-sheet"><header><strong>댓글 메뉴</strong><button type="button" aria-label="닫기">×</button></header><div class="comment-context-options"></div></div>';
  const labels={like:'좋아요',reply:'답글',report:'신고',edit:'수정',delete:'삭제'};
  const marker=crypto.randomUUID(),url=location.href;
  let selected=null;
  function finish(){
   window.removeEventListener('popstate',finish);
   window.removeEventListener('hashchange',finish);
   sheet.close();sheet.remove();activeSheet=null;
   if(url===location.href&&card.isConnected){
    card.focus({preventScroll:true});
    if(selected?.isConnected)selected.click();
   }
  }
  function dismiss(source=null){
   if(sheet.dataset.closing)return;
   sheet.dataset.closing='true';selected=source;
   const back=history.state?.commentMenu===marker&&location.href===url;
   if(!back){finish();return;}
   if(source?.dataset.commentAction==='edit'){
    // Keep the history entry until editing ends. Traversing it now would steal focus
    // from the field, and iOS requires focus in the tap handler to open the keyboard.
    finish();
    const form=card.querySelector('.comment-edit-form');
    if(form?.closest('[data-comment-card]')===card){
     const navigation=new AbortController();
     const atEditor=()=>history.state?.commentMenu===marker&&location.href===url;
     form.addEventListener('comment-edit-closed',()=>{
      navigation.abort();
      if(atEditor())history.back();
     },{once:true});
     window.addEventListener('popstate',()=>{
      if(atEditor())return;
      navigation.abort();
      if(location.href===url&&!form._busy)form.querySelector('[type=button]').click();
     },{signal:navigation.signal});
     window.addEventListener('hashchange',()=>navigation.abort(),{once:true,signal:navigation.signal});
     return;
    }
   }
   history.back();
  }
  for(const source of sources){
   const action=source.dataset.commentAction,button=document.createElement('button');
   button.type='button';button.dataset.menuAction=action;
   button.textContent=action==='like'&&source.getAttribute('aria-pressed')==='true'?'좋아요 취소':labels[action]||source.textContent.trim();
   button.addEventListener('click',()=>dismiss(source));
   sheet.querySelector('.comment-context-options').append(button);
  }
  // A touch released after opening can synthesize a click on the new backdrop.
  // Only handle pointer clicks whose gesture actually started inside this dialog.
  let tappedSheet=false;
  sheet.addEventListener('pointerdown',()=>{tappedSheet=true;});
  sheet.addEventListener('click',ev=>{
   if(ev.detail&&!tappedSheet){ev.preventDefault();ev.stopImmediatePropagation();}
   tappedSheet=false;
  },true);
  sheet.querySelector('header button').addEventListener('click',()=>dismiss());
  sheet.addEventListener('click',ev=>{if(ev.target===sheet)dismiss();});
  sheet.addEventListener('cancel',ev=>{ev.preventDefault();dismiss();});
  document.body.append(sheet);sheet.showModal();activeSheet=sheet;
  history.pushState({...history.state,commentMenu:marker},'',url);
  window.addEventListener('popstate',finish);
  window.addEventListener('hashchange',finish);
 }
 document.addEventListener('pointerdown',ev=>{
  clearPress();
  if(!mobile()||!ev.isPrimary||ev.pointerType!=='touch'||ev.button!==0||ev.target.closest?.(interactive))return;
  const card=ev.target.closest?.('[data-comment-card]');
  if(!card)return;
  const timer=setTimeout(()=>{clearPress();openActions(card);},520);
  press={id:ev.pointerId,x:ev.clientX,y:ev.clientY,timer};
 },{passive:true});
 document.addEventListener('pointermove',ev=>{
  if(press?.id===ev.pointerId&&Math.hypot(ev.clientX-press.x,ev.clientY-press.y)>8)clearPress();
 },{passive:true});
 document.addEventListener('pointerup',clearPress,{passive:true});
 document.addEventListener('pointercancel',clearPress,{passive:true});
 document.addEventListener('scroll',clearPress,true);
 document.addEventListener('contextmenu',ev=>{
  if(mobile()&&ev.target.closest?.('[data-comment-card]')&&!ev.target.closest(interactive))ev.preventDefault();
 });
 document.addEventListener('keydown',ev=>{
  if(mobile()&&ev.target.matches?.('[data-comment-card]')&&(ev.key==='Enter'||ev.key==='ContextMenu'||(ev.key==='F10'&&ev.shiftKey))){
   ev.preventDefault();openActions(ev.target);
  }
 });
})();
