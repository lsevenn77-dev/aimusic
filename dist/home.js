let homeCarouselCleanup=null,homeChartCarouselCleanup=null,homeImagesCleanup=null,homeRequestController=null;
const homeRailCleanups=new Map();
function cleanupHome(){
 homeBrowseObserver?.disconnect();homeCarouselCleanup?.();homeCarouselCleanup=null;
 homeChartCarouselCleanup?.();homeChartCarouselCleanup=null;
 homeImagesCleanup?.();homeImagesCleanup=null;
 homeRequestController?.abort();homeRequestController=null;
 for(const cleanup of homeRailCleanups.values())cleanup();homeRailCleanups.clear();
}
function homeArtworkPath(t){return trackArtworkPath(t);}
function homeCover(t,cls='album-art',eager=false){
 return `<div class="${cls} cover cover-custom home-track-art"><img src="${esc(trackArtworkPath(t))}" alt="${esc(t.title)} 커버" loading="${eager?'eager':'lazy'}" decoding="async" ${eager?'fetchpriority="high"':''}></div>`;
}
function homeReplaceArtwork(html,tracks,cls='album-art'){for(const t of tracks)html=html.replace(cover(t,cls),homeCover(t,cls));return html;}
function homeCard(t){return homeReplaceArtwork(card(t),[t]).replace('class="album-title"','class="album-title" title="'+esc(t.title)+'"');}
// Keep the chart's existing order and ranks, including a partial top-three response.
function homeChartFeatureTracks(tracks){
 return tracks.slice(0,7).map((track,index)=>({track,rank:Number(track.chart_rank)||index+1})).filter(item=>Number.isInteger(item.rank)&&item.rank>=1&&item.rank<=3).slice(0,3);
}
function homeChartSlideHTML({track,rank}){
 const art=homeArtworkPath(track),sparkle='<svg class="home-chart-sparkle" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" focusable="false" aria-hidden="true"><path d="M12 2C12.9 8.7 15.3 11.1 22 12C15.3 12.9 12.9 15.3 12 22C11.1 15.3 8.7 12.9 2 12C8.7 11.1 11.1 8.7 12 2Z"/></svg>';
 return `<div class="home-chart-slide" data-home-chart-id="${esc(track.id)}" role="group" aria-roledescription="슬라이드"><div class="home-chart-backdrop" aria-hidden="true">${art?`<img src="${esc(art)}" alt="" decoding="async">`:''}</div><span class="home-chart-rank-label">인기차트 ${rank}위</span><div class="home-chart-sparkles" aria-hidden="true">${sparkle.repeat(4-rank)}</div><a class="home-chart-cover" href="#song/${esc(track.id)}" aria-label="${esc(track.title)} 곡 정보">${homeCover(track,'home-chart-art',true)}</a><div class="home-chart-copy"><a class="home-chart-title" href="#song/${esc(track.id)}" title="${esc(track.title)}">${esc(track.title)}</a><div class="home-chart-artist">${credits(track)}</div><p>${esc(track.description||'')}</p><button type="button" class="list-action home-chart-listen" data-play="${esc(track.id)}" aria-label="${esc(track.title)} 지금 듣기">${icon('ui-play-action')}<span>지금 듣기</span></button></div></div>`;
}
function homeChartHTML(tracks,{initialId,periodActivity=false}={}){
 const visible=tracks.slice(0,7);
 const table=homeReplaceArtwork(songTable(visible,{chart:true,periodActivity}),visible,'mini-cover').replace('song-table-chart','song-table-chart chart-ui chart-ui--compact');
 const heading=homeSection('인기 차트','#charts');
 const featured=homeChartFeatureTracks(visible);
 if(!featured.length)return '<div class="home-chart-layout">'+heading+table+'</div>';
 const index=Math.max(0,featured.findIndex(item=>item.track.id===initialId));
 return '<div class="home-chart-layout">'+heading+table+`<aside class="home-chart-feature" aria-label="인기차트 상위 곡" aria-roledescription="캐러셀"><div class="home-chart-stage" aria-live="off">${homeChartSlideHTML(featured[index])}</div>${featured.length>1?`<div class="home-chart-dots" role="group" aria-label="인기차트 곡 선택">${featured.map(({track,rank},i)=>`<button type="button" class="home-chart-dot" data-home-chart-slide="${i}" aria-label="${rank}위 ${esc(track.title)} 보기" aria-pressed="${i===index}"><span aria-hidden="true"></span></button>`).join('')}</div>`:''}</aside></div>`;
}
function mountHomeChartCarousel(root,tracks,{signal,initialId}={}){
 const featured=homeChartFeatureTracks(tracks),feature=root?.querySelector?.('.home-chart-feature');
 // Lightweight navigation renderers have no browser event/DOM implementation.
 if(!featured.length||!feature?.addEventListener||signal?.aborted)return;
 const stage=feature.querySelector('.home-chart-stage'),dots=[...feature.querySelectorAll('[data-home-chart-slide]')],motion=window.matchMedia('(prefers-reduced-motion: reduce)');
 let index=Math.max(0,featured.findIndex(item=>item.track.id===initialId)),timer=null,fadeTimer=null,outgoing=null,disposed=false;
 let hover=feature.matches?.(':hover')||false,focus=feature.contains(document.activeElement);
 // The current cover is already in the DOM; warm only the other featured covers.
 if(typeof Image==='function')featured.forEach(({track},i)=>{if(i!==index){const image=new Image();image.decoding='async';image.src=homeArtworkPath(track);}});
 const clear=()=>{clearTimeout(timer);timer=null;};
 const clearFade=()=>{clearTimeout(fadeTimer);fadeTimer=null;outgoing?.remove();outgoing=null;stage.classList.remove('is-transitioning');};
 const schedule=()=>{
  clear();
  if(!disposed&&featured.length>1&&!hover&&!focus&&!motion.matches&&!document.hidden)timer=setTimeout(()=>{if(!feature.isConnected)return cleanup();go(index+1);},6000);
 };
 const go=value=>{
  if(disposed||!Number.isInteger(value))return;
  const next=(value+featured.length)%featured.length;if(next===index){schedule();return;}
  clearFade();
  if(!motion.matches){
   outgoing=document.createElement('div');outgoing.className='home-chart-outgoing';outgoing.setAttribute('aria-hidden','true');outgoing.inert=true;outgoing.innerHTML=stage.innerHTML;
  }
  index=next;stage.innerHTML=homeChartSlideHTML(featured[index]);
  if(outgoing){
   const old=outgoing;stage.append(old);stage.classList.add('is-transitioning');
   const finish=e=>{if(outgoing===old&&(!e||e.target===old))clearFade();};
   old.addEventListener('animationend',finish);fadeTimer=setTimeout(finish,400);
  }
  dots.forEach((dot,i)=>dot.setAttribute('aria-pressed',String(i===index)));
  schedule();
 };
 const select=e=>{
  const dot=e.target.closest?.('[data-home-chart-slide]');if(!dot||!feature.contains(dot))return;
  const next=Number(dot.dataset.homeChartSlide);if(next>=0&&next<featured.length)go(next);
 };
 const key=e=>{
  const dot=e.target.closest?.('[data-home-chart-slide]');if(!dot||!feature.contains(dot))return;
  const current=Number(dot.dataset.homeChartSlide),next=e.key==='ArrowRight'?current+1:e.key==='ArrowLeft'?current-1:e.key==='Home'?0:e.key==='End'?featured.length-1:null;
  if(next===null)return;e.preventDefault();const target=(next+featured.length)%featured.length;go(target);dots[target]?.focus();
 };
 const enter=e=>{if(e.pointerType!=='touch'){hover=true;clear();}},leave=()=>{hover=false;schedule();},focusIn=()=>{focus=true;clear();},focusOut=e=>{focus=feature.contains(e.relatedTarget);schedule();};
 const motionChange=()=>{if(motion.matches)clearFade();schedule();};
 const listeners=[['click',select],['keydown',key],['pointerenter',enter],['pointerleave',leave],['focusin',focusIn],['focusout',focusOut]];
 for(const [name,fn] of listeners)feature.addEventListener(name,fn);
 document.addEventListener('visibilitychange',schedule);motion.addEventListener('change',motionChange);signal?.addEventListener('abort',cleanup,{once:true});
 function cleanup(){
  if(disposed)return;disposed=true;clear();clearFade();
  for(const [name,fn] of listeners)feature.removeEventListener(name,fn);
  document.removeEventListener('visibilitychange',schedule);motion.removeEventListener('change',motionChange);signal?.removeEventListener('abort',cleanup);
 }
 cleanup.currentId=()=>featured[index].track.id;
 schedule();return cleanup;
}
function homeCollectionGrid(items){let html=collectionGrid(items);for(const p of items)html=homeReplaceArtwork(html,p.covers||[],'collection-tile');return html;}
function homeMore(title,href){return href?`<a class="home-more-link" href="${href}" aria-label="${esc(title)} 더보기">+ 더보기</a>`:'';}
function homeSection(title,href){return `<div class="section-heading"><h2>${esc(title)}</h2>${homeMore(title,href)}</div>`;}
function homePlaceholder(){return '<div class="release-placeholder" role="status" aria-label="음악을 불러오는 중"><div></div><span>음악을 불러오고 있습니다.</span></div>';}
const homeAppStores={ios:'https://apps.apple.com/kr/app/id6819654764',android:'https://play.google.com/store/apps/details?id=kr.co.aifect.app'};
function homeAppStoreURL(device=typeof navigator==='undefined'?{}:navigator){
 const ua=String(device.userAgent||''),platform=String(device.platform||''),hint=String(device.userAgentData?.platform||'');
 if(/Android/i.test(ua)||/Android/i.test(hint))return homeAppStores.android;
 if(/iPhone|iPad|iPod/i.test(ua)||(/MacIntel|Macintosh/i.test(platform+' '+ua)&&Number(device.maxTouchPoints)>1))return homeAppStores.ios;
 return '';
}
function homeAppStoreIcon(store){
 return store==='android'?'<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="#4285F4" d="M3 2.2v19.6L13 12Z"/><path fill="#34A853" d="M3 2.2 16 9 13 12Z"/><path fill="#FBBC04" d="m16 9 5 2.6c.35.18.35.62 0 .8L16 15l-3-3Z"/><path fill="#EA4335" d="M3 21.8 13 12l3 3Z"/></svg>':'<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.81 3.62 9 8.92 8.78c1.12.06 1.9.63 2.55.68.97-.2 1.9-.78 2.93-.72 1.24.1 2.18.59 2.8 1.48-2.57 1.55-1.96 4.93.4 5.88-.47 1.33-1.08 2.65-2.15 4.18ZM12.03 8.66c-.15-1.88 1.4-3.43 3.18-3.58.25 2.17-1.97 3.78-3.18 3.58Z"/></svg>';
}
function homeAppStoreLinks(){
 return '<span class="home-app-store-links">'+[['android','Google Play'],['ios','App Store']].map(([store,label])=>`<a class="home-app-store-link" data-home-store="${store}" href="${homeAppStores[store]}" aria-label="${label}에서 아이팩트 앱 다운로드" draggable="false">${homeAppStoreIcon(store)}<span><strong>${label}</strong><small>다운로드</small></span></a>`).join('')+'</span>';
}
function homeAppDownloadDialogHTML(){
 return '<div class="home-app-download-dialog"><h2>아이팩트 앱 다운로드</h2><p>사용하는 기기에 맞는 스토어를 선택하세요.</p>'+homeAppStoreLinks()+'</div>';
}
function homeAppDownloadBannerHTML(b){
 const href=homeAppStoreURL(),label=esc(b.headline+'. '+b.subtitle+' '+b.cta);
 // Keep the full-banner target and the two explicit store links as siblings.
 const target=href?`<a class="home-app-hitarea" href="${href}" aria-label="${label}" draggable="false"></a>`:`<button type="button" class="home-app-hitarea" data-home-app-choose aria-haspopup="dialog" aria-label="${label}"></button>`;
 return `<div class="home-feature-slide home-promo-link" data-home-banner="app-download" data-wide-banner><picture class="home-promo-picture"><source media="(min-width: 801px)" srcset="${homeBannerDesktopSources(b.id)}" sizes="${homeBannerDesktopSizes}" width="1420" height="473"><img class="home-promo-original" src="${homeBannerImage(b.id,1536)}" srcset="${homeBannerImage(b.id,768)} 768w, ${homeBannerImage(b.id,1536)} 1536w" sizes="(max-width: 800px) 100vw, ${homeBannerDesktopSizes}" width="1536" height="768" alt="" loading="eager" decoding="async" fetchpriority="high" draggable="false"></picture>${target}<div class="home-promo-desktop home-app-content"><div class="home-feature-copy home-promo-copy"><span class="home-app-eyebrow" lang="en">AIFECT APP</span><span class="home-promo-headline"><span>아이팩트 앱</span><span><em>지금 다운로드하세요</em></span></span><span class="home-promo-subtitle">${esc(b.subtitle)}</span>${homeAppStoreLinks()}</div></div></div>`;
}
const homeEventEnd=Date.parse('2027-01-01T00:00:00+09:00');
function homeEventMobileApp(){return (typeof inApp!=='undefined'&&inApp)||/AIFECT-Mobile\//i.test(globalThis.navigator?.userAgent||'');}
const homeOpenEventBanner={id:'open-event',title:'오픈 이벤트',alt:'AIFECT 오픈 이벤트. 기존·신규 회원 모두 2026년 12월 31일까지 별도 결제 없이 프리미엄을 무료로 체험할 수 있습니다.',artwork:{
  desktop:'/assets/home-banners/open-event-refined-20261125/aifect_open_event_refined_pc_2400x460.webp',
  mobile:'/assets/home-banners/open-event-refined-20261125/aifect_open_event_refined_mobile_1170x672.webp'
}};
const homeServiceBanners=[
 {id:'studio',title:'스튜디오',headline:'스튜디오에서 내 제작곡을 올려 보세요',subtitle:'완성한 음악을 직접 공개합니다.',cta:'무료로 제작곡 올리기',href:'#studio'},
 {id:'play',title:'플레이',headline:'플레이에서 마음에드는 노래를 불러 보세요',subtitle:'내 목소리로 커버곡을 남깁니다.',cta:'노래하러 가기',href:'#karaoke'},
 {id:'participate',title:'듀엣·더빙',headline:'듀엣·더빙으로 함께 작품을 완성해 보세요',subtitle:'원하는 파트에 목소리를 더합니다.',cta:'참여하기',href:'#karaoke/dubbing?tab=discover'},
 {id:'artists',title:'AI 아티스트',headline:'AI 아티스트를 팔로우하고 응원해 보세요',subtitle:'팬라운지에서 응원을 전합니다.',cta:'아티스트 만나기',href:'#artists'},
 {id:'karaoke',title:'노래방',headline:'노래방에서 사람들과 함께 노래해 보세요',subtitle:'노래를 나누고 서로 응원합니다.',cta:'노래방 가기',href:'#live?mode=karaoke'},
 {id:'talking',title:'토킹룸',headline:'토킹룸에서 편하게 이야기해 보세요',subtitle:'취향을 나누고 친구를 만나 보세요.',cta:'토킹룸 가기',href:'#voice?mode=talk'},
 {id:'crew',title:'크루',headline:'크루에 가입하고 함께 즐겨 보세요',subtitle:'음악을 나누고 게임도 함께합니다.',cta:'크루 탐색',href:'#community/crews?browse=1'},
 {id:'premium',title:'프리미엄',headline:'프리미엄으로 제작곡을 더 많이 올려 보세요',subtitle:'고음질로 음악을 더 깊이 즐겨 보세요.',cta:'프리미엄 혜택 보기',href:'#membership'}
].filter(b=>b.id!=='premium'||typeof AifectSite==='undefined'||AifectSite.PREMIUM.catalogVisible!==false);
const homeAppDownloadBanner={id:'app-download',title:'앱 다운로드',headline:'아이팩트 앱 지금 다운로드하세요',subtitle:'AI 음악 · 커버 · 더빙을 더 가까이.',cta:'앱 다운로드'};
const homeBanners=(homeEventMobileApp()
 ?[homeOpenEventBanner,homeAppDownloadBanner,...homeServiceBanners]
 :[...homeServiceBanners,homeAppDownloadBanner,homeOpenEventBanner]
).filter(b=>b.id!=='app-download'||typeof inApp==='undefined'||!inApp);
const homeRoomsArtwork='rooms-20261117';
function homeBannerImage(id,width){
 if(id==='app-download')return '/assets/home-banners/app-download-20261124/app-download-mobile-'+width+'.webp';
 const scene=id==='crew'?homeRoomsArtwork+'/crew-mobile':'mobile-20261109/'+id;
 return '/assets/home-banners/'+scene+'-'+width+'.webp';
}
const homeBannerDesktopSizes='(max-width: 1150px) calc(100vw - 275px), min(1420px, calc(100vw - 305px))';
// The remaining PC photos already have enough space above and below the subject.
const homeSlimArtwork=new Set(['studio','participate','artists','crew']);
function homeWideBanner(id){
 return (typeof inApp==='undefined'||!inApp)&&id!=='premium';
}
function homeBannerDesktopSources(id){
 if(id==='app-download')return '/assets/home-banners/app-download-20261124/app-download-desktop-1420.webp 1420w, /assets/home-banners/app-download-20261124/app-download-desktop-2840.webp 2840w';
 if(homeWideBanner(id)){
  const directory=['crew','karaoke','talking'].includes(id)?homeRoomsArtwork:homeSlimArtwork.has(id)?'slim-20261116':'wide-20261116';
  const artwork=id==='artists'?'artists-mobile-photo':id;
  const base='/assets/home-banners/'+directory+'/'+artwork+'-';
  const large=id==='crew'?2148:2840;
  return base+'1420.webp 1420w, '+base+large+'.webp '+large+'w';
 }
 if(id==='crew')return '/assets/home-banners/'+homeRoomsArtwork+'/crew-app-1672.webp';
 const base='/assets/home-banners/portraits-20261116/'+id+'-';
 return base+'896.webp 1x, '+base+'1536.webp 2x';
}
const homeBannerDesktopCopy={
 studio:{lines:['스튜디오에서','내 제작곡을 올려 보세요'],highlight:'내 제작곡'},
 play:{lines:['플레이에서','마음에드는 노래를 불러 보세요'],highlight:'플레이'},
 participate:{lines:['듀엣·더빙으로 함께','작품을 완성해 보세요'],highlight:'듀엣·더빙'},
 artists:{lines:['AI 아티스트를','팔로우하고 응원해 보세요'],highlight:'AI 아티스트'},
 karaoke:{lines:['노래방에서','사람들과 함께 노래해 보세요'],highlight:'노래방'},
 talking:{lines:['토킹룸에서','편하게 이야기해 보세요'],highlight:'토킹룸'},
 crew:{lines:['크루에 가입하고','함께 즐겨 보세요'],highlight:'크루'},
 premium:{lines:['프리미엄으로 제작곡을','더 많이 올려 보세요'],highlight:'프리미엄'}
};
function homeBannerText(text){
 return text.split(/([A-Za-z]+)/g).map((part,index)=>index%2?'<span class="home-promo-latin" lang="en">'+esc(part)+'</span>':esc(part)).join('');
}
function homeBannerHTML(b,next){
 const sizes='(max-width: 800px) 100vw, '+(b.id==='artists'?'680':b.id==='crew'?'718':b.id==='talking'?'598':'544')+'px';
 const wide=homeWideBanner(b.id);
 const desktopWidth=wide?1420:b.id==='crew'?1672:1536;
 const desktopHeight=wide?(homeSlimArtwork.has(b.id)?300:363):b.id==='crew'?505:768;
 const sources=id=>homeBannerImage(id,768)+' 768w, '+homeBannerImage(id,1536)+' 1536w';
 let preload='';
 if(next?.artwork){
  preload=homeEventMobileApp()?`<link rel="preload" as="image" href="${next.artwork.mobile}" fetchpriority="low">`:`<link rel="preload" as="image" href="${next.artwork.desktop}" media="(min-width: 801px)" fetchpriority="low"><link rel="preload" as="image" href="${next.artwork.mobile}" media="(max-width: 800px)" fetchpriority="low">`;
 }else if(next){
  preload=`<link rel="preload" as="image" imagesrcset="${homeBannerDesktopSources(next.id)}" ${homeWideBanner(next.id)?'imagesizes="'+homeBannerDesktopSizes+'"':''} media="(min-width: 801px)" fetchpriority="low"><link rel="preload" as="image" href="${homeBannerImage(next.id,1536)}" imagesrcset="${sources(next.id)}" imagesizes="${sizes}" media="(max-width: 800px)" fetchpriority="low">`;
 }
 if(b.artwork){
  const mobile=homeEventMobileApp();
  return `<div class="home-feature-slide home-event-banner" data-home-banner="${b.id}"${mobile?'':' data-wide-banner'}><picture class="home-promo-picture">${mobile?'':`<source media="(min-width: 801px)" srcset="${b.artwork.desktop}" width="2400" height="460">`}<img class="home-promo-original" src="${b.artwork.mobile}" width="1170" height="672" alt="${esc(b.alt)}" loading="eager" fetchpriority="high" draggable="false"></picture></div>`+preload;
 }
 if(b.id==='app-download')return homeAppDownloadBannerHTML(b)+preload;
 const copy=homeBannerDesktopCopy[b.id],headline=copy.lines.map(line=>'<span>'+line.split(copy.highlight).map(homeBannerText).join('<em>'+homeBannerText(copy.highlight)+'</em>')+'</span>').join('');
 return `<a class="home-feature-slide home-promo-link" data-home-banner="${b.id}" ${wide?'data-wide-banner':''} href="${b.href}" aria-label="${esc(b.headline)}. ${esc(b.subtitle)} ${esc(b.cta)}" draggable="false"><picture class="home-promo-picture"><source media="(min-width: 801px)" srcset="${homeBannerDesktopSources(b.id)}" ${wide?'sizes="'+homeBannerDesktopSizes+'"':''} width="${desktopWidth}" height="${desktopHeight}"><img class="home-promo-original" src="${homeBannerImage(b.id,1536)}" srcset="${sources(b.id)}" sizes="${sizes}" width="1536" height="768" alt="" loading="eager" decoding="async" ${b.id==='studio'?'fetchpriority="high"':''} draggable="false"></picture><span class="home-promo-desktop" aria-hidden="true"><span class="home-feature-copy home-promo-copy"><span class="home-promo-headline">${headline}</span><span class="home-promo-subtitle">${esc(b.subtitle)}</span><span class="home-promo-cta">${esc(b.cta)} ${icon('chevron')}</span></span></span></a>${preload}`;
}
// A jump to an unvisited desktop slide can outrun the next-image preload.
function prepareHomeBanner(b){
 if(!homeWideBanner(b.id)||!window.matchMedia('(min-width: 801px)').matches)return;
 const image=new Image();
 if(b.artwork){image.src=homeEventMobileApp()?b.artwork.mobile:b.artwork.desktop;return image.decode();}
 image.sizes=homeBannerDesktopSizes;
 image.srcset=homeBannerDesktopSources(b.id);
 return image.decode();
}
function homeRailHTML(id,label,content,kind){return `<div class="home-rail-shell">${kind==='profile'||id==='home-playlist-rail'?'':`<div class="home-rail-controls"><button type="button" data-home-scroll="-1" aria-controls="${id}" aria-label="${esc(label)} 이전 보기">${icon('chevron')}</button><button type="button" data-home-scroll="1" aria-controls="${id}" aria-label="${esc(label)} 다음 보기">${icon('chevron')}</button></div>`}<div id="${id}" class="home-rail home-${kind}-rail" role="region" aria-roledescription="캐러셀" aria-label="${esc(label)}" tabindex="0">${content}</div></div>`;}
function homePlaylistCard(p,tracks=null,{compact=false,footer=''}={}){
 if(!compact)return recommendedPlaylistCard(p);
 let art=playlistArt(p);for(const t of p.covers||[])art=homeReplaceArtwork(art,[t],'collection-tile');
 if(compact)return `<article class="home-playlist-card home-playlist-compact">
  <div class="home-playlist-art"><a href="#playlist/${esc(p.id)}" aria-label="${esc(p.name)} 상세">${art}</a></div>
  <a class="home-playlist-info" href="#playlist/${esc(p.id)}">
   <h3 class="home-playlist-name" title="${esc(p.name)}">${esc(p.name)}</h3>
   <div class="home-playlist-count">${playlistOwnerNickname(p)} <span>${number(Number(p.tracks)||0)}곡</span></div>
  </a>${footer}</article>`;
}

function homeProfileCard(p,kind){return `<article class="home-profile-card"><a href="#${kind}/${esc(p.id)}" title="${esc(p.name)}"><div class="profile-frame-canvas avatar-frame-host">${avatarImage(p,kind,false)}</div><div class="home-profile-name"><span>${userNickname(p.name,{profileId:kind==='artist'?null:p.id,artistId:p.id,entityType:kind,userId:p.user_id})}</span>${p.partner_badge?`<span class="partner-badge" aria-label="${esc(p.partner_badge)}">✓ ${esc(p.partner_badge)}</span>`:''}</div></a></article>`;}
// Home curation only: keep Ina's data, directory entry and profile route intact.
const homeExcludedArtistIds=new Set(['0c2ecb21-3deb-4828-a48f-9ccf810eadff']);
function homeProfileSection(kind,title,href){return `<section id="home-${kind}s" class="listening-section home-profile-section" data-home-kind="${kind}"><div class="section-heading"><h2 id="home-${kind}-heading">${esc(title)}</h2>${kind==='producer'?'':`<a class="home-more-link" href="${href}" aria-label="${esc(title)} 더보기">+더보기</a>`}</div><div id="home-${kind}-panel" role="group" aria-labelledby="home-${kind}-heading" aria-busy="true"><p class="home-load-message" role="status">프로필을 불러오고 있습니다.</p></div></section>`;}
function mountHomeRail(target){
 homeRailCleanups.get(target.id)?.();homeRailCleanups.delete(target.id);
 const rail=target.querySelector?.('.home-rail');if(!rail?.addEventListener)return;
 const buttons=target.querySelectorAll('[data-home-scroll]'),motion=window.matchMedia('(prefers-reduced-motion: reduce)');
 const update=()=>{const end=rail.scrollWidth-rail.clientWidth;for(const b of buttons)b.disabled=Number(b.dataset.homeScroll)<0?rail.scrollLeft<=1:rail.scrollLeft>=end-1;};
 const move=direction=>rail.scrollBy({left:direction*Math.max(rail.clientWidth*.8,160),behavior:motion.matches?'instant':'smooth'});
 const click=e=>{const b=e.target.closest('[data-home-scroll]');if(b&&!b.disabled)move(Number(b.dataset.homeScroll));};
 const key=e=>{if(!rail.contains(e.target)||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();if(e.key==='Home'||e.key==='End')rail.scrollTo({left:e.key==='Home'?0:rail.scrollWidth,behavior:motion.matches?'instant':'smooth'});else move(e.key==='ArrowLeft'?-1:1);};
 target.addEventListener('click',click);target.addEventListener('keydown',key);rail.addEventListener('scroll',update,{passive:true});window.addEventListener('resize',update);
 const observer=typeof ResizeObserver==='function'?new ResizeObserver(update):null;observer?.observe(rail);update();
 homeRailCleanups.set(target.id,()=>{target.removeEventListener('click',click);target.removeEventListener('keydown',key);rail.removeEventListener('scroll',update);window.removeEventListener('resize',update);observer?.disconnect();});
}
function homeHTML(){return `<div class="listening-home listening-home-v2 home-content-refresh"><h1 class="sr-only">홈</h1>
 <section id="home-release" class="home-promo-carousel${homeWideBanner('studio')?' home-promo-wide':''}" aria-label="AIFECT 이용 안내 배너"></section>
 <section id="home-recommended" class="listening-section" aria-busy="true">${homeSection('추천 음악','#charts?period=week')}<div class="home-music-grid"></div><p class="home-load-message">음악을 불러오고 있습니다.</p></section>
 <section id="home-popular" class="listening-section" aria-busy="true">${homeSection('인기 차트','#charts')}</section>
 <section id="home-more" class="listening-section" hidden></section>
 ${homeProfileSection('artist','지금 뜨는 AI 아티스트','#artists?sort=popular')}
 <section id="home-discovery" class="listening-section" aria-busy="true">${homeSection('발견','#discover')}<div class="home-music-grid"></div></section>
 ${homeProfileSection('producer','주목할 작곡가','#producers?sort=popular')}
 <div id="home-bridge" class="home-bridge" hidden><section id="home-sing" class="listening-section" aria-busy="true">${homeSection('이번엔 내 목소리로','#karaoke')}</section><section id="home-conversations" class="listening-section" aria-busy="true">${homeSection('같은 노래, 다른 목소리','#community/covers')}</section></div>
 <section id="home-library" class="listening-section">${homeSection('추천 플레이리스트','#collections')}<div id="home-curations" aria-busy="true"><div class="public-playlist-grid"></div><p class="home-load-message" role="status">플레이리스트를 불러오고 있습니다.</p></div></section>
 </div>`;}
// Escape each run before adding markup; keep Latin glyphs at the original size.
function homeFeatureTitle(title){
 return String(title??'').split(/([\u1100-\u11ff\u3130-\u318f\ua960-\ua97f\uac00-\ud7af]+)/u).map((run,i)=>i%2?`<span class="home-feature-hangul">${esc(run)}</span>`:esc(run)).join('');
}
function releaseHTML(t,next){
 const art=homeArtworkPath(t);
 const playing=typeof current!=='undefined'&&current?.id===t.id&&!audio.paused&&!audio.ended&&!window.AifectAudioAds?.active;
 return `<div class="home-feature-background" aria-hidden="true"><div class="home-feature-backdrop"${art?` style="background-image:url(&quot;${esc(art)}&quot;)"`:''}>${art?`<img src="${esc(art)}" alt="" decoding="async">`:''}</div></div><article class="home-feature-slide"><a class="home-feature-cover" href="#song/${esc(t.id)}" aria-label="${esc(t.title)} 곡 정보">${homeCover(t,'home-feature-art',true)}</a><div class="home-feature-copy"><span class="home-feature-label">FEATURED MUSIC</span><div class="home-feature-title-row"><h2><a href="#song/${esc(t.id)}" title="${esc(t.title)}">${homeFeatureTitle(t.title)}</a></h2><span class="home-feature-divider" aria-hidden="true"></span><button type="button" class="home-feature-play" data-play="${esc(t.id)}" data-community-toggle aria-label="${esc(t.title)} ${playing?'일시정지':'재생'}" aria-pressed="${playing}">${icon(playing?'ui-pause-action':'ui-play-action')}</button></div><div class="home-feature-artist">${credits(t)}</div>${t.description?`<p class="home-feature-description">${esc(t.description)}</p>`:''}<div class="home-feature-actions"><a class="text-link" href="#song/${esc(t.id)}">곡 정보 보기</a></div></div>${next?`<button class="home-feature-preview" data-home-next aria-label="다음 곡 ${esc(next.title)} 보기">${homeCover(next,'home-preview-art')}<span>UP NEXT</span></button>`:''}</article>`;
}
function bindHomeImages(root){
 homeImagesCleanup?.();homeImagesCleanup=null;
 if(!root?.addEventListener)return;
 const fallback=event=>{const img=event.target;if(img.tagName!=='IMG'||!img.closest('.home-track-art,.home-feature-background,.home-chart-backdrop'))return;if(img.getAttribute('src')!=='/assets/brand/20261117/aifect-icon-512.png')img.src='/assets/brand/20261117/aifect-icon-512.png';};
 root.addEventListener('error',fallback,true);
 homeImagesCleanup=()=>root.removeEventListener('error',fallback,true);
}
// Geometry uses projected widths (perspective + rotation), with 12% overlap.
function homeFloatGeometry(width,count,coverSize=0){
 const radius=Math.min(width>=540?3:width>=360?2:1,Math.floor(count/2));
 const scales=[1,.84,.69,.55,.42],angles=[0,14,22,28,34],depth=[0,-12,-24,-36,-60];
 const widths=scales.map((s,i)=>s*Math.cos(angles[i]*Math.PI/180)*1000/(1000-depth[i]));
 const positions=[0];for(let i=1;i<5;i++)positions[i]=positions[i-1]+.88*(widths[i-1]+widths[i])/2;
 const size=coverSize||Math.min(220,Math.max(1,width-12)/(2*positions[radius]+widths[radius]));
 if(coverSize&&radius){const fit=Math.max(0,(width-88)/size-widths[radius])/(2*positions[radius]);for(let i=1;i<5;i++)positions[i]*=Math.min(.63,fit);}
 return {radius,size,positions,scales,angles,depth};
}
function homeFloatPose(slot,g){
 const d=Math.min(4,Math.abs(slot)),sign=Math.sign(slot),z=g.depth[d];
 return `translate3d(${sign*g.positions[d]*g.size*(1000-z)/1000}px,${d*d*1.5}px,${z}px) rotateY(${-sign*g.angles[d]}deg) scale(${g.scales[d]})`;
}
// Each consumer owns its cleanup; editorial slides never subscribe to audio.
function mountFeatureCarousel(root,tracks,{renderSlide=releaseHTML,prepareSlide,label='추천 음악',previousLabel='이전 추천곡',nextLabel='다음 추천곡',dotsLabel='추천곡 선택',syncAudio=true,coverflow=false,initialId,initialPaused=false,intervalMs=5500,showCount=false,pauseForDialogs=false,retainOnRoute=null,numericControls=false}={}){
 if(!tracks.length)return;
 const multi=tracks.length>1;
 const initialIndex=Math.max(0,tracks.findIndex(t=>t.id===initialId));
 const previous=multi&&!numericControls?`<button class="home-feature-arrow home-feature-prev" aria-label="${esc(previousLabel)}">${icon('chevron')}</button>`:'';
 let navigation='';
 if(multi){
  const autoplay=`<button ${numericControls?'type="button" data-home-autoplay':'class="home-feature-autoplay"'} aria-label="${initialPaused?'자동 롤링 재개':'자동 롤링 일시정지'}">${icon(initialPaused?'play':'pause')}</button>`;
  if(numericControls){
   navigation=`<div class="home-promo-controls" role="group" aria-label="안내 배너 조작">
    <button type="button" data-home-prev aria-label="${esc(previousLabel)}">${icon('chevron')}</button>
    <span class="home-promo-count" aria-live="off" aria-atomic="true" style="--home-promo-count-digits:${String(tracks.length).length}"><span class="home-promo-current">${initialIndex+1}</span> <span class="home-promo-total">/ ${tracks.length}</span></span>
    <button type="button" data-home-next aria-label="${esc(nextLabel)}">${icon('chevron')}</button>
    <span class="home-promo-separator" aria-hidden="true"></span>${autoplay}
   </div>`;
  }else{
   navigation=`<button class="home-feature-arrow home-feature-next" aria-label="${esc(nextLabel)}">${icon('chevron')}</button><div class="home-feature-pagination">${autoplay}${showCount?`<span class="home-feature-count" aria-label="${initialIndex+1} / ${tracks.length}">${initialIndex+1} / ${tracks.length}</span>`:''}<div class="home-feature-dots" aria-label="${esc(dotsLabel)}">${tracks.map((t,i)=>`<button data-home-slide="${i}" aria-label="${i+1}. ${esc(t.title)}" aria-pressed="${i===initialIndex}"></button>`).join('')}</div></div>`;
  }
 }
 root.innerHTML=`<div class="home-feature" role="region" aria-roledescription="캐러셀" aria-label="${esc(label)}">${previous}<div class="home-feature-stage">${renderSlide(tracks[initialIndex],multi?tracks[(initialIndex+1)%tracks.length]:null,tracks,initialIndex)}</div>${navigation}</div>`;
 // Minimal DOM renderers used by navigation tests do not implement browser events.
 if(!root.addEventListener)return;
 const feature=root.querySelector('.home-feature'),stage=root.querySelector('.home-feature-stage'),motion=window.matchMedia('(prefers-reduced-motion: reduce)');
 const controls=multi&&numericControls?feature.querySelector('.home-promo-controls'):null;
 const pageCount=controls?.querySelector('.home-promo-count'),currentPage=controls?.querySelector('.home-promo-current');
 let pendingIndex=null,pendingAutoplay=false,requestNumber=0;
 let index=initialIndex,timer=null,transitionTimer=null,manualPause=initialPaused,hover=false,focus=false,start=null,suppressClick=false,disposed=false;
 const syncPlayback=()=>{if(!syncAudio)return;const b=stage.querySelector?.('.home-feature-slide .home-feature-play');if(!b||typeof audio==='undefined')return;const playing=current?.id===tracks[index].id&&!audio.paused&&!audio.ended&&!window.AifectAudioAds?.active;b.innerHTML=icon(playing?'ui-pause-action':'ui-play-action');b.setAttribute('aria-pressed',String(playing));b.setAttribute('aria-label',tracks[index].title+(playing?' 일시정지':' 재생'));};
 const clear=()=>{clearTimeout(timer);timer=null;};
 const clearTransition=()=>{clearTimeout(transitionTimer);transitionTimer=null;stage.querySelectorAll('.home-feature-outgoing').forEach(el=>el.remove());stage.removeAttribute('data-home-direction');};
 const schedule=()=>{
  clear();
  pageCount?.setAttribute('aria-live',manualPause||focus||motion.matches?'polite':'off');
  if(multi&&pendingIndex===null&&!start&&!manualPause&&!hover&&!focus&&!motion.matches&&!document.hidden&&!(pauseForDialogs&&document.querySelector?.('dialog[open]')))timer=setTimeout(()=>{if(!root.isConnected)return cleanup();go(index+1,true);},intervalMs);
 };
 const go=async (value,autoplay=false)=>{
  const target=(value+tracks.length)%tracks.length,request=++requestNumber;
  const direction=value>(pendingIndex??index)?'next':'previous';
  pendingIndex=null;
  if(target===index){schedule();return;}
  const ready=prepareSlide?.(tracks[target]);
  if(ready){
   clear();pendingIndex=target;pendingAutoplay=autoplay;
   try{await ready;}
   catch{
    if(!disposed&&request===requestNumber){pendingIndex=null;schedule();}
    return;
   }
   if(disposed||request!==requestNumber)return;
   pendingIndex=null;
  }
  index=target;clearTransition();
  const old=document.createElement('div');old.className='home-feature-outgoing';old.setAttribute('aria-hidden','true');old.inert=true;
  old.innerHTML=coverflow?(stage.querySelector('.home-feature-background')?.outerHTML||''):stage.innerHTML;
  if(!coverflow)stage.setAttribute('data-home-direction',direction);
  stage.innerHTML=renderSlide(tracks[index],multi?tracks[(index+1)%tracks.length]:null,tracks,index);stage.append(old);syncPlayback();
  const finish=e=>{if(e&&e.target!==old)return;if(stage.contains(old))clearTransition();};
  old.addEventListener('animationend',finish);
  if(motion.matches)finish();else transitionTimer=setTimeout(finish,coverflow?850:500);
  if(focus)focus=feature.contains(document.activeElement);
  if(currentPage)currentPage.textContent=String(index+1);
  else{
   feature.querySelectorAll('.home-feature-dots [data-home-slide]').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));
   const count=feature.querySelector?.('.home-feature-count');if(count){count.textContent=(index+1)+' / '+tracks.length;count.setAttribute('aria-label',(index+1)+' / '+tracks.length);}
  }
  schedule();
 };
 const click=e=>{
  if(suppressClick){suppressClick=false;if(e.detail!==0){e.preventDefault();e.stopPropagation();return;}}
  if(controls?.contains(e.target)){e.preventDefault();e.stopPropagation();}
  if(e.target.closest?.('[data-home-app-choose]')){e.preventDefault();dialog(homeAppDownloadDialogHTML());schedule();return;}
  const b=e.target.closest('button');if(!b)return;
  if(b.matches('.home-feature-prev')||b.hasAttribute('data-home-prev'))go((pendingIndex??index)-1);
  else if(b.matches('.home-feature-next,[data-home-next]'))go((pendingIndex??index)+1);
  else if(b.hasAttribute('data-home-slide'))go(Number(b.dataset.homeSlide));
  else if(b.matches('.home-feature-autoplay')||b.hasAttribute('data-home-autoplay')){
   manualPause=!manualPause;
   // Stop an automatic slide that is still decoding its artwork.
   if(controls&&manualPause&&pendingIndex!==null&&pendingAutoplay){pendingIndex=null;requestNumber++;}
   // Explicit resume takes effect while the pointer or focus is still on the toggle.
   if(!manualPause){hover=false;focus=false;}
   b.setAttribute('aria-label',manualPause?'자동 롤링 재개':'자동 롤링 일시정지');
   b.innerHTML=icon(manualPause?'play':'pause');schedule();
  }else schedule();
 };
 const enter=e=>{if(e.pointerType==='touch')return;hover=true;clear();},leave=e=>{hover=false;if(e.pointerType!=='touch')start=null;schedule();},focusIn=()=>{focus=true;schedule();},focusOut=e=>{focus=feature.contains(e.relatedTarget);schedule();};
 const key=e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();go((pendingIndex??index)+(e.key==='ArrowLeft'?-1:1));}};
 const down=e=>{
  if(e.isPrimary===false){if(start)start.cancelled=true;return;}
  if(e.button!=null&&e.button!==0)return;
  suppressClick=false;if(!multi||controls?.contains(e.target))return;
  start={x:e.clientX,y:e.clientY,id:e.pointerId,axis:null,cancelled:false};clear();
 };
 const move=e=>{
  if(!start||e.pointerId!==start.id||start.cancelled)return;
  const dx=Math.abs(e.clientX-start.x),dy=Math.abs(e.clientY-start.y);
  if(!start.axis&&Math.max(dx,dy)>10){if(dx>dy*1.25)start.axis='x';else if(dy>=dx)start.axis='y';}
  if(start.axis==='x'&&dx>45)feature.setPointerCapture?.(e.pointerId);
 };
 const up=e=>{
  if(!start||e.pointerId!==start.id)return;
  const gesture=start,dx=e.clientX-gesture.x,dy=e.clientY-gesture.y;start=null;
  if(!gesture.cancelled&&gesture.axis!=='y'&&Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.25){suppressClick=true;go((pendingIndex??index)+(dx<0?1:-1));}
  else schedule();
 };
 const cancel=e=>{if(!start||e.pointerId!==start.id)return;start=null;schedule();};
 const lostCapture=e=>{if(e.target===feature)cancel(e);};
 // Capture prevents a completed swipe from activating a nested song/play link.
 const listeners=[['click',click,true],['pointerenter',enter],['pointerleave',leave],['focusin',focusIn],['focusout',focusOut],['keydown',key],['pointerdown',down],['pointermove',move],['pointerup',up],['pointercancel',cancel],['lostpointercapture',lostCapture]];
 for(const [name,fn,options] of listeners)feature.addEventListener(name,fn,options);
 const playbackEvents=['play','pause','ended','emptied','loadedmetadata'];
 if(syncAudio&&typeof audio!=='undefined')for(const event of playbackEvents)audio.addEventListener(event,syncPlayback);
 // Only the displayed artwork is eager; preview/remaining slides load on demand.
 const motionChange=()=>{if(motion.matches)clearTransition();schedule();};
 const routeChange=()=>{if(!retainOnRoute?.())cleanup();};
 document.addEventListener('visibilitychange',schedule);window.addEventListener('hashchange',routeChange);motion.addEventListener('change',motionChange);
 if(pauseForDialogs)document.addEventListener('close',schedule,true);
 function cleanup(){disposed=true;clear();clearTransition();for(const [name,fn,options] of listeners)feature.removeEventListener(name,fn,options);if(syncAudio&&typeof audio!=='undefined')for(const event of playbackEvents)audio.removeEventListener(event,syncPlayback);document.removeEventListener('visibilitychange',schedule);if(pauseForDialogs)document.removeEventListener('close',schedule,true);window.removeEventListener('hashchange',routeChange);motion.removeEventListener('change',motionChange);}
 // External tabs end any abandoned gesture and use the current hover/focus.
 // Keep deliberate pauses and accessibility preferences when selecting by ID.
 cleanup.state=()=>({initialId:tracks[index].id,initialPaused:manualPause});
 cleanup.select=id=>{
  const target=tracks.findIndex(track=>track.id===id);if(disposed||target<0)return;
  start=null;suppressClick=false;hover=feature.matches?.(':hover')||false;focus=feature.contains(document.activeElement);
  go(target);
 };
 schedule();return cleanup;
}
function mountHomeGuidance(root){
 const options={renderSlide:homeBannerHTML,prepareSlide:prepareHomeBanner,label:'AIFECT 이용 안내',previousLabel:'이전 안내 배너',nextLabel:'다음 안내 배너',dotsLabel:'안내 배너 선택',syncAudio:false,pauseForDialogs:true,numericControls:!homeEventMobileApp()};
 const regular=homeBanners.filter(b=>b.id!=='open-event');
 if(Date.now()>=homeEventEnd)return mountFeatureCarousel(root,regular,options);
 let carousel=mountFeatureCarousel(root,homeBanners,options);
 if(!carousel)return;
 let timer;
 function stopWatching(){
  clearTimeout(timer);
  document.removeEventListener('visibilitychange',check);
  window.removeEventListener('pageshow',check);
 }
 function check(){
  clearTimeout(timer);
  const remaining=homeEventEnd-Date.now();
  if(remaining>0){timer=setTimeout(check,Math.min(remaining,2147483647));return;}
  stopWatching();
  const state=carousel.state();carousel();
  carousel=mountFeatureCarousel(root,regular,{...options,...state});
 }
 document.addEventListener('visibilitychange',check);
 window.addEventListener('pageshow',check);
 check();
 return ()=>{stopWatching();carousel();};
}
function updateHomeAccount(){
 document.querySelectorAll('.listening-home [data-like]').forEach(b=>{b.classList.toggle('is-active',liked(b.dataset.like));b.setAttribute('aria-pressed',String(liked(b.dataset.like)));});
}

