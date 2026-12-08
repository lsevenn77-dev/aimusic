const promoGuideURL='/terms#sns-promotion';
const promoLabels={agreed:'홍보 동의',declined:'홍보 미동의',unanswered:'미응답',revoked:'철회',excluded:'대상 외'};
const promoSources={existing_popup:'기존 회원 팝업',upload_form:'신규 업로드',studio_edit:'스튜디오 수정'};
const promoDate=seconds=>seconds?new Date(seconds*1000).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',hour12:false}):'—';

function promoReviewLine(t,escape){
 return `<p class="promo-review-line" data-promo-review><strong>${escape(promoLabels[t.promo_status]||'미응답')}</strong> · ${t.promo_candidate?'SNS 홍보 후보':'홍보 후보 제외'} · ${escape(t.producer)} · 곡 ID <code>${escape(t.id)}</code></p>`;
}
function promoReviewDetails(t,escape,history=[]){
 const source=t.promo_consent_source;
 const fields=[['동의 일시',promoDate(t.promo_consent_at)],['동의 경로',source?promoSources[source]+' ('+source+')':'—'],
  ['동의 버전',t.promo_consent_version||'—'],['철회 일시',promoDate(t.promo_consent_revoked_at)]];
 const events=history.map(e=>`<li>${escape(promoDate(e.changed_at))} · ${e.promo_consent?'동의':e.promo_consent_revoked_at?'철회':'미동의'} · ${escape(promoSources[e.promo_consent_source]||e.promo_consent_source)}</li>`).join('');
 return `<div class="promo-review-fields" data-promo-fields><dl>${fields.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+escape(v)+'</dd></div>').join('')}</dl>${events?'<details><summary>홍보 동의 변경 이력</summary><ul>'+events+'</ul></details>':''}</div>`;
}
function promoUploadHTML(){
 return `<div class="promo-option promo-upload upload-consent"><label class="checkbox-line"><input type="checkbox" name="promo_consent" aria-describedby="upload-promo-summary upload-promo-copy"><strong>내 음악을 더 많은 사람에게 알리기</strong><small>선택</small></label>
 <p class="field-help" id="upload-promo-summary">아이팩트 공식 SNS에 내 음악을 소개합니다. 동의하지 않아도 음원 등록이 가능합니다.</p>
 <details><summary><span data-consent-expand>홍보 동의 내용 펼쳐보기</span><span data-consent-collapse>홍보 동의 내용 접기</span></summary><div id="upload-promo-copy"><p>유튜브, 인스타그램 등 아이팩트 공식 SNS를 통해 내 음악을 소개하고 홍보하는 것에 동의합니다.</p>
 <p>이용허락 권한을 보유한 음원, 가사, 이미지 및 곡 정보는 무상으로 홍보 목적으로만 활용되며, 별도로 판매하거나 제3자에게 이용권을 제공하지 않습니다.</p>
 <p>동의하지 않아도 음원 등록이 가능하며, 스튜디오에서 언제든 변경할 수 있습니다.</p></div></details></div>`;
}
function promoStudioHTML(t){
 return `<div class="promo-studio"><label><span><strong>내 음악 홍보하기</strong><span id="studio-promo-copy">아이팩트 공식 SNS를 통해 이 음악을 소개할 수 있도록 허용합니다.</span></span>
 <input type="checkbox" role="switch" aria-label="내 음악 홍보하기" aria-describedby="studio-promo-copy" data-studio-promo data-revision="${Number(t.promo_revision)||0}" ${t.promo_consent?'checked':''}></label>
 <a href="${promoGuideURL}" target="_blank" rel="noopener">홍보 동의 범위 보기</a>
 <p role="status" aria-live="polite" data-promo-feedback>${esc(promoLabels[t.promo_consent==null?'unanswered':t.promo_consent?'agreed':'declined'])}</p></div>`;
}
function bindStudioPromo(form){
 const field=form.querySelector('[data-studio-promo]');
 if(!field)return;
 const note=form.querySelector('[data-promo-feedback]'),path='/api/studio/tracks/'+encodeURIComponent(form.dataset.id);
 const reflect=row=>{field.dataset.revision=String(row.promo_revision||0);};
 form._saveStudioPromo=async choice=>{
  try{
   reflect(await api(path+'/promo-consent','PUT',{promo_consent:choice,expected_revision:Number(field.dataset.revision)}));
  }catch(error){
   const result=await api(path,'GET',undefined,{fresh:true}).catch(()=>null);
   if(!result)throw error;
   reflect(result.profile);
   if(!!result.profile.promo_consent!==choice){note.textContent=promoLabels[result.profile.promo_consent?'agreed':'declined'];throw error;}
  }
  note.textContent=choice?'홍보 동의를 저장했습니다.':'홍보 미동의를 저장했습니다.';
 };
}

