function classificationPickerHTML(kind,options,heading,placeholder,recommendation,open=false){
 return `<div class="upload-classification-picker" data-classification="${kind}">
  ${heading}
  <div class="upload-genre-values" data-selected></div>
  <div class="upload-genre-search">${icon('search')}<input type="text" inputmode="search" autocomplete="off" id="upload-${kind}-search" maxlength="80" placeholder="${placeholder}" aria-label="${placeholder}" aria-describedby="upload-${kind}-status" aria-controls="upload-${kind}-results"><button type="button" class="small-button" data-add>추가</button></div>
  <ul id="upload-${kind}-results" class="upload-genre-results" aria-label="${recommendation} 검색 결과" hidden></ul>
  <p id="upload-${kind}-status" class="field-help classification-status" role="status"></p>
  <details class="track-genre-list" ${open?'open':''}><summary>${recommendation}</summary><div class="upload-genre-chips">${options.map(([value,label])=>`<button type="button" data-recommend="${esc(value)}" aria-pressed="false"><span aria-hidden="true"></span>${esc(label)}</button>`).join('')}</div></details>
 </div>`;
}
function uploadGenresHTML(track){
 const genres=(track?.genres||[]).filter(genre=>genre!=='분석 대기'),moods=track?.moods||[];
 return `<div class="music-classification upload-genres" data-upload-genres data-track="${esc(track?.id||'')}" data-genres="${esc(JSON.stringify(genres))}" data-moods="${esc(JSON.stringify(moods))}">
  <input type="hidden" name="classification_fields" value="1"><input type="hidden" name="classification_mode" value="manual">
  ${classificationPickerHTML('genre',AifectGenres.GENRES.map(g=>[g,g]),`<div class="upload-genre-heading"><label for="upload-genre-search">등록 장르${!track||genres.length?uploadRequiredMark:''}</label><button type="button" class="small-button upload-genre-auto" data-genre-auto>${icon('sparkles')} ${track?'자동 재분류':'자동 장르 기입'}</button></div>`,'장르 검색 또는 직접 입력','추천 장르',true)}
  ${classificationPickerHTML('mood',AifectGenres.MOODS.map(m=>[m.id,m.name]),'<div class="upload-genre-heading"><label for="upload-mood-search">기분 · 활동 <small class="upload-optional">최대 4개</small></label></div>','기분 · 활동 검색 또는 직접 입력','추천 기분 · 활동',true)}
 </div>`;
}
function bindClassificationPicker(form,picker,{field,initial,max,noun,canonical,identity,label,matches,required=false}){
 const search=picker.querySelector('input'),values=picker.querySelector('[data-selected]'),results=picker.querySelector('ul'),status=picker.querySelector('[role="status"]');
 const chosen=[...initial];
 let custom=[];
 const indexOf=value=>chosen.findIndex(item=>identity(item)===identity(value));
 function render(){
  values.innerHTML=chosen.map((value,index)=>`<span class="upload-genre-chip"><input type="hidden" name="${field}" value="${esc(value)}"><span>${esc(label(value))}</span><button type="button" data-remove="${index}" aria-label="${esc(label(value))} 삭제">×</button></span>`).join('');
  for(const button of picker.querySelectorAll('[data-recommend]')){
   const selected=indexOf(button.dataset.recommend)>=0;
   button.setAttribute('aria-pressed',String(selected));button.firstElementChild.textContent=selected?'✓':'';
  }
  search.setCustomValidity(!required||chosen.length?'':`${noun} 항목을 추가해 주세요.`);
  if(chosen.length)search.removeAttribute('aria-invalid');
  form._updateWorkspace?.();
 }
 function renderSearch(){
  const query=search.value.trim(),key=AifectGenres.taxonomyIdentity(query);
  const found=query?[...matches(query),...custom.filter(value=>AifectGenres.taxonomyIdentity(label(value)).includes(key))].filter(value=>indexOf(value)<0).slice(0,12):[];
  results.hidden=!found.length;
  results.innerHTML=found.map(value=>`<li><button type="button" data-result="${esc(value)}">${esc(label(value))}</button></li>`).join('');
 }
 function add(raw){
  const text=raw.trim();
  if(!AifectGenres.validClassificationLabel(text)||text==='분석 대기')return `${noun} 항목을 1~80자로 입력해 주세요.`;
  const value=canonical(text),existing=custom.find(item=>identity(item)===identity(value))||value;
  if(indexOf(existing)>=0)return `이미 추가한 ${noun} 항목입니다.`;
  if(chosen.length>=max)return `${noun} 항목은 최대 ${max}개까지 등록할 수 있습니다.`;
  chosen.push(existing);return '';
 }
 function addFromSearch(value=search.value){
  const error=add(value);
  if(!error)search.value='';
  status.textContent=error;render();renderSearch();search.focus({preventScroll:true});
 }
 search.addEventListener('input',()=>{status.textContent='';renderSearch();});
 search.addEventListener('keydown',event=>{
  if(event.key==='Enter'&&!event.isComposing&&event.keyCode!==229){event.preventDefault();if(!form._busy)addFromSearch();}
  if(event.key==='Escape')results.hidden=true;
 });
 picker.addEventListener('click',event=>{
  const button=event.target.closest('button');if(!button||form._busy)return;
  if(button.hasAttribute('data-add'))addFromSearch();
  if(button.hasAttribute('data-result'))addFromSearch(button.dataset.result);
  if(button.hasAttribute('data-remove')){
   const index=Number(button.dataset.remove);
   chosen.splice(index,1);status.textContent='';render();renderSearch();
   (values.querySelector(`[data-remove="${Math.min(index,chosen.length-1)}"]`)||search).focus({preventScroll:true});
  }
  if(button.hasAttribute('data-recommend')){
   const value=button.dataset.recommend,index=indexOf(value);
   if(index>=0){chosen.splice(index,1);status.textContent='';}else status.textContent=add(value);
   render();renderSearch();
  }
 });
 render();
 return {search,status,chosen,add,render,renderSearch,setCustom(values){custom=values;renderSearch();}};
}

