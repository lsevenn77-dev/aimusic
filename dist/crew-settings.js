const crewSettingsActions = [
 {key:'info', label:'크루 정보 수정', icon:'edit'},
 {key:'photo', label:'크루 대표 이미지 변경', icon:'image'},
 {key:'members', label:'멤버 관리', icon:'users'},
 {key:'applications', label:'가입 신청 관리', icon:'users'},
 {key:'audit', label:'멤버 운영 기록', icon:'clock'},
 {key:'leadership', label:'크루장 위임', icon:'star'}
];

function crewActionsFor(role) {
 if (!canManageCrew({role})) return [];
 return crewSettingsActions.filter(({key}) => {
  if (key==='leadership') return role==='owner';
  if (key==='members') return role==='owner'||role==='deputy';
  return true;
 });
}

function crewSettingsMenuHTML({crew,membership}) {
 const actions=crewActionsFor(membership?.role);
 const management=crewSettingsActions.map(a=>{
  const allowed=actions.includes(a);
  const access=allowed?`data-action="${a.key}"`:me?'aria-disabled="true"':'data-crew-login';
  const hint=!me?'로그인 필요':a.key==='leadership'?'크루장 전용':a.key==='members'?'크루장·부크루장 전용':'운영진 전용';
  return `<button type="button" role="menuitem" tabindex="-1" ${access}>${icon(a.icon,18)}${a.label}${allowed?'':'<small>'+hint+'</small>'}</button>`;
 }).join('');
 if(actions.length)return management;
 const id=encodeURIComponent(crew.id);
 const links=[
  ['#crew/'+id+'?tab=about','info','크루 정보 보기'],
  ['#crew/'+id+'?tab=members','users','멤버 목록']
 ];
 if(membership)links.push(['#dm/crew/'+id,'message','크루 채팅']);
 return management+links.map(([href,glyph,label])=>`<a role="menuitem" tabindex="-1" href="${href}">${icon(glyph,18)}${label}</a>`).join('');
}

function bindCrewSettingsMenu(trigger,detail) {
 const anchor=trigger.parentElement, menu=anchor.querySelector('[role=menu]');
 const cid=trigger.dataset.editCrew,path='/api/crews/'+encodeURIComponent(cid);
 let request=null;
 function close(restore=false) {
  request?.abort();
  request=null;
  menu.hidden=true;
  trigger.setAttribute('aria-expanded','false');
  if(restore) trigger.focus({preventScroll:true});
 }
 async function open(last=false) {
  if(!menu.hidden) {close(true);return;}
  menu.innerHTML=crewSettingsMenuHTML(detail);
  menu.hidden=false;
  trigger.setAttribute('aria-expanded','true');
  (last?menu.lastElementChild:menu.firstElementChild).focus({preventScroll:true});
  if(!me)return;
  const account=me?.id, controller=new AbortController();
  request=controller;
  try {
   const current=await api(path,'GET',undefined,{fresh:true,signal:controller.signal});
   if(controller.signal.aborted||!trigger.isConnected||account!==me?.id) return;
   if(current.membership?.role!==detail.membership?.role){
    const index=[...menu.children].indexOf(document.activeElement);
    menu.innerHTML=crewSettingsMenuHTML(current);
    if(index>=0)(menu.children[index]||menu.firstElementChild).focus({preventScroll:true});
   }
   detail=current;
  } catch(e) {
   if(!controller.signal.aborted&&trigger.isConnected) toast(e.message);
  } finally {
   if(request===controller)request=null;
  }
 }
 trigger.onclick=()=>open();
 anchor.onkeydown=e=>{
  const options=[...menu.children], index=options.indexOf(document.activeElement);
  if(e.key==='Escape'&&(request||!menu.hidden)) {e.preventDefault();close(true);return;}
  if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key)) return;
  e.preventDefault();
  if(menu.hidden){if(!request) void open(e.key==='ArrowUp'||e.key==='End');return;}
  const next=e.key==='Home'?0:e.key==='End'?options.length-1:(index+(e.key==='ArrowDown'?1:-1)+options.length)%options.length;
  options[next].focus();
 };
 menu.onclick=e=>{
  const item=e.target.closest('[role=menuitem]');
  if(!item||item.getAttribute('aria-disabled')==='true') return;
  close(true);
  if(item.hasAttribute('data-crew-login'))return askLogin();
  if(item.dataset.action)void openCrewMemberAction(trigger,cid,item.dataset.action);
 };
 const dismiss=e=>{if(!anchor.contains(e.target)&&(!menu.hidden||request))close();};
 document.addEventListener('pointerdown',dismiss,true);
 document.addEventListener('focusin',dismiss);
 registerRouteCleanup(()=>{
  close();
  document.removeEventListener('pointerdown',dismiss,true);
  document.removeEventListener('focusin',dismiss);
 });
}

