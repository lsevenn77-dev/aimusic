function uploadGenresHTML(track){
 const genres=(track?.genres||[]).filter(genre=>genre!=='분석 대기'),moods=track?.moods||[];
 return `<div class="music-classification upload-genres" data-upload-genres data-track="${esc(track?.id||'')}" data-genres="${esc(JSON.stringify(genres))}">
  <input type="hidden" name="classification_fields" value="1"><input type="hidden" name="classification_mode" value="manual">
  <div class="upload-genre-heading"><label for="upload-genre-search">등록 장르${!track||genres.length?uploadRequiredMark:''}</label><button type="button" class="small-button upload-genre-auto" data-genre-auto>${icon('sparkles')} ${track?'자동 재분류':'자동 장르 기입'}</button></div>
  <div class="upload-genre-values" data-genre-values aria-label="등록 장르"></div>
  <div class="upload-genre-panel">
   <div class="upload-genre-search">${icon('search')}<input type="text" inputmode="search" autocomplete="off" id="upload-genre-search" maxlength="80" placeholder="장르 검색 또는 직접 입력" aria-label="장르 검색 또는 직접 입력" aria-describedby="upload-genre-status" aria-controls="upload-genre-results"><button type="button" class="small-button" data-genre-add>추가</button></div>
   <ul id="upload-genre-results" class="upload-genre-results" aria-label="장르 검색 결과" hidden></ul>
   <div class="upload-genre-recommend"><strong>추천 장르</strong><div class="upload-genre-chips">${AifectGenres.RECOMMENDED_GENRES.map(g=>`<button type="button" data-genre-recommend="${esc(g)}" aria-pressed="false"><span aria-hidden="true">+</span> ${esc(g)}</button>`).join('')}</div></div>
   <details class="track-genre-list"><summary>전체 장르</summary><div class="upload-genre-chips">${AifectGenres.GENRES.map(g=>`<button type="button" data-genre-listed="${esc(g)}" aria-pressed="false"><span aria-hidden="true">+</span> ${esc(g)}</button>`).join('')}</div></details>
  </div>
  <p id="upload-genre-status" class="field-help" role="status"></p>
  <fieldset><legend>기분 · 활동 <small>최대 4개</small></legend><div class="classification-options">${AifectGenres.MOODS.map(m=>`<label><input type="checkbox" name="moods" value="${m.id}" ${moods.includes(m.id)?'checked':''}><span>${m.name}</span></label>`).join('')}</div></fieldset>
 </div>`;
}

