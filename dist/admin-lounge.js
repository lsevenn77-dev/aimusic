import {loungeActions,loungeBody,loungeCategories,loungeCategoryBadge,loungeLimits,loungeNoticeTones,loungeReasons,loungeScopes} from '../shared/lounge.js';
export {inquiryLabels,inquiryDisplayStates} from '../shared/support-cases.js';
export {inquiryBadge,inquiryTimeline} from '../shared/inquiry-view.js';
import {loungeReportReasons} from '../shared/support-cases.js';
import {escapeHTML as esc} from '../shared/site-info.js';

const base='/api/admin/lounge';
const auditLabels={removed:'신고 공개 제한',restored:'신고 제한 해제',dismissed:'신고 기각',reviewed:'검토 완료',actioned:'제재 연결',
 warning:'경고',advice:'수정 권고',revision:'수정 권고',request_evidence:'신고 추가 자료 요청',retention:'보존 기간 종료로 원문 파기'};
const pushLabels={pending:'발송 대기',retry:'다시 시도 예정',sent:'푸시 서비스 접수',disabled:'수신 설정 꺼짐',no_device:'수신 기기 없음',
 not_configured:'푸시 미설정',unavailable:'안내 확인 불가',exhausted:'재시도 종료',withdrawn:'회원 탈퇴'};
const kindLabel={lounge_post:'게시글',lounge_comment:'댓글',member:'회원'};
const num=value=>Number(value||0).toLocaleString('ko-KR');
const displayName=item=>item.title||(item.kind==='lounge_comment'?'댓글':'삭제된 게시글');
const formButton=(label,name)=>'<button class="small-button" type="button" '+name+'>'+label+'</button>';

