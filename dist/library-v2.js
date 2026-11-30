// Playlist interactions share the existing SPA, dialogs and players.
function libraryKindName(kind){return {original:'제작곡',cover:'커버',dubbing:'더빙'}[kind]||'콘텐츠';}
async function contentSaveMenu(tid){
 const ticket=renderId;if(!me)return askLogin();const account=me.id;
 const t=trackMap.get(tid)||(await api('/api/tracks/'+encodeURIComponent(tid))).track;
 if(ticket!==renderId||me?.id!==account)return;
 if(AifectPlaylist.isPlaylistEligibleTrack(t))return selectPlaylistForItem({kind:t.kind,content_id:t.id,content:t});
}

const playlistPickerWrites=new Map();
function playlistPickerRow(playlist){
 const image=playlistImageURL(playlist),name=esc(playlist.name);
 return `<li><button type="button" class="playlist-picker-row" data-playlist-target="${esc(playlist.id)}" title="${name}">
  <span class="playlist-picker-art" aria-hidden="true">${icon('list',16)}${image?`<img src="${esc(image)}" alt="" loading="lazy">`:''}</span>
  <span class="playlist-picker-name">${name}</span><span class="playlist-picker-action" aria-hidden="true"></span>
 </button></li>`;
}
async function playlistPicker({item,onSelect,unified=false}){
 if(!me)return askLogin();
 if(inApp)return libraryPicker({kind:'playlists',item,onSelect:async(id,playlist)=>{
  const result=await onSelect(id,playlist);
  if(result===false)return false;
  toast(result.already_added?(unified?'이미 추가된 콘텐츠입니다.':'이미 추가된 곡입니다.'):'플레이리스트에 추가되었습니다.');
 }});
 const ticket=renderId,account=me.id,modal=$('#dialog');
 if(!item.content){
  const id=encodeURIComponent(item.content_id);
  const content=item.kind==='dubbing'?(await api('/api/dubbing/projects/'+id)).project:
   trackMap.get(item.content_id)||(await api('/api/tracks/'+id)).track;
  item={...item,content};
 }
 if(ticket!==renderId||me?.id!==account)return;
 const track={...item.content,kind:item.kind};
 dialog(`<section class="playlist-picker-panel">
  <h2>플레이리스트에 담기</h2>
  ${songShareTrackHTML({...track,artist:track.kind==='dubbing'?track.ownerName:playerCredit(track)})}
  <label class="playlist-picker-search" data-input-shell>${icon('search',18)}<input type="search" aria-label="플레이리스트 검색" placeholder="플레이리스트 검색" maxlength="100" autocomplete="off"></label>
  <div class="playlist-picker-list">
   <p class="playlist-picker-status" role="status"></p>
   <ul class="playlist-picker-rows" role="list" aria-label="내 플레이리스트"></ul>
   <button type="button" class="playlist-picker-more" hidden>더 보기</button>
  </div>
  <p class="form-error" role="alert"></p><span class="sr-only" role="status"></span>
  <button type="button" class="playlist-picker-new">${icon('plus',18)} 새 플레이리스트 만들기</button>
 </section>`);
 const panel=$('.playlist-picker-panel'),input=panel.querySelector('input'),list=panel.querySelector('.playlist-picker-list'),
  rows=panel.querySelector('.playlist-picker-rows'),status=panel.querySelector('.playlist-picker-status'),
  error=panel.querySelector('.form-error'),announcement=panel.querySelector('.sr-only'),
  more=panel.querySelector('.playlist-picker-more'),create=panel.querySelector('.playlist-picker-new');
 const active=()=>modal.open&&panel.isConnected&&ticket===renderId&&me?.id===account;
 const scope=JSON.stringify([account,item.kind,item.content_id]),writes=playlistPickerWrites.get(scope)||new Map();
 const targets=new Map(),confirmed=new Set();
 let query='',offset=null,timer,request;

 function syncRow(id){
  const target=targets.get(id);
  if(!target)return;
  const {playlist,row}=target,added=playlist.contains||confirmed.has(id),pending=writes.has(id);
  row.classList.toggle('is-added',added);
  row.setAttribute('aria-disabled',String(added||pending));
  if(pending)row.setAttribute('aria-busy','true');
  else row.removeAttribute('aria-busy');
  row.setAttribute('aria-label',playlist.name+(added?' · 이미 담김':pending?' · 담는 중':' · 담기'));
  row.querySelector('.playlist-picker-action').innerHTML=icon(added?'check':'plus',18);
 }
 function watchWrite(id,write,name=''){
  void write.then(result=>{
   if(result===false)return;
   confirmed.add(id);
   if(active()&&name)announcement.textContent=name+'에 담았습니다.';
  },err=>{
   if(active()&&name)error.textContent='플레이리스트에 담지 못했습니다. '+err.message;
  }).finally(()=>{if(active())syncRow(id);});
 }
 for(const [id,write] of writes)watchWrite(id,write);

 async function load(append=false){
  const current=new AbortController();
  request?.abort();
  request=current;
  more.disabled=true;
  status.textContent=append?'':'플레이리스트를 불러오는 중입니다.';
  try{
   const params=new URLSearchParams({section:'playlists',filter:'mine',q:query,limit:50,offset:append?offset:0,contains:item.content_id,kind:item.kind});
   const data=await api('/api/me/music-library?'+params,'GET',undefined,{fresh:true,signal:current.signal});
   if(!active()||current.signal.aborted)return;
   for(const playlist of data.items){
    if(targets.has(playlist.id))continue;
    rows.insertAdjacentHTML('beforeend',playlistPickerRow(playlist));
    targets.set(playlist.id,{playlist,row:rows.lastElementChild.firstElementChild});
    syncRow(playlist.id);
   }
   status.textContent=targets.size?'':query?AifectMessages.searchEmpty:'플레이리스트가 없습니다.';
   offset=data.nextOffset;
   more.hidden=offset==null;
  }catch(err){
   if(!active()||current.signal.aborted)return;
   status.textContent='';
   error.textContent='플레이리스트를 불러오지 못했습니다. '+err.message;
  }finally{if(active()&&!current.signal.aborted)more.disabled=false;}
 }
 function filter(){
  const value=input.value.trim();
  if(value===query)return;
  query=value;
  clearTimeout(timer);
  request?.abort();
  targets.clear();
  rows.replaceChildren();
  list.scrollTop=0;
  more.hidden=true;
  error.textContent='';
  status.textContent='플레이리스트를 불러오는 중입니다.';
  timer=setTimeout(()=>{if(active())void load();},160);
 }
 input.oninput=event=>{if(!event.isComposing)filter();};
 input.oncompositionend=filter;
 more.onclick=()=>load(true);
 // These buttons own their pending state. The page's click handler resets global action controls.
 panel.addEventListener('click',event=>{if(event.target.closest('button'))event.stopPropagation();});
 rows.addEventListener('error',event=>{if(event.target.matches('img'))event.target.remove();},true);
 rows.onclick=event=>{
  const row=event.target.closest('[data-playlist-target]'),id=row?.dataset.playlistTarget,target=targets.get(id);
  if(!active()||!target||row.getAttribute('aria-disabled')==='true'||writes.has(id))return;
  error.textContent='';
  const write=Promise.resolve().then(()=>active()?onSelect(id,target.playlist,active):false).finally(()=>{
   writes.delete(id);
   if(!writes.size)playlistPickerWrites.delete(scope);
  });
  writes.set(id,write);
  playlistPickerWrites.set(scope,writes);
  syncRow(id);
  watchWrite(id,write,target.playlist.name);
 };
 create.onclick=async()=>{
  create.disabled=true;
  try{
   await playlistDialog(null,unified?item:track,{
    canOpen:active,
    onCreated:()=>playlistPicker({item,onSelect,unified})
   });
  }catch(err){if(active())error.textContent=err.message;}
  finally{create.disabled=false;}
 };
 modal.addEventListener('close',()=>{
  clearTimeout(timer);
  request?.abort();
 },{once:true});
 await load();
}
async function myBoxView(param,raw,readApi=api){
 if(!me)return {html:gate()};
 const account=me.id,ticket=renderId;
 const status=await readApi('/api/library/unification','GET',undefined,{fresh:true}).catch(()=>null);
 if(ticket===renderId&&me?.id===account){
  const copied=param&&status?.ready===true&&!status.legacy_boxes_removed;
  location.replace(copied?'#playlist/'+encodeURIComponent('from-box-'+param):'#profile?view=library&section=playlists');
 }
 return {html:'<p role="status">플레이리스트를 여는 중입니다.</p>'};
}
async function forkPlaylistDialog(pid){
 if(globalThis.AifectUnifiedPlaylists)return unifiedPlaylistEditor({id:pid,fork:true});
 if(!me)return askLogin();const account=me.id,ticket=renderId,d=await api('/api/playlists/'+pid,'GET',undefined,{fresh:true}),p=d.playlist;if(ticket!==renderId||me?.id!==account)return;if(!p.saved)return toast('먼저 공개 플레이리스트를 저장해 주세요.');
 let tracks=[...d.tracks],request_id=crypto.randomUUID();dialog(`<h2>내 플레이리스트로 편집</h2><p class="field-help">저장하면 독립된 플레이리스트가 만들어집니다.</p><form id="fork-playlist-form" class="playlist-editor"><div id="fork-design-preview" inert aria-label="편집본 표시 미리보기"></div>${formField('제목','name','text',p.name,'required maxlength="80"')}<label class="form-field">소개<textarea name="description" maxlength="600">${esc(p.description||'')}</textarea></label><label class="checkbox-line"><input type="checkbox" name="is_public"> 공개</label><div class="playlist-order-rows" id="fork-rows"></div><button type="button" class="small-button" id="fork-add">제작곡 찾기</button><button class="primary-button">내 플레이리스트로 저장</button><p class="form-error" role="alert"></p></form><div id="fork-candidates" class="dialog-list"></div>`);
 const form=$('#fork-playlist-form'),root=$('#fork-rows'),preview=()=>{$('#fork-design-preview').innerHTML=recommendedPlaylistCard({id:'',name:form.elements.name.value||'플레이리스트 제목',description:form.elements.description.value,owner_name:me.display_name||me.name,user_id:me.id,owner_profile_id:me.profile_id,tracks:tracks.length,covers:tracks.slice(0,4)});},paint=()=>{preview();root.innerHTML=tracks.map((t,i)=>`<div class="playlist-order-row"><span>${i+1}</span><div><strong>${esc(t.title)}</strong></div><button type="button" class="small-button" data-fork-move="${i}" data-direction="-1" aria-label="위로" ${i?'':'disabled'}>↑</button><button type="button" class="small-button" data-fork-move="${i}" data-direction="1" aria-label="아래로" ${i===tracks.length-1?'disabled':''}>↓</button><button type="button" class="small-button" data-fork-remove="${i}" aria-label="${esc(t.title)} 제거">제거</button></div>`).join('');};form.elements.name.addEventListener('input',preview);form.elements.description.addEventListener('input',preview);paint();
 root.onclick=e=>{const move=e.target.closest('[data-fork-move]'),remove=e.target.closest('[data-fork-remove]');if(move)tracks=AifectQueue.moveTrack(tracks,Number(move.dataset.forkMove),Number(move.dataset.direction));if(remove)tracks.splice(Number(remove.dataset.forkRemove),1);paint();};
 $('#fork-add').onclick=()=>{const candidates=$('#fork-candidates');candidates.innerHTML='<form id="fork-search" class="ml-toolbar"><input name="q" aria-label="추가할 제작곡 검색" placeholder="제작곡 검색"><button class="small-button">검색</button></form><div id="fork-results"></div>';$('#fork-search').onsubmit=async e=>{e.preventDefault();try{const result=await api('/api/playlists/candidates?limit=20&q='+encodeURIComponent(e.target.elements.q.value));if(!candidates.isConnected||me?.id!==account)return;const results=$('#fork-results');results.innerHTML=result.tracks.map(t=>`<button type="button" class="small-button" data-fork-add="${esc(t.id)}" ${tracks.some(x=>x.id===t.id)?'disabled':''}>${esc(t.title)}</button>`).join('')||'<p>검색 결과가 없습니다.</p>';results.onclick=event=>{const button=event.target.closest('[data-fork-add]');if(button&&!button.disabled){tracks.push(result.tracks.find(t=>t.id===button.dataset.forkAdd));button.disabled=true;paint();}};}catch(err){toast(err.message);}};};
 form.onsubmit=busyForm(form,async fd=>{if(ticket!==renderId||me?.id!==account)throw Error('화면이나 계정이 변경되었습니다. 다시 열어 주세요.');const result=await api('/api/playlists/'+pid+'/fork','POST',{name:fd.get('name'),description:fd.get('description'),is_public:fd.has('is_public'),track_ids:tracks.map(t=>t.id),source_revision:p.revision,request_id});$('#dialog').close();await refreshLibrary(true);location.hash='playlist/'+result.id;toast('편집본이 내 플레이리스트에 저장되었습니다.');});
}
document.addEventListener('click',async e=>{
 const button=e.target.closest('[data-playlist-save],[data-playlist-fork]');if(!button)return;e.preventDefault();e.stopImmediatePropagation();if(button.dataset.libraryBusy)return;button.dataset.libraryBusy='1';button.disabled=true;
 try{
  if(button.dataset.playlistSave){if(!me)return askLogin();const saved=button.getAttribute('aria-pressed')==='true',pid=button.dataset.playlistSave;await api('/api/playlists/'+pid+'/save',saved?'DELETE':'PUT');if($('#dialog').open)$('#dialog').close();await refreshLibrary(true);await render();toast(saved?'저장이 해제되었습니다.':'플레이리스트가 저장되었습니다.');}
  else if(button.dataset.playlistFork)await forkPlaylistDialog(button.dataset.playlistFork);
 }catch(err){toast(err.message);}finally{delete button.dataset.libraryBusy;button.disabled=false;}
},true);
