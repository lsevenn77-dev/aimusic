import { aboutIcon as icon } from './about-icons.js';
import { SUPPORT_TOPICS, BUSINESS, PREMIUM, APP_PREMIUM, MONTHLY_ORIGINAL_LIMITS, PREMIUM_RECORDING_BENEFITS, SUBSCRIPTION_REVENUE_POLICY, escapeHTML as esc } from '../shared/site-info.js';
import { webGoldPacks, WEB_GOLD_BONUS_PERCENT, WEB_GOLD_MAX_KRW, DIAMOND_GOLD, DIAMOND_KRW, MIN_PAYOUT_KRW, GIFT_SETTLEMENT_NOTICE } from '../shared/gifts.js';
import { PREMIUM_APPEARANCE } from '../shared/decorations.js';
import { eventEnd } from './premium-event.js';

const routes = new Set(['/pricing','/pricing/app','/privacy','/contact','/terms','/refund']);
export const isGuidePath = path => routes.has(path.replace(/\/$/,''));
const arrow = icon('arrow-right');
const money = n => n.toLocaleString('ko-KR');
const mail = subject => `mailto:${BUSINESS.email}?subject=${encodeURIComponent('[AIFECT] '+subject)}`;
const more = (label,body) => `<details class="guide-fold"><summary>${label}</summary><div>${body}</div></details>`;
const link = (href,text) => `<a class="guide-link" href="${href}">${text}${arrow}</a>`;
const tag = text => `<span class="guide-tag">${text}</span>`;

const privacyIndexLabels = {
  data: '수집 항목과 처리 목적',
  overseas: '국외 이전·처리',
  officer: '보호책임자 및 연락처',
};

function policyDocument(body, title, {label = title, indexLabels = {}} = {}) {
  const clauses = [...body.matchAll(/<section id="([\w-]+)"><h2>([^<]+)<\/h2>/g)];
  if (!clauses.length) return null;
  const intro = body.slice(0,clauses[0].index);
  const date = intro.match(/^<p class="legal-fine">[^<]+<\/p>/)?.[0] || '';
  const links = clauses.map(([,id,heading])=>{
    const numbered = heading.match(/^(\d+)\. (.+)$/);
    const name = indexLabels[id] ?? numbered?.[2] ?? heading;
    return `<a href="#${id}"><span aria-hidden="true">${numbered ? numbered[1].padStart(2,'0') : '＋'}</span>${esc(name)}</a>`;
  }).join('');
  const toc = `<nav aria-label="조항 목차" class="guide-index">${links}</nav>`;
  return {title, label, meta:date,
    body:`<div class="guide-reading"><aside class="guide-rail"><div class="guide-desktop-toc"><h2>${icon('list-music')}조항 목차</h2>${toc}</div><details class="guide-mobile-toc"><summary>전체 목차 보기</summary>${toc}</details></aside><article class="guide-clauses">${body.slice(date.length)}</article></div>`};
}

function planComparison(signedIn) {
  const rows=[
    ['음질','AAC 128kbps','최대 AAC 256kbps'],
    ['제작곡 업로드',`월 ${MONTHLY_ORIGINAL_LIMITS.free}곡`,`월 ${MONTHLY_ORIGINAL_LIMITS.premium}곡`],
    ['광고','운영 설정에 따라 표시','없음'],
    ['녹음 편집','기본 편집','기본 편집과 '+PREMIUM_RECORDING_BENEFITS.map(item=>item.label).join(' · ')],
    ['프로필','기본 프로필',`골드 닉네임 · Premium 배지 · ${PREMIUM_APPEARANCE.frameName} 테두리`]
  ];
  return `<table class="guide-price-table" aria-label="무료와 Premium 이용권 비교"><thead><tr>
    <th scope="col">이용권</th><th scope="col" id="plan-free">FREE<strong>0원</strong></th>
    <th scope="col" id="plan-premium">Premium<strong>웹 월 <span>${money(PREMIUM.price)}원</span></strong><small>앱 설정가 월 <span>${money(APP_PREMIUM.price)}원</span></small></th></tr></thead>
    <tbody>${rows.map(([label,free,premium])=>`<tr><th scope="row">${label}</th><td>${free}</td><td>${premium}</td></tr>`).join('')}</tbody></table>
    <div class="guide-plan-actions"><div><p>표시 가격은 부가세를 포함합니다.</p><p data-plan-note>${PREMIUM.catalogVisible?'웹 정기결제 가능 여부는 내 구독에서 확인해 주세요.':'웹 Premium 신규 가입 준비 중'}</p></div>
    <a class="guide-btn" data-plan-cta data-sales="${PREMIUM.catalogVisible}" href="${signedIn?'/#membership':'/#account'}">${signedIn?'내 구독 확인':'로그인하고 이용권 확인'}${arrow}</a></div>`;
}