function bindUploadGenres(form,initial=[]){
 const host=form.querySelector('[data-upload-genres]'),search=host.querySelector('#upload-genre-search'),values=host.querySelector('[data-genre-values]');
 const results=host.querySelector('#upload-genre-results'),status=host.querySelector('#upload-genre-status'),auto=host.querySelector('[data-genre-auto]');
 const audioFile=form.elements.audio,moodInputs=[...host.querySelectorAll('input[name="moods"]')];
 const chosen=[...initial];
 let analysis=null;
 const hasGenre=genre=>chosen.some(item=>AifectGenres.genreIdentity(item)===AifectGenres.genreIdentity(genre));
 function render(){
  values.innerHTML=chosen.length?chosen.map((g,i)=>`<span class="upload-genre-chip"><input type="hidden" name="genres" value="${esc(g)}"><span>${esc(g)}</span>${i?`<button type="button" data-genre-primary="${i}" aria-label="${esc(g)} 대표 장르로 이동">대표로</button>`:'<small>대표</small>'}<button type="button" data-genre-remove="${i}" aria-label="${esc(g)} 장르 삭제">×</button></span>`).join(''):'<span class="upload-genre-placeholder">장르를 추가해 주세요.</span>';
  for(const button of host.querySelectorAll('[data-genre-recommend],[data-genre-listed]')){
   const added=hasGenre(button.dataset.genreRecommend||button.dataset.genreListed);
   button.setAttribute('aria-pressed',String(added));button.firstElementChild.textContent=added?'✓':'+';
  }
  search.setCustomValidity(chosen.length||host.dataset.track&&!initial.length?'':'장르를 추가해 주세요.');
  if(chosen.length)search.removeAttribute('aria-invalid');
  form._updateWorkspace?.();
 }
 function renderSearch(){
  const query=search.value.trim(),matches=query?AifectGenres.searchGenres(query).filter(g=>!hasGenre(g)):[];
  results.hidden=!matches.length;
  results.innerHTML=matches.map(g=>{
   const label=AifectGenres.GENRE_LABELS[g];
   return `<li><button type="button" data-genre-result="${esc(g)}">${esc(g)}${label?' <small>'+esc(label)+'</small>':''}</button></li>`;
  }).join('');
 }
 function add(raw){
  const genre=AifectGenres.canonicalGenre(raw);
  if(!AifectGenres.validGenre(genre)||genre==='분석 대기')return '장르를 1~80자로 입력해 주세요.';
  if(hasGenre(genre))return '이미 추가한 장르입니다.';
  if(chosen.length>=3)return '장르는 최대 3개까지 등록할 수 있습니다.';
  chosen.push(genre);return '';
 }
 function addFromSearch(name=search.value){
  const error=add(name);
  if(!error)search.value='';
  status.textContent=error;render();renderSearch();search.focus({preventScroll:true});
 }
 search.addEventListener('input',()=>{status.textContent='';renderSearch();});
 search.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();if(!form._busy)addFromSearch();}
  if(e.key==='Escape')results.hidden=true;
 });
 host.addEventListener('click',e=>{
  const button=e.target.closest('button');if(!button||form._busy)return;
  if(button.hasAttribute('data-genre-add'))addFromSearch();
  if(button.hasAttribute('data-genre-result'))addFromSearch(button.dataset.genreResult);
  if(button.hasAttribute('data-genre-remove')){
   const index=Number(button.dataset.genreRemove);
   chosen.splice(index,1);status.textContent='';render();renderSearch();
   (values.querySelector(`[data-genre-remove="${Math.min(index,chosen.length-1)}"]`)||search).focus({preventScroll:true});
  }
  if(button.hasAttribute('data-genre-primary')){
   const [genre]=chosen.splice(Number(button.dataset.genrePrimary),1);chosen.unshift(genre);
   status.textContent=genre+'을(를) 대표 장르로 지정했습니다.';render();values.querySelector('[data-genre-remove="0"]').focus({preventScroll:true});
  }
  if(button.hasAttribute('data-genre-recommend')||button.hasAttribute('data-genre-listed')){status.textContent=add(button.dataset.genreRecommend||button.dataset.genreListed);render();renderSearch();}
 });
 host.addEventListener('change',e=>{
  if(!moodInputs.includes(e.target)||moodInputs.filter(input=>input.checked).length<=4)return;
  e.target.checked=false;status.textContent='기분·활동은 최대 4개까지 선택할 수 있습니다.';
 });
 audioFile?.addEventListener('change',()=>analysis?.abort());
 registerRouteCleanup(()=>analysis?.abort());
 auto.addEventListener('click',async()=>{
  if(analysis||form._busy)return;
  if(chosen.length>=3){status.textContent='장르를 삭제하면 자동 기입 결과를 추가할 수 있습니다.';return;}
  const file=audioFile?.files[0],ext=trackAudioExtension(file);
  if(audioFile&&trackAudioError(file,true)){
   status.textContent='80MB 이하 WAV·FLAC·MP3 음원을 먼저 선택해 주세요.';audioFile.focus();return;
  }
  const controller=analysis=new AbortController(),timeout=setTimeout(()=>controller.abort('timeout'),130000);
  auto.disabled=true;auto.setAttribute('aria-busy','true');status.textContent='음원에서 장르를 분석하고 있습니다…';
  try{
   const result=audioFile?await analyzeFile(file,ext,controller.signal):
    await api('/api/studio/tracks/'+encodeURIComponent(host.dataset.track)+'/classification?suggest=1','POST',{}, {signal:controller.signal});
   if(!Array.isArray(result.genres))throw Error('자동 장르 기입을 완료하지 못했습니다.');
   if(!form.isConnected||audioFile?.files[0]!==file||form._busy)return;
   const previous=chosen.length;
   for(const genre of result.genres)if(typeof genre==='string')add(genre);
   if(Array.isArray(result.moods))for(const mood of result.moods){
    if(moodInputs.filter(input=>input.checked).length>=4)break;
    const input=moodInputs.find(item=>item.value===mood);if(input)input.checked=true;
   }
   status.textContent=chosen.length>previous?'분석한 장르를 추가했습니다.':'추가할 장르가 없습니다.';
   render();renderSearch();
  }catch(error){
   if(form.isConnected)status.textContent=controller.signal.aborted?(controller.signal.reason==='timeout'?'분석 시간이 초과되었습니다. 다시 시도해 주세요.':'음원이 바뀌었습니다. 자동 장르 기입을 다시 눌러 주세요.'):error.message;
  }finally{clearTimeout(timeout);analysis=null;auto.disabled=false;auto.removeAttribute('aria-busy');}
 });
 async function analyzeFile(file,ext,signal){
  const response=await fetch('/api/studio/upload-genre-analysis?ext='+ext,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/octet-stream'},body:file,signal});
  const result=await response.json();
  if(!response.ok)throw Error(result.error||'자동 장르 기입을 완료하지 못했습니다.');
  return result;
 }
 render();
}
