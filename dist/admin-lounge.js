import {loungeCategories,loungeCategoryBadge,loungeLimits} from '../shared/lounge.js';
export {inquiryLabels,inquiryDisplayStates} from '../shared/support-cases.js';
import {escapeHTML as esc} from '../shared/site-info.js';

export function setup({api,openMember,refreshReports}){
 const root=document.querySelector('#admin-lounge'),find=s=>root.querySelector(s);
 const search=find('[data-admin-lounge-search]'),list=find('[data-lounge-admin-rows]'),detail=find('[data-lounge-admin-detail]');
 const prev=find('[data-lounge-prev]'),next=find('[data-lounge-next]'),base='/api/admin/lounge';
 const stamp=at=>new Date(at*1000).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
 const label={hide:'공개 제한',restore:'공개 복구',pin:'공지 고정',unpin:'고정 해제',notice:'공지 등록',edit:'공지 수정',removed:'신고에 의한 제한',restored:'신고 제한 해제',dismissed:'신고 기각'};
 let offset=0,listTicket=0,detailTicket=0;
 let items=[],mode='posts';
 for(const [value,name] of Object.entries(loungeCategories))search.elements.category.add(new Option(name,value));
 async function load(){
  const serial=++listTicket;
  list.textContent='게시글을 불러오는 중입니다.';
  try{
   const q=new URLSearchParams(new FormData(search));q.set('offset',offset);
   const data=await api(base+'?'+q);if(serial!==listTicket)return;
   items=data.items;mode=q.get('mode');prev.disabled=!offset;next.disabled=!data.more;
   list.innerHTML=items.map((item,i)=>`<article class="management-card"><button type="button" class="small-button" data-lounge-row="${i}">${esc(item.title)}</button>
    <p>${loungeCategoryBadge(item.category)} · ${esc(item.author)} · ${esc(stamp(item.created))} · 신고 ${item.reports}건${mode==='posts'?` · 조회수 ${item.views.toLocaleString('ko-KR')}`:''}</p>
    <small>${item.deleted?'삭제':item.hidden||item.reported_hidden?'공개 제한':'공개'}${item.pinned?' · 고정 공지':''}</small></article>`).join('')||'<p>조건에 맞는 콘텐츠가 없습니다.</p>';
   return items;
  }catch(error){if(serial===listTicket)list.textContent=error.message;}
 }
 function handle(form,work){
  let nonce=crypto.randomUUID();
  form.oninput=()=>{nonce=crypto.randomUUID();};
  form.onsubmit=async e=>{
   e.preventDefault();
   const button=e.submitter||form.querySelector('button[type=submit]'),error=form.querySelector('[role=alert]');
   if(button.disabled)return;
   button.disabled=true;error.textContent='';
   try{await work(new FormData(form),nonce);}
   catch(e){error.textContent=e.message;}finally{button.disabled=false;}
  };
 }
 async function open(item,mode){
  const ticket=++detailTicket,kind=mode==='comments'?'lounge_comment':'lounge_post';
  const path=base+'/'+kind+'/'+encodeURIComponent(item.id);
  detail.textContent='처리 이력을 불러오는 중입니다.';
  try{
   const {history}=await api(path);if(ticket!==detailTicket)return;
   const hide=item.hidden||item.reported_hidden,visibility=hide?'restore':'hide',pin=item.pinned?'unpin':'pin';
   const notice=kind==='lounge_post'&&item.category==='notice';
   detail.innerHTML=`<article class="management-card"><h3>${esc(item.title)}</h3><p>${esc(item.author)} · ${esc(item.public_id||item.user_id)}
    ${item.withdrawn||item.user_id==='admin-console'?'':'<button type="button" class="link-button" data-open-lounge-member>회원 관리</button>'}</p>
    <p class="inquiry-body">${esc(item.body||'삭제된 콘텐츠')}</p>
    ${item.deleted?'':`${notice?'<button type="button" class="small-button" data-lounge-edit>공지 수정</button>':''}
     <form><label>처리 방식<select name="action"><option value="${visibility}">${label[visibility]}</option>
      ${notice?'<option value="'+pin+'">'+label[pin]+'</option>':''}</select></label>
      <label>운영자 처리 메모<textarea name="note" required maxlength="1200"></textarea></label>
      <button type="submit" class="small-button">적용</button><p role="alert"></p></form>`}
    <h4>처리 이력</h4>${history.map(h=>`<p>${esc(stamp(h.created))} · ${esc(h.actor_id)} · ${esc(label[h.action]||h.action)} · ${esc(h.note)}</p>`).join('')||'<p>처리 이력이 없습니다.</p>'}</article>`;
   detail.querySelector('[data-open-lounge-member]')?.addEventListener('click',()=>openMember(item.user_id));
   detail.querySelector('[data-lounge-edit]')?.addEventListener('click',()=>noticeEditor(item,mode));
   const form=detail.querySelector('form');
   if(form)handle(form,async (values,request_id)=>{
    const action=values.get('action');
    if(action==='hide'&&!confirm('이 콘텐츠의 공개를 제한하시겠습니까?'))return;
    await api(path,{method:'POST',body:JSON.stringify({request_id,version:item.version,action,note:values.get('note')})});
    await Promise.all([load(),refreshReports()]);
    const changed=items.find(row=>row.id===item.id);
    if(changed)await open(changed,mode);else detail.replaceChildren();
   });
  }catch(error){if(ticket===detailTicket)detail.textContent=error.message;}
 }
 function noticeEditor(item,mode){
  const ticket=++detailTicket;
  detail.innerHTML=`<h3>라운지 ${loungeCategoryBadge('notice')} ${item?'수정':'작성'}</h3><form>
   <label>제목<input name="title" value="${esc(item?.title||'')}" maxlength="${loungeLimits.title}" required></label>
   <label>본문<textarea name="body" maxlength="${loungeLimits.body}" rows="6" required>${esc(item?.body||'')}</textarea></label>
   ${item?'':'<label><input name="pinned" type="checkbox">목록 상단 고정</label>'}
   <div class="inline-controls"><button type="submit" class="primary-button">${item?'저장':'공지 등록'}</button><button type="button" class="small-button" data-lounge-cancel>취소</button></div><p role="alert"></p></form>`;
  const form=detail.querySelector('form');
  form.elements.title.focus();
  detail.querySelector('[data-lounge-cancel]').onclick=()=>item?open(item,mode):detail.replaceChildren();
  handle(form,async (values,request_id)=>{
   const path=item?base+'/lounge_post/'+encodeURIComponent(item.id):base;
   const fields=item?{action:'edit',version:item.version}:{pinned:values.has('pinned')};
   await api(path,{method:'POST',body:JSON.stringify({request_id,title:values.get('title'),body:values.get('body'),...fields})});
   if(ticket!==detailTicket)return;
   if(!item){detail.replaceChildren();search.reset();offset=0;await load();return;}
   const refreshed=await load();
   if(ticket!==detailTicket)return;
   const changed=refreshed?.find(row=>row.id===item.id);
   if(changed)await open(changed,mode);
   else detail.innerHTML='<p role="status">공지를 수정했습니다.</p>';
  });
 }
 find('[data-lounge-notice]').onclick=()=>noticeEditor();
 search.onsubmit=e=>{e.preventDefault();offset=0;++detailTicket;detail.replaceChildren();void load();};
 prev.onclick=()=>{offset=Math.max(0,offset-loungeLimits.page);void load();};
 next.onclick=()=>{offset+=loungeLimits.page;void load();};
 list.onclick=e=>{const button=e.target.closest('[data-lounge-row]');if(button)void open(items[Number(button.dataset.loungeRow)],mode);};
 document.addEventListener('aifect-admin-locked',()=>{++listTicket;++detailTicket;offset=0;items=[];detail.replaceChildren();list.replaceChildren();});
 return load;
}