function premiumEventBanner(){
  return Date.now()<eventEnd*1000 ? `<aside id="premium-event" class="guide-event" data-event-end="${eventEnd}"><strong>2026년 12월 31일까지 Premium 무료</strong><p>2026년 12월 31일 23시 59분 59초(한국시간)까지 가입을 마친 기존·신규 회원은 그 시각까지 무료로 이용할 수 있습니다. 카드 등록은 필요하지 않습니다. 2027년 1월 1일 0시에 이벤트가 종료되며 자동 결제되지 않습니다. 기존 유료 구독은 원래 계약을 따릅니다.</p></aside>` : '';
}

function pricing(body,signedIn) {
  // Keep the origin's full disclosures, merchant review routes, and fragment IDs.
  const parts = [...body.matchAll(/<section id="([\w-]+)"><h2>([^<]+)<\/h2>([\s\S]*?)<\/section>/g)];
  const byId = new Map(parts.map(p=>[p[1],p]));
  if (!['gold-products','toss-test','creator-policy','subscription-revenue','app-pricing','cancel'].every(k=>byId.has(k))) return null;
  const aux = body.match(/<div class="support-actions">[\s\S]*?<\/div>$/)?.[0] || '';
  const block = (id,content) => `<section class="guide-block" id="${id}">${content}</section>`;
  const packs=`<ul class="guide-gold-list">${webGoldPacks(byId.has('gold-month-pass')).map(p=>`<li><a href="/#gold?pack=${p.gold}"><span>기본 ${money(p.gold)}G</span><strong>${money(p.total_gold)}G 지급</strong><b>${money(p.price)}원 ${arrow}</b></a></li>`).join('')}</ul>`;
  const creator=byId.get('creator-policy');
  const renew=byId.get('subscription-revenue'),cancel=byId.get('cancel'),review=byId.get('toss-test');
  const extra = parts.filter(p=>!['gold-products','creator-policy','subscription-revenue','app-pricing','cancel','toss-test'].includes(p[1])).map(p=>more(p[2],`<div id="${p[1]}">${p[3]}</div>`)).join('');
  return {title:'AIFECT 이용권 안내',label:'이용권 · 가격',lead:'감상과 창작에 필요한 혜택을 비교해 보세요.',body:`${premiumEventBanner()}${planComparison(signedIn)}
    <section class="guide-common"><h2>모든 회원의 공통 혜택</h2><p>로그인하면 공개 음악 전체를 듣고 등록된 전체 가사를 볼 수 있습니다. 플레이리스트 만들기와 커버곡 업로드는 무제한입니다. 좋아요, 팔로우, 댓글도 이용하실 수 있습니다.</p></section>
    ${block('gold-products',`<div class="guide-block-head"><h2>골드 충전</h2>${tag(`웹 +${WEB_GOLD_BONUS_PERCENT}%`)}</div><p>공개 음악·회원에게 선물하거나 AI 더빙 음향을 제작할 때 사용합니다. 웹 충전은 한 번에 ${money(WEB_GOLD_MAX_KRW)}원까지이며 선택한 금액만 한 번 결제됩니다.</p>${packs}<p id="app-pricing">앱에는 웹 추가 골드가 적용되지 않습니다. ${link('/pricing/app','앱마켓 상품 · 가격 안내')}</p>${more('골드 지급과 AI 음향 제작 비용','<p>결제 승인 후 계정에 골드를 지급합니다. AI 음향 제작은 표시된 비용에 동의하면 시작되며, 실패하면 차감한 골드가 환급됩니다.</p><p><a href="/#gold">골드 충전 상품 보기</a></p>')}`)}
    ${block('creator-policy',`<h2>창작자 수익 및 정산</h2><p>Premium 구독 순매출의 ${SUBSCRIPTION_REVENUE_POLICY.creatorBP/100}%를 창작자 수익풀에 배분합니다. ${GIFT_SETTLEMENT_NOTICE}</p><dl class="guide-diamonds"><div><dt>골드 전환</dt><dd>확정 1다이아 → ${DIAMOND_GOLD}골드</dd></div><div><dt>현금 정산</dt><dd>1다이아 = 세전 ${DIAMOND_KRW}원 · ${MIN_PAYOUT_KRW/DIAMOND_KRW}다이아부터 월 1회</dd></div></dl>${more('수익 배분·파트너 승급 및 정산 조건',creator[3])}<div id="subscription-revenue">${more(renew[2],renew[3])}</div>`)}
    ${block('cancel',`<h2>자주 묻는 질문</h2>
      ${more('무료 이벤트가 끝나면 결제되나요?','<p>무료 이벤트만 이용했다면 자동으로 결제되지 않습니다. 별도로 가입한 유료 구독은 해당 계약의 이용 기간과 갱신 설정을 따릅니다.</p>')}
      ${more('미리듣기와 고음질은 어떻게 제공되나요?','<p>로그인 전에는 공개곡을 60초까지 미리 들을 수 있습니다. 고음질 파일이 준비되지 않은 곡은 AAC 128kbps로 재생됩니다.</p>')}
      ${more('제작곡 등록 한도는 언제 다시 시작되나요?','<p>매월 1일 0시(한국 시간)에 새 한도가 적용됩니다. 무료로 전환해도 기존 작품과 플레이리스트는 보관됩니다. 해당 월의 무료 한도를 이미 사용했다면 다음 달에 제작곡을 추가할 수 있습니다.</p>')}
      ${more('정기결제는 어디서 해지하나요?',cancel[3]+'<p>웹 구독은 <a href="/#membership">내 구독</a>에서, 앱 구독은 구매한 스토어의 구독 관리에서 해지해 주세요.</p>')}
      ${more('골드·구독 환불은 어디서 요청하나요?',`<p>구매 경로에 따라 환불 조건이 다릅니다. 웹 결제는 <a href="/refund">환불 · 해지 정책</a>을 확인하고 <a href="/contact">고객센터</a>로 문의해 주세요. 앱 결제는 <a href="/pricing/app">앱마켓 안내</a>에서 구매한 스토어의 환불 경로를 확인해 주세요.</p>`)}${extra}${aux}`)}
    <aside class="guide-review" id="toss-test">${more(review[2],review[3])}</aside>`};
}

