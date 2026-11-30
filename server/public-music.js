import {artworkURL} from './track-artwork.js';
import {trackList,VISIBLE} from './catalog.js';
import {publicPageRoute} from './public-pages.js';
import {escapeHTML as esc,businessFooterHTML} from '../shared/site-info.js';
import {catalogGenres,validGenre,genreFilterSQL} from '../shared/genres.js';
import {one} from './db.js';
import {titleHTML as coverPickTitleHTML} from '../shared/cover-pick-ui.js';

const guides={
 '/guide/listening':{title:'음악을 듣고 내 플레이리스트에 담기',body:'<h2>원곡과 커버를 함께 발견하세요</h2><p>AIFECT의 홈 화면에서 제작곡을, 플레이의 둘러보기에서 회원이 직접 부른 음악을 찾을 수 있습니다. 곡을 선택하면 제목과 활동명, 곡 소개를 확인하고 재생할 수 있습니다. AI 가수를 선택한 제작곡은 AI 가수 이름으로, 선택하지 않은 곡과 회원의 커버는 올린 사람의 활동명으로 표시됩니다.</p><h2>콘텐츠를 플레이리스트에 담아 주세요</h2><p>내 보관함의 플레이리스트에서 제작곡, 커버곡, 더빙을 함께 저장할 수 있습니다. 커버곡이나 더빙이 포함된 목록은 비공개로 유지됩니다. 내 보관함에서 플레이리스트와 최근 감상, 좋아요를 다시 찾을 수 있습니다. 로그인 없이 1분 미리듣기를 할 수 있으며, 전체곡 감상과 개인 보관 기능에는 로그인이 필요합니다.</p><h2>공개 범위가 바뀐 음악</h2><p>올린 사람이 비공개로 바꾸거나 운영자가 제거한 곡은 목록과 재생에서 제외됩니다. 원곡이 비공개가 되면 연결된 커버도 감상할 수 없으므로, 저장한 곡의 이용 가능 여부가 달라질 수 있습니다.</p>'},
 '/guide/recording':{title:'솔로와 듀엣 녹음 시작하기',body:'<h2>부를 수 있는 곡을 선택하세요</h2><p>플레이 화면에는 제작자가 노래방 이용을 허용하고 반주와 가사 준비가 완료된 곡이 표시됩니다. 곡 안에서 솔로 또는 듀엣을 선택합니다. 듀엣 파트는 성별이 아닌 내 파트와 파트너 파트로 구분합니다.</p><h2>가사와 모니터링</h2><p>녹음 화면에서 현재 가사와 다음 가사를 확인하세요. 이어폰 모니터링을 켜면 내 목소리를 들을 수 있습니다. 스피커로 모니터링하면 울림이 생길 수 있어 이어폰 사용을 권장합니다. 기기에 따라 지연이 달라지며 Bluetooth 이어폰은 추가 지연이 생길 수 있습니다.</p><h2>녹음 후 확인할 순서</h2><p>먼저 녹음 미리듣기로 목소리와 반주의 싱크를 확인하고, 필요한 경우 싱크를 조정하세요. 다음으로 목소리와 반주 볼륨을 맞추고 원음·노래방·스튜디오·홀 중 효과를 선택하세요. 사용자 설정에서는 룸 크기, 에코 크기와 효과 강도를 직접 조절할 수 있습니다.</p><h2>공개 전에는 초안으로</h2><p>바로 게시하지 않을 녹음은 임시 저장하고 마이의 녹음 초안에서 다시 확인하세요. 초안은 저장한 기기에 남으므로 앱 삭제나 기기 저장소 초기화 전에 필요한 녹음을 확인해야 합니다. 완성된 커버는 공개한 뒤 다른 회원이 감상하고 좋아요로 다시 찾을 수 있습니다.</p>'},
 '/guide/community':{title:'음악으로 연결되는 커뮤니티와 크루',body:'<h2>음악에서 사람을 만나세요</h2><p>커뮤니티에서 커버와 듀엣을 듣고, 활동명을 눌러 그 사람의 프로필과 공개 음악을 확인하세요. 마음에 드는 제작곡은 플레이리스트에 담고, 창작자를 팔로우하면 다시 찾기 쉬워집니다. 메시지는 상대의 프로필에서 시작할 수 있습니다.</p><h2>크루에서는 함께 듣고 대화하세요</h2><p>크루에 가입하지 않았다면 크루 둘러보기에서 검색할 수 있습니다. 가입한 뒤에는 내 크루에서 크루 채팅과 멤버, 크루의 음악을 확인하세요. 가입 전 대화는 새 멤버에게 제공되지 않습니다.</p><h2>음원 문제는 신고하고 운영자가 검토합니다</h2><p>곡 화면의 음원 문제 신고에서 심한 잡음, 녹음 끊김이나 듣기 어려운 소리 등 구체적인 상황을 알려 주세요. 동일 회원의 중복 신고는 한 번만 집계합니다. 서로 다른 회원 3명 이상의 신고 또는 60일간 유효 재생이 없는 곡은 운영자 검토 대상입니다. 신고나 미재생만으로 자동 삭제하지 않습니다.</p><h2>권리와 개인정보를 지켜 주세요</h2><p>직접 만들었거나 게시할 권한이 있는 음악과 이미지만 올려 주세요. 타인의 개인정보나 원치 않는 메시지를 공개하지 마세요. 저작권·이용 관련 문의는 고객센터에서 접수할 수 있습니다.</p><p><a href="/contact">고객센터</a> · <a href="/terms">이용약관</a></p>'}
};
const description=t=>{
 const value=String(t.description||'').trim();
 return !value||['없음','없습니다','none','null'].includes(value.toLowerCase())||/^[\s\d\p{P}\p{S}]+$/u.test(value)?'':value;
};
const kind=t=>t.kind==='cover'?(t.cover_mode==='duet'?'듀엣 커버':'솔로 커버'):'제작곡';
const length=t=>`${Math.floor((Number(t.duration)||0)/60)}:${String(Math.floor((Number(t.duration)||0)%60)).padStart(2,'0')}`;
function artwork(t){
 return `<img class="public-artwork" src="${esc(artworkURL(t))}" alt="${esc(t.title+' 커버')}" width="192" height="192" loading="lazy">`;
}
function nickname(name,id,artist=false){return /^[\w-]+$/.test(id||'')?`<span class="user-nickname" data-user-nickname data-profile-preview="${artist?'artist:':''}${esc(id)}" role="button" tabindex="0" aria-haspopup="dialog" aria-label="${esc(name)} 프로필 보기">${esc(name)}</span>`:esc(name);}
function performer(t){return nickname(t.kind==='cover'?t.producer:t.artist,t.kind!=='cover'&&t.has_ai_artist?t.artist_id:t.producer_id,t.kind!=='cover'&&!!t.has_ai_artist);}
function card(t){return `<article class="music-card"><a href="/music/${encodeURIComponent(t.id)}" tabindex="-1" aria-hidden="true">${artwork(t)}</a><div><span class="public-kicker">${kind(t)} · ${length(t)}</span><h2><a href="/music/${encodeURIComponent(t.id)}">${coverPickTitleHTML(t)}</a></h2><p>${performer(t)}</p><p class="public-tags">${(t.genres||[t.genre]).filter(Boolean).map(g=>`<a href="/music?genre=${encodeURIComponent(g)}">${esc(g)}</a>`).join(' ')}</p>${description(t)?`<p class="public-description">${esc(description(t))}</p>`:''}<a class="public-listen" href="/#song/${encodeURIComponent(t.id)}">노래 듣기 <span aria-hidden="true">▷</span></a></div></article>`;}
function nav(){return '<nav class="public-nav" aria-label="음악과 이용 안내"><a href="/music">공개 음악</a><a href="/about">AIFECT 소개</a><a href="/guide/listening">감상·플레이리스트</a><a href="/guide/recording">녹음 안내</a><a href="/guide/community">커뮤니티·크루</a></nav>';}
function songMetadata(t,path,summary){
 const url='https://aifect.co.kr'+path;
 const image='https://aifect.co.kr'+(t.artwork_id?artworkURL(t):'/assets/aifect-logo.png');
 const data={'@context':'https://schema.org','@type':'MusicRecording',name:t.title,byArtist:{'@type':'MusicGroup',name:t.artist},url,image};
 return `<meta property="og:type" content="music.song"><meta property="og:site_name" content="AIFECT"><meta property="og:title" content="${esc(t.title+' · '+t.artist)}"><meta property="og:description" content="${esc(summary)}"><meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(image)}"><meta name="twitter:card" content="summary_large_image"><script type="application/ld+json">${JSON.stringify(data).replaceAll('<','\\u003c')}</script>`;
}
function document(title,body,path,{summary="",noindex=false,song}={}){return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} | AIFECT</title><meta name="description" content="${esc(summary||title+". AIFECT의 공개 음악과 참여형 음악 커뮤니티.")}">${noindex?'<meta name="robots" content="noindex,follow">':''}<link rel="canonical" href="https://aifect.co.kr${esc(path)}">${song?songMetadata(song,path,summary):''}<link rel="stylesheet" href="/design-system.css"><link rel="stylesheet" href="/cover-pick.css"><link rel="stylesheet" href="/policies.css"><link rel="stylesheet" href="/scroll-top.css"><script defer src="/scroll-top.js"></script><link rel="stylesheet" href="/brand.css"><link rel="stylesheet" href="/public-music.css"><link rel="stylesheet" href="/mobile-input.css"></head><body class="legal-site"><header class="legal-header"><a class="legal-brand" href="/">AIFECT</a><a href="/#home">음악 앱 열기</a></header><main class="legal-content public-music">${nav()}<h1>${song?coverPickTitleHTML(song)+' · '+performer(song):esc(title)}</h1>${body}</main><footer class="page-footer">${businessFooterHTML()}</footer><script type="module" src="/nickname-profile-host.js"></script></body></html>`;}
function response(req,html,status=200){return new Response(req.method==='HEAD'?null:html,{status,headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});}
const publicFields='id kind cover_mode is_composer_pick duration artwork_id has_cover cover_version producer title artist genres genre description has_ai_artist artist_id producer_id created ai_tool participation moods original_id original_title accepts_covers'.split(' ');
const viewRow=t=>Object.fromEntries(publicFields.filter(k=>Object.hasOwn(t,k)).map(k=>[k,t[k]]));
export async function readPublicMusicData(req,env,path){
 const single=path.match(/^\/music\/([\w-]+)$/);
 if(!['/','/index.html','/music','/sitemap.xml'].includes(path)&&!single)return {};
 const url=new URL(req.url),q=(url.searchParams.get('q')||'').trim().slice(0,100),genre=url.searchParams.get('genre')||'',category=url.searchParams.get('kind')||'',page=Math.max(1,Math.min(500,Math.trunc(Number(url.searchParams.get('page')))||1));
 let where=single?`${VISIBLE()} AND t.id=?`:VISIBLE(),args=single?[single[1]]:[];
 if(path==='/music'){
  if(q){where+=' AND (t.title LIKE ? ESCAPE \'\\\' OR p.name LIKE ? ESCAPE \'\\\' OR a.name LIKE ? ESCAPE \'\\\')';const pattern='%'+q.replace(/[\\%_]/g,'\\$&')+'%';args.push(pattern,pattern,pattern);}
  if(validGenre(genre)){where+=' AND '+genreFilterSQL();args.push(genre,genre);}
  if(['original','cover'].includes(category)){where+=' AND t.kind=?';args.push(category);}
 }
 const tracks=await trackList(env,where,args,'t.created DESC,t.id',single?1:path==='/sitemap.xml'?1000:path==='/music'?`25 OFFSET ${(page-1)*24}`:12);
 const result={tracks:tracks.map(viewRow)};
 if(single&&tracks[0]){
  const t=tracks[0];
  const related=await trackList(env,`${VISIBLE()} AND t.producer_id=? AND t.id!=?`,[t.producer_id,t.id],'t.created DESC',6);
  const covers=t.kind==='original'?await trackList(env,`${VISIBLE()} AND t.original_id=?`,[t.id],'t.created DESC',6):[];
  const creator=t.has_ai_artist?await one(env,'SELECT name,bio FROM artists WHERE id=?',t.artist_id):await one(env,'SELECT name,bio FROM producers WHERE id=?',t.producer_id);
  Object.assign(result,{related:related.map(viewRow),covers:covers.map(viewRow),creator:creator?{name:creator.name,bio:creator.bio}:null});
 }
 return result;
}
export async function publicMusicRoute(req,env,path,provided){
 if(!['GET','HEAD'].includes(req.method))return null;
 // Normalize known public pages only; unknown/private routes keep their own handling.
 if(/^\/(?:music(?:\/[\w-]+)?|about|guide\/(?:listening|recording|community))\/$/.test(path)){
  const url=new URL(req.url);
  return new Response(null,{status:308,headers:{location:path.slice(0,-1)+url.search,'cache-control':'no-store'}});
 }
 if(path==='/about')return response(req,document('음악을 만들고, 함께 부르는 AIFECT',`<p class="public-lead">AIFECT는 AI로 만든 음악과 사람이 직접 부른 커버를 함께 듣는 음악 서비스입니다. 제작곡을 발견하고, 제작자가 허용한 곡의 반주에 내 목소리를 더하고, 완성된 음악으로 다른 사람과 연결됩니다.</p><h2>제작곡과 커버는 이렇게 구분합니다</h2><p>제작곡에는 올린 사람이 등록한 곡 소개와 제작 도구, AI 아티스트 또는 창작자의 이름이 표시됩니다. AI 아티스트는 창작자가 설정한 음악 활동 프로필이며 실제 가수의 신원을 인증하는 표시가 아닙니다. 커버곡은 참여한 사람의 활동명과 프로필 사진, 연결된 원곡을 표시합니다.</p><h2>처음 방문했다면</h2><ol><li><a href="/music">공개 음악</a>에서 제목·장르로 곡을 찾고 소개를 읽어보세요. 로그인하지 않아도 목록과 곡 정보는 볼 수 있습니다.</li><li>노래 듣기를 누르면 곡 화면이 열립니다. 비회원은 1분 미리듣기, 로그인한 회원은 공개된 전체곡을 무료로 들을 수 있습니다.</li><li>플레이에서 반주 준비가 완료된 곡을 골라 솔로 또는 듀엣으로 참여하세요. <a href="/guide/recording">녹음 안내</a>에서 준비 과정을 확인할 수 있습니다.</li><li>완성된 커버를 공개하거나 좋아하는 제작곡을 플레이리스트에 담아 다시 들어보세요.</li></ol><h2>콘텐츠와 권리</h2><p>창작자는 직접 만들었거나 게시할 권한이 있는 음악과 이미지만 올릴 수 있습니다. 커버 참여는 제작자가 노래방 제공을 허용한 원곡에서 가능합니다. 공개가 중단된 원곡과 연결된 커버는 목록과 재생에서 제외됩니다. 권리 침해 또는 이용 중 문제가 있는 콘텐츠는 곡 화면이나 <a href="/contact">고객센터</a>로 알려 주세요.</p><h2>운영 및 이용 안내</h2><p>AIFECT는 모티브가 운영합니다. <a href="/contact">사업자 정보와 문의 방법</a>, <a href="/pricing">무료 감상·골드 이용 안내</a>, <a href="/privacy">개인정보 처리방침</a>을 확인할 수 있습니다. 공개 음악과 이용 안내는 결제 없이 둘러볼 수 있습니다.</p>`,path));
 if(guides[path])return response(req,document(guides[path].title,guides[path].body,path));
 const single=path.match(/^\/music\/([\w-]+)$/);
 if(!['/','/index.html','/music','/sitemap.xml'].includes(path)&&!single)return null;
 const url=new URL(req.url),q=(url.searchParams.get('q')||'').trim().slice(0,100),genre=url.searchParams.get('genre')||'',category=url.searchParams.get('kind')||'',page=Math.max(1,Math.min(500,Math.trunc(Number(url.searchParams.get('page')))||1));
 const data=provided||await readPublicMusicData(req,env,path),tracks=data.tracks;
 if(path==='/sitemap.xml'){
  const original=await publicPageRoute(req,path),xml=await original.text();
  const links=['/music','/about',...Object.keys(guides),...tracks.map(t=>'/music/'+t.id)];
  return new Response(req.method==='HEAD'?null:xml.replace('</urlset>',links.map(p=>`<url><loc>https://aifect.co.kr${esc(p)}</loc></url>`).join('')+'</urlset>'),{headers:{'content-type':'application/xml; charset=utf-8','cache-control':'no-store'}});
 }
 if(single){
  const t=tracks[0];if(!t)return response(req,document('공개된 음악을 찾을 수 없습니다','<p>비공개 또는 제거된 음악입니다.</p><a href="/music">공개 음악 둘러보기</a>',path,{noindex:true}),404);
  const {related,covers,creator}=data;
  const bio=description({description:creator?.bio});
  const body=`<div class="public-song-head">${artwork(t)}<div><span class="public-kicker">${kind(t)}</span><p class="public-lead">${performer(t)}</p><p>${esc((t.genres||[]).join(' · '))} · ${length(t)}</p><div class="public-preview"><p id="preview-label">로그인 없이 1분 미리듣기</p><audio controls preload="none" aria-labelledby="preview-label" src="/media/${encodeURIComponent(t.id)}/preview">브라우저가 오디오 재생을 지원하지 않습니다. 아래 곡 화면에서 들어보세요.</audio></div><a class="public-listen" href="/#song/${encodeURIComponent(t.id)}">전체곡 듣기 · 곡 화면 열기 <span aria-hidden="true">▷</span></a><p>전체곡은 로그인 후 무료로 들을 수 있습니다.</p></div></div>${description(t)?`<section><h2>창작자의 곡 소개</h2><p class="public-story">${esc(description(t))}</p></section>`:''}${bio?`<section><h2>${t.has_ai_artist?'AI 아티스트 소개':'창작자 소개'} · ${performer(t)}</h2><p class="public-story">${esc(bio)}</p><a href="/#${t.has_ai_artist?'artist/'+encodeURIComponent(t.artist_id):'producer/'+encodeURIComponent(t.producer_id)}">프로필에서 더 보기</a></section>`:''}<h2>곡 정보</h2><dl class="public-details"><div><dt>올린 사람</dt><dd><a href="/#producer/${encodeURIComponent(t.producer_id)}">${nickname(t.producer,t.producer_id)}</a></dd></div><div><dt>공개일</dt><dd>${new Date(t.created*1000).toISOString().slice(0,10)}</dd></div><div><dt>길이</dt><dd>${length(t)}</dd></div>${t.kind==='original'&&t.ai_tool?`<div><dt>등록된 제작 도구</dt><dd>${esc(t.ai_tool)}</dd></div>`:''}${t.participation?`<div><dt>창작자가 등록한 참여 내용</dt><dd>${esc(t.participation)}</dd></div>`:''}${t.moods?.length?`<div><dt>기분</dt><dd>${esc(t.moods.join(' · '))}</dd></div>`:''}</dl>${t.original_id?`<p>커버 원곡: <a href="/music/${encodeURIComponent(t.original_id)}">${esc(t.original_title)}</a></p>`:''}${t.accepts_covers?`<section><h2>내 목소리로 참여하기</h2><p>제작자가 커버 참여를 허용한 곡입니다. 반주와 가사 준비 여부는 <a href="/#sing/${encodeURIComponent(t.id)}">이 곡 부르기</a>에서 확인하세요. 처음 녹음한다면 <a href="/guide/recording">솔로·듀엣 녹음 안내</a>를 읽어보세요.</p></section>`:''}${covers.length?'<h2>이 곡을 부른 다른 목소리</h2><div class="public-music-grid">'+covers.map(card).join('')+'</div>':''}${related.length?'<h2>같은 창작자의 다른 음악</h2><div class="public-music-grid">'+related.map(card).join('')+'</div>':''}<p class="public-report">곡·이미지의 권리 또는 이용에 문제가 있다면 <a href="/contact">고객센터</a>에 이 페이지 주소와 함께 알려 주세요.</p>`;
  return response(req,document(t.title+' · '+t.artist,body,path,{song:t,summary:(description(t)||`${t.artist}의 ${kind(t)}. ${(t.genres||[]).join(' · ')} · ${length(t)}. 로그인 없이 1분 미리듣기.`).slice(0,180)}));
 }
 const content=`<section class="public-music"><h1>음악을 듣고, 직접 참여하는 AIFECT</h1><p>창작자가 공개한 제작곡과 회원이 직접 부른 커버를 발견하세요. 좋아하는 제작곡을 플레이리스트에 담고, 같은 곡을 부르거나 듀엣으로 참여할 수 있습니다.</p>${nav()}<h2>새로 공개된 음악</h2><div class="public-music-grid">${tracks.length?tracks.map(card).join(''):'<p>아직 공개된 음악이 없습니다.</p>'}</div></section>`;
 if(path==='/music'){
  const filters=`<p class="public-lead">창작자의 곡 소개를 읽고, 제작곡과 커버를 골라 들어보세요.</p><form class="public-filters" action="/music" method="get"><label>곡·아티스트·창작자<input name="q" maxlength="100" value="${esc(q)}" placeholder="음악 검색"></label><label>장르<select name="genre"><option value="">모든 장르</option>${catalogGenres(genre).map(g=>`<option${g===genre?' selected':''}>${esc(g)}</option>`).join('')}</select></label><label>종류<select name="kind"><option value="">모든 음악</option><option value="original"${category==='original'?' selected':''}>제작곡</option><option value="cover"${category==='cover'?' selected':''}>커버곡</option></select></label><button type="submit">찾기</button></form>`;
  const pageLink=n=>{const params=new URLSearchParams({q,genre,kind:category,page:String(n)});return '/music?'+params.toString();};
  const list=tracks.slice(0,24),body=filters+(list.length?`<div class="public-music-grid">${list.map(card).join('')}</div>`:'<p role="status">조건에 맞는 공개 음악이 없습니다. <a href="/music">전체 음악 보기</a></p>')+`<nav class="public-pagination" aria-label="음악 목록 페이지">${page>1?`<a href="${esc(pageLink(page-1))}">이전 페이지</a>`:''}<span>${page} 페이지</span>${tracks.length>24?`<a href="${esc(pageLink(page+1))}">다음 페이지</a>`:''}</nav>`;
  return response(req,document(page>1?'공개 음악 · '+page+' 페이지':'공개 음악',body,page>1?path+'?page='+page:path,{noindex:!!q||!!genre||!!category||!list.length}),page>1&&!list.length&&!q&&!genre&&!category?404:200);
 }
 // Fetch the template with GET even for HEAD, without visitor cookies or range
 // headers. Only the final response uses the visitor's method and live catalog.
 const asset=await env.ASSETS.fetch(new Request(new URL('/aifect-shell.txt',req.url))),html=await asset.text();
 // A virtual URL lets the Worker set immutable caching even on an asset-first host.
 const appShell=html.replace(/(src|href)="\/(aifect-app-[a-f0-9]{16}\.(?:js|css))"/g,'$1="/cached-$2"');
 return response(req,appShell.replace(/<main id="main"[^>]*>[\s\S]*?<\/main>/,`<main id="main" tabindex="-1">${content}</main>`),asset.status);
}