function canManageCrewMember(role,targetRole){
 return targetRole!=='owner'&&(role==='owner'||role==='deputy'&&targetRole!=='deputy');
}

async function openCrewMemberAction(trigger,cid,key,targetId){
 if(trigger.disabled)return;
 const path='/api/crews/'+encodeURIComponent(cid),route=location.hash,account=me?.id;
 trigger.disabled=true;
 try{
  const detail=await api(path,'GET',undefined,{fresh:true});
  if(!trigger.isConnected||route!==location.hash||account!==me?.id)return;
  const action=crewActionsFor(detail.membership?.role).find(action=>action.key===key);
  if(!action)return toast('크루 운영 권한을 확인해 주세요.');
  if(targetId&&!detail.members.some(person=>person.id===targetId&&canManageCrewMember(detail.membership.role,person.role))){
   return toast('관리할 수 있는 크루 멤버를 확인해 주세요.');
  }
  openCrewDialog(trigger,path,detail,action,targetId);
 }catch(e){if(trigger.isConnected)toast(e.message);}
 finally{trigger.disabled=false;}
}

function openCrewDialog(trigger,path,detail,action,targetId) {
 const modal=document.createElement('dialog'),route=location.hash;
 modal.className='crew-action-dialog compact-popup';
 modal.setAttribute('role','dialog');
 modal.setAttribute('aria-modal','true');
 modal.setAttribute('aria-labelledby','crew-action-title');
 modal.innerHTML=`<header><h2 id="crew-action-title">${action.label}</h2><button type="button" class="dialog-close" aria-label="닫기" autofocus>×</button></header>
 <div class="crew-action-tools"></div><div class="crew-action-body"></div><p class="form-error" role="alert"></p><footer></footer>`;
 const body=modal.querySelector('.crew-action-body'),tools=modal.querySelector('.crew-action-tools');
 const footer=modal.querySelector('footer'),error=modal.querySelector('[role=alert]');
 const controller=new AbortController();
 const ui={modal,body,tools,footer,error,path,signal:controller.signal,refresh:false,dirty:()=>false};
 let busy=false;
 function dismiss() {
  if(!busy&&(!ui.dirty()||confirm('저장하지 않은 변경사항을 버리고 닫을까요?'))) modal.close();
 }
 ui.run=async fn=>{
  if(busy||!modal.open) return;
  busy=true;
  modal.setAttribute('aria-busy','true');
  const focus=document.activeElement;
  for(const part of [body,tools,footer]) part.inert=true;
  error.textContent='';
  try {await fn();}
  catch(e){if(e.status===403)ui.refresh=true;if(modal.open)error.textContent=e.message;}
  finally{
   busy=false;
   modal.removeAttribute('aria-busy');
   for(const part of [body,tools,footer])part.inert=false;
   if(modal.open&&modal.contains(focus))focus.focus({preventScroll:true});
  }
 };
 modal.querySelector('.dialog-close').onclick=dismiss;
 modal.oncancel=e=>{e.preventDefault();dismiss();};
 modal.onclick=e=>{
  if(e.target.closest('[data-cancel]')){dismiss();return;}
  if(e.target!==modal)return;
  const r=modal.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dismiss();
 };
 modal.addEventListener('close',async()=>{
  controller.abort();
  modal.remove();
  if(location.hash!==route||!trigger.isConnected) return;
  if(ui.refresh){clearCrewNavigation();await render();}
  if(location.hash===route)(trigger.isConnected?trigger:document.querySelector('[data-edit-crew]')||document.querySelector('#main')).focus({preventScroll:true});
 },{once:true});
 document.body.append(modal);
 modal.showModal();
 if(action.key==='info'||action.key==='photo') bindCrewInfo(ui,detail,action.key==='photo');
 if(['members','applications','audit'].includes(action.key)) bindCrewActivity(ui,action.key,detail,targetId);
 if(action.key==='leadership') bindCrewTransfer(ui,detail);
}

