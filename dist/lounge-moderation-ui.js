(() => {
 const {loungeActions:labels,loungeReasons:reasons,loungeScopes:scopes,loungeSanctionHref}=AifectLoungeCore;
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const time=at=>new Date(at*1000).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',dateStyle:'medium',timeStyle:'short'});
 const duration=ends=>ends===0?'무기한':ends?time(ends):'해당 없음';
 const states={public:'공개',hidden:'비공개',deleted:'삭제'};
 const reviews={none:'미검토',needed:'검토 필요',reviewed:'검토 완료'};
 const control=['notice','unnotice','pin','unpin','flag','review','dismiss','memo'];
 const option=(value,label)=>'<option value="'+esc(value)+'">'+esc(label)+'</option>';
 const options=items=>Object.entries(items).map(([value,label])=>option(value,label)).join('');
 const button=(label,key,primary=false)=>'<button type="button" class="'+(primary?'primary-button':'small-button')+'" data-'+key+'>'+label+'</button>';
 const removable=(item)=>item.user_id&&!item.withdrawn&&item.user_id!=='admin-console';
 function actions(item,extended=false){
  const post=item.kind==='lounge_post',state=item.own_state||item.state||'public';
  const available=[];
  if(state!=='deleted'){
   if(post&&item.category!=='notice')available.push('notice');
   if(post&&item.category==='notice'){
    available.push(item.pinned?'unpin':'pin');
    if(item.notice_from)available.push('unnotice');
   }
   if(post)available.push('advise');
   available.push('warn',state==='hidden'?'restore':'hide','delete');
  }else if(item.admin_deleted)available.push('restore');
  if(extended){
   if(state!=='deleted'&&removable(item))available.push('restrict');
   if(item.review_state!=='needed')available.push('flag');
   if(item.review_state!=='reviewed')available.push('review');
   if(item.pending_reports>0)available.push('dismiss');
   available.push('memo');
  }
  return available;
 }
 function restrictionInfo(r){
  return '<div class="lounge-restriction" role="status"><strong>'+esc(scopes[r.scope])+'</strong><p>'+
   esc(reasons[r.reason])+' · 종료 '+esc(duration(r.ends_at))+'</p><a href="'+esc(loungeSanctionHref(r.id))+'">제재 안내 보기</a></div>';
 }
 function open({kind,id,version,title,action,allowRestriction,allowService,reversal,popup,request,saved}){
  const staff=control.includes(action),withRestriction=action==='restrict'||allowRestriction&&['warn','advise','hide','delete'].includes(action);
  const reasonOptions=Object.entries(reasons).filter(([key])=>key!=='correction'||['restore','release','cancel'].includes(action));
  const reasonLabel=action==='cancel'?'취소 사유':'제재 사유';
  const extras=kind==='member'?[]:[...(['advise','hide','delete'].includes(action)?['warn']:[]),
   ...(kind==='lounge_post'&&['warn','hide'].includes(action)?['advise']:[])];
  const heading=(action==='hide'||action==='delete'||action==='restore'?(kind==='lounge_comment'?'댓글 ':'게시글 '):'')+labels[action];
  const modal=popup(heading,`<form class="lounge-sanction-form">
   <p class="lounge-sanction-target">${esc(title)}</p>
   <div data-prepare>
    ${staff?'':`<label class="form-field">${reasonLabel}<select name="reason" required>${option('',reasonLabel+' 선택')+options(Object.fromEntries(reasonOptions))}</select></label>
    <label class="form-field">회원에게 공개할 상세 안내<textarea name="public_note" maxlength="1200" rows="3"></textarea></label>`}
    ${extras.map(value=>`<label class="lounge-sanction-choice"><input type="checkbox" name="extra" value="${value}">${labels[value]}도 적용</label>`).join('')}
    ${withRestriction?`<label class="form-field">작성 제한<select name="scope" aria-label="작성 제한"${action==='restrict'?' required':''}>
     ${option('',action==='restrict'?'제한 범위 선택':'선택 안 함')+options(Object.fromEntries(Object.entries(scopes).filter(([scope])=>scope!=='service'||allowService)))}</select></label>
     <div data-duration hidden><label class="form-field">제재 기간<select name="duration">${options({1:'1일',3:'3일',7:'7일',30:'30일',custom:'직접 설정',forever:'무기한'})}</select></label>
     <label class="form-field" data-custom hidden>종료 일시 (한국 시간)<input type="datetime-local" name="ends"></label></div>`:''}
    ${reversal?'<p>'+esc(action==='release'?scopes[reversal.scope]+' · 종료 '+duration(reversal.ends_at):
     time(reversal.created)+' · '+reversal.actions.filter(a=>a==='advise'||a==='warn').map(a=>labels[a]).join(' · '))+'</p>':''}
    <label class="form-field">운영자 전용 내부 메모<textarea name="note" maxlength="1200" rows="3"${['flag','memo'].includes(action)?' required':''}></textarea></label>
    <div class="lounge-sanction-buttons">${button('취소','cancel')}<button type="submit" class="primary-button">조치 확인</button></div>
   </div>
   <div data-confirm hidden><p>다음 조치를 적용하시겠습니까?</p><dl data-confirm-summary></dl>
    <div class="lounge-sanction-buttons">${button('돌아가기','back')}<button type="submit" class="primary-button${action==='delete'||action==='warn'?' danger-button':''}">조치 적용</button></div>
   </div>
   <p class="form-error" role="alert"></p></form>`);
  const form=modal.querySelector('.lounge-sanction-form'),f=form.elements,prepare=form.querySelector('[data-prepare]'),
   confirmPanel=form.querySelector('[data-confirm]'),error=form.querySelector('[role=alert]');
  let pending,busy=false,nonce=crypto.randomUUID();
  const canClose=e=>{if(busy)e.preventDefault();};
  modal.addEventListener('cancel',canClose);
  modal.addEventListener('close',()=>modal.removeEventListener('cancel',canClose),{once:true});
  form.querySelector('[data-cancel]').onclick=()=>modal.close();
  form.querySelector('[data-back]').onclick=()=>{
   pending=null;confirmPanel.hidden=true;prepare.hidden=false;error.textContent='';
   (f.reason||f.note).focus();
  };
  function showDuration(){
   if(!withRestriction)return;
   form.querySelector('[data-duration]').hidden=!f.scope.value;
   const custom=!!f.scope.value&&f.duration.value==='custom';
   form.querySelector('[data-custom]').hidden=!custom;f.ends.required=custom;
  }
  form.oninput=()=>{nonce=crypto.randomUUID();showDuration();};
  form.onsubmit=async e=>{
   e.preventDefault();
   if(busy)return;
   error.textContent='';
   if(!pending){
    const scope=f.scope?.value||null,preset=f.duration?.value;
    const actions=[action,...new FormData(form).getAll('extra'),...(scope&&action!=='restrict'?['restrict']:[])];
    const ends_at=scope?(preset==='forever'?0:preset==='custom'?Math.floor(Date.parse(f.ends.value+':00+09:00')/1000):Math.floor(Date.now()/1000)+Number(preset)*86400):null;
    if(scope&&preset!=='forever'&&!(ends_at>Date.now()/1000)){error.textContent='미래의 종료 일시를 선택해 주세요.';return;}
    pending={request_id:nonce,version,actions,reason:f.reason?.value,public_note:f.public_note?.value,note:f.note.value,scope,ends_at,
     release_id:action==='release'?reversal?.id:undefined,cancel_id:action==='cancel'?reversal?.id:undefined,confirm:true};
    const noteText=f.public_note?.value?.trim(),reason=f.reason?.value;
    form.querySelector('[data-confirm-summary]').innerHTML=[
     ['대상',title],['조치',actions.map(key=>labels[key]).join(' · ')],...(reason?[['사유',reasons[reason]]]:[]),
     ...(scope?[['제한 범위',scopes[scope]],['종료',duration(ends_at)]]:[]),...(noteText?[['공개 안내',noteText]]:[])
    ].map(([key,value])=>'<div><dt>'+esc(key)+'</dt><dd>'+esc(value)+'</dd></div>').join('');
    confirmPanel.hidden=false;
    prepare.hidden=true;
    confirmPanel.querySelector('[type=submit]').focus();
    return;
   }
   const submit=e.submitter||confirmPanel.querySelector('[type=submit]');
   const controls=[...confirmPanel.querySelectorAll('button'),...modal.querySelectorAll('.dialog-close')];
   busy=true;for(const node of controls)node.disabled=true;
   submit.setAttribute('aria-busy','true');
   try{
    await request('/api/admin/lounge/'+kind+'/'+encodeURIComponent(id),pending);
    modal.close();
    await saved();
   }catch(e){error.textContent=e.message;}
   finally{
    busy=false;submit.removeAttribute('aria-busy');
    for(const node of controls)node.disabled=false;
   }
  };
  return modal;
 }
 window.AifectLoungeModeration={actions,open,restrictionInfo,states,reviews,time,duration,removable};
})();