function promoSymbol(name){
 const paths={notes:'M8 16V6l12-3v11M8 9l12-3M8 16c0 3-6 4-6 1s6-4 6-1Zm12-2c0 3-6 4-6 1s6-4 6-1Z',
  shield:'M12 2 21 6v6c0 5-5 8-9 10-4-2-9-5-9-10V6z M8 12l3 3 5-6',
  announce:'M3 9h5l10-5v16L8 15H3z M6 15l2 6h3l-2-6 M21 8l2-1 M21 12h2 M21 16l2 1'};
 return name==='users'?icon('users'):`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
}
function promoDialogHTML(){
 const benefits=[['notes','더 많은 사람에게 내 음악을 알릴 기회'],['users','곡명과 제작자명을 함께 소개'],['shield','별도 판매 및 홍보 목적 외 이용 금지']];
 return `<div class="promo-sheet"><img class="promo-hero" src="/assets/promo-consent.webp" width="624" height="386" alt="">
 <h2 id="promo-title" tabindex="-1" autofocus>당신의 음악, <em>더 많은 사람에게</em>.</h2>
 <p class="promo-intro">아이팩트 안에서만 듣기에는 아까운 음악들.<br>이제 유튜브, 인스타그램 등 아이팩트 공식 SNS를 통해<br>여러분의 음악을 소개하려고 합니다.</p>
 <ul class="promo-benefits">${benefits.map(([symbol,text])=>`<li><span class="promo-benefit-icon">${promoSymbol(symbol)}</span><strong>${text}</strong></li>`).join('')}</ul>
 <p class="promo-copy">동의하시면 현재 등록하신 제작곡 중 일부를 선정해 홍보 콘텐츠에 활용합니다. 이용허락 권한을 보유한 음원, 가사, 이미지 및 곡 정보는 무상·비독점적으로 이용하며, 동의 여부는 스튜디오에서 언제든 변경할 수 있습니다.</p>
 <a class="promo-guide" href="${promoGuideURL}" target="_blank" rel="noopener">음원 홍보 이용허락 안내 ${icon('chevron')}</a>
 <div class="promo-actions"><button type="button" data-decision="agree">${promoSymbol('announce')}내 음악 홍보에 동의하기</button>
 <button type="button" data-decision="later">지금은 하지 않을게요</button></div>
 <p class="promo-feedback" role="status" aria-live="polite"></p>
 <p class="promo-foot"><span aria-hidden="true">ⓘ</span> 동의하지 않아도 서비스 이용에 제한이 없습니다.</p></div>`;
}

async function offerPromoConsent(signal){
 await accountReady;
 const owner=me?.id,path='/api/me/promo-consent';
 if(!owner||signal.aborted||document.querySelector('#promo-consent-dialog'))return;
 const state=await api(path,'GET',undefined,{fresh:true,signal});
 if(!state.eligible||state.user_id!==owner||me?.id!==owner||signal.aborted||document.querySelector('#promo-consent-dialog'))return;
 const modal=document.createElement('dialog');
 modal.id='promo-consent-dialog';modal.setAttribute('aria-labelledby','promo-title');modal.setAttribute('closedby','none');
 modal.innerHTML=promoDialogHTML();document.body.append(modal);
 const life=new AbortController(),listeners={signal:life.signal};
 let presented=false,checking=false,saving=false,frame=0,ready=false;
 const clean=()=>{
  if(life.signal.aborted)return;
  life.abort();observer.disconnect();cancelAnimationFrame(frame);
  if(modal.open)modal.close();modal.remove();
 };
 const blocked=()=>[...document.querySelectorAll('dialog[open],[role="dialog"],[aria-modal="true"],#sidebar.open')].some(other=>other!==modal&&!modal.contains(other)&&other.getClientRects().length&&getComputedStyle(other).visibility!=='hidden');
 const show=async()=>{
  frame=0;
  if(!ready||life.signal.aborted)return;
  if(me?.id!==owner||(!presented&&signal.aborted)){clean();return;}
  if(blocked()){if(modal.open)modal.close();return;}
  if(modal.open||checking||document.hidden)return;
  checking=true;
  try{
   const current=await api(path,'GET',undefined,{fresh:true});
   if(life.signal.aborted)return;
   if(!current.eligible||current.user_id!==owner||me?.id!==owner){clean();return;}
   if(!document.hidden&&!blocked()&&(presented||!signal.aborted)){
    modal.showModal();modal.querySelector('h2').focus({preventScroll:true});modal.scrollTop=0;
    if(!presented){
     presented=true;
     void api(path+'/shown','POST',{user_id:owner}).then(saved=>{if(!saved.eligible||saved.user_id!==owner)clean();}).catch(()=>{});
    }
   }
  }catch{if(!presented)clean();}finally{checking=false;}
 };
 const schedule=()=>{if(!frame&&!life.signal.aborted)frame=requestAnimationFrame(show);};
 const observer=new MutationObserver(schedule);
 // Page navigation can cancel an offer in preparation. Once visible it needs a saved decision.
 signal.addEventListener('abort',()=>{if(!presented)clean();},{once:true});
 modal.addEventListener('cancel',e=>e.preventDefault(),listeners);
 const reconcile=async()=>{
  if(!modal.open){schedule();return;}
  try{const current=await api(path,'GET',undefined,{fresh:true});if(!current.eligible||current.user_id!==owner)clean();}catch{}
 };
 window.addEventListener('focus',reconcile,listeners);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void reconcile();},listeners);
 window.addEventListener('storage',e=>{if(e.key==='aifect-promo-decision'&&e.newValue===owner)void reconcile();},listeners);
 modal.addEventListener('click',async e=>{
  const decision=e.target.closest('button[data-decision]')?.dataset.decision;
  if(!decision||saving)return;
  const buttons=modal.querySelectorAll('button'),note=modal.querySelector('.promo-feedback');
  saving=true;buttons.forEach(b=>b.disabled=true);note.textContent='선택을 저장하고 있습니다.';
  try{
   const saved=await api(path,'POST',{decision,user_id:owner});
   if(saved.eligible)throw Error();
   clean();try{localStorage.setItem('aifect-promo-decision',owner);localStorage.removeItem('aifect-promo-decision');}catch{}
  }catch{note.textContent='선택을 저장하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.';}
  finally{saving=false;buttons.forEach(b=>b.disabled=false);}
 },listeners);
 try{
  await Promise.all([modal.querySelector('img').decode(),document.fonts.ready]);
  if(life.signal.aborted||!modal.isConnected)return;
  if(getComputedStyle(modal).getPropertyValue('--promo-sheet-ready').trim()!=='1'){clean();return;}
  ready=true;
  observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['open','hidden','aria-hidden','aria-modal','class']});
  schedule();
 }catch{clean();}
}