function homeSingHTML(tracks){
 const tile=(t,featured)=>`<article class="sing-discovery-tile ${featured?'is-featured':''}"><a class="sing-discovery-art" href="#song/${esc(t.id)}" aria-label="${esc(t.title)} 곡 정보">${homeCover(t,'mini-cover')}</a><div class="sing-discovery-copy"><a href="#song/${esc(t.id)}"><h3>${esc(t.title)}</h3></a><span class="sing-discovery-credits">${credits(t)}</span><small>${esc(t.genre)} · ${time(t.duration)}</small>${featured?'<p>좋아하는 이 곡을,<br>이제 당신의 목소리로.</p>':''}<div class="sing-discovery-actions"><button class="small-button" data-play="${esc(t.id)}" data-community-toggle aria-label="${esc(t.title)} 원곡 재생">${icon('ui-play-action')} 재생</button><a class="small-button sing-discovery-start" href="#sing/${esc(t.id)}" aria-label="${esc(t.title)} 부르기">${icon('mic')} 부르기</a></div><a class="sing-discovery-covers" href="#song/${esc(t.id)}?covers=all">다른 목소리 만나기 ${icon('chevron')}</a></div></article>`;
 if(!tracks.length)return homeSection('이번엔 내 목소리로','#karaoke')+'<div class="home-empty-inline"><p>다음에 부를 음악을 준비하고 있습니다.</p><a href="#community/covers" class="text-link">먼저 커버곡 들어보기</a></div>';
 const featured=tracks.slice(0,3),more=tracks.slice(3,6);
 return `<div class="sing-discovery"><header class="sing-discovery-heading"><div><h2>이번엔 내 목소리로</h2><p>좋아하는 노래를, 나만의 목소리로 불러 보세요.</p></div>${homeMore('이번엔 내 목소리로','#karaoke')}</header><div class="sing-discovery-featured"><div class="sing-discovery-label">${icon('mic')} 당신의 목소리를 기다리는 곡</div><div class="sing-discovery-grid">${featured.map(t=>tile(t,true)).join('')}</div></div>${more.length?`<div class="sing-discovery-subheading"><h3>${icon('mic')} 이런 곡은 어때요?</h3><a class="text-link" href="#karaoke">더 많은 곡 둘러보기 ${icon('chevron')}</a></div><div class="sing-discovery-grid sing-discovery-more">${more.map(t=>tile(t,false)).join('')}</div>`:''}</div>`;
}

