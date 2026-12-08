function scheduleSearchInput(previous,search){
 clearTimeout(previous);
 return setTimeout(search,220);
}
let searchPreviousRoute='',searchOrigin=null,searchResizeCleanup=null;
// The mobile disclosure opens the same search form and submit handler used on PC.
function bindHeaderSearch(){
 const toggle=document.querySelector('.header-search'),form=document.querySelector('#global-search');
 if(!toggle||!form)return;
 const input=form.elements.q,open=()=>toggle.getAttribute('aria-expanded')==='true';
 const close=(restore=false)=>{if(!open())return;toggle.setAttribute('aria-expanded','false');if(restore)toggle.focus();};
 toggle.addEventListener('click',()=>{if(open())close(true);else{toggle.setAttribute('aria-expanded','true');input.focus();}});
 const dismissOutside=e=>{if(open()&&!form.contains(e.target)&&!toggle.contains(e.target))close();};
 document.addEventListener('pointerdown',dismissOutside);
 document.addEventListener('focusin',dismissOutside);
 document.addEventListener('keydown',e=>{if(open()&&e.key==='Escape'&&!e.isComposing){e.preventDefault();close(true);}});
 form.addEventListener('submit',()=>{if(input.value.trim())close(true);});
 window.addEventListener('hashchange',()=>close());
 matchMedia('(max-width:800px)').addEventListener('change',()=>close());
}
bindHeaderSearch();
function searchState(raw){
 const [path,query='']=raw.replace(/^#/,'').split('?'),params=new URLSearchParams(query);
 const genre=params.get('genre')||'',mood=params.get('mood')||'',q=decodeURIComponent(path.split('/')[1]||'');
 const label=genre||AifectGenres.MOODS.find(m=>m.id===mood)?.name||mood||q;
 return {q,genre,mood,label,params};
}
function searchRoute(raw){return /^search(?:[/?]|$)/.test(raw);}
function syncSearchNavigation(raw){
 if(searchRoute(raw)){
  const saved=history.state?.aifectSearch;
  if(saved)searchOrigin=saved;
  else{
   searchOrigin=searchRoute(searchPreviousRoute)?{...searchOrigin,depth:(searchOrigin?.depth||0)+1}:{route:searchPreviousRoute||'home',depth:searchPreviousRoute?1:0};
   history.replaceState({...history.state,aifectSearch:searchOrigin},'');
  }
  const input=document.querySelector('#global-search input[name="q"]');if(input)input.value=searchState(raw).label;
 }else if(searchRoute(searchPreviousRoute)){
  const input=document.querySelector('#global-search input[name="q"]');if(input)input.value='';
 }
 searchPreviousRoute=raw;
}
function searchBack(){
 const origin=history.state?.aifectSearch;
 if(origin?.depth>0)history.go(-origin.depth);else location.hash=origin?.route||'home';
}
function searchQuery(state){const query=new URLSearchParams();if(state.q)query.set('q',state.q);if(state.genre)query.set('genre',state.genre);if(state.mood)query.set('mood',state.mood);return query;}
function songCorrectionNotice(data){
 return data.search_correction?.type==='typo'&&data.tracks.length
  ? `<p class="field-help" role="status">검색어와 비슷한 곡을 찾았습니다. 추천 곡: <strong>${esc(data.search_correction.suggestion)}</strong></p>` : '';
}
async function unifiedSearchView(param,raw,readApi=api){
 const state=searchState(raw),tab=['tracks','artists','producers','playlists'].includes(state.params.get('type'))?state.params.get('type'):'tracks';
 const d=await readApi('/api/search?'+searchQuery(state)),counts=d.counts||Object.fromEntries(['tracks','artists','producers','playlists'].map(k=>[k,d[k].length]));
 let html='<div class="unified-search-results"><button type="button" class="text-link search-back" data-search-back>'+icon('chevron-left')+' 돌아가기</button>';
 if(tab==='tracks')html+=songCorrectionNotice(d);
 if(d.recommended?.length)html+='<section class="listening-home-v2 home-content-refresh search-recommendations" aria-label="추천 검색결과">'+section('추천 검색결과')+'<div class="home-music-grid search-recommendation-shelf" tabindex="0" aria-label="추천 검색결과 · 좌우로 이동">'+d.recommended.slice(0,6).map(homeCard).join('')+'</div></section>';
 html+='<div class="search-gradient-divider" aria-hidden="true"></div><section class="search-all-results" aria-label="전체 검색결과"><div class="section-heading search-results-heading"><h2>전체 검색결과</h2>'+`<span class="search-result-count" role="status">${number(counts[tab])}${tab==='tracks'?'곡':'개'}</span></div><nav class="tabs search-type-tabs" aria-label="검색 유형">`;
 html+=[['tracks','노래'],['artists','아티스트'],['producers','제작자'],['playlists','플레이리스트']].map(([key,label])=>{const params=new URLSearchParams(state.params);params.set('type',key);return `<a class="tab ${tab===key?'active':''}" ${tab===key?'aria-current="page"':''} href="#search${state.q?'/'+encodeURIComponent(state.q):''}?${esc(params)}">${label} <span>${number(counts[key])}</span></a>`;}).join('')+'</nav><div id="search-result-items">';
 html+=!d[tab].length?empty(AifectMessages.searchEmpty,'다른 검색어나 결과 탭을 선택해 보세요.','#discover','음악 발견하기'):tab==='tracks'?list(d.tracks):tab==='playlists'?collectionGrid(d.playlists):identityCards(d[tab],tab==='artists'?'artist':'producer');
 html+='</div>'+(tab==='tracks'&&d.has_more?'<button class="small-button" data-search-more>더 보기</button>':'')+'</section></div>';
 return {html,tracks:remember([...d.tracks,...(d.recommended||[])]),unifiedSearch:{state,tracks:d.tracks,offset:d.tracks.length}};
}
function bindUnifiedSearch(view){
 searchResizeCleanup?.();searchResizeCleanup=null;
 const back=document.querySelector('[data-search-back]');if(back)back.onclick=searchBack;
 const shelf=document.querySelector('.search-recommendation-shelf');
 if(shelf){
  // Reuse homeCard and its grid gap; fit six slots on PC and three on mobile.
  const resize=()=>{const columns=matchMedia('(max-width:800px)').matches?3:6,gap=parseFloat(getComputedStyle(shelf).columnGap)||0,width=(shelf.clientWidth-(columns-1)*gap)/columns;shelf.style.gridTemplateColumns=`repeat(6,${width}px)`;shelf.style.gridAutoColumns=width+'px';refreshSearchSkin();};
  const observer=new ResizeObserver(resize);observer.observe(shelf);resize();searchResizeCleanup=()=>observer.disconnect();
 }
 const more=document.querySelector('[data-search-more]');
 if(more&&view?.unifiedSearch){const state=view.unifiedSearch;more.onclick=async()=>{more.disabled=true;try{const query=searchQuery(state.state);query.set('offset',state.offset);const d=await api('/api/search?'+query);if(!more.isConnected)return;state.tracks.push(...d.tracks);state.offset+=d.tracks.length;remember(d.tracks);routeTracks=state.tracks;document.querySelector('#search-result-items').innerHTML=list(state.tracks);more.hidden=!d.has_more;icons();paintInteractions();}catch(e){toast(e.message);}finally{more.disabled=false;}};}
}

// Shared skin, applied only to search controls. Existing handlers, names, values,
// filtering, sort controls and IME composition remain on their original nodes.
function normalizeSearchInputs(root=document){
 const selector='input[type="search"],input[aria-label*="검색"],input[placeholder*="검색"],#global-search input,#search-form input[name="q"],#library-search,#playlist-filter';
 for(const input of root.querySelectorAll(selector)){
  if(input.type==='hidden'||input.hasAttribute('data-plain-search')||input.closest('.brand-search,.shop-item-search,.room-song-search,.song-share-search,.playlist-picker-search,.gift-compose-recipients,.upload-genre-search')||input.tagName!=='INPUT')continue;
  const parent=input.parentElement,single=parent.matches('#global-search,.discover-search,.aifect-search,.crew-discovery-search')&&parent.querySelectorAll('input:not([type="hidden"]),select').length===1;
  const shell=single?parent:document.createElement('span');
  if(!single){input.before(shell);shell.append(input);}
  shell.classList.add('brand-search');if(parent.matches('.discover-search'))shell.classList.add('brand-search-wide');
  shell.querySelector(':scope > i')?.remove();
  if(!shell.querySelector(':scope > svg'))shell.insertAdjacentHTML('afterbegin',icon('search'));
  const button=shell.querySelector(':scope > button');
  if(button){button.setAttribute('aria-label',button.getAttribute('aria-label')||'검색');button.innerHTML=icon('search-star');}
  else shell.insertAdjacentHTML('beforeend','<span class="search-sparkle" aria-hidden="true">'+icon('search-star')+'</span>');
 }
}
function markHorizontalScrollers(){
 for(const el of document.querySelectorAll('#main *,#dialog *,#global-search,.topbar .tabs')){
  if(el.matches('input,textarea,select,svg,svg *')||el.classList.contains('brand-horizontal-scroll'))continue;
  if(el.scrollWidth<=el.clientWidth+1)continue;
  const style=getComputedStyle(el);if(['auto','scroll'].includes(style.overflowX)){el.classList.add('brand-horizontal-scroll');if(el.scrollHeight<=el.clientHeight+1)el.classList.add('brand-horizontal-only');}
 }
}
let searchSkinFrame=0;
function refreshSearchSkin(){if(searchSkinFrame)return;searchSkinFrame=requestAnimationFrame(()=>{searchSkinFrame=0;normalizeSearchInputs();markHorizontalScrollers();});}
// Playback clocks and counters update text frequently; only structure changes
// require searching for new inputs and horizontal scrollers across the page.
new MutationObserver(changes=>{if(changes.some(c=>[...c.addedNodes,...c.removedNodes].some(n=>n.nodeType===1)))refreshSearchSkin();}).observe(document.body,{childList:true,subtree:true});
window.addEventListener('resize',refreshSearchSkin,{passive:true});refreshSearchSkin();

