// Public cover discovery shares the Android ranking API and its KST periods.
const coverPeriods=[['today','오늘의 커버','오늘, 마음을 사로잡은 목소리','heart'],['week','주간 인기 커버','이번 주 함께 듣는 커버곡','chart'],['month','이달의 커버','한 달의 취향을 모아서','mic'],['all','명예의 전당','오래도록 사랑받는 목소리','sparkles']];
function coverRankOptions(raw=''){
 const q=new URLSearchParams(raw.split('?')[1]||'');
 return {period:coverPeriods.some(([key])=>key===q.get('period'))?q.get('period'):'today',kind:q.get('kind')==='singers'?'singers':'tracks',genre:genres.includes(q.get('genre'))?q.get('genre'):'전체',q:(q.get('q')||'').trim().slice(0,100),original_id:/^[\w-]{1,100}$/.test(q.get('original_id')||'')?q.get('original_id'):''};
}
function coverRankParams(options){const p=new URLSearchParams({period:options.period,kind:options.kind});if(options.genre!=='전체')p.set('genre',options.genre);if(options.q)p.set('q',options.q);if(options.original_id)p.set('original_id',options.original_id);return p;}
function coverRankHref(options,changes={}){return '#community/rankings?'+coverRankParams({...options,...changes});}
function coverDiscoveryHTML(options){return `<section class="cover-discovery" aria-label="커버곡 랭킹 둘러보기"><div class="cover-discovery-title"><div><span class="eyebrow">YOUR VOICE, OUR PLAYLIST</span><h2>듣다 보면, 부르고 싶어지는.</h2><p>좋아요로 발견하는 우리들의 커버곡</p></div><a class="text-link" href="#karaoke">나도 불러보기 ${icon('arrow')}</a></div><nav class="cover-periods" aria-label="커버 랭킹 기간">${coverPeriods.map(([key,label,description,symbol])=>`<a class="cover-period cover-period-${key} ${key===options.period?'is-selected':''}" href="${esc(coverRankHref(options,{period:key}))}" ${key===options.period?'aria-current="page"':''}><span class="cover-period-top">${icon(symbol)}<span>${key==='today'?'TODAY':key==='week'?'THIS WEEK':key==='month'?'THIS MONTH':'ALL TIME'}</span>${icon('arrow')}</span><strong>${label}</strong><small>${description}</small></a>`).join('')}</nav></section>`;}
function coverRankingShell(options){const label=coverPeriods.find(([key])=>key===options.period)[1];return `<section class="cover-ranking" aria-labelledby="cover-ranking-title"><div class="cover-ranking-heading"><div><h2 id="cover-ranking-title">${options.original_id?'이 곡의 커버 랭킹':label}</h2><p>${options.period==='all'?'누적 좋아요':options.period==='today'?'오늘 받은 좋아요':options.period==='week'?'이번 주 받은 좋아요':'이번 달 받은 좋아요'} 순 · 한국시간 기준</p></div><nav class="cover-kind-tabs" aria-label="커버 랭킹 종류">${[['tracks','커버곡'],['singers','가수']].map(([key,title])=>`<a class="${options.kind===key?'active':''}" href="${esc(coverRankHref(options,{kind:key}))}" ${options.kind===key?'aria-current="page"':''}>${title}</a>`).join('')}</nav></div>${options.original_id?`<p class="cover-original-filter"><a class="text-link" href="#song/${esc(options.original_id)}">원곡 보기</a><a class="text-link" href="${esc(coverRankHref(options,{original_id:''}))}">전체 곡 랭킹 보기</a></p>`:''}<form id="cover-rank-filter" class="cover-rank-filter"><label><span class="sr-only">장르 선택</span><select data-dropdown="md" name="genre" aria-label="커버 장르">${genres.map(g=>`<option value="${esc(g)}" ${g===options.genre?'selected':''}>${g==='전체'?'모든 장르':esc(g)}</option>`).join('')}</select></label><label class="cover-rank-search">${icon('search')}<input name="q" type="search" aria-label="커버곡 또는 가수 검색" placeholder="커버곡 또는 부른 사람 찾기" maxlength="100" value="${esc(options.q)}"></label><button class="small-button" type="submit">검색</button>${options.q||options.genre!=='전체'?`<a class="text-link" href="${esc(coverRankHref(options,{q:'',genre:'전체'}))}">초기화</a>`:''}</form><div id="cover-ranking-results" aria-busy="true"><p class="cover-ranking-status" role="status">커버 랭킹을 불러오고 있습니다.</p></div><p class="cover-ranking-note">${options.period==='week'?'이번 주 월요일부터, ':options.period==='month'?'이번 달 1일부터, ':''}취소하지 않은 좋아요를 받은 공개 커버곡이 순위에 오릅니다.${options.kind==='singers'?' 가수 순위는 해당 커버곡의 좋아요 합계입니다.':''}</p></section>`;}
function communityNavigation(tab,crewLabel='크루'){
 const tabs=[['live','라이브','#live'],['crews',crewLabel,'#crew'],['rankings','랭킹','#community/rankings']];
 return '<nav class="tabs music-community-tabs aifect-main-tabs" aria-label="커뮤니티">'+tabs.map(([key,label,href],index)=>'<a class="tab '+(tab===key?'active':'')+'" data-tab-tone="'+['pink','mint','purple'][index]+'" href="'+href+'" '+(tab===key?'aria-current="page"':'')+'>'+label+'</a>').join('')+'</nav>';
}
// Only the three directory tabs share this shell. Rooms, crew detail/activity,
// messages and the legacy feeds retain their own route lifecycle.
function communityTabSelection(raw){
 if(typeof raw!=='string')return null;
 raw=raw.replace(/^#?\/?/,'');
 const path=raw.split('?')[0],routes={live:'live',voice:'live',community:'live','community/voice':'live',crew:'crews','community/crews':'crews','community/rankings':'rankings'};
 if(!Object.hasOwn(routes,path))return null;
 const [base,param]=path.split('/');return {tab:routes[path],base,param,raw};
}
function communityTargetId(raw){try{return decodeURIComponent(raw);}catch{return raw;}}
function communityRouteTargetsHTML(raw=''){
 const routes=new Set(['live','voice','community','community/voice','crew','community/crews','community/crews?browse=1','crew?browse=1','community/rankings']);
 for(const route of ['live','voice','community','community/voice'])for(const mode of ['all','karaoke','talk'])routes.add(route+'?mode='+mode);
 for(const category of ['aiArtist','crew','dubbing'])routes.add(communityRankingHref({category}).slice(1));
 for(const period of ['week','month'])for(const workKind of ['all','solo','duet'])routes.add(communityRankingHref({category:'cover',period,workKind}).slice(1));
 if(raw)routes.add(raw);
 return '<div hidden aria-hidden="true" data-community-route-targets>'+[...new Set([...routes].map(communityTargetId))].map(id=>'<span data-community-route-target id="'+esc(id)+'"></span>').join('')+'</div>';
}
function canRefreshCommunityRoute(raw){
 const main=document.querySelector('#main');
 return !!(communityTabSelection(raw)&&communityTabSelection(main?.dataset.route)&&main?.dataset.communityShell==='true'&&main.dataset.account===(me?.id||'guest')&&main.querySelector(':scope > .music-community-tabs[aria-label="커뮤니티"]'));
}
function holdCommunityViewport(main,pending=false){
 const rect=main.getBoundingClientRect(),scale=main.offsetHeight?rect.height/main.offsetHeight:1;
 const height=Math.max(pending?rect.height:0,(window.scrollY||0)>0?window.innerHeight-rect.top:0);
 main.style.minHeight=height>0?Math.ceil(height/(scale||1))+'px':'';
}
function paintCommunityRoute(view,raw,ticket){
 const main=document.querySelector('#main'),selection=communityTabSelection(raw),nav=main.querySelector(':scope > .music-community-tabs');
 const x=window.scrollX||0,y=window.scrollY||0;
 holdCommunityViewport(main,true);
 const template=document.createElement('template');template.innerHTML=view.html;
 const incomingNav=template.content.querySelector('.music-community-tabs');
 const crewLabel=incomingNav?.querySelector('a[href="#crew"]')?.textContent;
 incomingNav?.remove();
 for(const child of [...main.children])if(child!==nav&&!child.matches('[data-community-route-targets],[data-community-title]'))child.remove();
 main.append(template.content);
 for(const link of nav.querySelectorAll('a')){
  const href=link.getAttribute('href'),active=communityTabSelection(href)?.tab===selection.tab;
  if(href==='#crew'&&crewLabel&&link.textContent!==crewLabel)link.textContent=crewLabel;
  link.classList.toggle('active',active);if(active)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');
 }
 const targets=main.querySelector('[data-community-route-targets]'),known=new Set([...targets.children].map(node=>node.id));
 for(const targetRaw of [raw,...[...main.querySelectorAll('a[href^="#"]')].map(link=>link.getAttribute('href').slice(1))]){
  if(!communityTabSelection(targetRaw))continue;
  const id=communityTargetId(targetRaw);if(known.has(id))continue;
  const target=document.createElement('span');target.setAttribute('data-community-route-target','');target.id=id;targets.append(target);known.add(id);
 }
 main._communityView=view;main.dataset.route=raw;main.removeAttribute('aria-busy');
 routeTracks=remember(view.tracks||[]);
 if(!view.pending&&!view.error)bindRenderedRoute(selection.base,selection.param,selection.tab==='live'?{...view,playVoice:true}:view,ticket);
 const retry=main.querySelector('[data-community-retry]');if(retry)retry.onclick=()=>render();
 holdCommunityViewport(main,!!view.pending);
 if(window.scrollX!==x||window.scrollY!==y)window.scrollTo({left:x,top:y,behavior:'instant'});
 return main;
}
function communityLoadingView(error=''){
 return {pending:!error,error,tracks:[],html:'<section data-community-content'+(error?'':' aria-busy="true"')+'>'+(error?'<div class="ranking-empty" role="alert"><h2>콘텐츠를 불러오지 못했습니다</h2><p>'+esc(error)+'</p><button type="button" class="small-button" data-community-retry>다시 시도</button></div>':'<div class="route-loading" role="status"><span>불러오는 중…</span><div></div><div></div><div></div></div>')+'</section>'};
}
async function refreshCommunityRoute(raw,ticket,readApi=api,visible){
 const selection=communityTabSelection(raw);if(!selection)return false;
 const main=document.querySelector('#main'),retained=canRefreshCommunityRoute(raw),account=me?.id||'guest',revision=apiRevision;
 // Dispose content-owned polling, inline previews and dialogs, never the global
 // Audio/player. First entry also leaves any previous editor/room normally.
 clearInterval(socialTimer);socialTimer=null;socialCleanup?.();socialCleanup=null;
 cleanupLyricsEditor();cleanupSing();
 if(typeof cleanupHome==='function')cleanupHome();
 if(typeof cleanupVoiceRoute==='function')void Promise.resolve(cleanupVoiceRoute(selection.base,selection.param)).catch(()=>{});
 cleanupRouteBindings(main);updateBrowseNavigation(selection.base,selection.param);
 if(!retained){
  main.style.minHeight='';main.innerHTML='<h1 class="sr-only" data-community-title>커뮤니티</h1>'+communityRouteTargetsHTML(raw)+communityNavigation(selection.tab);
  window.scrollTo({top:0,behavior:'instant'});
 }
 main.classList.remove('secondary-page','motion-enter');main.dataset.account=account;main.dataset.commonBackground='true';main.dataset.communityShell='true';
 const pending=communityLoadingView();paintCommunityRoute(pending,raw,ticket);
 const mounted=()=>ticket===renderId&&main.isConnected&&main._communityView===pending,current=()=>mounted()&&account===(me?.id||'guest');
 visible?.();
 const scroll=()=>{if(main.isConnected&&!main._communityView?.pending)holdCommunityViewport(main);};
 window.addEventListener('scroll',scroll,{passive:true});
 let timedOut=false;
 const timer=setTimeout(()=>{if(current()){timedOut=true;paintCommunityRoute(communityLoadingView('연결이 지연되고 있습니다. 다시 시도해 주세요.'),raw,ticket);}},20000);
 registerRouteCleanup(()=>{clearTimeout(timer);window.removeEventListener('scroll',scroll);if(!communityTabSelection(location.hash)){main.style.minHeight='';delete main.dataset.communityShell;}});
 try{
  await accountReady;
  if(!mounted()||timedOut)return true;
  if(account!==(me?.id||'guest')||revision!==apiRevision){void render();return true;}
  if(typeof rememberMenuLogin==='function')rememberMenuLogin(selection.base,selection.param);
  let view;
  if(selection.tab==='live')view=await voiceView(selection.base==='live'?'live':'voice',undefined,readApi.signal);
  else if(selection.tab==='crews')view=await improvementsView(selection.base,selection.param,raw,readApi);
  else view=await communityRankingV3(raw,readApi);
  if(!current()||timedOut)return true;
  if(revision!==apiRevision){void render();return true;}
  paintCommunityRoute(view,raw,ticket);
 }catch(error){
  if(current()&&error.name!=='AbortError'){
   if(revision!==apiRevision&&error.status!==401&&error.status!==403)void render();
   else paintCommunityRoute(communityLoadingView(error.message),raw,ticket);
  }
 }
 finally{clearTimeout(timer);}
 return true;
}
function communityRouteOptions(base,param,raw=''){
 const tab=base==='covers'?'covers':['covers','originals','duets','following','rankings'].includes(param)?param:'all';
 const q=new URLSearchParams(raw.split('?')[1]||''),open=tab==='duets'&&q.get('open')==='1';
 const query=tab==='covers'?'?kind=cover&cover_mode='+(q.get('mode')==='duet'?'duet':'solo'):tab==='duets'?'?kind=cover&cover_mode=duet':tab==='originals'?'?kind=original':tab==='following'?'?following=1':'';
 return {tab,open,path:open?'/api/duets':'/api/community'+query};
}
function communityViewHTML(base,param,raw='',data=null){
 const {tab,open}=communityRouteOptions(base,param,raw),tracks=data?.tracks||[];
 if(tab==='rankings'){const options={...coverRankOptions(raw),limit:50};return {html:communityNavigation(tab)+coverDiscoveryHTML(options)+coverRankingShell(options),tracks:[],coverRanking:options};}
 const login=tab==='following'&&!me;if(login)returnRoute=location.hash;
 return {html:communityLandingHTML(tracks,data,tab,{open,login}),tracks};
}
function communityPendingView(base,param,raw=''){
 if(base==='community'&&(!param||param==='voice'))return {html:communityNavigation('live')+'<p role="status">라이브 목록을 불러오는 중…</p>',tracks:[],cached:false};
 if(!['community','covers'].includes(base)||param==='crews')return null;
 const {tab,path}=communityRouteOptions(base,param,raw);
 const data=typeof peekApiRead==='function'?peekApiRead(path,{display:true}):null;
 return {...communityViewHTML(base,param,raw,data),cached:!!data&&!(tab==='following'&&!me)};
}
async function communityView(base,param,raw='',readApi=api){
 if(base==='community'&&!param)return voiceView('voice',undefined,readApi.signal);
 if(base==='community'&&param==='rankings')return communityRankingV3(raw,readApi);
 const {tab,path}=communityRouteOptions(base,param,raw);
 if(tab==='rankings'||tab==='following'&&!me)return communityViewHTML(base,param,raw);
 return communityViewHTML(base,param,raw,await readApi(path));
}
function coverRankTracksHTML(tracks){return `<ol class="cover-ranked-list">${tracks.map(t=>`<li data-list-row class="cover-ranked-row"><span class="cover-position">${number(t.rank)}<span class="sr-only">위</span></span><button class="cover-ranked-art" data-play="${esc(t.id)}" aria-label="${esc(t.title)} 커버 듣기">${cover(t,'mini-cover')}<span>${icon('ui-play-action')}</span></button><div class="cover-ranked-info"><a href="#song/${esc(t.id)}"><strong>${AifectCoverPick.titleHTML(t)}</strong></a><a href="#producer/${esc(t.producer_id)}?tab=covers">${userNickname(t.producer,{profileId:t.producer_id})}</a><small>원곡 ${esc(t.original_title)}</small></div><span class="cover-rank-votes">${icon('ui-heart')} ${number(t.rank_likes)}<small>랭킹 좋아요</small></span><div class="cover-ranked-actions">${giftButton(t).replace('class="','class="list-action ')}<button class="list-action icon-button ${liked(t.id)?'is-active':''}" data-like="${esc(t.id)}" aria-label="좋아요 ${number(t.likes)}개" aria-pressed="${liked(t.id)}">${icon('ui-heart')}<span class="sr-only" data-like-count>${number(t.likes)}</span></button><a class="list-action icon-button" data-engagement-track="${esc(t.id)}" href="#song/${esc(t.id)}?comments=1" aria-label="댓글 ${number(t.comments)}개">${icon('ui-comment')}<span class="sr-only" data-engagement-comments>${number(t.comments)}</span></a></div></li>`).join('')}</ol>`;}
function coverRankSingersHTML(singers){return `<ol class="cover-singer-list">${singers.map(p=>`<li data-list-row class="cover-singer-row"><span class="cover-position">${number(p.rank)}<span class="sr-only">위</span></span><a href="#producer/${esc(p.id)}?tab=covers" aria-label="${esc(p.name)}의 커버곡">${portrait(p,'producer')}</a><div class="cover-singer-info"><a href="#producer/${esc(p.id)}?tab=covers"><strong>${userNickname(p.name,{profileId:p.id})}</strong></a><p>${esc(p.bio||'이 목소리의 다른 커버도 만나보세요.')}</p><small>랭킹 커버 ${number(p.ranked_covers)}곡 · 팔로워 ${number(p.followers)}명</small></div><span class="cover-rank-votes">${icon('ui-heart')} ${number(p.rank_likes)}<small>랭킹 좋아요</small></span><button class="small-button" data-follow="producer/${esc(p.id)}" aria-label="${esc(p.name)} 팔로우">${followed('producer',p.id)?'팔로잉':'팔로우'}</button></li>`).join('')}</ol>`;}
async function loadCoverRanking(host,options,ticket){
 const request=host.coverRequest=(host.coverRequest||0)+1;
 const isCurrent=()=>host.isConnected&&ticket===renderId&&host.coverRequest===request;
 host.setAttribute('aria-busy','true');
 try{
  const d=await api('/api/cover-rankings?'+coverRankParams(options)+'&limit='+(options.limit||50));
  // A late response must never replace another route or its playback queue.
  if(!isCurrent())return;
  const tracks=d.tracks||[],singers=d.singers||[],items=options.kind==='singers'?singers:tracks;
  if(tracks.length){remember(tracks);const ids=new Set(tracks.map(t=>t.id));routeTracks=[...tracks,...routeTracks.filter(t=>!ids.has(t.id))];}
  host.innerHTML=items.length?(options.kind==='singers'?coverRankSingersHTML(singers):`<div class="cover-rank-play"><span>${number(tracks.length)}곡</span><button class="small-button" data-cover-play-all>${icon('ui-play-action')} 랭킹 전체 듣기</button></div>`+coverRankTracksHTML(tracks)+(options.limit===5?`<a class="cover-rank-more text-link" href="${esc(coverRankHref(options))}">커버 랭킹 더 보기 ${icon('arrow')}</a>`:'')):`<div class="cover-rank-empty"><span>${icon('mic')}</span><div><h3>${options.q||options.genre!=='전체'?'이 조건에 맞는 커버 랭킹이 없습니다.':'아직 순위가 정해지지 않았습니다.'}</h3><p>${options.q||options.genre!=='전체'?'다른 장르나 검색어로 새로운 목소리를 찾아보세요.':'커버곡을 듣고 좋아요를 남겨 보세요. 다음 순위의 주인공을 함께 고릅니다.'}</p><a class="text-link" href="#community/covers">최신 커버 듣기</a> <a class="text-link" href="#karaoke">부를 곡 찾기</a></div></div>`;
  const playAll=host.querySelector('[data-cover-play-all]');if(playAll)playAll.onclick=async()=>{try{await accountReady;await play(tracks[0].id,tracks);}catch(e){toast(e.message);}};
 }catch(e){if(!isCurrent())return;host.innerHTML=`<div class="cover-ranking-status" role="status"><p>커버 랭킹을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p><button class="small-button" data-cover-retry>다시 시도</button></div>`;host.querySelector('[data-cover-retry]').onclick=()=>{host.innerHTML='<p class="cover-ranking-status" role="status">커버 랭킹을 불러오고 있습니다.</p>';loadCoverRanking(host,options,ticket);};}
 finally{if(isCurrent())host.setAttribute('aria-busy','false');}
}
function bindCommunity(view){
 bindCommunityRanking(view);
 bindCommunityPlayback();
 if(!view?.coverRanking)return;
 const options=view.coverRanking,form=$('#cover-rank-filter'),host=$('#cover-ranking-results');
 if(form){const submit=()=>{const next=coverRankHref(options,{genre:form.elements.genre.value,q:form.elements.q.value.trim().slice(0,100)});if(location.hash===next)render();else location.hash=next;};form.onsubmit=e=>{e.preventDefault();submit();};form.elements.genre.onchange=submit;}
 if(host){host.coverOptions=options;loadCoverRanking(host,options,renderId);}
}

// Share the main player; returning to the feed never creates another playback session.
let communityPlaybackCards=[],communityPlaybackBound=false;
async function playCommunityTrack(id,individual=false){
 if(window.AifectAudioAds?.active){toast('광고가 끝나면 음악을 재생할 수 있습니다.');return;}
 if(current?.id===id&&audio.getAttribute('src')&&!audio.ended){
  if(audio.paused)await audio.play();else audio.pause();
  return;
 }
 await play(id,!individual&&routeTracks.some(t=>t.id===id)?routeTracks:null,0,null,{keepWaiting:individual,continueSimilar:individual});
}
function syncCommunityPlayback(){
 communityPlaybackCards=communityPlaybackCards.filter(c=>c.card.isConnected);
 for(const c of communityPlaybackCards){
  const selected=current?.id===c.id&&!window.AifectAudioAds?.active,playing=selected&&!audio.paused&&!audio.ended;
  const elapsed=selected?Math.max(0,Number(audio.currentTime)||0):0,duration=Number(c.progress?.dataset.duration)||Number(audio.duration)||0;
  c.card.classList.toggle('is-playing',playing);
  if(c.elapsed)c.elapsed.textContent=time(elapsed);
  if(c.progress)c.progress.style.setProperty('--play-progress',(duration?Math.min(100,elapsed/duration*100):0)+'%');
  if(c.button&&c.button.dataset.playing!==String(playing)){
   c.button.dataset.playing=String(playing);c.button.innerHTML=playing?icon('ui-pause-action'):icon('ui-play-action');
   c.button.setAttribute('aria-label',c.title+(playing?' 일시정지':' 재생'));c.button.setAttribute('aria-pressed',String(playing));
  }
 }
}
function bindCommunityPlayback(){
 communityPlaybackCards=[...document.querySelectorAll('.community-redesign .community-concept-card')].map(card=>({card,id:card.dataset.musicId,title:card.querySelector('h3')?.textContent||'음악',button:card.querySelector('[data-community-toggle]'),progress:card.querySelector('[data-community-progress]'),elapsed:card.querySelector('[data-community-elapsed]')}));
 if(!communityPlaybackBound){
  communityPlaybackBound=true;
  for(const event of ['play','pause','timeupdate','loadedmetadata','ended','emptied'])audio.addEventListener(event,syncCommunityPlayback);
 }
 syncCommunityPlayback();
}

function refreshCommunityRanking(){const host=$('#cover-ranking-results');if(host?.coverOptions)loadCoverRanking(host,host.coverOptions,renderId);}

// The recommendation route reuses its existing feed instead of serially fetching every shelf.
function communityRecommendations(tracks){
 const block=(title,href,items)=>items.length?'<section class="music-discovery-section"><div class="music-community-heading"><h2>'+title+'</h2><a class="text-link" href="'+href+'">더 보기</a></div>'+communityFeed(items)+'</section>':'';
 const covers=tracks.filter(t=>t.kind==='cover'&&t.cover_mode!=='duet'),duets=tracks.filter(t=>musicIsOpenDuet(t)),originals=tracks.filter(t=>t.kind!=='cover');
 const popular=[...tracks].sort((a,b)=>(Number(b.plays)||0)-(Number(a.plays)||0));
 return block('지금 함께 듣는 음악','#charts',popular.slice(0,2))+block('새로 올라온 커버','#community/covers',covers.slice(0,2))+block('같이 부를 사람을 찾고 있습니다','#community/duets?open=1',duets.slice(0,2))+(typeof communityPeopleStrip==='function'?communityPeopleStrip(tracks):'')+'<section id="community-crew-preview" class="music-discovery-section" aria-label="음악으로 모이는 크루"></section>'+block('새로 공개된 제작곡','#community/originals',originals.slice(0,2));
}
async function loadCommunityCrews(host,ticket){
 if(!host)return;
 const account=me?.id||'guest',revision=typeof apiRevision==='number'?apiRevision:0,current=()=>host.isConnected&&ticket===renderId&&account===(me?.id||'guest')&&revision===(typeof apiRevision==='number'?apiRevision:0);
 const paint=d=>{
 if(host.classList.contains('community-side-crews')){host.innerHTML=communityCrewSidebarHTML(d);return;}
 const all=d.crews||[],mine=all.find(c=>c.id===d.mine),crews=[...all].filter(c=>c.id!==d.mine).sort((a,b)=>(Number(b.xp)||0)-(Number(a.xp)||0)).slice(0,mine?2:3);
 if(mine){host.innerHTML='<div class="music-community-heading"><h2>내 크루</h2><a class="text-link" href="#community/crews?browse=1">크루 탐색</a></div><div class="surface my-crew-preview"><div><strong>'+esc(mine.name)+'</strong><p>'+number(mine.members)+'명 · '+esc(mine.interests||'함께 듣는 음악')+'</p></div><nav aria-label="내 크루 바로가기">'+[['chat','message','대화'],['members','users','크루원'],['music','music','음악']].map(([tab,symbol,label])=>'<a href="'+(tab==='chat'?'#dm/crew/'+esc(mine.id):'#crew/'+esc(mine.id)+'?tab='+tab)+'">'+icon(symbol)+label+'</a>').join('')+'</nav></div>';return;}
 host.innerHTML='<div class="music-community-heading"><h2>음악으로 모이는 크루</h2><a class="text-link" href="#community/crews">모두 보기</a></div>'+(crews.length?'<div class="music-crew-preview-grid">'+crews.map(c=>'<a href="#crew/'+esc(c.id)+'"><strong>'+esc(c.name)+'</strong><span>'+esc(c.interests||'함께 듣고 부르는 음악')+'</span><small>'+number(c.members)+'명 · LV '+number(c.level)+'</small></a>').join('')+'</div>':'<a class="music-crew-entry" href="#community/crews">취향이 맞는 크루를 찾아보세요.</a>');
 };
 const cached=typeof peekCrewNavigation==='function'?peekCrewNavigation('discovery'):null;if(cached&&current())paint(cached);
 try{const d=await api('/api/crews?q=&summary=1');if(!current())return;if(typeof rememberCrewDiscovery==='function')rememberCrewDiscovery(d,'',account,revision);paint(d);}
 catch{if(current()&&!cached)host.innerHTML='<a class="music-crew-entry" href="#community/crews">크루 탐색</a>';}
}