// Resolved CSS Grid tracks include zero-width auto-fit tracks when empty.
// Count those tracks too: sparse data must never change the shelf's capacity.
function homeCapacity(selector){
 const grid=$(selector);
 return grid?Math.max(1,getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length)*2:2;
}
function homeUnique(items){return [...new Map(items.filter(t=>t?.id).map(t=>[t.id,t])).values()];}
function homePlaylistShelf(playlists,limit){
 const items=homeUnique(playlists.filter(p=>p.tracks>0&&p.is_public)).slice(0,limit);
 return '<div class="public-playlist-grid">'+items.map(p=>homePlaylistCard(p)).join('')+'</div>'+
  (!items.length?'<p class="home-empty-inline" role="status">아직 추천 플레이리스트가 없습니다.</p>':'');
}
function homeSelectMusic(data,limits,already=[]){
 const tracks=homeUnique(data.tracks||[]),byId=new Map(tracks.map(t=>[t.id,t]));
 const latest=homeUnique((data.releases||[]).map(id=>byId.get(id))).slice(0,limits.music);
 const reserved=new Set(latest.map(t=>t.id)),other=new Set(already);
 // Keep the recommendation score first. Within each score, prefer new songs
 // over repeats in a featured position, the chart, or the latest shelf.
 const tier=t=>reserved.has(t.id)?2:other.has(t.id)?1:0;
 const score=t=>(Number(t.plays)||0)+3*(Number(t.likes)||0);
 const ranked=tracks.slice().sort((a,b)=>score(b)-score(a)||tier(a)-tier(b));
 const recommended=ranked.slice(0,limits.music);
 for(const t of recommended)reserved.add(t.id);
 const discovery=[],seen=new Map(),remaining=tracks.slice();
 const tags=t=>[...new Set(['artist:'+(t.artist_id||t.producer_id),...(t.genres||[t.genre]).filter(Boolean).map(g=>'genre:'+g),...(t.moods||[]).map(m=>'mood:'+m)])];
 const counts=t=>tags(t).reduce((n,key)=>n+(seen.get(key)||0)*(key.startsWith('artist:')?3:1),0);
 while(remaining.length&&discovery.length<limits.discovery){
  // Within a reuse tier, rotate artists, genres and moods. Ties retain score order.
  let best=0;
  for(let i=1;i<remaining.length;i++){
   const a=remaining[i],b=remaining[best];
   if(tier(a)<tier(b)||(tier(a)===tier(b)&&counts(a)<counts(b)))best=i;
  }
  const [t]=remaining.splice(best,1);discovery.push(t);
  for(const key of tags(t))seen.set(key,(seen.get(key)||0)+1);
 }
 return {latest,recommended,discovery};
}