function crewInfoValues(form) {
 const values={};
 for(const key of ['name','description','interests','recruiting','join_policy','minimum_level','notice']){
  const field=form.elements[key];
  if(field.disabled||field.readOnly) continue;
  values[key]=field.type==='checkbox'?field.checked:field.type==='number'?field.valueAsNumber:field.value;
 }
 if(form.elements.primary_activity)Object.assign(values,crewTagFormValues(form));
 return values;
}
function changedCrewFields(before,after) {
 return Object.fromEntries(Object.entries(after).filter(([key,value])=>Array.isArray(value)?JSON.stringify(before[key])!==JSON.stringify(value):before[key]!==value));
}

function bindCrewInfo(ui,detail,photoOnly=false) {
 const {body,footer,modal,error}=ui, owner=detail.membership.role==='owner';
 body.innerHTML=photoOnly?'<form>'+crewImageEditorHTML(detail.crew)+'</form>':crewEditor(detail.crew,owner);
 const form=body.querySelector('form');
 form.id='crew-settings-form';
 if(!photoOnly){
  bindCrewTagEditor(form);
  bindCrewDescription(form);
  if(!owner){
   form.elements.name.readOnly=true;
   for(const key of ['join_policy','minimum_level']) form.elements[key].disabled=true;
   form.querySelector('#crew-name-help').textContent='크루 이름은 크루장만 변경할 수 있습니다.';
  }
  form.elements.minimum_level.required=true;
 }
 const saved=photoOnly?{}:crewInfoValues(form);
 let version=detail.crew.version,infoSaved=false;
 const changes=()=>photoOnly?{}:changedCrewFields(saved,crewInfoValues(form));
 footer.innerHTML='<button type="button" class="small-button" data-cancel>취소</button><button type="submit" form="crew-settings-form" class="primary-button">저장</button>';
 const photo=bindCrewPhoto(form,{save:footer.querySelector('[type=submit]'),error,signal:ui.signal,onStored:()=>{ui.refresh=true;}});
 ui.dirty=()=>photo.dirty||Object.keys(changes()).length>0;
 form.addEventListener('invalid',e=>{error.textContent=e.target.validationMessage;},true);
 form.onsubmit=e=>{
  e.preventDefault();
  void ui.run(async()=>{
   photo.check();
   const patch=changes();
   if(patch.name!==undefined&&!confirm('크루 이름을 변경하면 30일(720시간) 동안 다시 변경할 수 없습니다. 변경할까요?'))return;
   if(Object.keys(patch).length){
    const updated=await api(ui.path,'PATCH',{...patch,version});
    version=updated.crew.version;
    Object.assign(saved,patch);
    infoSaved=ui.refresh=true;
   }
   let uploaded;
   try{uploaded=await photo.persist(ui.path);}
   catch(e){e.message=(infoSaved?'크루 정보는 저장되었습니다. ':'')+e.message;throw e;}
   if(uploaded)ui.refresh=true;
   if(modal.open){if(ui.refresh)toast(uploaded?'크루 대표 사진 저장을 확인했습니다.':'크루 정보를 저장했습니다.');modal.close();}
  });
 };
}

