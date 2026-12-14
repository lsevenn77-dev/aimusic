import {targetTypes,reportReasons,reasonsForKind,loungeReportReasons,moderationOptions,musicKinds} from '../shared/support-cases.js';
import {escapeHTML as esc} from '../shared/site-info.js';

export function setup({api,refreshCounts,openInquiry,openMember,openLounge}){
 const root=document.querySelector('#report-groups'),detail=document.querySelector('#report-group-detail'),filters=document.querySelector('#report-filters');
 const previous=document.querySelector('#report-previous'),next=document.querySelector('#report-next');
 const states={pending:'미처리',appealed:'이의제기',upheld:'제한 유지',reviewed:'검토 완료',actioned:'제재 연결',...moderationOptions};
 const time=value=>value?new Date(value*1000).toLocaleString('ko-KR'):'—';
 const options=items=>Object.entries(items).map(([k,v])=>'<option value="'+esc(k)+'">'+esc(v)+'</option>').join('');
 for(const [name,choices] of Object.entries({kind:targetTypes,reason:{...loungeReportReasons,...reportReasons},status:states}))filters.elements[name].insertAdjacentHTML('beforeend',options(choices));
 let offset=0,sequence=0,opened=0;
 document.addEventListener('aifect-admin-locked',()=>{
  ++sequence;++opened;offset=0;root.replaceChildren();detail.replaceChildren();
 });
 const endpoint='/api/admin/support/reports';
 setupVideoModeration(api);
 async function load(){
  const ticket=++sequence;
  try{
   const q=new URLSearchParams(new FormData(filters));q.set('offset',offset);
   const page=await api(endpoint+'?'+q);if(ticket!==sequence)return;
   root.innerHTML=page.items.map((r,i)=>`<article class="management-card"><button type="button" class="small-button" data-report-index="${i}">${esc(r.title)} · ${esc(targetTypes[r.target_kind]||r.target_kind)}</button>
    <p>미처리 ${r.pending}건 · 미처리 회원 ${r.pending_reporters}명 · 누적 ${r.total}건 · 전체 회원 ${r.reporters}명 · 처리 완료 ${r.completed}건</p>
    <p>${r.reasons.map(x=>esc(reasonsForKind(r.target_kind)[x.reason]||x.reason)+' '+x.pending+'/'+x.total+'건').join(' · ')}</p>
    <small>${r.priority?'우선 검토 · ':''}${r.appeals?'이의제기 · ':''}${r.pending?'검토 대기':'처리 완료'} · 최근 ${esc(time(r.latest))}</small></article>`).join('')||'<p>조건에 맞는 신고가 없습니다.</p>';
   root.onclick=e=>{const b=e.target.closest('[data-report-index]');if(b)open(page.items[Number(b.dataset.reportIndex)]);};
   previous.disabled=!offset;next.disabled=!page.more;
  }catch(error){if(ticket===sequence)root.textContent=error.message;}
 }
 function destination(kind,id,record){
  const k=encodeURIComponent(id),parent=record.parent||record.artist;
  if(musicKinds.includes(kind))return '/#song/'+k;
  if(kind==='video')return '/#video-dubbing/'+k;
  if(['dub_script','dub_final','dub_legacy'].includes(kind))return '/#dubbing/'+k;
  if(kind==='playlist'||kind==='artist'||kind==='crew')return '/#'+kind+'/'+k;
  if(kind==='comment'&&record.track_id)return '/#song/'+encodeURIComponent(record.track_id);
  if(kind==='comment'&&record.dubbing_id)return '/#dubbing/'+encodeURIComponent(record.dubbing_id);
  if(kind==='lounge_post')return '/lounge/'+k;
  if(kind==='lounge_comment'&&record.post_id)return '/#lounge/'+encodeURIComponent(record.post_id)+'?comment='+k;
  if(kind==='fan_post'&&record.artist)return '/#artist/'+encodeURIComponent(record.artist);
  if(kind==='crew_notice'&&parent)return '/#crew/'+encodeURIComponent(parent)+'?tab=notice';
  return null;
 }
 async function open(group,groupOffset=0){
  const ticket=++opened;
  const q=new URLSearchParams({kind:group.target_kind,target:group.target_id,offset:groupOffset});
  try{
   const data=await api(endpoint+'/group?'+q);if(ticket!==opened)return;
   const reports=data.reports;
   const snapshot=r=>{try{return JSON.parse(r.snapshot||'{}')}catch{return {}}};
   const target=destination(group.target_kind,group.target_id,snapshot(reports[0]));
   const labels=reasonsForKind(group.target_kind),lounge=group.target_kind.startsWith('lounge_');
   const tally=new Map();
   for(const r of data.tally||reports){
    if(data.tally){tally.set(r.reason,r);continue;}
    const count=tally.get(r.reason)||{pending:0,total:0};count.total++;if(r.status==='pending')count.pending++;tally.set(r.reason,count);
   }
   const rows=reports.map((r,i)=>{
    const snap=snapshot(r);const selectable=lounge?r.status==='pending':['pending','appealed','upheld','removed'].includes(r.status);
    return `<article class="management-card"><label>${selectable?'<input type="checkbox" name="selected" value="'+i+'"> ':''}${esc(labels[r.reason]||r.reason)} · ${esc(states[r.status]||r.status)}</label>
    <p>${esc(r.reporter_name||r.reporter_id)} · ${esc(time(r.created))} <button class="link-button" type="button" data-report-member="${esc(r.reporter_id)}">회원 관리</button></p><p>${esc(r.body||'상세 내용 없음')}</p>
    ${snap.title||snap.excerpt?'<p>접수 당시 · '+esc([snap.title,snap.excerpt].filter(Boolean).join(' · '))+'</p>':''}
    ${r.has_image?'<a target="_blank" rel="noopener" href="'+endpoint+'/'+encodeURIComponent(r.id)+'/image">증빙 이미지 보기</a>':''}
    ${r.legacy?.evidence_json&&r.legacy.evidence_json!=='[]'?'<p>기존 증빙 기록 · '+esc(r.legacy.evidence_json)+'</p>':''}
    ${r.evidence_inquiry?'<button type="button" class="small-button" data-evidence-thread="'+esc(r.evidence_inquiry)+'">추가 자료 문의 열기</button>':''}
    ${r.decision?'<p>처리 사유 · '+esc(r.decision)+'</p>':''}</article>`;
   }).join('');
   detail.innerHTML=`<h3>${esc(group.title)} 신고 상세</h3><p>${esc(targetTypes[group.target_kind]||group.target_kind)} · ${esc(group.target_id)} · 대상 회원 ${esc(group.owner_id||'확인 불가')} ${group.owner_id?'<button class="link-button" type="button" data-report-member="'+esc(group.owner_id)+'">작성자 회원 관리</button>':''}</p>
   <p>현재 상태 · ${esc(({public:'공개',published:'공개',hidden:'제한',removed:'제한',deleted:'삭제',unknown:'관리 화면에서 확인'})[data.current]||data.current)} ${target?'<a target="_blank" rel="noopener" href="'+esc(target)+'">대상 열기</a>':''}</p>
   ${data.original?'<h4>현재 원문</h4><p class="inquiry-body">'+esc(data.original.body||'삭제된 콘텐츠')+'</p>':''}
   <p>${[...tally].map(([r,v])=>esc(labels[r]||r)+' 미처리 '+v.pending+'건 / 누적 '+v.total+'건').join(' · ')}</p>
   ${lounge?'<button type="button" class="small-button" data-report-lounge>라운지에서 검토 · 조치</button>':''}
   <form>${rows}<label>처리 방식<select name="action">${options({...(!lounge?moderationOptions:{}),request_evidence:'신고자에게 추가 자료 요청'})}</select></label>
   <label>처리 사유 또는 추가 자료 요청 내용<textarea name="note" maxlength="1200" required></textarea></label><button class="small-button" type="submit">선택한 신고 처리</button><p role="alert"></p></form>
   ${groupOffset?'<button type="button" class="small-button" data-report-group-prev>이전 신고</button>':''}
   ${data.more?'<button type="button" class="small-button" data-report-group-next>다음 신고</button>':''}
   <h4>처리 이력</h4>${data.history.map(h=>'<p>'+esc(time(h.created))+' · '+esc(states[h.action]||({appeal:'이의제기 접수',request_evidence:'추가 자료 요청'})[h.action]||h.action)+(h.note?' · '+esc(h.note):'')+(h.moderation_id?' · '+esc(h.moderation_id):'')+'</p>').join('')||'<p>등록된 처리 이력이 없습니다.</p>'}`;
   detail.querySelector('[data-report-lounge]')?.addEventListener('click',()=>openLounge(group.target_kind,group.target_id));
   detail.querySelector('[data-report-group-prev]')?.addEventListener('click',()=>open(group,Math.max(0,groupOffset-30)));
   detail.querySelector('[data-report-group-next]')?.addEventListener('click',()=>open(group,groupOffset+30));
   detail.querySelectorAll('[data-report-member]').forEach(button=>button.onclick=()=>openMember(button.dataset.reportMember));
   detail.querySelectorAll('[data-evidence-thread]').forEach(button=>button.onclick=()=>openInquiry(button.dataset.evidenceThread));
   const form=detail.querySelector('form');if(!lounge&&!data.can_restrict){for(const key of ['removed','restored','upheld'])form.elements.action.querySelector('option[value="'+key+'"]').disabled=true;}
   let nonce=crypto.randomUUID();form.oninput=()=>{nonce=crypto.randomUUID();};
   form.onsubmit=async e=>{
    e.preventDefault();const alert=form.querySelector('[role=alert]'),btn=form.querySelector('button[type=submit]');
    const selected=[...form.querySelectorAll('[name=selected]:checked')].map(x=>reports[Number(x.value)]);
    if(!selected.length||selected.length>15||new Set(selected.map(x=>x.reason)).size!==1){alert.textContent='같은 사유의 신고를 1~15건 선택해 주세요.';return;}
    const action=form.elements.action.value;
    if(action==='request_evidence'&&(selected.length!==1||selected[0].status!=='pending')){alert.textContent='자료를 요청할 미처리 신고 한 건을 선택해 주세요.';return;}
    if(action==='removed'&&!window.confirm(group.title+'의 공개를 제한하시겠습니까?'))return;
    btn.disabled=true;
    try{
     if(action==='request_evidence'){const r=selected[0],v=await api(endpoint+'/'+encodeURIComponent(r.id)+'/request-evidence',{method:'POST',body:JSON.stringify({version:r.version,note:form.elements.note.value,request_id:nonce})});await open(group,groupOffset);await openInquiry(v.id);return;}
     await api(endpoint+'/decision',{method:'POST',body:JSON.stringify({action,confirm:action==='removed',note:form.elements.note.value,request_id:nonce,reports:selected.map(({id,version})=>({id,version}))})});await Promise.all([load(),open(group),refreshCounts()]);}
    catch(error){alert.textContent=error.message;}finally{btn.disabled=false;}
   };
   detail.scrollIntoView({block:'nearest'});
  }catch(error){if(ticket===opened)detail.textContent=error.message;}
 }
 filters.onsubmit=e=>{e.preventDefault();offset=0;++opened;detail.replaceChildren();load();};
 previous.onclick=()=>{offset=Math.max(0,offset-30);load();};next.onclick=()=>{offset+=30;load();};
 load.open=open;
 return load;
}