function support(signedIn) {
  const types=['general','billing','payout','account','rights','technical'];
  const help=[['/pricing','이용권 · 가격'],['/refund','환불 · 해지 정책'],['/privacy','개인정보처리방침'],['/account/recovery','로그인 · 비밀번호 도움말'],['/account/delete','계정 삭제'],['/#membership','내 구독 관리'],['/terms','이용약관']];
  const cards=SUPPORT_TOPICS.map(([glyph,title,description,subject],i)=>
    `<article class="guide-card guide-request"><span class="guide-tile">${icon(glyph)}</span><div><h3>${esc(title)}</h3><p>${esc(description)}</p></div><a class="guide-btn" aria-label="${esc(title)} 문의하기" href="${signedIn?'/support/new?category='+types[i]:mail(subject)}">문의하기</a></article>`).join('');
  return {title:'무엇을 도와드릴까요?',label:'고객센터',lead:'1:1 문의를 접수하거나 자주 찾는 도움말을 확인해 주세요.',body:`<div class="support-actions" aria-label="고객센터 메뉴"><a href="#support-notices">공지사항</a><a href="#support-faq">자주 묻는 질문</a><a href="/support/new">1:1 문의</a><a href="/support/inquiries">내 문의 내역</a></div><div class="guide-support"><section><h2>문의 유형 선택</h2><div class="guide-requests">${cards}</div></section>
    <aside class="guide-help" id="support-faq"><h2>자주 묻는 질문</h2>${help.map(([url,label])=>link(url,label)).join('')}</aside></div>
    <section class="guide-block" id="support-notices"><h2>공지사항</h2><div class="support-actions"><a href="/#dm/notice">공식 안내 채널</a><a href="/lounge?category=notice">라운지 공지</a></div></section>
    <section class="guide-block"><h2>문의 전 준비해 주세요</h2><p>관련 곡이나 페이지, 오류 발생 시각을 알면 함께 보내 주세요. 비밀번호, 인증 코드, 카드번호, 주민등록번호는 보내지 마세요.</p><p>콘텐츠 자체를 신고하려면 해당 작품의 더보기에서 신고를 선택해 주세요. 로그인하기 어려운 회원, 탈퇴 회원, 외부 권리자와 법정대리인은 이메일로 접수할 수 있습니다. 개인정보 열람·정정·삭제·처리정지·동의 철회는 개인정보 문의에서, 저작권 침해에 따른 전송 중단·재개 요청은 권리 침해 문의에서 접수해 주세요. 답변은 내 문의 내역에서 확인해 주세요. 이전에 메시지로 주고받은 문의는 <a href="/#dm">메시지함</a>에 보관됩니다.</p><p>법정 처리 기한이 있는 요청은 해당 기한에 따라 처리합니다.</p></section>`};
}

