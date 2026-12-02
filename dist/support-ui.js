import {BUSINESS,escapeHTML as esc} from '../shared/site-info.js';
import {inquiryTypes,inquiryStates,noticeText,reportReasons,reasonsFor,targetTypes,moderationOptions} from '../shared/support-cases.js';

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
function inquiry(category='general',context=sourceContext(),mail=email,technical={}){
 const content=`<form><label class="form-field">문의 유형<select name="category">${opt(inquiryTypes,category)}</select></label>
  <label class="form-field">문의 제목<input name="title" maxlength="160" required></label>
  <label class="form-field">문의 내용<textarea name="body" maxlength="4000" rows="4" required></textarea></label>
  <label class="form-field" data-order>주문번호 (선택)<input name="order_id" maxlength="80" autocomplete="off"></label>
  ${evidenceInput}<p class="form-error" role="alert"></p><button type="submit" class="primary-button">문의 접수</button>
  <a href="${esc(mail)}" data-support-email>이메일로 문의하기</a></form>`;
 const modal=popup('고객 문의',content),form=modal.querySelector('form');
 const select=form.elements.category,order=form.querySelector('[data-order]');
 const change=()=>{order.hidden=select.value!=='billing';form.elements.order_id.disabled=order.hidden;};
 select.addEventListener('change',change);change();
 onSubmit(form,async (values,nonce,evidence)=>{
  await apiJSON('/api/support/inquiries',{request_id:nonce,category:values.get('category'),title:values.get('title'),body:values.get('body'),
   order_id:values.get('order_id')||'',context:{...context,...(values.get('category')==='technical'?technical:{})},evidence});
  modal.close();feedback(noticeText.inquiry_received[0]);
 });
}
function report(type,id,roomId){
 if(!signedIn()){if(typeof askLogin==='function')askLogin();else location.assign('/#account');return;}
 const labels=Object.fromEntries(reasonsFor(type).map(k=>[k,reportReasons[k]]));
 const modal=popup('신고하기','<form><label class="form-field">신고 사유<select name="reason" required><option value="">선택해 주세요</option>'+opt(labels,'')+'</select></label><label class="form-field"><span data-details-label>상세 내용 (선택)</span><textarea name="details" maxlength="2000"></textarea></label>'+evidenceInput+'<p>신고자와 증빙은 상대에게 공개되지 않습니다.</p><p class="form-error" role="alert"></p><button type="submit" class="primary-button">신고 접수</button></form>');
 const form=modal.querySelector('form');form.elements.reason.onchange=()=>{
  const required=form.elements.reason.value==='other';form.elements.details.required=required;
  form.querySelector('[data-details-label]').textContent=required?'상세 내용 (필수)':'상세 내용 (선택)';
 };
 onSubmit(form,async(values,nonce,evidence)=>{
  const result=await apiJSON('/api/support/reports',{type,target_id:id,room_id:roomId,reason:values.get('reason'),details:values.get('details'),request_id:nonce,evidence});
  modal.close();feedback(result.duplicate?'이미 같은 사유로 접수된 신고입니다.':noticeText.report_received[0]);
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
 if(category&&Object.hasOwn(inquiryTypes,category)){
  const pages=['listen','search','play','community','library','messages','account','studio','music'];
  const errorPage=category==='technical'&&pages.includes(q.get('page'))?q.get('page'):null;
  const at=Number(q.get('error_at')),technical=errorPage&&Number.isSafeInteger(at)&&at>0?{error_at:at}:{};
  return inquiry(category,{page:errorPage||(category==='billing'?'pricing':category==='payout'?'payouts':'contact'),...(valid(id)?{content_id:id}:{})},email,technical);
 }
 if((type==='track'||Object.hasOwn(targetTypes,type))&&valid(id))return report(type,id,q.get('room_id')||'');
 if(valid(q.get('report')))return reportDetail(q.get('report'));
 if(valid(q.get('inquiry')))return thread(q.get('inquiry'));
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
async function thread(id){
 const path='/api/support/inquiries/'+encodeURIComponent(id);
 const {inquiry:item,messages}=await apiJSON(path);
 const list=messages.map(m=>`<article><strong>${m.author_role==='operator'?'고객센터':'내 문의'}</strong> <time>${esc(new Date(m.created*1000).toLocaleString('ko-KR'))}</time><p>${esc(m.body)}</p>${m.has_image?'<a target="_blank" rel="noopener" href="'+path+'/image/'+encodeURIComponent(m.id)+'">첨부 이미지 보기</a>':''}</article>`).join('');
 const form=item.status==='closed'?'':'<form><label class="form-field">추가 문의<textarea name="body" maxlength="4000" required></textarea></label>'+evidenceInput+'<p role="alert"></p><button class="primary-button" type="submit">추가 문의 접수</button></form>';
 const modal=popup(item.title,'<p>'+esc(inquiryTypes[item.category])+' · '+esc(inquiryStates[item.status])+'</p>'+list+form);
 if(form)onSubmit(modal.querySelector('form'),async(values,nonce,evidence)=>{
  await apiJSON(path+'/messages',{version:item.version,request_id:nonce,body:values.get('body'),evidence});
  feedback('추가 문의가 접수되었습니다.');await thread(id);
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
window.AifectSupport={openLink,inquiry,thread,report,reportDetail,reportButton,reportMenu,feedback,apiJSON,popup,onSubmit,evidenceInput,sourceContext,signedIn};