function setupVideoModeration(api){
 const panel=document.querySelector('#video-moderation');if(!panel)return;
 const form=panel.querySelector('form'),list=panel.querySelector('.management-list');
 const action=(id,op,label)=>`<button type="button" class="small-button" data-target="${esc(id)}" data-op="${op}">${label}</button>`;
 let revision=0;
 async function render(){
  const ticket=++revision,target=form.elements.target.value.trim()||'overview';
  if(!/^[a-z0-9-]{1,80}$/i.test(target)){list.textContent='대상 ID를 확인해 주세요.';return;}
  try{
   const {stats,posts,takes,reports,history,audio}=await api('/api/admin/video/'+target);if(ticket!==revision)return;
   const gb=(stats.reduce((n,s)=>n+Number(s.bytes||0),0)+audio.bytes)/1e9;
   const hours=stats.reduce((n,s)=>n+Number(s.ms||0),0)/3600000;
   list.innerHTML=`<h3>처리 현황</h3><p>녹음 ${audio.recordings}개 · WAV 약 ${(audio.bytes/1e6).toFixed(2)} MB · 영상과 녹음 합계 ${gb.toFixed(3)} GB</p>
    <details><summary>비용 계산</summary><label>저장 단가 (USD/GB·월) <input data-price="storage" type="number" min="0" step="any"></label>
    <label>처리 단가 (USD/시간) <input data-price="compute" type="number" min="0" step="any"></label>
    <p data-estimate>계약 단가를 입력하면 월 보관비와 누적 처리비를 각각 계산합니다.</p>
    <small>현 저장량과 완료된 작업의 처리 시간을 사용합니다. 무료량, 과거 사용량, 실패·재시도 연산, 통신·요청 요금은 제외합니다. 실제 청구액은 공급사 명세에서 확인해 주세요.</small></details>${stats.map(s=>`<p>${esc(s.state)} · ${s.jobs}건 · 시도 ${s.attempts}회 · ${((s.ms||0)/1000).toFixed(1)}초 · ${(s.bytes/1e6).toFixed(2)} MB</p>`).join('')}
    <h3>배역별 녹음</h3>${takes.map(t=>`<article class="management-card">대사 ${esc(t.line)} · 출연자 ${esc(t.owner)} · ${t.ms}ms · ${esc(t.scope)} ${action(t.id,t.blocked?'unmute':'mute',t.blocked?'녹음 복구':'녹음 제한')}</article>`).join('')||'<p>작품을 선택하면 녹음과 동의 범위가 표시됩니다.</p>'}
    <h3>소재와 작품</h3>${posts.map(p=>`<article class="management-card"><b>${esc(p.title)} · ${esc(p.kind)}</b>
    <p>등록자 ${esc(p.owner)} · 출처 ${esc(p.credit)} · 연결 작품 ${p.works}개</p><p>버전 ${esc(p.version)} · ${esc(p.visibility)}</p>
    ${action(p.id,'lookup','연결·녹음 보기')} ${action(p.family,'lookup','최초 소재')} ${action(p.id,p.blocked?'restore':'block',p.blocked?'제한 해제':p.family===p.id?'전체 버전 차단':'개별 제한')}
    ${action(p.owner,'suspend','영상 등록 제한')} ${action(p.owner,'resume','등록 제한 해제')}</article>`).join('')}
    <h3>신고 및 조치 이력</h3>${reports.map(r=>`<p>${esc(r.target_id)} · ${esc(r.reason)} · ${esc(r.status)}</p>`).join('')}
    ${history.map(h=>`<p>${new Date(h.created*1000).toLocaleString('ko-KR')} · ${esc(h.actor)} · ${esc(h.action)} · ${esc(h.target)} · ${esc(h.detail)}</p>`).join('')}`;
   list.oninput=()=>{
    const estimate=(k,n)=>{
     const field=list.querySelector('[data-price="'+k+'"]');
     return field.value!==''&&field.validity.valid?'$'+(n*field.valueAsNumber).toFixed(5):'단가 미입력';
    };
    list.querySelector('[data-estimate]').textContent='월 보관비 '+estimate('storage',gb)+' · 누적 처리비 '+estimate('compute',hours);
   };
  }catch(e){if(ticket===revision)list.textContent=e.message;}
 }
 panel.ontoggle=()=>{if(panel.open)void render();};
 form.onsubmit=e=>{e.preventDefault();void render();};
 list.onclick=async e=>{
  const b=e.target.closest('button[data-op]');if(!b)return;
  const {target,op}=b.dataset;
  if(op==='lookup'){form.elements.target.value=target;return render();}
  const reason=prompt(b.textContent+' 사유를 입력해 주세요.');if(!reason?.trim())return;
  if(!confirm(b.textContent+' 처리를 진행할까요?'))return;
  b.disabled=true;
  try{await api('/api/admin/video/'+encodeURIComponent(target),{method:'POST',body:JSON.stringify({action:op,reason})});await render();}
  catch(err){b.disabled=false;alert(err.message);}
 };
 document.addEventListener('aifect-admin-locked',()=>{revision++;form.reset();panel.open=false;list.replaceChildren();});
}