function bindCrewMemberList(ui,detail,targetId) {
 const {body,tools}=ui;
 if(!targetId)tools.insertAdjacentHTML('beforeend','<input type="search" aria-label="멤버 닉네임 검색" placeholder="닉네임 검색">');
 const search=tools.querySelector('input');
 function show(){
  const role=detail.membership?.role;
  const members=detail.members.filter(m=>m.role!=='owner'&&(!targetId||m.id===targetId));
  const term=search?.value.trim().toLocaleLowerCase()||'';
  const visible=members.filter(m=>(m.profile_name||m.name).toLocaleLowerCase().includes(term));
  body.innerHTML=visible.map(m=>{
   const name=esc(m.profile_name||m.name),value=m.role==='operator'?'manager':m.role;
   const options=Object.entries(crewRoleLabels).filter(([k])=>k!=='owner').map(([k,v])=>`<option value="${k}" ${k===value?'selected':''}>${v}</option>`).join('');
   return `<div class="crew-manage-row" data-member="${esc(m.id)}"><a${premiumNameAttribute(m.id,m.user_id)} href="#producer/${esc(m.id)}">${name}</a><div class="crew-row-actions">
    ${role==='owner'?`<select aria-label="${name} 직책">${options}</select>`:`<span>${esc(crewRoleLabels[value])}</span>`}
    ${canManageCrewMember(role,m.role)?`<button type="button" class="small-button" data-kick aria-label="${name} 강퇴">강퇴</button>`:''}</div></div>`;
  }).join('')||`<p>${members.length?AifectMessages.searchEmpty:'관리할 멤버가 없습니다.'}</p>`;
 }
 if(search)search.oninput=show;
 function update(control,kick){
  const id=control.closest('[data-member]').dataset.member,person=detail.members.find(m=>m.id===id);
  if(!person)return;
  const role=detail.membership?.role;
  if(kick?!canManageCrewMember(role,person.role):role!=='owner')return;
  if(kick&&!confirm(`${person.profile_name||person.name}님을 강퇴할까요? 이 크루에 다시 가입할 수 없게 됩니다.`))return;
  void ui.run(async()=>{
   try {
    detail=await api(ui.path+'/members/'+encodeURIComponent(id),kick?'DELETE':'PATCH',kick?undefined:{role:control.value});
    ui.refresh=true;
    if(ui.modal.open)toast(kick?'멤버를 강퇴했습니다.':'직책을 변경했습니다.');
   } finally {if(ui.modal.open)show();}
  });
 }
 body.onchange=e=>{if(e.target.matches('select'))update(e.target,false);};
 body.onclick=e=>{const b=e.target.closest('[data-kick]');if(b)update(b,true);};
 show();
}