function renderHome(ticket){
 cleanupHome();
 const controller=homeRequestController=new AbortController();
 const main=$('#main');routeTracks=[];main.classList.remove('motion-enter');main.innerHTML=homeHTML();main.removeAttribute('aria-busy');window.scrollTo({top:0,behavior:'instant'});updateHomeAccount();bindHomeImages(main);
 const revision=apiRevision,account=me?.id||'',displayed=new Set(),markup=new WeakMap();
 const active=target=>!controller.signal.aborted&&ticket===renderId&&target?.isConnected&&revision===apiRevision;
 const addTracks=tracks=>{remember(tracks);const known=new Set(routeTracks.map(t=>t.id));routeTracks.push(...tracks.filter(t=>!known.has(t.id)));};
 const paint=(target,html)=>{if(markup.get(target)!==html||!displayed.has(target)){target.innerHTML=html;markup.set(target,html);}displayed.add(target);target.removeAttribute('aria-busy');};
 const release=$('#home-release');
 homeCarouselCleanup=mountHomeGuidance(release);
 let pool=null,playlists=null,chartIds=[],lastLayout='',requested=0;
 const capacities=()=>({music:homeCapacity('#home-recommended>.home-music-grid'),discovery:homeCapacity('#home-discovery>.home-music-grid'),playlist:homeCapacity('#home-curations>.public-playlist-grid')});
 const shelf=(id,title,href,d)=>{const target=$('#'+id),tracks=(d.tracks||[]).slice(0,12);addTracks(tracks);paint(target,homeSection(title,href)+(tracks.length?'<div class="home-music-grid">'+tracks.map(homeCard).join('')+'</div>':'<p class="home-empty-inline">아직 공개된 음악이 없습니다.</p>'));};
 const refreshShelves=()=>{
  const limits=capacities(),key=[limits.music,limits.discovery,limits.playlist,...chartIds].join(':');
  if(key===lastLayout)return;lastLayout=key;
  if(pool){
   const {latest,recommended,discovery}=homeSelectMusic(pool,limits,chartIds);
   const render=(id,title,href,items)=>{
    const target=$('#'+id);addTracks(items);
    paint(target,homeSection(title,href)+'<div class="home-music-grid">'+items.map(homeCard).join('')+'</div>'+
     (!items.length?'<p class="home-empty-inline">아직 공개된 음악이 없습니다.</p>':''));
   };
   render('home-recommended','추천 음악','#charts?period=week',recommended);
   render('home-discovery','발견','#discover',discovery);
   const more=$('#home-more');more.hidden=!latest.length;
   render('home-more','최신곡','#charts/releases',latest);
  }
  if(playlists)paint($('#home-curations'),homePlaylistShelf(playlists,limits.playlist));
 };
 const chartPath='/api/catalog?section=tracks&chart=top&period=week&limit=12';
 let chartMarkup='';
 const paintChart=(d,updateShelves=true)=>{
  const target=$('#home-popular'),tracks=d.tracks||[];addTracks(tracks);
  const rollover=d.chart?.next_rollover_at,periodActivity=!!rollover;
  const html=tracks.length?homeChartHTML(tracks,{periodActivity}):homeSection('인기 차트','#charts')+'<p class="home-empty-inline">아직 집계된 음악이 없습니다.</p>';
  if(chartMarkup!==html||!displayed.has(target)){
   const initialId=homeChartCarouselCleanup?.currentId?.();homeChartCarouselCleanup?.();homeChartCarouselCleanup=null;
   paint(target,initialId&&tracks.length?homeChartHTML(tracks,{initialId,periodActivity}):html);
   chartMarkup=html;
   homeChartCarouselCleanup=mountHomeChartCarousel(target,tracks,{signal:controller.signal,initialId});
   bindChartPlayback();
  }
  if(updateShelves){chartIds=tracks.slice(0,7).map(t=>t.id);refreshShelves();}
  chartWatch(rollover);
 };
 const chartWatch=typeof watchChartReads==='function'?watchChartReads(async()=>{
  const currentRevision=apiRevision;
  const d=await api(chartPath,'GET',undefined,{fresh:true,signal:controller.signal});
  if(!controller.signal.aborted&&ticket===renderId&&account===(me?.id||'')&&currentRevision===apiRevision&&chartReadExpiry(d,Infinity)>Date.now())paintChart(d,false);
 },controller.signal):()=>{};

 const paintSing=d=>{addTracks(d.tracks);paint($('#home-sing'),homeSingHTML(d.tracks));};
 const paintConversations=d=>shelf('home-conversations','같은 노래, 다른 목소리','#community/covers',{tracks:(d.tracks||[]).slice(0,6)});
 const paintCurations=d=>{playlists=d.playlists||[];lastLayout='';refreshShelves();};
 const profileRequests={artist:0,producer:0};
 const loadProfiles=async kind=>{
  const target=$('#home-'+kind+'-panel');if(!target?.isConnected)return;const sequence=++profileRequests[kind];
  target.setAttribute('aria-busy','true');markup.delete(target);
  homeRailCleanups.get(target.id)?.();homeRailCleanups.delete(target.id);
  target.innerHTML='<p class="home-load-message" role="status">프로필을 불러오고 있습니다.</p>';
  const path='/api/discovery/profiles?'+new URLSearchParams({kind,sort:'popular'});
  const show=d=>{if(!active(target)||sequence!==profileRequests[kind])return;const items=(d.profiles||[]).filter(p=>kind!=='artist'||!homeExcludedArtistIds.has(p.id)).slice(0,7);paint(target,items.length?'<div class="home-profile-grid">'+items.map(p=>homeProfileCard(p,kind)).join('')+'</div>':'<p class="home-empty-inline" role="status">아직 공개곡이 있는 프로필이 없습니다.</p>');};
  const cached=peekApiRead(path,{display:true});if(cached)show(cached);
  try{show(await api(path,'GET',undefined,{signal:controller.signal}));}catch{if(active(target)&&sequence===profileRequests[kind]&&!cached){paint(target,'<div class="home-load-error" role="alert"><p>프로필을 불러오지 못했습니다.</p><button type="button" class="small-button" data-home-profile-retry="'+kind+'">다시 시도</button></div>');}}
 };
 if(main.addEventListener){
  main.addEventListener('click',e=>{
   const retry=e.target.closest('[data-home-profile-retry]');
   if(retry)void loadProfiles(retry.dataset.homeProfileRetry);
  },{signal:controller.signal});
 }
 for(const kind of ['artist','producer'])void loadProfiles(kind);
 const slotsFor=()=>Math.min(64,Math.max(8,2**Math.ceil(Math.log2(capacities().music))));
 const discoveryJob=slots=>{
  requested=slots;
  return ['/api/discovery?home=1&slots='+slots,d=>{if(slots===requested){pool=d;lastLayout='';refreshShelves();}},'home-recommended'];
 };
 const jobs=[discoveryJob(slotsFor()),[chartPath,paintChart,'home-popular'],['/api/karaoke',paintSing,'home-sing'],['/api/community?kind=cover',paintConversations,'home-conversations'],['/api/playlists?sort=recent&home=1',paintCurations,'home-curations']];
 for(const [path,show] of jobs){const cached=peekApiRead(path,{display:true});if(cached)show(cached);}
 const load=async([path,show,id])=>{const target=$('#'+id);try{
  let d=await api(path,'GET',undefined,{signal:controller.signal});
  if(id==='home-popular'&&typeof chartReadExpiry==='function'&&chartReadExpiry(d,Infinity)<=Date.now())d=await api(path,'GET',undefined,{fresh:true,signal:controller.signal});
  if(!controller.signal.aborted&&id==='home-recommended'&&ticket===renderId&&target.isConnected&&revision!==apiRevision)return renderHome(ticket);
  if(active(target)){show(d);updateHomeAccount();}
 }catch{if(active(target)&&!displayed.has(target)){paint(target,'<div class="home-load-error"><p>음악을 불러오지 못했습니다.</p><button class="small-button">다시 시도</button></div>');target.querySelector('button').onclick=()=>load([path,show,id]);if(id==='home-recommended')paint($('#home-discovery'),homeSection('발견','#discover')+'<a class="text-link" href="#discover">음악 둘러보기</a>');}}};
 const resize=()=>{
  // A like can invalidate API reads while this exact home is still mounted.
  // Its already visible shelves must continue responding to width changes.
  if(controller.signal.aborted||ticket!==renderId||!main.isConnected||account!==(me?.id||''))return;
  refreshShelves();
  if(slotsFor()>requested)void load(discoveryJob(slotsFor()));
 };
 const observer=typeof ResizeObserver==='function'?new ResizeObserver(resize):null;
 observer?.observe(main);window.addEventListener('resize',resize,{signal:controller.signal});
 controller.signal.addEventListener('abort',()=>observer?.disconnect(),{once:true});
 const first=load(jobs[0]);
 void first.then(()=>offerPromoConsent(controller.signal)).catch(()=>{});
 for(const job of jobs.slice(1)){
  // The optional singing/community bridge is currently hidden by design.
  if(['home-sing','home-conversations'].includes(job[2])&&$('#home-bridge')?.hidden)continue;
  void load(job);
 }return first;
}
