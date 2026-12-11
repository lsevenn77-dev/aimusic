import {BUSINESS,escapeHTML as esc} from '../shared/site-info.js';
import {inquiryLabels,inquiryFormTypes,inquiryDisplayStates,noticeText,reasonsFor,reasonsForKind,targetTypes,moderationOptions} from '../shared/support-cases.js';
import {inquiryBadge,inquiryTimeline} from '../shared/inquiry-view.js';

const email='mailto:'+BUSINESS.email;
let publicMember=false,publicMemberId=null,memberLookup,lookupDone=false;
const signedIn=()=>typeof me!=='undefined'?!!me?.id:publicMember;
const session=()=>memberLookup??=fetch('/api/me',{credentials:'same-origin',cache:'no-store'}).then(r=>r.ok?r.json():{}).then(r=>{publicMemberId=r.user?.id||null;return publicMember=!!publicMemberId;}).catch(()=>false).finally(()=>{lookupDone=true;});
const opt=(data,selected)=>Object.entries(data).map(([key,label])=>`<option value="${esc(key)}" ${key===selected?'selected':''}>${esc(label)}</option>`).join('');
const evidenceInput='<label class="form-field">증빙 이미지 (선택)<input type="file" name="file" accept="image/png,image/jpeg,image/webp"><small>JPG·PNG·WebP, 5MB 이하. 비밀번호, 인증 코드, 카드번호와 주민등록번호는 가린 뒤 첨부해 주세요.</small></label>';
function popup(title,inside){
 let modal=document.querySelector('#dialog');
 const markup='<div class="support-case"><h2>'+esc(title)+'</h2>'+inside+'</div>';
 if(modal&&typeof dialog==='function'){dialog(markup);return modal;}
 modal=document.querySelector('#support-popup');
 if(!modal){modal=document.createElement('dialog');modal.id='support-popup';modal.className='support-public-dialog';document.body.append(modal);}
 modal.setAttribute('aria-label',title);
 modal.innerHTML=markup+'<button type="button" class="dialog-close" aria-label="닫기">×</button>';
 modal.querySelector('.dialog-close').onclick=()=>modal.close();
 if(!modal.open)modal.showModal();return modal;
}
function feedback(text){
 if(typeof toast==='function'){toast(text);return;}
 let status=document.querySelector('#support-status');
 if(!status){status=document.createElement('div');status.id='support-status';status.setAttribute('role','status');document.body.append(status);}
 status.textContent=text;setTimeout(()=>{if(status.textContent===text)status.textContent='';},5000);
}
async function apiJSON(path,body){
 const response=await fetch(path,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',
  ...(body?{headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})});
 const result=await response.json();
 if(!response.ok)throw Error(result.error||'처리하지 못했습니다. 다시 시도해 주세요.');
 return result;
}
async function pixels(file){
 if(!file?.size)return null;
 if(file.size>5*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('5MB 이하의 JPG·PNG·WebP 이미지를 선택해 주세요.');
 const bitmap=await createImageBitmap(file);
 try{
  const ratio=Math.min(1,2048/Math.max(bitmap.width,bitmap.height),Math.sqrt(300000/(bitmap.width*bitmap.height)));
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.floor(bitmap.width*ratio));canvas.height=Math.max(1,Math.floor(bitmap.height*ratio));
  const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  const raw=ctx.getImageData(0,0,canvas.width,canvas.height).data;
  let binary='';for(let i=0;i<raw.length;i+=8192)binary+=String.fromCharCode(...raw.subarray(i,i+8192));
  return {width:canvas.width,height:canvas.height,pixels:btoa(binary)};
 }finally{bitmap.close();}
}
function onSubmit(form,submit){
 let nonce=crypto.randomUUID(),busy=false;
 form.addEventListener('input',()=>{nonce=crypto.randomUUID();});
 form.onsubmit=async e=>{
  e.preventDefault();if(busy)return;const button=e.submitter||form.querySelector('[type="submit"]');
  const err=form.querySelector('[role="alert"]');err.textContent='';busy=true;button.disabled=true;
  try{const values=new FormData(form);await submit(values,nonce,await pixels(values.get('file')));}
  catch(error){err.textContent=error.message;}finally{busy=false;button.disabled=false;}
 };
}
function sourceContext(){
 const match=/^#([a-z-]+)(?:\/([\w-]{1,96}))?/.exec(location.hash);
 const publicSong=/^\/music\/([\w-]{1,96})\/?$/.exec(location.pathname);
 return publicSong?{page:'music',content_id:publicSong[1]}:match?{page:match[1],content_id:match[2]}:{page:location.pathname.slice(1).replace(/\//g,'-')};
}
function supportNavigate(path){
 document.querySelector('dialog#dialog[open],dialog#support-popup[open]')?.close();
 if(document.querySelector('#main')&&typeof render==='function'){
  const hash='#'+path.slice(1);
  if(location.hash===hash)void render();else location.hash=hash;
 }else location.assign(path);
}
function inquiry(category='general',context=sourceContext(),mail=email,technical={}){
 const params=new URLSearchParams({category});
 for(const [key,value] of Object.entries({...context,...technical}))if(value)params.set(key,value);
 supportNavigate('/support/new?'+params);
}
function report(type,id,roomId){
 if(!signedIn()){if(typeof askLogin==='function')askLogin();else location.assign('/#account');return;}
 const labels=Object.fromEntries(reasonsFor(type).map(k=>[k,reasonsForKind(type)[k]]));
 const modal=popup('신고하기','<form><label class="form-field">신고 사유<select name="reason" required><option value="">선택해 주세요</option>'+opt(labels,'')+'</select></label><label class="form-field"><span data-details-label>상세 내용 (선택)</span><textarea name="details" maxlength="2000"></textarea></label>'+evidenceInput+'<p>신고자와 증빙은 상대에게 공개되지 않습니다.</p><p class="form-error" role="alert"></p><button type="submit" class="primary-button">신고 접수</button></form>');
 const form=modal.querySelector('form');form.elements.reason.onchange=()=>{
  const required=form.elements.reason.value==='other';form.elements.details.required=required;
  form.querySelector('[data-details-label]').textContent=required?'상세 내용 (필수)':'상세 내용 (선택)';
 };
 onSubmit(form,async(values,nonce,evidence)=>{
  const result=await apiJSON('/api/support/reports',{type,target_id:id,room_id:roomId,reason:values.get('reason'),details:values.get('details'),request_id:nonce,evidence});
  modal.close();feedback(result.duplicate?'이미 접수된 신고입니다.':noticeText.report_received[0]);
 });
}
async function reportDetail(id){
 const path='/api/support/reports/'+encodeURIComponent(id),{role,report:r,evidence_inquiry}=await apiJSON(path);
 const status=moderationOptions[r.status]||({pending:'검토 대기',appealed:'이의제기 접수',upheld:'공개 제한 유지'})[r.status]||r.status;
 const appeal=role==='owner'&&r.status==='removed';
 const summary=role==='reporter'&&r.status!=='pending'?'<p>'+esc(noticeText.report_resolved[0])+'</p>':
  '<p>'+esc(targetTypes[r.target_kind]||'콘텐츠')+' · '+esc(r.title)+'</p><p>'+esc(status)+'</p><p>'+esc(r.decision||'운영자가 신고 내용을 검토합니다.')+'</p>';
 const modal=popup('신고 처리 안내',summary+(appeal?'<form><label class="form-field">이의제기 사유<textarea name="note" maxlength="2000" required></textarea></label><p role="alert"></p><button type="submit" class="primary-button">이의제기 접수</button></form>':''));
 if(evidence_inquiry){const button=document.createElement('button');button.type='button';button.className='small-button';button.textContent='추가 자료 요청 확인';button.onclick=()=>thread(evidence_inquiry);modal.append(button);}
 if(appeal)onSubmit(modal.querySelector('form'),async(values,nonce)=>{
  await apiJSON(path+'/appeal',{request_id:nonce,version:r.version,note:values.get('note')});await reportDetail(id);feedback('이의제기가 접수되었습니다.');
 });
}
function reportButton(type,id,owner,roomId=''){
 const own=typeof owner==='boolean'?owner:!owner||(typeof me!=='undefined'&&me?.id===owner);
 if(!id||own)return '';
 return `<button type="button" class="small-button support-report-button" data-support-type="${esc(type)}" data-support-target="${esc(id)}" data-support-room="${esc(roomId)}">신고하기</button>`;
}
function reportMenu(type,id,owner,roomId=''){
 const entry=reportButton(type,id,owner,roomId);
 return entry?'<details class="support-options"><summary aria-label="더보기" title="더보기">⋯</summary>'+entry+'</details>':'';
}
async function openLink(q){
 const id=q.get('target_id'),type=q.get('target_type'),category=q.get('compose');
 const valid=id=>typeof id==='string'&&/^[A-Za-z0-9_:-]{1,160}$/.test(id);
 if(category&&Object.hasOwn(inquiryLabels,category)){
  const pages=['listen','search','play','community','library','messages','account','studio','music'];
  const errorPage=category==='technical'&&pages.includes(q.get('page'))?q.get('page'):null;
  const at=Number(q.get('error_at')),technical=errorPage&&Number.isSafeInteger(at)&&at>0?{error_at:at}:{};
  return inquiry(category,{page:errorPage||(category==='billing'?'pricing':category==='payout'?'payouts':'contact'),...(valid(id)?{content_id:id}:{})},email,technical);
 }
 if((type==='track'||Object.hasOwn(targetTypes,type))&&valid(id))return report(type,id,q.get('room_id')||'');
 if(valid(q.get('report')))return reportDetail(q.get('report'));
 if(valid(q.get('inquiry')))return thread(q.get('inquiry'));
 if(/^[\w-]{1,160}$/.test(q.get('inquiry_admin')||''))return location.replace('/admin/dashboard?inquiry='+encodeURIComponent(q.get('inquiry_admin')));
 throw new Error('문의 또는 신고 대상을 확인해 주세요.');
}
function categoryFor(subject){
 if(/정산|다이아/.test(subject))return 'payout';
 if(/결제|환불|구독|구매|주문|골드/.test(subject))return 'billing';
 if(/개인정보|탈퇴|삭제|복구|로그인/.test(subject))return 'account';
 if(/신고|권리|침해/.test(subject))return 'rights';
 if(/오류|기술|장애/.test(subject))return 'technical';
 return 'general';
}
function thread(id){supportNavigate('/support/inquiries/'+encodeURIComponent(id));}
const memberPath='/api/support/inquiries',inbox='#support/inquiries',privacyLine='문의하신 내용은 운영자만 확인할 수 있으며, 답변은 내 문의 내역에서 확인하실 수 있습니다.';
function composeForm(category,followup=false){
 const types=category==='rights'?{...inquiryFormTypes,rights:inquiryLabels.rights}:inquiryFormTypes;
 return `<form class="${followup?'inquiry-composer':'lounge-form'}" data-support-form>
  ${followup?'':`<label class="form-field">문의 유형<select name="category" required><option value="">선택해 주세요</option>${opt(types,category)}</select></label>
   <label class="form-field">제목<input name="title" maxlength="160" required></label>`}
  <label class="form-field">${followup?'추가 문의':'문의 내용'}<textarea name="body" maxlength="4000" rows="${followup?3:7}" required></textarea></label>
  ${window.AifectCaseImages.input(10,5,followup)}
  <small>비밀번호, 인증 코드, 카드번호 전체, 주민등록번호는 입력하거나 첨부하지 마세요.</small>
  <p class="form-error" role="alert"></p><div class="${followup?'inquiry-submit':'lounge-actions'}">
   <button type="submit" class="primary-button">${followup?'추가 문의 등록':'문의 등록'}</button>
   ${followup?'':window.AifectLounge.link(inbox,'취소')}</div></form>`;
}
const supportNav=active=>`<nav class="lounge-tabs" aria-label="고객센터 메뉴">
 <a href="/contact#support-notices">공지사항</a><a href="/contact#support-faq">자주 묻는 질문</a>
 <a href="#support/new"${active==='new'?' aria-current="page"':''}>1:1 문의</a>
 <a href="${inbox}"${active==='inquiries'?' aria-current="page"':''}>내 문의 내역</a></nav>`;
async function view(base,param,raw,read){
 if(base!=='support')return null;
 const {board,titleBar,link,labelDate,pager,withParams,loginGate,errorView}=window.AifectLounge;
 if(!me){
  const gate=loginGate(param==='new'?'1:1 문의':'내 문의 내역');
  gate.html=gate.html.replace('</section>',`<p>로그인하기 어려우시면 <a href="${email}" data-support-email>${esc(BUSINESS.email)}</a>로 문의해 주세요.</p></section>`);
  return gate;
 }
 const [,query='']=raw.split('?'),q=new URLSearchParams(query),parts=raw.split('?')[0].split('/');
 const section=titleBar(param==='new'?'1:1 문의':'내 문의 내역')+supportNav(param);
 try{
  if(param==='new')return {html:board(section+'<p>'+privacyLine+'</p>'+composeForm(q.get('category'))),supportPage:{q}};
  const id=parts[2];
  if(id){
   const path=memberPath+'/'+encodeURIComponent(id),{inquiry,messages}=await read(path);
   return {html:board(section+`<section class="inquiry-detail" aria-labelledby="inquiry-title">
    <div class="lounge-back">${link(inbox,'목록')}</div><header class="inquiry-heading">
    <div class="inquiry-title"><h2 id="inquiry-title">${esc(inquiry.title)}</h2><div data-inquiry-status>${inquiryBadge(inquiry.status)}</div></div>
    <p class="inquiry-meta"><span>${esc(inquiryLabels[inquiry.category])}</span><span>최초 문의 ${esc(labelDate(inquiry.created))}</span></p></header>
    <div class="inquiry-timeline" data-inquiry-timeline>${inquiryTimeline(messages,{path,member:me,date:labelDate})}</div>
    ${composeForm(null,true)}<button type="button" class="small-button" data-inquiry-retry hidden>문의 내역 다시 불러오기</button></section>`),supportPage:{q,inquiry}};
  }
  const page=Math.max(1,Math.min(1000,Number(q.get('page'))||1)),status=q.get('status')||'';
  const data=await read(memberPath+'?'+new URLSearchParams({status,offset:(page-1)*50}));
  const tabs=Object.entries({'':'전체',pending:'답변 대기',answered:'답변 완료'}).map(([key,label])=>
   `<a href="${esc(withParams(q,{status:key,page:1},inbox))}"${key===status?' aria-current="page"':''}>${label}</a>`).join('');
  const rows=data.items.map(item=>`<li class="lounge-row"><span class="lounge-category">${esc(inquiryLabels[item.category])}</span>
    <div class="lounge-row-title"><a href="${inbox}/${encodeURIComponent(item.id)}">${esc(item.title)}</a>${item.unread?'<span class="lounge-replies">새 답변</span>':''}</div>
    <div class="lounge-row-meta"><span>${esc(inquiryDisplayStates[item.status])}</span><span>접수 ${esc(labelDate(item.created))}</span>
    ${item.answered_at?'<span>답변 '+esc(labelDate(item.answered_at))+'</span>':''}</div></li>`).join('');
  return {html:board(section+`<nav class="lounge-tabs" aria-label="처리 상태">${tabs}</nav>`+
   (rows?'<ul class="lounge-list">'+rows+'</ul>':'<div class="lounge-empty"><p>문의 내역이 없습니다.</p>'+link('#support/new','1:1 문의 작성')+'</div>')+
   pager(q,page,data.more,inbox)),supportPage:{q}};
 }catch(error){return errorView(error,'고객센터');}
}
function bindPage({q,inquiry}){
 const root=document.querySelector('.lounge-content');
 const path=inquiry?memberPath+'/'+encodeURIComponent(inquiry.id):memberPath;
 const form=root.querySelector('[data-support-form]');if(!form)return;
 let request=crypto.randomUUID();
 const resetRequest=()=>{request=crypto.randomUUID();};
 const files=[],encode=window.AifectCaseImages.mount(form,{max:10,files,change:resetRequest});
 form.addEventListener('input',resetRequest);
 let disposed=false,timer,refresh;
 registerRouteCleanup(()=>{disposed=true;clearInterval(timer);window.AifectCaseImages.clear(files);});
 if(inquiry){
  const timeline=root.querySelector('[data-inquiry-timeline]'),retry=root.querySelector('[data-inquiry-retry]');
  const error=form.querySelector('.form-error');
  const markRead=()=>api(path+'/read','POST',{sequence:inquiry.version}).then(()=>refreshActivityBadge()).catch(()=>{});
  void markRead();
  timeline.onclick=event=>{
   const image=event.target.closest('[data-support-image]');
   if(image)photoLightbox(image.dataset.supportImage,'확대된 문의 첨부 이미지');
  };
  form._lockWorkspace=lock=>{
   form.elements.body.readOnly=lock;
   form.querySelector('.inquiry-file-picker').disabled=lock;
  };
  refresh=async({scroll=false,manual=false}={})=>{
   try{
    const data=await api(path,'GET',undefined,{fresh:true});
    if(disposed)return;
    if(data.inquiry.version>inquiry.version){
     inquiry=data.inquiry;
     root.querySelector('[data-inquiry-status]').innerHTML=inquiryBadge(inquiry.status);
     timeline.innerHTML=inquiryTimeline(data.messages,{path,member:me,date:window.AifectLounge.labelDate});
     void markRead();
    }
    if(scroll){
     const latest=timeline.lastElementChild;
     latest?.focus({preventScroll:true});
     latest?.scrollIntoView({block:'nearest'});
    }
    if(!retry.hidden){retry.hidden=true;error.textContent='';}
   }catch{
    if(disposed||(!manual&&!scroll))return;
    retry.hidden=false;
    error.textContent=scroll?'추가 문의를 등록했습니다. 내역을 불러오지 못했습니다.':'문의 내역을 불러오지 못했습니다.';
   }
  };
  retry.onclick=()=>refresh({manual:true});
  timer=setInterval(()=>{if(!document.hidden&&!form._busy&&!timeline.querySelector(':focus-visible'))void refresh();},30000);
 }
 form.onsubmit=busyForm(form,async values=>{
  const body={body:values.get('body'),request_id:request,images:await encode()};
  if(inquiry){
   await api(path+'/messages','POST',{...body,version:inquiry.version});
   if(disposed)return;
   form.reset();encode.reset();resetRequest();
   feedback('추가 문의가 접수되었습니다.');
   await refresh({scroll:true});
  }else{
   const context={page:q.get('page')||'support',content_id:q.get('content_id')};
   if(q.get('sanction_id'))context.sanction_id=q.get('sanction_id');
   if(q.get('error_at'))context.error_at=Number(q.get('error_at'));
   if(q.get('error_code'))context.error_code=q.get('error_code');
   await api(path,'POST',{...body,title:values.get('title'),category:values.get('category'),context});
   feedback(noticeText.inquiry_received[0]);location.hash=inbox;
  }
 });
}
document.addEventListener('click',async e=>{
 if(e.defaultPrevented||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
 const button=e.target.closest?.('[data-support-target],[data-report-track],[data-report-comment],[data-comment-report],[data-post-action="report"]');
 if(button){
  const d=button.dataset;
  const type=d.supportType||(d.reportTrack?'track':d.postAction?'fan_post':'comment');
  e.preventDefault();e.stopImmediatePropagation();
  report(type,d.supportTarget||d.reportTrack||d.reportComment||d.commentReport||d.postId,d.supportRoom);return;
 }
 const link=e.target.closest?.('a[href]');
 if(!link||link.hasAttribute('data-support-email'))return;
 const isMail=link.protocol==='mailto:'&&decodeURIComponent(link.pathname).toLowerCase()===BUSINESS.email.toLowerCase();
 const isContact=link.origin===location.origin&&link.pathname==='/contact'&&!!link.closest('.public-report');
 if(!isMail&&!isContact)return;
 if(typeof me==='undefined'&&!lookupDone){
  e.preventDefault();
  if(!await session()){location.assign(link.href);return;}
 }
 if(!signedIn())return;
 e.preventDefault();
 const context=sourceContext(),subject=new URLSearchParams(link.search).get('subject')||link.textContent;
 if(isContact&&context.content_id){
  try{
   const {track}=await apiJSON('/api/tracks/'+encodeURIComponent(context.content_id));
   if(track?.user_id===(typeof me!=='undefined'?me?.id:publicMemberId))inquiry('technical',context);
   else report('track',context.content_id);
  }catch{inquiry('rights',context);}
  return;
 }
 inquiry(isContact?'rights':categoryFor(subject),context,isMail?link.href:email);
},true);
if(!document.querySelector('#main'))void session();
window.AifectSupport={openLink,inquiry,thread,report,reportDetail,reportButton,reportMenu,feedback,apiJSON,popup,onSubmit,evidenceInput,sourceContext,signedIn,view,bindPage};