function bindCrewActivity(ui,initialTab,detail,targetId) {
 const {body:panel,tools}=ui,memberList=initialTab==='members';
 const first=memberList?['roster','멤버 목록']:['applications','가입 신청'];
 const tabButton=([key,label])=>`<button type="button" id="crew-manage-tab-${key}" role="tab" aria-controls="crew-manage-panel" data-tab="${key}">${label}</button>`;
 tools.innerHTML='<div class="crew-activity-tabs" role="tablist" aria-label="크루 운영">'+[first,['audit','운영 기록']].map(tabButton).join('')+'</div>';
 panel.id='crew-manage-panel';panel.setAttribute('role','tabpanel');
 const body=document.createElement('div');
 panel.append(body);
 let roster,search;
 if(memberList){
  roster=document.createElement('div');
  panel.prepend(roster);
  bindCrewMemberList({...ui,body:roster},detail,targetId);
  search=tools.querySelector('input');
 }
 const tabs=[...tools.querySelectorAll('[role=tab]')];
 let current='',serial=0;
 const labels={member_joined:'크루 가입',member_left:'크루 탈퇴',application_approved:'가입 승인',application_rejected:'가입 거절',role_changed:'직책 변경',member_removed:'멤버 강퇴',leadership_transferred:'크루장 위임'};
 async function load(tab){
  const ticket=++serial;
  current=tab;
  for(const b of tabs){const active=b.dataset.tab===tab;b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;if(active)panel.setAttribute('aria-labelledby',b.id);}
  panel.scrollTop=0;
  ui.error.textContent='';
  if(memberList){
   roster.hidden=tab!=='roster';
   if(search)search.hidden=roster.hidden;
   body.hidden=tab==='roster';
   if(body.hidden)return;
  }
  body.innerHTML='<p role="status">불러오는 중…</p>';
  try{
   const d=await api(ui.path+'/'+tab+(tab==='audit'?'?members=1':''),'GET',undefined,{fresh:true,signal:ui.signal});
   if(!ui.modal.open||ticket!==serial)return;
   body.innerHTML=tab==='applications'?d.applications.map(a=>`<div class="crew-manage-row" data-applicant="${esc(a.user_id)}"><strong>${memberNickname(a)}</strong><div class="crew-row-actions"><button class="small-button" data-decision="approve">승인</button><button class="small-button" data-decision="reject">거절</button></div></div>`).join('')||'<p>대기 중인 가입 신청이 없습니다.</p>':
    d.events.map(e=>`<article class="crew-audit-event"><strong>${esc(labels[e.action])}</strong><small>${esc(new Date(e.created*1000).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}))}</small>
     <p>${esc(e.target_name||'회원')}${e.target_role?' · '+esc(crewRoleLabels[e.target_role]||'크루원'):''}</p>
     ${['member_joined','member_left'].includes(e.action)?'':'<small>처리한 운영진 '+esc(e.actor_name||'크루 운영진')+'</small>'}</article>`).join('')||'<p>아직 멤버 운영 기록이 없습니다.</p>';
  }catch(e){if(ui.modal.open&&ticket===serial){ui.error.textContent=e.message;body.innerHTML='<button class="small-button" data-retry>다시 불러오기</button>';}}
 }
 for(const b of tabs){
  b.onclick=()=>{if(current!==b.dataset.tab)void load(b.dataset.tab);};
  b.onkeydown=e=>{if(['ArrowRight','ArrowLeft','Home','End'].includes(e.key)){e.preventDefault();const next=tabs[e.key==='Home'?0:e.key==='End'?1:1-tabs.indexOf(b)];next.focus();next.click();}};
 }
 body.onclick=e=>{
  if(e.target.closest('[data-retry]')){void load(current);return;}
  const b=e.target.closest('[data-decision]');
  if(!b)return;
  const id=b.closest('[data-applicant]').dataset.applicant;
  void ui.run(async()=>{
   await api(ui.path+'/applications/'+encodeURIComponent(id),'POST',{decision:b.dataset.decision});
   ui.refresh=true;
   if(ui.modal.open){toast(b.dataset.decision==='approve'?'가입을 승인했습니다.':'가입을 거절했습니다.');await load('applications');}
  });
 };
 void load(memberList?'roster':initialTab);
}

function bindCrewTransfer(ui,detail) {
 const eligible=detail.members.filter(m=>m.role!=='owner'&&m.user_id!==me?.id);
 ui.body.innerHTML=`<label class="form-field">새 크루장<select><option value="">크루원 선택</option>${eligible.map(m=>`<option value="${esc(m.user_id)}">${esc(m.profile_name||m.name)}</option>`).join('')}</select></label><p class="field-help">${eligible.length?'위임하면 내 직책은 크루원이 됩니다. 다시 크루장이 되려면 새 크루장이 위임해야 합니다.':'위임할 수 있는 크루원이 없습니다.'}</p>`;
 ui.footer.innerHTML='<button class="small-button" data-cancel>취소</button><button class="primary-button" data-transfer disabled>위임하기</button>';
 const select=ui.body.querySelector('select'),button=ui.footer.querySelector('[data-transfer]');
 select.disabled=!eligible.length;
 select.onchange=()=>{button.disabled=!select.value;};
 ui.dirty=()=>!!select.value;
 button.onclick=()=>{
  const person=eligible.find(m=>m.user_id===select.value);
  if(!person||detail.membership.role!=='owner')return;
  if(!confirm(`${person.profile_name||person.name}님에게 크루장 권한을 위임하고 크루원으로 전환할까요?`))return;
  void ui.run(async()=>{
   await api(ui.path+'/leadership','POST',{user_id:person.user_id});
   ui.refresh=true;
   if(ui.modal.open){toast('크루장 권한을 위임했습니다.');ui.modal.close();}
  });
 };
}
