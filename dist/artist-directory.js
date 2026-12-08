// Both directories use the same portrait, name and information panel.
function directoryArtistCard(artist, {management = false, owner = false} = {}) {
 const id = esc(artist.id), name = esc(artist.name);
 const href = '#artist/' + encodeURIComponent(artist.id);
 const key = 'artist/' + id;
 const affiliation = management ? '' : `<p class="artist-ui-affiliation" title="소속 ${esc(artist.producer_name)}">소속 ${userNickname(artist.producer_name,{profileId:artist.producer_id})}</p>`;
 let actions = '';
 if (!management && (!artist.producer_id||typeof me==='undefined'||!me||artist.producer_id!==me.profile_id)) {
  actions = `<button type="button" class="directory-follow" data-follow-presentation="profile" data-follow="${key}" aria-pressed="${followed('artist',artist.id)}">${icon('user',14)}<span data-follow-label>팔로우</span></button>`;
 } else if (owner) {
  actions = `<div class="directory-card-actions">
   <button type="button" class="directory-card-action" data-directory-edit="${id}" aria-label="${name} 편집">편집</button>
   <button type="button" class="directory-card-action" data-directory-delete="${id}" aria-label="${name} 삭제">삭제</button>
  </div>`;
 }
 return `<article class="directory-artist">
  <a class="directory-photo" href="${href}" aria-label="${name} 프로필 보기" aria-haspopup="dialog">${avatarImage(artist,'artist',false)}</a>
  <div class="directory-card-info">
   <div class="directory-name"><a href="${href}" title="${name}" aria-haspopup="dialog">${name}</a></div>
   ${affiliation}
   <div class="directory-stats">
    <span>곡 <span>${number(artist.track_count)}</span></span>
    <span aria-hidden="true">|</span>
    <a class="directory-followers" href="#follow?tab=artists&amp;artist=${encodeURIComponent(artist.id)}" data-followers="${key}" data-count="${Number(artist.followers)||0}">팔로워 <span data-follow-count>${number(artist.followers)}</span></a>
   </div>
   ${actions}
  </div>
 </article>`;
}
function directoryAddCard() {
 return `<button type="button" class="directory-artist directory-add-card" data-mp-artist-add>
  <span class="directory-add-content">
   <span class="directory-add-symbol" aria-hidden="true">${icon('plus',36)}</span>
   <strong>아티스트 추가</strong>
   <span>새 프로필을 등록하세요.</span>
  </span>
 </button>`;
}
function ownedArtistDirectory(d,pins,pid){
 const owner=!!pins.can_manage&&me?.id===d.profile.user_id;
 return `<section class="artist-directory artist-directory-owned" data-can-manage="${owner}"><header class="directory-heading"><div><h1>소속 아티스트</h1><p>${owner?'내가 제작하고 관리하는 AI 아티스트입니다.':esc(d.profile.name)+'의 AI 아티스트입니다.'}</p></div><div class="directory-controls"><span>총 ${number(d.artists.length)}명</span>${owner?`<button type="button" class="primary-button directory-add" data-mp-artist-add>${icon('plus',18)} 아티스트 추가</button>`:''}</div></header><div class="directory-grid">${d.artists.map(a=>directoryArtistCard(a,{management:true,owner})).join('')}${owner?directoryAddCard():''}</div>${!d.artists.length&&!owner?'<p class="directory-empty">등록된 아티스트가 없습니다.</p>':''}</section>`;
}
function publicArtistDirectory(d){
 const sort=d.sort||'popular';
 const href=o=>'#artists?'+new URLSearchParams({sort,offset:o});
 return `<section class="artist-directory"><header class="directory-heading"><div><h1>AI 아티스트</h1><p>다양한 AI 아티스트의 음악을 만나보세요.</p></div><div class="directory-controls"><span>총 ${number(d.total)}명</span><select data-dropdown="md" data-directory-sort aria-label="아티스트 정렬"><option value="popular" ${sort==='popular'?'selected':''}>인기순</option><option value="recent" ${sort==='recent'?'selected':''}>최신순</option></select></div></header>${d.artists.length?`<div class="directory-grid">${d.artists.map(a=>directoryArtistCard(a)).join('')}</div>`:'<p class="directory-empty">아직 공개된 AI 아티스트가 없습니다.</p>'}<nav class="directory-pagination" aria-label="아티스트 페이지">${d.offset?`<a class="small-button" href="${esc(href(Math.max(0,d.offset-50)))}">이전</a>`:''}${d.nextOffset!==null?`<a class="small-button" href="${esc(href(d.nextOffset))}">다음</a>`:''}</nav></section>`;
}
// Draft pin operations use the same ordered IDs and three-artist limit as the API.
function directoryPinChange(ids,id,action){
 const next=[...ids],index=next.indexOf(id);
 if(action==='up'){if(index>0)[next[index-1],next[index]]=[next[index],next[index-1]];}
 else if(action==='remove'){if(index>=0)next.splice(index,1);}
 else if(index<0){if(next.length>=3)throw new Error('최대 3명까지 고정할 수 있습니다. 먼저 한 명을 해제해 주세요.');next.push(id);}
 return next;
}
async function openArtistEditor(aid,trigger,{onSaved,embedded=false}={}){
 if(document.querySelector('#directory-editor'))return;
 const ticket=typeof renderId==='number'?renderId:0;
 const [d,detail]=await Promise.all([api('/api/studio','GET',undefined,{fresh:true}),aid?api('/api/studio/artists/'+encodeURIComponent(aid),'GET',undefined,{fresh:true}):null]);
 const a=detail?.profile||{},editing=!!aid;
 const savedPins=editing?await api('/api/producers/'+encodeURIComponent(a.producer_id)+'/pinned-artists','GET',undefined,{fresh:true}):{ids:[]};
 if(editing&&!savedPins.can_manage)throw Error('편집 권한을 확인해 주세요.');
 if(document.querySelector('#directory-editor')||ticket!==renderId)return;
 let ids=[...savedPins.ids],savedId='',image=null,imageURL='',resetImage=false;
 const legacyBio=a.bio&&a.introduction&&!a.introduction.startsWith(a.bio);
 const field=(key,label,max,value)=>`<label class="form-field">${label}<textarea name="${key}" rows="3" maxlength="${max}">${esc(value||'')}</textarea></label>`;
 const title=editing?'프로필 수정':'아티스트 등록';
 const modal=document.createElement('dialog');modal.id='directory-editor';modal.className='compact-popup';modal.setAttribute('aria-labelledby','directory-editor-title');
 modal.innerHTML=`<header><h2 id="directory-editor-title">${title}</h2><button type="button" class="dialog-close" data-directory-close aria-label="닫기">×</button></header><form id="directory-edit-form" class="upload-form">${imageField('프로필 사진','image',profileImageURL(a,'artist'),{round:true})}<button type="button" class="text-link" data-default-photo ${a.image_version?'':'hidden'}>기본 이미지로 복원</button>${formField('아티스트명','name','text',a.name||'','required maxlength="60"')}${legacyBio?field('bio','기존 상단 소개',1000,a.bio):''}${field('introduction','상세 소개',4000,a.introduction||a.bio)}${genreField(a.genre||'K-POP')}${field('concept','음악 스타일과 콘셉트',2000,a.concept)}${field('world','세계관',4000,a.world)}<label class="form-field">소속 제작자<output>${esc(a.producer_name||me?.display_name||d.producer?.name||me?.name)}</output></label><section ${editing?'':'hidden'} class="directory-editor-pins"><label class="checkbox-line"><input type="checkbox" data-directory-pin>프로필 상단 고정</label><p class="field-help">최대 3명 · 아래 순서대로 표시합니다. 변경 후 프로필을 저장해 주세요.</p><div data-directory-pin-list></div></section><p class="form-error" role="alert"></p><footer><button type="submit" class="primary-button">${editing?'프로필 저장':'아티스트 등록'}</button></footer></form>`;
 document.body.append(modal);
 const form=modal.querySelector('form'),pin=form.querySelector('[data-directory-pin]'),list=form.querySelector('[data-directory-pin-list]');
 const paintPins=()=>{pin.checked=ids.includes(a.id);list.innerHTML=ids.map((id,i)=>`<div class="directory-editor-pin-row"><span title="${esc(d.artists.find(x=>x.id===id)?.name||id)}">${i+1}. ${esc(d.artists.find(x=>x.id===id)?.name||id)}</span><button type="button" class="small-button" data-directory-pin-up="${esc(id)}" ${i===0?'disabled':''} aria-label="${esc(d.artists.find(x=>x.id===id)?.name||id)} 위로 이동">위로</button><button type="button" class="small-button" data-directory-pin-remove="${esc(id)}" aria-label="${esc(d.artists.find(x=>x.id===id)?.name||id)} 고정 해제">해제</button></div>`).join('');};
 paintPins();
 const input=form.elements.image,preview=form.querySelector('.image-preview img'),cancel=form.querySelector('[data-reset-image]'),restore=form.querySelector('[data-default-photo]'),status=form.querySelector('.image-selection');
 const imageController=new AbortController();
 function paintPhoto(){
  if(imageURL)URL.revokeObjectURL(imageURL);
  imageURL=image?URL.createObjectURL(image):'';
  preview.src=imageURL||(!resetImage&&profileImageURL(a,'artist'))||DEFAULT_AVATAR;
  cancel.hidden=!image&&!resetImage;
  restore.hidden=resetImage||!a.image_version;
  status.textContent=image?image.name:resetImage?'저장하면 기본 이미지로 표시됩니다.':'';
 }
 input.dataset.bound='true';
 input.onchange=async()=>{
  const picked=input.files[0];input.value='';if(!picked)return;
  input.disabled=true;
  try{const photo=await cropPhotoEditor(picked,{shape:'circle',signal:imageController.signal});image=photo;resetImage=false;paintPhoto();}
  catch(error){if(error.name!=='AbortError')formError(form).textContent=error.message;}
  finally{input.disabled=false;}
 };
 cancel.onclick=()=>{image=null;resetImage=false;paintPhoto();};
 restore.onclick=()=>{image=null;resetImage=true;paintPhoto();};
 const snapshot=()=>JSON.stringify([...new FormData(form)].map(([k,v])=>[k,typeof v==='string'?v:(v.size?[v.name,v.size,v.lastModified]:null)]).concat([['pins',ids],['image',image?.lastModified,resetImage],['genre-choice',form.querySelector('[data-genre-select]').value]]));
 const initial=snapshot();
 const requestClose=()=>{
  if(form._busy)return;
  if(snapshot()===initial){modal.close();return;}
  if(modal.querySelector('.directory-discard'))return;
  const confirmation=document.createElement('div');confirmation.className='directory-discard';confirmation.setAttribute('role','alertdialog');confirmation.setAttribute('aria-label','저장하지 않은 변경 사항');
  confirmation.innerHTML='<p>저장하지 않은 변경 사항이 있습니다. 저장하지 않고 닫을까요?</p><div><button type="button" class="small-button" data-keep-editing>계속 수정</button><button type="button" class="small-button" data-discard>저장 없이 닫기</button></div>';
  form.inert=true;modal.append(confirmation);
  confirmation.querySelector('[data-keep-editing]').onclick=()=>{form.inert=false;confirmation.remove();modal.querySelector('[data-directory-close]').focus();};
  confirmation.querySelector('[data-discard]').onclick=()=>modal.close();confirmation.querySelector('[data-keep-editing]').focus();
 };
 modal.querySelector('[data-directory-close]').onclick=requestClose;
 modal.addEventListener('cancel',e=>{e.preventDefault();requestClose();});
 const warn=e=>{if(snapshot()!==initial){e.preventDefault();e.returnValue='';}};
 window.addEventListener('beforeunload',warn);
 modal.addEventListener('close',()=>{window.removeEventListener('beforeunload',warn);imageController.abort();if(imageURL)URL.revokeObjectURL(imageURL);modal.remove();trigger?.focus();if(embedded)artistEditorClosed(savedId);},{once:true});
 pin.onchange=()=>{try{ids=directoryPinChange(ids,a.id,pin.checked?'add':'remove');formError(form).textContent='';}catch(err){formError(form).textContent=err.message;}paintPins();};
 list.onclick=e=>{if(form._busy)return;const b=e.target.closest('[data-directory-pin-up],[data-directory-pin-remove]');if(!b)return;ids=directoryPinChange(ids,b.dataset.directoryPinUp||b.dataset.directoryPinRemove,b.dataset.directoryPinUp?'up':'remove');paintPins();};
 form.onsubmit=busyForm(form,async fd=>{
  const body=textFields(fd);
  if(editing)body.expected_revision=a.revision;
  if(resetImage)body.reset_image=true;
  if(JSON.stringify(ids)!==JSON.stringify(savedPins.ids))Object.assign(body,{pins:ids,expected_pins:savedPins.ids});
  const controls=[...form.querySelectorAll('input,select,textarea,button')],disabled=controls.map(c=>c.disabled);
  controls.forEach(c=>c.disabled=true);
  try{
   let data=body;
   if(image){data=new FormData();data.append('profile',JSON.stringify(body));data.append('image',image);}
   const result=await api('/api/studio/artists'+(editing?'/'+encodeURIComponent(aid):''),editing?'PUT':'POST',data);
   if(editing)updateArtistCredits({artistId:aid,assignedId:aid,name:body.name});
   savedId=result.id;modal.close();
   if(onSaved)await onSaved(result.id,body.name,result.profile);
   else if(!embedded)await refreshMyPageProfile();
   toast(result.existing?'이미 등록된 아티스트를 선택했습니다.':editing?'아티스트 프로필을 저장했습니다.':'아티스트를 등록했습니다.');
  }finally{controls.forEach((c,i)=>c.disabled=disabled[i]);}
 });
 modal.showModal();
}
document.addEventListener('change',e=>{
 if(!e.target.matches('[data-directory-sort]'))return;
 const q=new URLSearchParams(location.hash.split('?')[1]||'');q.delete('view');q.set('sort',e.target.value);q.set('offset','0');location.hash='artists?'+q;
});
function updateArtistCredits({artistId,tracks,assignedId,name,producer}){
 const ids=new Set(tracks||[]);
 for(const t of new Set([...trackMap.values(),...library.likes,current])){
  if(!t||t.kind==='dubbing'||!(artistId&&t.artist_id===artistId||ids.has(t.id)||ids.has(t.original_id)))continue;
  t.artist_id=assignedId||null;
  if(t.kind==='cover'){t.original_artist=name||t.original_producer||producer;continue;}
  t.has_ai_artist=assignedId?1:0;t.artist=name||t.producer||producer;
  if(t===current){renderPlayerActions(t);window.dispatchEvent(new Event('aifect-artwork-change'));}
 }
 saveQueue();
}
function artistEditorClosed(id=''){
 window.dispatchEvent(new CustomEvent('aifect:artist-editor-closed',{detail:{artist_id:id,saved:!!id}}));
}
function artistEditIntent(base,param){
 const [route,raw]=location.hash.split('?'),q=new URLSearchParams(raw||''),intent=q.get('edit');
 if(!intent)return;
 const root=document.querySelector('[data-fanpage]'),owned=document.querySelector('.artist-directory[data-can-manage="true"]');
 const fan=base==='artist'&&root?.querySelector('[data-directory-edit]'),add=base==='profile-artists'&&owned&&intent==='new';
 if(!add&&!(fan&&['profile','background'].includes(intent)))return;
 q.delete('edit');history.replaceState(history.state,'',route+(q.size?'?'+q:''));
 if(intent==='background'){const b=root.querySelector('[data-fan-banner]');b.dataset.embedded='true';b.click();return;}
 openArtistEditor(add?null:param,add?owned:fan,{embedded:true}).catch(error=>toast(error.message));
}
async function deleteDirectoryArtist(a){
 dialog(`<h2>아티스트를 삭제하시겠습니까?</h2><form class="upload-form" id="directory-delete-confirm"><p>등록된 음원은 삭제되지 않으며 제작자 명의로 전환됩니다. 아티스트 팬페이지와 팔로워 연결은 사라집니다.</p><p><strong>${esc(a.name)}</strong> · 연결된 음원 ${number(a.track_count)}곡<br>변경될 제작자 명의 ${esc(a.producer_name)}</p><div class="inline-actions"><button type="button" class="small-button" data-delete-cancel>취소</button><button type="submit" class="small-button danger">삭제하기</button></div><p class="form-error" role="alert"></p></form>`);
 const form=$('#directory-delete-confirm');
 form.querySelector('[data-delete-cancel]').onclick=()=>$('#dialog').close();
 form.onsubmit=busyForm(form,async()=>{
  await api('/api/studio/artists/'+encodeURIComponent(a.id),'DELETE',{confirmation:a.id,name:a.name,expected_revision:a.revision,expected_track_count:a.track_count});
  updateArtistCredits({artistId:a.id,producer:a.producer_name});$('#dialog').close();await refreshMyPageProfile();toast('아티스트를 삭제했습니다.');
 });
}
document.addEventListener('click',async e=>{
 const button=e.target.closest('[data-directory-edit],[data-directory-delete],[data-mp-artist-add],[data-track-artist-add]');if(!button||button.disabled)return;e.preventDefault();button.disabled=true;
 try{
  if(button.hasAttribute('data-directory-delete')){
   const {profile}=await api('/api/studio/artists/'+encodeURIComponent(button.dataset.directoryDelete),'GET',undefined,{fresh:true});
   await deleteDirectoryArtist(profile);
  }else{
   const upload=button.closest('#upload-form'),select=button.closest('#track-edit-form')?.elements.artist_id;
   await openArtistEditor(button.dataset.directoryEdit||null,button,{onSaved:upload?async(id,name,profile)=>{
    upload._saveUploadArtist(profile||(await api('/api/studio/artists/'+encodeURIComponent(id),'GET',undefined,{fresh:true})).profile);
   }:select?(id,name)=>{
    let option=[...select.options].find(o=>o.value===id);
    if(!option){option=new Option(name,id);select.add(option);}else option.textContent=name;
    select.value=id;select.dispatchEvent(new Event('change',{bubbles:true}));
   }:null});
  }
 }catch(err){toast(err.message);}finally{button.disabled=false;}

});