function bindUploadGenres(form,initial,moodInitial){
 const host=form.querySelector('[data-upload-genres]'),auto=host.querySelector('[data-genre-auto]'),audioFile=form.elements.audio;
 const {canonicalGenre,genreIdentity,searchGenres,canonicalMood,moodName,taxonomyIdentity,MOODS}=AifectGenres;
 const initialGenres=initial??JSON.parse(host.dataset.genres);
 const genre=bindClassificationPicker(form,host.querySelector('[data-classification="genre"]'),{
  field:'genres',initial:initialGenres,required:!host.dataset.track||!!initialGenres.length,max:3,noun:'장르',canonical:canonicalGenre,identity:genreIdentity,label:value=>value,matches:searchGenres
 });
 const mood=bindClassificationPicker(form,host.querySelector('[data-classification="mood"]'),{
  field:'moods',initial:moodInitial??JSON.parse(host.dataset.moods),max:4,noun:'기분·활동',canonical:canonicalMood,identity:value=>taxonomyIdentity(moodName(value)),label:moodName,
  matches:query=>MOODS.filter(m=>[m.id,m.name].some(value=>taxonomyIdentity(value).includes(taxonomyIdentity(query)))).map(m=>m.id)
 });
 let analysis=null,taxonomyRequest=null;
 host.addEventListener('focusin',event=>{
  if(taxonomyRequest||![genre.search,mood.search].includes(event.target))return;
  taxonomyRequest=api('/api/music-taxonomy').then(data=>{
   if(!form.isConnected)return;
   genre.setCustom(data.custom_genres||[]);mood.setCustom((data.custom_moods||[]).map(m=>m.id));
  }).catch(()=>{taxonomyRequest=null;});
 });
 const status=genre.status;
 audioFile?.addEventListener('change',()=>analysis?.abort());
 registerRouteCleanup(()=>analysis?.abort());
 auto.addEventListener('click',async()=>{
  if(analysis||form._busy)return;
  if(genre.chosen.length>=3){status.textContent='장르를 삭제하면 자동 기입 결과를 추가할 수 있습니다.';return;}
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
   const previous=genre.chosen.length;
   for(const value of result.genres)if(typeof value==='string')genre.add(value);
   for(const value of result.moods||[])if(typeof value==='string')mood.add(value);
   status.textContent=genre.chosen.length>previous?'분석한 장르를 추가했습니다.':'추가할 장르가 없습니다.';
   genre.render();genre.renderSearch();mood.render();mood.renderSearch();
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
}