// Same presentation boundary as /about: both supported renderers supply the
// branded header, policy nav, SEO, business footer and full legal document.
export function guidePresentation(html,path,signedIn=false) {
  path=path.replace(/\/$/,'');
  if (!routes.has(path)) return html;
  const shell=/<header class="legal-header">(<a class="legal-brand"[\s\S]*?<\/a>)(<a href="[^"]+">[^<]+<\/a>)<\/header><main class="legal-content">[\s\S]*?<h1>([^<]+)<\/h1><p class="legal-lead">([^<]+)<\/p>(<nav class="legal-toc"[^>]*>[\s\S]*?<\/nav>)([\s\S]*?)<\/main>/;
  const match=html.match(shell);
  if (!match) return html;
  const [,brand,back,title,lead,nav,body]=match;
  let page;
  switch (path) {
    case '/pricing': page = pricing(body,signedIn); break;
    case '/pricing/app': page = {title, label:'앱마켓 가격', lead, body:`${premiumEventBanner()}<div class="guide-app-prices">${body}</div>`}; break;
    case '/contact': page = support(signedIn); break;
    case '/privacy': page = policyDocument(body, title, {label:'개인정보', indexLabels:privacyIndexLabels}); break;
    default: page = policyDocument(body, title);
  }
  if (!page) return html;
  if(path==='/terms')page.body+=`<nav class="support-actions" aria-label="서비스 이용 가이드">${link('/guide/listening','감상·플레이리스트 안내')}${link('/guide/recording','녹음·더빙 안내')}${link('/guide/community','노래방·토킹룸·크루 안내')}</nav>`;
  const tab=path==='/pricing/app'?'/pricing':path;
  const menu=nav.replace('legal-toc','guide-nav').replace(/ aria-current="page"/g,'').replace(`href="${tab}"`,`href="${tab}" aria-current="${tab===path?'page':'location'}"`);
  const header=`<header class="guide-header"><div class="guide-wrap guide-bar">${brand}${back.replace('<a ','<a class="guide-back" ').replace('>음악',`>${icon('headphones')}음악`)}</div></header><div class="guide-nav-shell"><div class="guide-wrap">${menu}</div></div>`;
  const main=`<main id="guide-main" class="guide-wrap guide-main"><header class="guide-heading"><p class="guide-label">서비스 안내 <span aria-hidden="true">/</span> ${page.label}</p><h1>${page.title}</h1><p>${page.lead||lead}</p>${page.meta||''}</header>${page.body}</main>`;
  return html.replace(match[0],()=>header+main).replace('class="legal-site"','class="legal-site guide-page"')
    .replace('<script defer src="/footer-layout.js"></script>','')
    .replace('<script defer src="/scroll-top.js"></script>','')
    .replace('family=Manrope:wght@200&family=Noto+Sans+KR:wght@400','family=DM+Sans:wght@400;500;600;700&amp;family=Noto+Sans+KR:wght@400;500;600;700')
    .replace('</head>','<link rel="stylesheet" href="/ui-region-scale.css"><link rel="stylesheet" href="/currency.css"><link rel="stylesheet" href="/guide-pages.css?v=4"><script defer src="/guide-pages.js?v=3"></script></head>')
    .replace('<header class="guide-header">','<header id="guide-top" class="guide-header">')
    .replace('</main>',path.startsWith('/pricing')||path==='/contact'?'</main>':'<a class="guide-up guide-btn" href="#guide-top">↑ 맨 위로</a></main>');
}