export function setup({api,openMember,openReports,refreshReports,toast}){
 const moderator=window.AifectLoungeModeration,{time,duration,states,reviews}=moderator;
 const root=document.querySelector('#admin-lounge'),search=root.querySelector('[data-admin-lounge-search]');
 const list=root.querySelector('[data-lounge-admin-rows]'),detail=root.querySelector('[data-lounge-admin-detail]');
 const panel=document.querySelector('#member-lounge-detail'),stats=root.querySelector('[data-lounge-summary]');
 const prev=root.querySelector('[data-lounge-prev]'),next=root.querySelector('[data-lounge-next]');
 let offset=0,mode='posts',postFilter='',listTicket=0,detailTicket=0,memberTicket=0,summaryTicket=0;
 for(const [value,name] of Object.entries(loungeCategories))search.elements.category.add(new Option(name,value));
 const path=(kind,id)=>base+'/'+kind+'/'+encodeURIComponent(id);
 const request=(url,body)=>api(url,{method:'POST',body:JSON.stringify(body)});
 const popup=(title,body)=>{
  const dialog=document.querySelector('#admin-dialog');
  dialog.setAttribute('aria-label',title);
  dialog.querySelector('#admin-dialog-content').innerHTML='<div class="support-case"><h2>'+esc(title)+'</h2>'+body+'</div>';
  if(!dialog.open)dialog.showModal();
  return dialog;
 };
 const historyLabel=r=>r.actions?.length?r.actions.map(a=>loungeActions[a]||a).join(' · '):loungeActions[r.action]||auditLabels[r.action]||r.action;
 const memberLinks=item=>moderator.removable(item)?`<button class="link-button" type="button" data-lounge-member="${esc(item.user_id)}">${esc(item.author)}</button>
  <button class="link-button" type="button" data-lounge-member="${esc(item.user_id)}">${esc(item.public_id||item.public_number||item.user_id)}</button>`:
  esc(item.author);
 const memberBindings=container=>container.querySelectorAll('[data-lounge-member]').forEach(button=>
  button.onclick=()=>openMember(button.dataset.loungeMember));
 const auditState=value=>{
  const c=value?.content;
  return [c&&states[c.visibility],c&&loungeCategories[c.category],c?.pinned?'고정':'',
   value?.restriction&&loungeScopes[value.restriction.scope],
   value?.guidance&&(value.guidance.map(a=>loungeActions[a]).join(' · ')||'취소됨')].filter(Boolean).join(' · ')||'—';
 };
 function historyRows(items,links=true,canCancel=false){
  return items.map((r,i)=>`<article class="management-card lounge-audit-row">
   <strong>${esc(historyLabel(r))}</strong><p>${esc(time(r.created))} · 운영자 ${esc(r.actor_id)}${r.member_id?' · 회원 '+esc(r.member_id):''}</p>
   ${r.target_id?`<p>${kindLabel[r.target_kind]||''} ${esc(r.target_id)}
    ${links&&r.target_kind!=='member'?`<button type="button" class="link-button" data-history-target="${esc(r.target_id)}" data-kind="${esc(r.target_kind)}">원문 확인</button>`:''}</p>`:''}
   ${r.reason?'<p>사유 · '+esc(loungeReasons[r.reason])+'</p>':''}
   ${r.public_note?'<p class="inquiry-body">공개 안내 · '+esc(r.public_note)+'</p>':''}
   ${r.note?'<p class="inquiry-body">운영자 메모 · '+esc(r.note)+'</p>':''}
   ${r.before_state||r.after_state?'<p>처리 전 · '+esc(auditState(r.before_state))+' / 처리 후 · '+esc(auditState(r.after_state))+'</p>':''}
   ${r.scope?'<p>'+esc(loungeScopes[r.scope])+' · 종료 '+esc(duration(r.ends_at))+'</p>':''}
   ${r.releases_id?'<p>해제한 제한 · '+esc(r.releases_id)+'</p>':''}
   ${r.cancels_id?'<p>취소한 조치 · '+esc(r.cancels_id)+'</p>':''}
   ${r.guidance_cancelled?'<p>경고·수정 권고 취소됨</p>':canCancel&&r.notified&&r.actions.some(a=>a==='warn'||a==='advise')?
    formButton('경고·수정 권고 취소','data-lounge-cancel="'+i+'"'):''}
   ${r.notified?'<p>회원 알림 저장됨 · '+esc(pushLabels[r.push_result]||'발송 결과 확인 중')+'</p>':''}</article>`).join('')||'<p>등록된 처리 이력이 없습니다.</p>';
 }
 function launch({kind,id,version,title,action,data,reversal,saved}){
  moderator.open({kind,id,version,title,action,reversal,popup,request,saved,
   allowRestriction:moderator.removable(data.item||{}),allowService:data.can_restrict_service});
 }
 async function summary(){
  const ticket=++summaryTicket;
  try{
   const s=await api(base+'/summary');if(ticket!==summaryTicket)return;
   for(const [id,value] of [['lounge-review-badge',s.review],['lounge-report-badge',s.pending_reports]]){
    const badge=document.getElementById(id);
    badge.textContent=num(value);badge.hidden=!value;
    badge.title=(id==='lounge-review-badge'?'검토 필요 ':'미처리 신고 ')+num(value)+'건';
   }
   stats.innerHTML=[['전체 게시글',s.total],['오늘 신규 게시글',s.new],['검토 필요 콘텐츠',s.review],['미처리 신고',s.pending_reports],
    ['비공개 게시글',s.hidden],['삭제된 게시글',s.deleted]].map(([name,count])=>`<article class="admin-card admin-case-count"><span>${name}</span><strong>${num(count)}</strong></article>`).join('');
  }catch(error){if(ticket===summaryTicket)stats.textContent=error.message;}
 }
 function setMode(value,post=''){
  mode=value;postFilter=post;offset=0;
  for(const tab of root.querySelectorAll('[data-lounge-mode]'))tab.setAttribute('aria-pressed',String(tab.dataset.loungeMode===mode));
  for(const field of search.querySelectorAll('[data-content-filter]'))field.hidden=mode==='history';
  const context=root.querySelector('[data-lounge-post-filter]');
  context.hidden=!post;
  root.querySelector('[data-lounge-post-id]').textContent=post;
  search.elements.q.placeholder=mode==='history'?'회원 ID · 대상 번호 · 조치 ID 검색':'제목 · 내용 · 게시글 ID 검색';
 }
 async function loadList(){
  const ticket=++listTicket;
  list.textContent='목록을 불러오는 중입니다.';
  prev.disabled=next.disabled=true;
  try{
   const params=mode==='history'?new URLSearchParams({q:search.elements.q.value}):new URLSearchParams(new FormData(search));
   params.set('mode',mode);params.set('offset',offset);
   if(postFilter)params.set('post',postFilter);
   const {items,more}=await api(base+'?'+params);if(ticket!==listTicket)return;
   prev.disabled=!offset;next.disabled=!more;
   list.innerHTML=mode==='history'?historyRows(items):items.map((item,i)=>`<article class="management-card lounge-monitor-row">
    <div class="card-heading"><button type="button" class="small-button" data-lounge-row="${i}">${esc(displayName(item))}</button>
    <div class="lounge-monitor-tags"><span>${esc(states[item.state])}</span><span data-review="${esc(item.review_state)}">${esc(reviews[item.review_state])}</span></div></div>
    <p class="lounge-row-excerpt">${esc(item.excerpt||'원문이 삭제되었습니다.')}</p>
    <p>${esc(kindLabel[item.kind])} · ${loungeCategoryBadge(item.category)} · ${memberLinks(item)} · 등록 ${esc(time(item.created))}
     ${item.updated&&item.updated!==item.created?' · 수정 '+esc(time(item.updated)):''}</p>
    <small>${item.post_number?'기본 목록 번호 '+num(item.post_number)+' · ':''}게시글 ID ${esc(item.post_id)}${item.kind==='lounge_comment'?' · 댓글 '+esc(item.id):''} · 댓글 ${num(item.comments)}
     · 좋아요 ${num(item.likes)}${item.views===undefined?'':' · 조회수 '+num(item.views)} · 신고 ${num(item.reports)} · ${item.acted?'조치 기록 있음':'조치 기록 없음'}</small>
    ${item.review_reasons.length?'<p class="lounge-queue-reason">'+esc(item.review_reasons.join(' · '))+'</p>':''}
    </article>`).join('')||'<p>조건에 맞는 콘텐츠가 없습니다.</p>';
   memberBindings(list);
   list.querySelectorAll('[data-lounge-row]').forEach(button=>button.onclick=()=>{
    const item=items[Number(button.dataset.loungeRow)];void open(item.kind,item.id);
   });
   bindHistoryLinks(list);
  }catch(error){if(ticket===listTicket)list.textContent=error.message;}
 }
 function bindHistoryLinks(container){
  for(const btn of container.querySelectorAll('[data-history-target]'))btn.onclick=()=>void showContent(btn.dataset.kind,btn.dataset.historyTarget);
 }
 async function showContent(kind,id){
  if(!root.closest('[data-page]').classList.contains('hidden')){await open(kind,id);return;}
  document.querySelector('.admin-nav-item[data-view="lounge"]').click();
  await open(kind,id);
 }
 async function open(kind,id,historyOffset=0){
  const ticket=++detailTicket;
  detail.textContent='원문과 처리 이력을 불러오는 중입니다.';
  try{
   const data=await api(path(kind,id)+'?offset='+historyOffset);if(ticket!==detailTicket)return;
   const {item,post,images,track,history,permissions,reports,more}=data,comment=kind==='lounge_comment';
   const available=moderator.actions(item,true);
   const context=post?`<h4>댓글이 달린 게시글</h4><button type="button" class="link-button" data-lounge-context>${esc(post.title||'삭제된 게시글')}</button><p class="inquiry-body">${esc(post.body)}</p>`:'';
   detail.innerHTML=`<article class="management-card lounge-monitor-detail"><div class="card-heading"><h3>${esc(displayName(item))}</h3>
    <span class="lounge-status">${esc(states[item.state])} · ${esc(reviews[item.review_state])}</span></div>
    <p>${memberLinks(item)} · ${esc(item.id)} · ${esc(time(item.created))}</p>
    ${item.review_reasons.length?'<p class="lounge-queue-reason">'+esc(item.review_reasons.join(' · '))+'</p>':''}
    <p class="inquiry-body">${esc(item.body||'원문이 삭제되었습니다.')}</p>${context}
    ${images.length?`<div class="lounge-admin-images">${images.map((asset,i)=>{
     const url=path('lounge_post',item.post_id)+'/images/'+encodeURIComponent(asset);
     return '<a href="'+esc(url)+'" target="_blank" rel="noopener"><img width="88" height="88" loading="lazy" src="'+esc(url)+'" alt="첨부 이미지 '+(i+1)+'"></a>';
    }).join('')}</div>`:''}
    ${track?`<p>첨부 음악 · <a target="_blank" rel="noopener" href="/#song/${encodeURIComponent(track.id)}">${esc(track.title)} · ${esc(track.artist)}</a></p>`:
     item.track_id?'<p>현재 감상할 수 없는 첨부 음악입니다.</p>':''}
    <div class="inline-controls">
     ${comment?'':formButton('게시글·답글 보기','data-lounge-comment-list')}
     ${reports.length?formButton('신고 '+num(item.reports)+'건 보기','data-lounge-reports'):''}
     <a class="link-button" href="/#lounge/${encodeURIComponent(item.post_id)}${comment?'?comment='+encodeURIComponent(item.id):''}" target="_blank" rel="noopener">라운지에서 보기</a>
    </div>
    ${reports.length?'<p>'+reports.map(r=>esc(loungeReportReasons[r.reason]||r.reason)+' '+num(r.total)+'건').join(' · ')+'</p>':''}
    ${permissions.restrictions?.length?'<p>현재 제한 · '+permissions.restrictions.map(r=>esc(loungeScopes[r.scope])+' ('+esc(duration(r.ends_at))+')').join(' · ')+'</p>':''}
    <div class="lounge-admin-actions">${!comment&&item.notice_editable?formButton('공지 수정','data-lounge-edit-notice'):''}
    ${available.map(value=>`<button type="button" class="small-button${value==='delete'||value==='warn'?' danger-button':''}"
     data-lounge-action="${value}">${loungeActions[value]}</button>`).join('')}</div>
    <h4>처리 이력</h4><div class="management-list">${historyRows(history,false)}</div>
    <div class="inline-controls">${historyOffset?formButton('이전 이력','data-detail-prev'):''}${more?formButton('다음 이력','data-detail-next'):''}</div>
   </article>`;
   memberBindings(detail);
   detail.querySelector('[data-lounge-context]')?.addEventListener('click',()=>void open('lounge_post',post.id));
   detail.querySelector('[data-lounge-comment-list]')?.addEventListener('click',()=>{
    search.reset();setMode('comments',item.post_id);void loadList();list.scrollIntoView({block:'nearest'});
   });
   detail.querySelector('[data-lounge-reports]')?.addEventListener('click',()=>openReports(item));
   detail.querySelector('[data-lounge-edit-notice]')?.addEventListener('click',()=>noticeEditor(item));
   detail.querySelector('[data-detail-prev]')?.addEventListener('click',()=>void open(kind,id,Math.max(0,historyOffset-loungeLimits.page)));
   detail.querySelector('[data-detail-next]')?.addEventListener('click',()=>void open(kind,id,historyOffset+loungeLimits.page));
   for(const btn of detail.querySelectorAll('[data-lounge-action]'))btn.onclick=()=>launch({
    kind,id,version:item.version,title:displayName(item),data,action:btn.dataset.loungeAction,saved:async()=>{
     toast('조치를 기록했습니다.');await Promise.all([loadList(),summary(),refreshReports(),open(kind,id)]);
    }
   });
   detail.scrollIntoView({block:'nearest'});
  }catch(error){if(ticket===detailTicket)detail.textContent=error.message;}
 }
 async function memberView(id,historyOffset=0){
  const ticket=++memberTicket;
  panel.hidden=false;panel.textContent='회원 제재 이력을 불러오는 중입니다.';
  try{
   const data=await api(path('member',id)+'?offset='+historyOffset);if(ticket!==memberTicket)return;
   const {member,permissions,counts,items,more}=data;
   const restrictions=permissions.restrictions||[];
   panel.innerHTML=`<div class="card-heading"><h2>라운지 제재 이력</h2>${formButton('닫기','data-member-dismiss')}</div>
    <p><strong>${esc(member.name)}</strong> · ${esc(member.public_id||member.id)} · ${esc(member.id)}</p>
    <p>누적 경고 ${num(counts.warnings)}회 · 수정 권고 ${num(counts.advice)}건 · 게시글 비공개 ${num(counts.hidden)}건 · 게시글 삭제 ${num(counts.deleted)}건 · 댓글 조치 ${num(counts.comments)}건</p>
    <h3>현재 이용 제한</h3>
    ${restrictions.map((r,i)=>`<div class="lounge-active-restriction"><p><strong>${esc(loungeScopes[r.scope])}</strong> · 종료 ${esc(duration(r.ends_at))}
     · ${esc(loungeReasons[r.reason])}</p>${r.scope!=='service'||data.can_restrict_service?`<button class="small-button" type="button" data-lounge-release="${i}">제한 해제</button>`:''}</div>`).join('')||'<p>적용 중인 이용 제한이 없습니다.</p>'}
    ${member.inactive?'':formButton('이용 제한 적용','data-member-restrict')}
    <h3>전체 처리 이력</h3><div class="management-list">${historyRows(items,true,!member.inactive)}</div>
    <div class="inline-controls">${historyOffset?formButton('이전 이력','data-member-prev'):''}${more?formButton('다음 이력','data-member-next'):''}</div>`;
   panel.querySelector('[data-member-dismiss]').onclick=()=>{++memberTicket;panel.hidden=true;panel.replaceChildren();};
   panel.querySelector('[data-member-prev]')?.addEventListener('click',()=>void memberView(id,historyOffset-loungeLimits.page));
   panel.querySelector('[data-member-next]')?.addEventListener('click',()=>void memberView(id,historyOffset+loungeLimits.page));
   const submit=(action,reversal)=>launch({kind:'member',id,title:member.name+' · '+(member.public_id||id),action,reversal,data,saved:async()=>{
    toast('조치를 기록했습니다.');await Promise.all([summary(),memberView(id)]);
   }});
   panel.querySelector('[data-member-restrict]')?.addEventListener('click',()=>submit('restrict'));
   for(const btn of panel.querySelectorAll('[data-lounge-release]'))btn.onclick=()=>submit('release',restrictions[Number(btn.dataset.loungeRelease)]);
   for(const btn of panel.querySelectorAll('[data-lounge-cancel]'))btn.onclick=()=>submit('cancel',items[Number(btn.dataset.loungeCancel)]);
   bindHistoryLinks(panel);
   panel.scrollIntoView({block:'nearest'});
  }catch(error){if(ticket===memberTicket)panel.textContent=error.message;}
 }
 function noticeEditor(item){
  const dialog=popup(item?'라운지 공지 수정':'라운지 공지 작성',`<form class="lounge-sanction-form">
   <label class="form-field">제목<input name="title" value="${esc(item?.title||'')}" maxlength="${loungeLimits.title}" required></label>
   <label class="form-field">본문<textarea name="body" maxlength="${loungeLimits.body}" rows="6" required>${esc(item?.body||'')}</textarea></label>
   <label class="form-field">공지 서식<select data-notice-format>
    <option value="">서식 선택</option>
    <optgroup label="소제목">${Object.entries(loungeNoticeTones).map(([key,label])=>'<option value="'+key+'">'+label+'</option>').join('')}</optgroup>
    <optgroup label="말머리">${Object.entries(loungeCategories).filter(([key])=>key!=='notice').map(([key,label])=>'<option value="category:'+key+'">'+label+'</option>').join('')}</optgroup>
    <option value="rule">구분선</option>
   </select></label>
   <details><summary>본문 미리보기</summary><div class="lounge-body" data-notice-preview></div></details>
   ${item?'':'<label><input name="pinned" type="checkbox"> 목록 상단 고정</label>'}
   <div class="lounge-sanction-buttons"><button type="submit" class="primary-button">${item?'저장':'공지 등록'}</button></div><p role="alert"></p></form>`);
  const form=dialog.querySelector('form'),button=form.querySelector('button[type=submit]'),body=form.elements.body;
  const format=form.querySelector('[data-notice-format]'),preview=form.querySelector('[data-notice-preview]');
  const updatePreview=()=>{preview.innerHTML=loungeBody(body.value,{notice:true});};
  preview.parentElement.ontoggle=()=>{if(preview.parentElement.open)updatePreview();};
  let nonce=crypto.randomUUID();
  form.oninput=()=>{nonce=crypto.randomUUID();if(preview.parentElement.open)updatePreview();};
  format.onchange=()=>{
   const style=format.value;
   if(!style)return;
   format.selectedIndex=0;
   const {selectionStart,selectionEnd:end,value}=body,category=style.startsWith('category:');
   const start=style==='rule'?end:selectionStart;
   const selected=value.slice(start,end).trim().replace(/\s+/g,' ');
   const placeholder=category?'설명':'소제목';
   const prefix=category?'- [말머리:'+style.slice(9)+'] — ':style==='rule'?'---':'## ['+style+'] ';
   const before=start&&value[start-1]!=='\n'?'\n':'',after=value[end]!=='\n'?'\n':'';
   const text=before+prefix+(style==='rule'?'':selected||placeholder)+after;
   if(value.length-end+start+text.length>body.maxLength){
    form.querySelector('[role=alert]').textContent='본문 글자 수를 확인해 주세요.';return;
   }
   body.setRangeText(text,start,end,'end');
   body.focus();
   if(style!=='rule'&&!selected){
    const from=start+before.length+prefix.length;
    body.setSelectionRange(from,from+placeholder.length);
   }
   form.oninput();
  };
  form.onsubmit=async e=>{
   e.preventDefault();if(button.disabled)return;
   button.disabled=true;
   try{
    const values=new FormData(form);
    const fields={request_id:nonce,title:values.get('title'),body:values.get('body')};
    if(item){
     await request(path('lounge_post',item.id),{...fields,action:'edit',version:item.version});
     dialog.close();await Promise.all([loadList(),open('lounge_post',item.id)]);
    }else{
     await request(base,{...fields,pinned:values.has('pinned')});
     dialog.close();search.reset();setMode('posts');await Promise.all([loadList(),summary()]);
    }
   }catch(e){form.querySelector('[role=alert]').textContent=e.message;}finally{button.disabled=false;}
  };
 }
 root.querySelector('[data-lounge-notice]').onclick=()=>noticeEditor();
 for(const btn of root.querySelectorAll('[data-lounge-mode]'))btn.onclick=()=>{
  ++detailTicket;detail.replaceChildren();setMode(btn.dataset.loungeMode);void loadList();
 };
 root.querySelector('[data-lounge-post-clear]').onclick=()=>{setMode(mode);void loadList();};
 search.onsubmit=e=>{e.preventDefault();offset=0;++detailTicket;detail.replaceChildren();void loadList();};
 prev.onclick=()=>{offset=Math.max(0,offset-loungeLimits.page);void loadList();};
 next.onclick=()=>{offset+=loungeLimits.page;void loadList();};
 document.addEventListener('aifect-admin-locked',()=>{
  ++listTicket;++detailTicket;++memberTicket;++summaryTicket;panel.hidden=true;
  setMode('posts');for(const container of [detail,list,stats,panel])container.replaceChildren();
 });
 return {load:()=>Promise.all([loadList(),summary()]),summary,open,member:memberView};
}
