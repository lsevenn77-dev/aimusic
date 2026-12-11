const moodOptions=AifectGenres.MOODS.map(m=>[m.id,m.name]);
const discoverHints=['오늘은 어떤 음악을 듣고 싶으신가요?','지금 기분에 어울리는 음악을 찾아볼까요?','마음을 다독여 줄 노래가 필요하신가요?','드라이브할 때 들을 음악을 찾아볼까요?','집중할 때 듣고 싶은 음악이 있으신가요?','새로운 취향을 찾아볼까요?','오늘의 에너지를 채워 줄 곡을 찾아보세요.','잠들기 전, 어떤 노래를 들어볼까요?'];
let discoverManifestPromise=null,discoverVisitHint='',discoverCleanup=null;
if(typeof window!=='undefined')window.addEventListener('hashchange',()=>{if(!/^#discover(?:[/?]|$)/.test(location.hash))discoverVisitHint='';});
async function loadDiscoverManifest(readApi=api){
 if(!discoverManifestPromise)discoverManifestPromise=fetch('/assets/discover/discover-manifest.json').then(r=>{if(!r.ok)throw Error('발견 이미지를 불러오지 못했습니다.');return r.json();}).then(manifest=>{
  const missing=[...AifectGenres.GENRES.filter(name=>!manifest.genres.some(g=>g.name===name)).map(name=>'genre:'+name),...AifectGenres.MOODS.filter(m=>!manifest.moods.some(x=>x.id===m.id)).map(m=>'mood:'+m.id)];
  if(missing.length){console.error('Discover asset mapping missing',missing);throw Error('발견 이미지 연결 누락: '+missing.join(', '));}
  return manifest;
 }).catch(e=>{discoverManifestPromise=null;throw e;});
 return discoverManifestPromise;
}
function discoverLayoutHTML(manifest,selectedMood='',selectedGenre='전체',community={}){
 if(!discoverVisitHint)discoverVisitHint=discoverHints[Math.floor(Math.random()*discoverHints.length)];
 const order=['comfort','energy','romance','drive','focus','sleep','workout','meditation','nostalgia','rain','night','party'];
 const moodById=new Map(AifectGenres.MOODS.map(m=>[m.id,m]));
 const genreByName=new Map(manifest.genres.map(g=>[g.name,g]));
 const communityLinks=(items,key)=>items?.length?`<div class="inline-actions discover-user-classifications">${items.map(([id,label])=>`<a class="small-button" href="#search?${key}=${encodeURIComponent(id)}">${esc(label)}</a>`).join('')}</div>`:'';
 const shortcuts=[['charts','chart','인기 차트',''],['karaoke/duets','mic','함께 부르기','듣고, 직접 부르고'],['community/covers','users','커버곡 둘러보기','같은 곡, 다른 목소리'],['collections','library','추천 플레이리스트','취향을 나누는 선곡']];
 return `<div class="discover-photo-layout"><form id="search-form" class="discover-search" role="search">${icon('search')}<input type="search" name="q" aria-label="곡, 아티스트, 제작자 검색" placeholder="${esc(discoverVisitHint)}" maxlength="100"><button type="submit" aria-label="음악 검색">${icon('sparkles')}</button></form>
 <nav class="discover-shortcuts" aria-label="음악 즐기기">${shortcuts.map(([route,symbol,title,subtitle])=>`<a href="#${route}">${icon(symbol)}<span><strong>${title}</strong>${subtitle?`<small>${subtitle}</small>`:''}</span>${icon('chevron')}</a>`).join('')}</nav>
 <section class="discover-moods" aria-labelledby="discover-moods-title"><header class="discover-section-heading"><h2 id="discover-moods-title">오늘, 어떤 기분인가요?</h2><button type="button" data-discover-moods-toggle aria-controls="discover-mood-track">더 둘러보기 ${icon('chevron')}</button></header>
 <div class="discover-carousel"><button type="button" class="discover-prev" data-discover-scroll="-1" aria-label="이전 기분">${icon('chevron')}</button><div id="discover-mood-track" class="discover-mood-track" tabindex="0" aria-label="기분 목록 · 좌우로 이동">${order.map(id=>{const m=moodById.get(id),asset=manifest.moods.find(x=>x.id===id);return `<a class="discover-mood-card" href="#search?mood=${encodeURIComponent(id)}" ${selectedMood===id?'aria-current="page"':''} title="${esc(m.name)}"><img src="${esc(asset.file)}" alt="" draggable="false" decoding="async"><span>${icon(m.symbol)}<strong>${esc(m.name)}</strong></span></a>`;}).join('')}</div><button type="button" class="discover-next" data-discover-scroll="1" aria-label="다음 기분">${icon('chevron')}</button><div class="discover-scroll-progress" aria-hidden="true"><span></span></div></div></section>
 ${communityLinks(community.custom_moods?.map(m=>[m.id,m.name]),'mood')}
 <section class="discover-genres" aria-labelledby="discover-genres-title"><header class="discover-section-heading"><h2 id="discover-genres-title">장르 둘러보기</h2><button type="button" data-discover-genres-toggle aria-expanded="false" aria-controls="discover-genre-grid">전체 보기 ${icon('chevron')}</button></header><div id="discover-genre-grid" class="discover-genre-grid">${AifectGenres.GENRES.map((name,i)=>`<a class="discover-genre-card" href="#search?genre=${encodeURIComponent(name)}" title="${esc(name)}" ${selectedGenre===name?'aria-current="page"':''} ${i>=20?'data-discover-extra hidden':''}><img src="${esc(genreByName.get(name).file)}" alt="" loading="lazy" decoding="async" draggable="false"><span><small>EXPLORE MUSIC</small><strong>${esc(name)}</strong></span>${icon('chevron')}</a>`).join('')}</div>${communityLinks(community.custom_genres?.map(name=>[name,name]),'genre')}</section></div>`;
}
function bindDiscover(){
 discoverCleanup?.();discoverCleanup=null;
 const root=document.querySelector('.discover-photo-layout');if(!root)return;
 const track=root.querySelector('.discover-mood-track'),moodToggle=root.querySelector('[data-discover-moods-toggle]'),genreToggle=root.querySelector('[data-discover-genres-toggle]');
 const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 const toggleLabel=(button,expanded)=>{button.setAttribute('aria-expanded',String(expanded));button.innerHTML=(expanded?'접기':'전체 보기')+' '+icon('chevron');};
 moodToggle.onclick=()=>{track.scrollTo({left:track.scrollWidth,behavior:reduced?'instant':'smooth'});};
 genreToggle.onclick=()=>{const expanded=genreToggle.getAttribute('aria-expanded')!=='true';root.querySelectorAll('[data-discover-extra]').forEach(card=>card.hidden=!expanded);toggleLabel(genreToggle,expanded);};
 const update=()=>{const max=track.scrollWidth-track.clientWidth;root.querySelector('[data-discover-scroll="-1"]').disabled=track.scrollLeft<=1;root.querySelector('[data-discover-scroll="1"]').disabled=max<=0||track.scrollLeft>=max-1;const progress=root.querySelector('.discover-scroll-progress span'),ratio=Math.min(1,track.clientWidth/Math.max(1,track.scrollWidth));progress.style.width=ratio*100+'%';progress.style.marginLeft=(max>0?track.scrollLeft/max*(1-ratio)*100:0)+'%';};
 root.querySelectorAll('[data-discover-scroll]').forEach(b=>b.onclick=()=>track.scrollBy({left:Number(b.dataset.discoverScroll)*track.clientWidth*.8,behavior:reduced?'instant':'smooth'}));
 track.addEventListener('scroll',update,{passive:true});
 track.onkeydown=e=>{if(e.target!==track||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();track.scrollTo({left:e.key==='Home'?0:e.key==='End'?track.scrollWidth:track.scrollLeft+(e.key==='ArrowRight'?1:-1)*182,behavior:reduced?'instant':'smooth'});};
 // Touch uses native momentum scrolling. Mouse drag does not turn into a filter click.
 let drag=null,suppressClick=false;
 track.onpointerdown=e=>{if(e.pointerType!=='mouse'||e.button!==0||root.querySelector('.discover-moods').classList.contains('is-expanded'))return;drag={x:e.clientX,left:track.scrollLeft,id:e.pointerId};suppressClick=false;};
 track.onpointermove=e=>{if(!drag)return;const dx=e.clientX-drag.x;if(Math.abs(dx)>6&&!suppressClick){suppressClick=true;track.setPointerCapture(drag.id);track.classList.add('is-dragging');}if(suppressClick){e.preventDefault();track.scrollLeft=drag.left-dx;}};
 const release=()=>{if(drag&&track.hasPointerCapture(drag.id))track.releasePointerCapture(drag.id);drag=null;track.classList.remove('is-dragging');};
 track.onpointerup=release;track.onpointercancel=release;track.onpointerleave=()=>{if(!suppressClick)drag=null;};
 track.addEventListener('click',e=>{if(suppressClick){e.preventDefault();e.stopPropagation();suppressClick=false;}},true);
 const observer=new ResizeObserver(update);observer.observe(track);update();
 discoverCleanup=()=>{observer.disconnect();window.removeEventListener('hashchange',release);};
 window.addEventListener('hashchange',release,{once:true});
}
let collectionSearch='',collectionSort='recent',collectionFilter='all';
function playlistImageURL(p){return p.image_version?'/media/playlist/'+encodeURIComponent(p.id)+'/image?v='+encodeURIComponent(p.image_version):'';}
function playlistArt(p,cls='collection-art'){if(p.image_version)return '<div class="'+cls+' collage collage-1 playlist-custom-art"><img src="'+esc(playlistImageURL(p))+'" alt="'+esc(p.name)+' 플레이리스트 이미지" loading="lazy" decoding="async"></div>';const covers=p.covers||[];return `<div class="${cls} collage collage-${Math.min(covers.length,4)}">${covers.length?covers.map(t=>cover(t,'collection-tile')).join(''):`<span>${icon('list')}</span>`}</div>`;}
function collectionCard(p,layout='grid'){
 if(p.unavailable)return `<article class="mybox-card"><strong>이용할 수 없는 플레이리스트</strong><button class="small-button" data-playlist-save="${esc(p.id)}" aria-pressed="true">저장 취소</button></article>`;
 const owned=me?.id===p.user_id;
 const actions=globalThis.AifectUnifiedPlaylists ? unifiedPlaylistActions(p,owned) : `<div class="collection-card-actions"><a href="#playlist/${p.id}" aria-label="${esc(p.name)} 열기">열기</a>${owned?`<button class="text-link" data-edit-playlist="${p.id}">설정</button>`:`<button class="text-link" data-playlist-fork="${p.id}">편집</button><button class="text-link" data-playlist-save="${p.id}" aria-pressed="${!!p.saved}">${p.saved?'저장됨':'저장'}</button>`}<small class="ml-playlist-status" aria-label="${p.is_public?'공개':'비공개'}${p.saved?' · 저장한 목록':''}">${icon(p.is_public?'share':'lock')}${p.saved?icon('bookmark'):''}<span>${p.is_public?'공개':'비공개'}</span></small></div>`;
 if(layout==='horizontal')return homePlaylistCard(p,null,{compact:true,footer:actions});
 return `<article class="collection-card"><a href="#playlist/${p.id}" class="collection-main">${playlistArt(p)}<span class="collection-kind">${owned?'내 플레이리스트 · '+playlistOwnerNickname(p):playlistOwnerNickname(p)+'의 선곡'}</span><h2>${esc(p.name)}</h2><p>${esc(p.description||'좋아하는 음악을 모은 플레이리스트')}</p><small>${p.tracks}곡 · ${p.is_public?'공개':'비공개'}</small></a>${actions}</article>`;
}
function collectionGrid(items,message='아직 플레이리스트가 없습니다'){return items.length?`<div class="collection-grid">${items.map(collectionCard).join('')}</div>`:empty(message,'좋아하는 음악을 모아 나만의 플레이리스트를 만들어 보세요.','#library/playlists','내 보관함');}
// Shared only by home and public recommendations. Library cards keep their compact layout.
function recommendedPlaylistCard(p){
 const id=esc(p.id),name=esc(p.name),owner=esc(p.owner_name||'');
 const preview=(p.covers||[]).slice(0,3),total=Number(p.tracks)||0,extra=Math.max(0,total-preview.length);

 return `<article class="public-playlist-card" data-public-playlist="${id}">
  <a class="public-playlist-main" href="#playlist/${id}" aria-label="${name} 상세">
   ${playlistArt(p,'public-playlist-cover')}
   <div class="public-playlist-info"><h2 class="public-playlist-name" title="${name}">${name}</h2>
    ${p.description?`<p class="public-playlist-description" title="${esc(p.description)}">${esc(p.description)}</p>`:''}
    <ol class="public-playlist-preview" aria-label="수록곡 미리보기">${preview.map((t,i)=>`<li title="${esc(t.title)}${t.artist?' · '+esc(t.artist):''}"><span class="public-playlist-index">${String(i+1).padStart(2,'0')}</span><span class="public-playlist-song">${esc(t.title)}</span><span class="public-playlist-artist">${t.kind==='cover'?trackPerformers(t):trackNickname(t)}</span></li>`).join('')}</ol>
    ${extra?`<p class="public-playlist-extra">외 ${number(extra)}곡</p>`:''}
   </div>
  </a>
  <div class="public-playlist-footer"><span class="public-playlist-owner" title="${owner}">${icon('user')}<span>${playlistOwnerNickname(p)}</span></span>
   <span class="public-playlist-stats">${number(total)}곡 수록</span>
  </div>
 </article>`;
}
function recommendedPlaylistGrid(items,message){return items.length?`<div class="public-playlist-grid">${items.map(recommendedPlaylistCard).join('')}</div>`:empty(message,'좋아하는 음악을 모아 나만의 플레이리스트를 만들어 보세요.','#library/playlists','내 보관함');}
let collectionSearchResize=null;
function alignCollectionSearchHeight(form){
 collectionSearchResize?.disconnect();
 const trigger=window.AifectDropdown?.mount(form.elements.sort)?.button;
 if(!trigger)return;
 const sync=()=>{
  if(!form.isConnected){collectionSearchResize?.disconnect();return;}
  const height=trigger.getBoundingClientRect().height;
  if(height>0)form.style.setProperty('--collection-control-height',height+'px');
 };
 collectionSearchResize=new ResizeObserver(sync);collectionSearchResize.observe(trigger);sync();
}
if(typeof window!=='undefined')window.addEventListener('hashchange',()=>collectionSearchResize?.disconnect());
function discoveryTabs(active){return `<div class="tabs explorer-tabs">${[['','추천'],['themes','기분·활동'],['genres','장르'],['following','팔로잉 신곡']].map(([id,label])=>`<a class="tab ${active===id?'active':''}" href="#discover${id?'/'+id:''}">${label}</a>`).join('')}<a class="tab" href="#collections">추천 플레이리스트</a></div>`;}
function moodCards(moods,selected=''){return `<div class="mood-grid">${moods.map((m,i)=>`<a class="mood-card mood-${i} ${selected===m.id?'selected':''}" href="#discover/mood?m=${m.id}" ${selected===m.id?'aria-current="page"':''}><span aria-hidden="true">${icon(m.symbol||'music')}</span><strong>${esc(m.name)}</strong><small>${esc(m.caption)}</small><em>${m.count}곡</em></a>`).join('')}</div>`;}
async function explorerView(base,param,raw,embedded=false,readApi=api){
 if(base==='mybox')return myBoxView(param,raw,readApi);
 if(base==='member'){const d=await readApi('/api/members/'+encodeURIComponent(param));return {html:listenerProfileHTML(d.profile)};}
 const params=new URLSearchParams(raw.split('?')[1]||'');
 if(base==='membership'){const [,billing]=await Promise.all([me?refreshLibrary(false,readApi):null,readApi('/api/billing/status').catch(()=>undefined)]);return {html:membershipHTML(billing)};}
 if(base==='discover'){
  const active=param==='mood'?'themes':genres.includes(decodeURIComponent(param||''))?'genres':param||'',mood=params.get('m')||'',genre=params.get('g')||(genres.includes(decodeURIComponent(param||''))?decodeURIComponent(param):'전체');
  // Preserve old bookmarked filters while all new cards use the unified route.
  if(mood||genre!=='전체'){
   const target='#search?'+new URLSearchParams(mood?{mood}:{genre});
   history.replaceState(history.state,'',target);
   return explorerView('search','',target.slice(1),false,readApi);
  }
  const [manifest,taxonomy]=await Promise.all([loadDiscoverManifest(readApi),readApi('/api/music-taxonomy').catch(()=>({}))]);
  const shell=discoverLayoutHTML(manifest,'','전체',taxonomy);
  if(active!=='following')return {html:shell,tracks:[],discoverPage:true};
  if(!me){returnRoute=location.hash;return {discoverPage:true,html:shell+heading('팔로잉 신곡')+gate()};}
  const d=await readApi('/api/discovery?following=1');
  return {html:shell+section('팔로우한 창작자의 새 음악')+grid(d.tracks),tracks:d.tracks,discoverPage:true};
 }
 if(base==='collections'){
  const q=params.get('q')||'',sort='recent',d=await readApi('/api/playlists?'+new URLSearchParams({q,sort,limit:20,offset:params.get('offset')||0}));
  return {html:`<section class="recommended-playlists listening-home-v2 home-content-refresh" aria-labelledby="recommended-playlists-title"><h1 id="recommended-playlists-title">추천 플레이리스트</h1><form id="collection-search" class="explorer-toolbar" role="search"><input name="q" aria-label="추천 플레이리스트 검색" placeholder="제목, 소개, 만든 사람 검색" value="${esc(q)}" maxlength="100"><select data-dropdown="md" name="sort" aria-label="추천 플레이리스트 정렬"><option value="recent" ${sort==='recent'?'selected':''}>최신순</option></select><button class="primary-button">검색</button></form>`+recommendedPlaylistGrid(d.playlists,q?AifectMessages.searchEmpty:'아직 공개된 플레이리스트가 없습니다.')+`<nav class="inline-actions" aria-label="플레이리스트 페이지">${Number(params.get('offset'))>0?`<a class="small-button" href="#collections?${new URLSearchParams({q,offset:Math.max(0,Number(params.get('offset'))-20)})}">이전</a>`:''}${d.nextOffset!=null?`<a class="small-button" href="#collections?${new URLSearchParams({q,offset:d.nextOffset})}">다음</a>`:''}</nav></section>`};
 }
 if(base==='search')return unifiedSearchView(param,raw,readApi);
 if(base==='library'){
  if(!me){returnRoute=location.hash;return {html:gate()};}await refreshLibrary(false,readApi);const tab=param||'likes';
  let html=(embedded?'':heading('내 보관함','좋아하는 음악을 모으고, 오늘의 기분대로 들어보세요.'))+libraryTabs(tab);
  if(tab==='playlists')html+=playlistQuotaHTML()+`<div class="inline-actions playlist-actions"><button class="primary-button" id="new-playlist">${icon('plus')} 플레이리스트 만들기</button><button class="small-button" data-order-collections>목록 순서 편집</button><a class="text-link" href="#collections">다른 사람의 플레이리스트 찾기</a></div><div class="explorer-toolbar"><input id="library-search" aria-label="내 플레이리스트 검색" placeholder="내 보관함에서 검색" value="${esc(collectionSearch)}"><select data-dropdown="md" id="library-sort" aria-label="내 플레이리스트 정렬">${[['custom','내 순서'],['name','이름순'],['recent','최신순']].map(([k,v])=>`<option value="${k}" ${collectionSort===k?'selected':''}>${v}</option>`).join('')}</select></div><div id="library-collections">${filteredCollections()}</div>`;
  else if(tab==='artists'||tab==='producers')html+=identityCards(library.follows.filter(f=>f.kind===(tab==='artists'?'artist':'producer')).map(f=>({...f,id:f.target_id})),tab==='artists'?'artist':'producer');
  else html+=libraryOverviewHTML();
  return {html,tracks:tab==='likes'?library.likes:[]};
 }
 if(base==='playlist'){
 const d=await readApi('/api/playlists/'+param),p=d.playlist,owned=me?.id===p.user_id;
  if(globalThis.AifectUnifiedPlaylists&&Array.isArray(d.items))return unifiedPlaylistDetail(d,owned);
  return {html:`<a class="text-link" href="#${owned?'library/playlists':'collections'}">← ${owned?'내 보관함':'추천 플레이리스트'}</a><section class="collection-hero">${playlistArt(p)}<div><span class="eyebrow">${p.is_public?'PUBLIC PLAYLIST':'PRIVATE PLAYLIST'}</span><h1>${esc(p.name)}</h1><p class="collection-description">${esc(p.description||'좋아하는 음악을 모아 나누는 나만의 선곡')}</p><p class="field-help">${playlistOwnerNickname(p)} · ${d.tracks.length}곡 · ${time(p.duration)}</p><div class="inline-actions playlist-actions"><button class="primary-button" data-play-all ${d.tracks.length?'':'disabled'}>전체 재생 ${icon('ui-play-action')}</button>${owned?`<button class="small-button" data-pick-playlist="${p.id}">곡 추가</button><button class="small-button" data-order-playlist="${p.id}">곡 순서 편집</button><button class="small-button" data-edit-playlist="${p.id}">이미지 · 목록 설정</button><button class="text-link" data-delete-playlist="${p.id}">삭제</button>`:''}${!owned?`<button class="small-button" data-playlist-save="${p.id}" aria-pressed="${!!p.saved}">${p.saved?'저장됨':'저장'}</button>${p.saved?`<button class="small-button" data-playlist-fork="${p.id}">편집</button>`:''}`:''}${p.is_public?'<button class="small-button" data-share>링크 복사</button>':''}</div></div></section><div class="explorer-toolbar"><input id="playlist-filter" aria-label="플레이리스트 안에서 곡 검색" placeholder="이 플레이리스트에서 곡 검색"></div><div id="playlist-song-list">${list(d.tracks,owned?p.id:null)}</div>`,tracks:d.tracks,playlist:p};
 }
 return null;
}
function filteredCollections(){const items=(library.collections||library.playlists).filter(p=>(collectionFilter==='all'||(collectionFilter==='mine')===(p.user_id===me.id))&&(p.name+' '+p.description+' '+p.owner_name).toLowerCase().includes(collectionSearch.toLowerCase()));if(collectionSort==='name')items.sort((a,b)=>a.name.localeCompare(b.name,'ko'));if(collectionSort==='recent')items.sort((a,b)=>b.created-a.created);return collectionGrid(items,'조건에 맞는 플레이리스트가 없습니다.');}
function bindExplorer(view){
 if(view?.discoverPage)bindDiscover();else{discoverCleanup?.();discoverCleanup=null;}
 if($('#collection-search')){const form=$('#collection-search');alignCollectionSearchHeight(form);form.onsubmit=e=>{e.preventDefault();location.hash='collections?'+new URLSearchParams(new FormData(form));};form.elements.sort.onchange=()=>form.requestSubmit();}
 for(const [id,key] of [['library-search','search'],['library-filter','filter'],['library-sort','sort']]){const el=$('#'+id);if(el)el.oninput=()=>{if(key==='search')collectionSearch=el.value;else if(key==='filter')collectionFilter=el.value;else collectionSort=el.value;$('#library-collections').innerHTML=filteredCollections();if(typeof rememberLibraryFilters==='function')rememberLibraryFilters();};}
 if(view?.playlistItems){bindUnifiedPlaylistDetail(view);return;}
 if($('#playlist-filter'))$('#playlist-filter').oninput=e=>{const q=e.target.value.toLowerCase(),items=routeTracks.filter(t=>(t.title+' '+t.artist+' '+t.producer).toLowerCase().includes(q));$('#playlist-song-list').innerHTML=items.length?list(items,view?.playlist?.user_id===me?.id?view.playlist.id:null):'<p class="empty-inline">이 목록에 일치하는 곡이 없습니다.</p>';};
}
async function orderCollections(){const ticket=renderId;if(!me)return askLogin();await refreshLibrary();let items=[...library.collections];if(items.length<2)return toast('두 개 이상의 목록을 모으면 순서를 편집할 수 있습니다.');if(ticket!==renderId)return;dialog(`<h2>플레이리스트 목록 순서</h2><p>현재 불러온 최대 20개 목록의 순서를 정합니다. 나머지 목록의 순서는 유지됩니다.</p><form id="collections-order"><div class="playlist-order-rows" id="collections-order-rows"></div><button class="primary-button">목록 순서 저장</button><p class="form-error" role="alert"></p></form>`);const root=$('#collections-order-rows'),paint=()=>root.innerHTML=items.map((p,i)=>`<div data-list-row class="playlist-order-row"><span>${i+1}</span><div><strong>${esc(p.name)}</strong></div><button type="button" class="list-action small-button" data-collection-move="${i}" data-dir="-1" title="${esc(p.name)} 위로" aria-label="${esc(p.name)} 위로" ${i===0?'disabled':''}>↑</button><button type="button" class="list-action small-button" data-collection-move="${i}" data-dir="1" title="${esc(p.name)} 아래로" aria-label="${esc(p.name)} 아래로" ${i===items.length-1?'disabled':''}>↓</button></div>`).join('');paint();root.onclick=e=>{const b=e.target.closest('[data-collection-move]');if(!b||b.disabled)return;items=AifectQueue.moveTrack(items,Number(b.dataset.collectionMove),Number(b.dataset.dir));paint();};const form=$('#collections-order');form.onsubmit=busyForm(form,async()=>{await api('/api/library/playlists/order','PUT',{playlist_ids:items.map(p=>p.id)});$('#dialog').close();collectionSort='custom';await render();toast('보관함의 목록 순서를 저장했습니다.');});}

async function trackPicker(pid){const ticket=renderId;
 if(globalThis.AifectUnifiedPlaylists)return unifiedPlaylistEditor({id:pid,find:true});
 if(!me)return askLogin();const d=await api('/api/playlists/'+pid);await refreshLibrary();const members=new Set(d.tracks.map(t=>t.id)),chosen=new Map();let items=(await api('/api/playlists/candidates?source=likes')).tracks.filter(AifectPlaylist.isPlaylistEligibleTrack),token=0;
 if(ticket!==renderId)return;dialog(`<h2>플레이리스트에 곡 추가</h2><p>${esc(d.playlist.name)}에 담을 곡을 선택하세요.</p><div class="tabs"><button type="button" class="tab active" data-picker-source="likes">좋아요</button><button type="button" class="tab" data-picker-source="history">최근 들은 곡</button><button type="button" class="tab" data-picker-source="search">검색</button></div><form id="picker-search" class="explorer-toolbar" hidden><input name="q" aria-label="추가할 곡 검색" placeholder="곡이나 아티스트 검색" maxlength="100"><button class="small-button">검색</button></form><form id="picker-add"><div class="likes-track-picker" id="picker-tracks"></div><button class="primary-button" id="picker-submit">선택한 곡 담기 (0)</button><p class="form-error" role="alert"></p></form>`);
 const root=$('#picker-tracks'),paint=()=>{root.innerHTML=items.length?items.map(t=>`<label data-list-row class="likes-pick-row"><input type="checkbox" value="${t.id}" ${members.has(t.id)?'disabled':chosen.has(t.id)?'checked':''}>${cover(t,'mini-cover')}<span><strong>${esc(t.title)}</strong><small>${esc(t.artist)}${members.has(t.id)?' · 이미 담긴 곡':''}</small></span></label>`).join(''):'<p class="empty-inline">선택할 곡이 없습니다. 검색에서 음악을 찾아보세요.</p>';};paint();
 root.onchange=e=>{const input=e.target.closest('input');if(!input)return;const t=items.find(t=>t.id===input.value);if(input.checked)chosen.set(t.id,t);else chosen.delete(input.value);$('#picker-submit').textContent=`선택한 곡 담기 (${chosen.size})`;};
 const select=async(source,q='')=>{const n=++token;try{const data=await api('/api/playlists/candidates?source='+encodeURIComponent(source)+'&q='+encodeURIComponent(q));if(n!==token||!root.isConnected)return;items=data.tracks.filter(AifectPlaylist.isPlaylistEligibleTrack);paint();if(source==='search')root.insertAdjacentHTML('afterbegin',songCorrectionNotice(data));}catch(e){if(root.isConnected)root.innerHTML=`<p class="form-error">${esc(e.message)}</p>`;}};
 document.querySelectorAll('[data-picker-source]').forEach(b=>b.onclick=()=>{document.querySelectorAll('[data-picker-source]').forEach(x=>x.classList.toggle('active',x===b));$('#picker-search').hidden=b.dataset.pickerSource!=='search';select(b.dataset.pickerSource);});$('#picker-search').onsubmit=e=>{e.preventDefault();select('search',new FormData(e.target).get('q'));};
 const form=$('#picker-add');form.onsubmit=busyForm(form,async()=>{if(!chosen.size)throw Error('담을 곡을 선택해 주세요.');for(const tid of chosen.keys()){await api(`/api/playlists/${pid}/tracks/${tid}`,'PUT');members.add(tid);chosen.delete(tid);}$('#dialog').close();await render();toast('선택한 곡을 플레이리스트에 담았습니다.');});
}

let queuePanelUI;
function updateQueueButton(){
 const count=$('#queue-count');if(count){count.textContent=number(queue.length);count.hidden=!queue.length;}
 queuePanelUI?.refresh();
}
function saveQueue(){updateQueueButton();if(hasNextInQueue())clearSimilarNext();try{const value=JSON.stringify({ids:queue,tracks:queue.map(id=>({id,title:trackMap.get(id)?.title,artist:trackMap.get(id)?.artist}))});sessionStorage.setItem('aifect-queue',value);localStorage.setItem('aifect-queue',value);}catch{}}
let trackMenuRequest=0;
async function trackMenu(tid,anchor=null,duetJoin=null){
 const t=trackMap.get(tid);if(!t)return;const id=esc(tid);
 const request=++trackMenuRequest,route=location.hash,account=me?.id;
 const pickOption=account&&typeof composerPickCandidate==='function'&&composerPickCandidate(t)?await composerPickMenuHTML(t):'';
 if(request!==trackMenuRequest||route!==location.hash||account!==me?.id||(anchor&&!anchor.isConnected))return;
 const row=(name,label,attrs,extra='')=>`<button type="button" class="track-option ${extra}" ${attrs}>${icon(name)}<span>${label}</span>${icon('chevron')}</button>`;
 const artistPage=hasArtist(t)?'artist/'+esc(t.artist_id):t.producer_id?'producer/'+esc(t.producer_id):'';
 const extraOptions=`${pickOption}
 ${duetJoin&&!duetJoin.getClientRects().length?`<a class="track-option" data-close-dialog href="${esc(duetJoin.getAttribute('href'))}">${icon('mic')}<span>듀엣 참여</span>${icon('chevron')}</a>`:''}`;
 const html=`<nav class="track-options" aria-label="곡 옵션">
 ${inApp?extraOptions:''}
 ${row('play','지금 재생',`data-play="${id}"`,'track-option-now')}
 ${row('next',inApp?'다음에 재생':'다음 곡으로 재생',`data-queue-insert="${id}" data-placement="next"`)}
 ${row('list','재생목록 맨 뒤에 추가',`data-queue-insert="${id}" data-placement="last"`)}
 ${inApp?'':'<hr class="track-option-separator">'}
 ${AifectPlaylist.isPlaylistEligibleTrack(t)?row('plus',inApp?'담기':'내 플레이리스트에 추가',`data-add="${id}"`):''}
 ${!inApp&&artistPage?`<a class="track-option" data-close-dialog href="#${artistPage}">${icon('user')}<span>아티스트 페이지</span>${icon('chevron')}</a>`:''}
 ${!inApp?row('share','공유하기',`data-share="${id}"`):''}
 ${inApp?'':extraOptions}
 ${row('heart',`<span data-track-like-label>${liked(tid)?'좋아요 해제':'좋아요'}</span>`,`data-like="${id}" aria-pressed="${liked(tid)}"`)}
 ${inApp&&anchor?row('share','공유하기',`data-share="${id}"`):''}
 ${giftButton(t,'track-option').replace('</button>',icon('chevron')+'</button>')}
 <a class="track-option" href="#song/${id}" data-close-dialog>${icon('info')}<span>곡 정보 · 가사 · 댓글</span>${icon('chevron')}</a>
 ${me?.id&&me.id===t.user_id?row('trash','곡 삭제',`data-delete-track="${id}" data-track-title="${esc(t.title)}" data-track-kind="${esc(t.kind)}"`,'track-option-delete'):''}
 ${t.user_id&&me?.id!==t.user_id?row('info','신고하기',`data-report-track="${id}"`,'support-report-button'):''}
 </nav>`;
 if(anchor)chartTrackPopover(html,anchor);else dialog(html);
 paintInteractions();
}
function chartTrackPopover(html,anchor){
 let menu=document.getElementById('chart-track-menu');
 if(!menu){menu=document.createElement('div');menu.id='chart-track-menu';menu.popover='auto';menu.className='chart-track-popover';document.body.append(menu);}
 menu._chartCleanup?.();
 if(menu.matches(':popover-open'))menu.hidePopover();
 menu.innerHTML=html;menu.style.visibility='hidden';
 anchor.setAttribute('aria-controls',menu.id);anchor.setAttribute('aria-expanded','true');
 menu.showPopover();
 const viewport=window.visualViewport,left=viewport?.offsetLeft||0,top=viewport?.offsetTop||0,width=viewport?.width||window.innerWidth,height=viewport?.height||window.innerHeight;
 menu.style.maxHeight=Math.max(80,height-16)+'px';menu.style.maxWidth=Math.max(80,width-16)+'px';
 const rect=anchor.getBoundingClientRect(),size=menu.getBoundingClientRect(),x=Math.max(left+8,Math.min(rect.right-size.width,left+width-size.width-8)),below=rect.bottom+6;
 const y=Math.max(top+8,Math.min(below+size.height<=top+height-8?below:rect.top-size.height-6,top+height-size.height-8));
 menu.style.left=x+'px';menu.style.top=y+'px';menu.style.visibility='';
 const close=()=>{if(menu.matches(':popover-open'))menu.hidePopover();cleanup();};
 const onScroll=e=>{if(!menu.contains(e.target))close();};
 const onToggle=e=>{if(e.newState==='closed')cleanup();};
 const cleanup=()=>{anchor.setAttribute('aria-expanded','false');window.removeEventListener('scroll',onScroll,true);window.removeEventListener('resize',close);window.removeEventListener('hashchange',close);menu.removeEventListener('toggle',onToggle);};
 menu._chartCleanup=cleanup;menu.addEventListener('toggle',onToggle);
 window.addEventListener('scroll',onScroll,true);window.addEventListener('resize',close);window.addEventListener('hashchange',close,{once:true});
 menu.onclick=e=>{if(e.target.closest('a,button'))close();};
 menu.onkeydown=e=>{
  if(e.key==='Escape'){e.preventDefault();close();anchor.focus();}
  if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();const items=[...menu.querySelectorAll('a,button')],index=items.indexOf(document.activeElement);items[e.key==='Home'?0:e.key==='End'?items.length-1:(index+(e.key==='ArrowDown'?1:items.length-1))%items.length]?.focus();}
 };
 menu.querySelector('button,a')?.focus();
}
// Native dialog keeps ESC and focus trapping. Backdrop dismissal is scoped to this menu.
$('#dialog').addEventListener('click',event=>{
 const modal=event.currentTarget;if(event.target!==modal||!modal.querySelector('.track-options'))return;
 const rect=modal.getBoundingClientRect();
 if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)modal.close();
});
function initQueuePanel(){
 const queuePanel=$('#queue-panel'),queueDrawer=$('#queue-drawer'),queueList=$('#editable-queue');
 const queueToggle=$('#queue-toggle'),queueScroll=queuePanel.querySelector('.queue-list-scroll'),queueClose=queuePanel.querySelector('.queue-close');
 const queueBackdrop=queueDrawer.querySelector('.queue-backdrop');
 const queuePlayer=$('.player'),queueTimeline=queuePlayer.querySelector('.timeline'),queueExtension=$('#player-extension');
 const queueShuffle=queuePanel.querySelector('[data-player-action="shuffle"]'),queueRepeat=queuePanel.querySelector('[data-player-action="repeat"]');
 const queueClear=queuePanel.querySelector('[data-clear-queue]'),queueSummary=$('#queue-summary');
 const autoplaySwitch=$('#queue-autoplay'),orderStatus=$('#queue-order-status');
 const openKey='aifect-queue-panel-open';
 let renderedIds=null,currentRow=null,blockedPageElements=[],drag=null,skipGripClick=false;

 function fitQueuePanel(){
  if(queuePanel.inert)return;
  if(!queuePlayer.getClientRects().length){queueDrawer.style.height='100%';return;}
  // Reserve the seek control and any expanded player controls above the bar.
  const playerTop=queuePlayer.getBoundingClientRect().top;
  const timelineTop=queueTimeline.getClientRects().length?queueTimeline.getBoundingClientRect().top:playerTop;
  queueDrawer.style.height=Math.max(0,Math.min(timelineTop,playerTop-queueExtension.offsetHeight))+'px';
 }
 function setQueuePanelOpen(open,moveFocus=false){
  if(open===!queuePanel.inert)return;
  if(open){
   // Leave the sidebar's breakpoint-managed inert state to the mobile menu.
   blockedPageElements=[$('.page-wrap'),$('#skip-content'),$('#menu-backdrop'),$('#page-scroll-top'),...$('#sidebar').children]
    .filter(el=>el&&!el.inert);
  }
  for(const el of blockedPageElements)el.inert=open;
  if(!open){blockedPageElements=[];clearDrag();}
  if(moveFocus){
   try{if(open)sessionStorage.setItem(openKey,'1');else sessionStorage.removeItem(openKey);}catch{}
   if(!open){
    const target=[queueToggle,$('#player-more'),$('#main')].find(el=>el?.getClientRects().length);
    target?.focus({preventScroll:true});
   }
  }
  queuePanel.inert=!open;
  queueToggle.setAttribute('aria-expanded',String(open));
  if(open){
   renderedIds=null;
   fitQueuePanel();refresh();paintQueueModes();
   if(moveFocus)queueClose.focus({preventScroll:true});
  }
 }
 function restoreQueuePanel(){
  let open;
  try{open=sessionStorage.getItem(openKey)==='1';}catch{return;}
  setQueuePanelOpen(open);
 }
 function paintQueueModes(){
  const repeatLabel=['반복 끔','전체 반복','한 곡 반복'][repeatMode];
  queueShuffle.setAttribute('aria-pressed',String(shuffle));
  queueShuffle.classList.toggle('is-active',shuffle);
  queueShuffle.querySelector('span').textContent=shuffle?'셔플 켜짐':'셔플 끔';
  queueRepeat.setAttribute('aria-label','반복 모드: '+repeatLabel);
  queueRepeat.classList.toggle('is-active',!!repeatMode);
  queueRepeat.querySelector('span').textContent=repeatLabel;
 }
 const queueArtist=track=>track.kind==='cover'?track.producer:track.artist&&track.artist!=='없음'?track.artist:track.producer||'';
 function queueRowEnd(id,title,active){
  if(active)return `<span class="queue-current-mark" aria-label="현재 선택한 곡">${icon('volume')}</span>`;
  return `<button type="button" data-remove-queue="${esc(id)}" aria-label="${esc(title)} 대기곡 제거" title="목록에서 제거">${icon('ui-minus',16)}</button>`;
 }
 function queueGrip(title){
  return `<button type="button" data-queue-grip aria-label="${esc(title)} 순서 변경" aria-describedby="queue-order-help" aria-keyshortcuts="ArrowUp ArrowDown" title="순서 변경">${icon('grip-vertical')}</button>`;
 }
 const firstWaiting=()=>queue.indexOf(current?.id)+1;
 function moveWaiting(from,to){
  const reordered=AifectQueue.moveWaitingTrack(queue,from,to,current?.id);
  if(reordered===queue)return false;
  const title=queueList.children[from].querySelector('strong').textContent;
  editTypedPlaylistQueue('move',queue[from],queue[to]);queue=reordered;saveQueue();
  orderStatus.textContent=`${title}, 대기곡 ${to-firstWaiting()+1}번째로 이동했습니다.`;
  return true;
 }
 function clearDrag(){
  if(!drag)return;
  const {handle,pointerId,frame,row,target,border}=drag;
  drag=null;cancelAnimationFrame(frame);
  row.classList.remove('is-dragging');target?.classList.remove(border);
  if(handle.hasPointerCapture(pointerId))handle.releasePointerCapture(pointerId);
 }
 function updateDragTarget(){
  const {from,y}=drag,{top,bottom}=queueScroll.getBoundingClientRect();
  const x=queueScroll.getBoundingClientRect().left+18;
  const hit=document.elementFromPoint(x,Math.max(top+1,Math.min(y,bottom-1)))?.closest('.queue-edit-row');
  const index=hit&&queueList.contains(hit)?Array.prototype.indexOf.call(queueList.children,hit):queue.length-1;
  const to=Math.max(firstWaiting(),index);
  if(to===drag.to)return;
  drag.target?.classList.remove(drag.border);
  drag.to=to;drag.target=to===from?null:queueList.children[to];
  drag.border=to<from?'queue-drop-before':'queue-drop-after';
  drag.target?.classList.add(drag.border);
 }
 function stepDrag(){
  if(!drag)return;
  const {top,bottom}=queueScroll.getBoundingClientRect();
  const edge=Math.min(56,(bottom-top)/3),speed=16;
  if(drag.y<top+edge)queueScroll.scrollTop-=speed*Math.min(1,(top+edge-drag.y)/edge);
  else if(drag.y>bottom-edge)queueScroll.scrollTop+=speed*Math.min(1,(drag.y-bottom+edge)/edge);
  updateDragTarget();drag.frame=requestAnimationFrame(stepDrag);
 }
 queueList.addEventListener('pointerdown',event=>{
  const handle=event.target.closest('[data-queue-grip]');
  if(!handle||drag||!event.isPrimary||event.button!==0)return;
  skipGripClick=false;
  const row=handle.closest('.queue-edit-row'),from=Array.prototype.indexOf.call(queueList.children,row);
  event.preventDefault();event.stopPropagation();
  handle.focus({preventScroll:true});handle.setPointerCapture(event.pointerId);
  row.classList.add('is-dragging');drag={handle,row,from,to:from,pointerId:event.pointerId,y:event.clientY,started:false};
 });
 queueList.addEventListener('pointermove',event=>{
  if(drag?.pointerId!==event.pointerId)return;
  event.stopPropagation();
  if(!drag.started&&Math.abs(event.clientY-drag.y)<4)return;
  drag.y=event.clientY;
  if(!drag.started){drag.started=true;stepDrag();}
 });
 queueList.addEventListener('pointerup',event=>{
  if(drag?.pointerId!==event.pointerId)return;
  event.preventDefault();event.stopPropagation();
  const bounds=queueScroll.getBoundingClientRect();
  if(drag.started){drag.y=event.clientY;updateDragTarget();}
  skipGripClick=drag.started;
  const {from,to}=drag;clearDrag();
  if(event.clientX>=bounds.left&&event.clientX<=bounds.right)moveWaiting(from,to);
 });
 for(const name of ['pointercancel','lostpointercapture'])queueList.addEventListener(name,event=>{
  if(drag?.pointerId===event.pointerId)clearDrag();
 });
 queueList.addEventListener('click',event=>{
  const handle=event.target.closest('[data-queue-grip]');
  if(!handle)return;
  event.preventDefault();event.stopPropagation();
  if(event.detail&&skipGripClick)return;
  const row=handle.closest('.queue-edit-row'),id=row.querySelector('[data-queue-play]').dataset.queuePlay;
  const position=queue.indexOf(id)-firstWaiting()+1,last=queue.length-firstWaiting();
  if(last<2)return;
  dialog(`<h2>대기곡 순서 변경</h2><p>${esc(row.querySelector('strong').textContent)}</p>
   <form id="queue-move-form">${formField('대기 순서','position','number',position,`min="1" max="${last}" step="1" required`)}
   <button type="submit" class="primary-button">이동</button></form>`);
  $('#queue-move-form').onsubmit=event=>{
   event.preventDefault();
   const from=queue.indexOf(id),to=firstWaiting()+Number(event.currentTarget.elements.position.value)-1;
   $('#dialog').close();
   moveWaiting(from,to);
   queueList.children[queue.indexOf(id)]?.querySelector('[data-queue-grip]')?.focus();
  };
 });
 queueList.addEventListener('keydown',event=>{
  const handle=event.target.closest('[data-queue-grip]');
  if(!handle)return;
  if(event.key==='Escape'&&drag){event.stopPropagation();clearDrag();return;}
  if(!['ArrowUp','ArrowDown'].includes(event.key))return;
  event.preventDefault();event.stopPropagation();clearDrag();
  const from=Array.prototype.indexOf.call(queueList.children,handle.closest('.queue-edit-row'));
  if(moveWaiting(from,from+(event.key==='ArrowUp'?-1:1)))document.activeElement.scrollIntoView({block:'nearest'});
 });
 function renderQueueRows(activeIndex){
  const focused=document.activeElement;
  const focusedRow=queueList.contains(focused)?focused.closest('.queue-edit-row'):null;
  const focusedId=focusedRow?.querySelector('[data-queue-play]').dataset.queuePlay;
  queueList.innerHTML=queue.length?queue.map((tid,i)=>{
   const t=trackMap.get(tid)||{id:tid,title:'음악'},active=i===activeIndex;
   const title=esc(t.title),artist=esc(queueArtist(t));
   return `<div data-list-row class="queue-edit-row ${active?'is-current':''}" ${active?'aria-current="true"':''}>
    <span class="queue-position">${i+1}</span>
    <button type="button" class="queue-title" data-queue-play="${esc(tid)}" aria-label="${title} 재생">
     <span class="queue-art">${cover(t,'mini-cover')}<span class="queue-play-hint">${icon('ui-play-action')}</span></span>
     <span class="queue-row-copy"><strong title="${title}">${title}</strong><small title="${artist}">${artist}</small>${active?'<span class="queue-playing-label"></span>':''}</span>
    </button>
    <div class="queue-row-tools">
     ${inApp?`<button type="button" data-move-queue="${i}" data-dir="-1" aria-label="${title} 위로 이동" title="위로 이동" ${i===0?'disabled':''}>${icon('ui-up',16)}</button>
     <button type="button" data-move-queue="${i}" data-dir="1" aria-label="${title} 아래로 이동" title="아래로 이동" ${i===queue.length-1?'disabled':''}>${icon('ui-down',16)}</button>`:i>activeIndex?queueGrip(t.title):''}
     ${queueRowEnd(tid,t.title,active)}
    </div>
   </div>`;
  }).join(''):`<div class="queue-empty"><strong>아직 담긴 곡이 없습니다.</strong><p>곡의 더보기에서 ‘${inApp?'다음에 재생':'다음 곡으로 재생'}’을 선택해 보세요.</p><a class="text-link" href="#discover">음악 둘러보기</a></div>`;
  if(focusedRow){
   const row=queueList.children[queue.indexOf(focusedId)];
   const move=focused.hasAttribute('data-queue-grip')?row?.querySelector('[data-queue-grip]'):focused.dataset.dir&&row?.querySelector('[data-dir="'+focused.dataset.dir+'"]:not(:disabled)');
   (move||row?.querySelector('.queue-title')||queueClose).focus({preventScroll:true});
  }
 }
 function paintQueueRowState(row,active){
  if(!row)return;
  const play=row.querySelector('.queue-title'),copy=play.querySelector('.queue-row-copy');
  const end=row.querySelector('.queue-row-tools').lastElementChild,restoreFocus=end===document.activeElement;
  row.classList.toggle('is-current',active);
  if(active){
   row.setAttribute('aria-current','true');
   copy.insertAdjacentHTML('beforeend','<span class="queue-playing-label"></span>');
  }else{
   row.removeAttribute('aria-current');copy.querySelector('.queue-playing-label')?.remove();
  }
  end.outerHTML=queueRowEnd(play.dataset.queuePlay,copy.querySelector('strong').textContent,active);
  if(restoreFocus)play.focus({preventScroll:true});
 }
 function refreshQueueTrackDetails(row){
  const track=trackMap.get(current.id);
  if(!track)return;
  const play=row.querySelector('.queue-title'),title=play.querySelector('strong'),artist=play.querySelector('small');
  const image=play.querySelector('.mini-cover img'),artwork=trackArtworkPath(track),credit=queueArtist(track)??'',name=track.title??'';
  if(image.getAttribute('src')!==artwork)image.setAttribute('src',artwork);
  if(title.textContent!==name){
   title.textContent=title.title=name;
   image.alt=(name||'작품')+' 커버';
   play.setAttribute('aria-label',name+' 재생');
   row.querySelector('[data-dir="-1"]')?.setAttribute('aria-label',name+' 위로 이동');
   row.querySelector('[data-dir="1"]')?.setAttribute('aria-label',name+' 아래로 이동');
  }
  if(artist.textContent!==credit)artist.textContent=artist.title=credit;
 }
 function paintQueuePlayingLabel(){
  const status=currentRow?.querySelector('.queue-playing-label');
  const label=audio.paused?'일시정지':'지금 재생 중';
  if(status&&status.textContent!==label)status.textContent=label;
 }
 function refresh(){
  if(queuePanel.inert)return;
  const activeIndex=queue.indexOf(current?.id),waiting=queue.length-(activeIndex<0?0:1);
  const summary='총 '+number(queue.length)+'곡 · 대기 '+number(waiting)+'곡';
  if(queueSummary.textContent!==summary)queueSummary.textContent=summary;
  if(!waiting&&document.activeElement===queueClear)queueClose.focus({preventScroll:true});
  queueClear.disabled=!waiting;
  const scrollTop=queueScroll.scrollTop;
  const rowsChanged=!renderedIds||queue.length!==renderedIds.length||queue.some((id,i)=>id!==renderedIds[i]);
  if(rowsChanged){
   clearDrag();
   renderQueueRows(activeIndex);renderedIds=queue.slice();
   currentRow=queueList.children[activeIndex]??null;
  }else{
   const nextRow=queueList.children[activeIndex]??null;
   if(nextRow!==currentRow){
    clearDrag();
    paintQueueRowState(currentRow,false);paintQueueRowState(nextRow,true);
    currentRow=nextRow;
    if(!inApp)[...queueList.children].forEach((row,index)=>{
     const handle=row.querySelector('[data-queue-grip]'),waiting=index>activeIndex;
     if(handle&&!waiting){if(handle===document.activeElement)row.querySelector('.queue-title').focus({preventScroll:true});handle.remove();}
     else if(!handle&&waiting)row.querySelector('.queue-row-tools').insertAdjacentHTML('afterbegin',queueGrip(row.querySelector('strong').textContent));
    });
   }
   if(currentRow)refreshQueueTrackDetails(currentRow);
  }
  paintQueuePlayingLabel();
  queueScroll.scrollTop=scrollTop;
 }

 queueToggle.onclick=()=>setQueuePanelOpen(true,true);
 queueClose.onclick=()=>setQueuePanelOpen(false,true);
 queueBackdrop.onpointerdown=event=>event.stopPropagation();
 queueBackdrop.onclick=event=>{event.stopPropagation();setQueuePanelOpen(false,true);};
 queueClear.onclick=()=>{editTypedPlaylistQueue('clear');queue=AifectQueue.clearWaiting(current?.id);saveQueue();};
 autoplaySwitch.setAttribute('aria-checked',String(autoContinueEnabled));
 autoplaySwitch.onclick=()=>{
  autoContinueEnabled=!autoContinueEnabled;clearSimilarNext();
  autoplaySwitch.setAttribute('aria-checked',String(autoContinueEnabled));
  saveResume();
 };
 const queueResize=new ResizeObserver(()=>{fitQueuePanel();refresh();});
 for(const node of [queuePlayer,queueTimeline,queueExtension])queueResize.observe(node);
 window.addEventListener('resize',fitQueuePanel);
 window.addEventListener('pageshow',event=>{if(event.persisted)restoreQueuePanel();});
 for(const event of ['play','pause'])audio.addEventListener(event,paintQueuePlayingLabel);
 for(const event of ['loadstart','emptied'])audio.addEventListener(event,refresh);
 document.addEventListener('click',e=>{
  if(queuePanel.inert)return;
  const path=e.composedPath();
  if(path.includes($('#shuffle'))||path.includes($('#repeat')))paintQueueModes();
 });
 document.addEventListener('DOMContentLoaded',restoreQueuePanel,{once:true});
 return {refresh};
}
function moodFieldHTML(tags=''){return `<fieldset class="mood-fields"><legend>이 음악은 언제 들으면 좋을까요?</legend><p class="field-help">선택한 분위기는 발견 화면에서 음악을 찾는 데 사용됩니다.</p><div class="mood-checks">${moodOptions.map(([id,label])=>`<label><input type="checkbox" data-mood-tag="${label}" ${tags.split(',').map(t=>t.trim()).includes(label)?'checked':''}><span>${label}</span></label>`).join('')}</div></fieldset>`;}
function bindMoodFields(){if(document.querySelector('.music-classification'))return;const input=document.querySelector('input[name="tags"]');if(!input)return;const field=document.createElement('div');field.innerHTML=moodFieldHTML(input.value);input.closest('label').after(field);field.onchange=()=>{const labels=moodOptions.map(x=>x[1]),other=input.value.split(',').map(t=>t.trim()).filter(t=>t&&!labels.includes(t)),chosen=[...field.querySelectorAll('input:checked')].map(x=>x.dataset.moodTag);input.value=[...other,...chosen].join(', ');};input.addEventListener('input',()=>field.querySelectorAll('input').forEach(c=>c.checked=input.value.split(',').map(t=>t.trim()).includes(c.dataset.moodTag)));}
document.addEventListener('click',async e=>{const b=e.target.closest('button,a');if(!b||b.disabled)return;try{
 if(b.dataset.recommendedPlaylist){const ticket=renderId,account=me?.id;b.disabled=true;const d=await api('/api/playlists/'+encodeURIComponent(b.dataset.recommendedPlaylist));if(ticket!==renderId||account!==me?.id||!b.isConnected)return;if(d.tracks?.length){remember(d.tracks);await play(d.tracks[0].id,d.tracks);if(me)api('/api/playlists/'+encodeURIComponent(b.dataset.recommendedPlaylist)+'/played','POST').catch(()=>{});}else toast('재생할 수 있는 공개곡이 없습니다.');}
 else if(b.hasAttribute('data-order-collections'))await orderCollections();
 else if(b.dataset.trackMenu)trackMenu(b.dataset.trackMenu,b.closest('.charts-final')?b:null,b.closest('.song-covers-panel .song-cover-row')?.querySelector('.song-cover-join'));
 else if(b.dataset.queuePlay)await play(b.dataset.queuePlay,null,0,null,{continueSimilar});
 else if(b.dataset.queueInsert){if(b.dataset.queueInsert===current?.id)return toast('지금 재생 중인 곡입니다.');if(queue.length>=500&&!queue.includes(b.dataset.queueInsert))return toast('현재 재생목록에는 최대 500곡까지 담을 수 있습니다.');editTypedPlaylistQueue(b.dataset.placement,b.dataset.queueInsert);queue=AifectQueue.insertTrack(queue,b.dataset.queueInsert,current?.id,b.dataset.placement);saveQueue();$('#dialog').close();toast(b.dataset.placement==='next'?'다음에 재생할 곡으로 담았습니다.':'재생목록 맨 뒤에 담았습니다.');}
 else if(b.hasAttribute('data-move-queue')){queue=AifectQueue.moveTrack(queue,Number(b.dataset.moveQueue),Number(b.dataset.dir));saveQueue();}
 else if(b.dataset.removeQueue){editTypedPlaylistQueue('remove',b.dataset.removeQueue);queue=AifectQueue.removeTrack(queue,b.dataset.removeQueue,current?.id);saveQueue();}
 else if(b.hasAttribute('data-close-dialog'))$('#dialog').close();
 }catch(err){toast(err.message);}finally{b.disabled=false;}});

try{const restored=AifectQueue.restoreQueue(sessionStorage.getItem('aifect-queue')||localStorage.getItem('aifect-queue'));queue=restored.ids;remember(restored.tracks);}catch{}

updateQueueButton();
