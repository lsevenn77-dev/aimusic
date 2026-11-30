export {SUBSCRIPTION_REVENUE_POLICY} from './subscription-revenue.js';
// Public merchant information confirmed by the site owner.
export const BUSINESS = Object.freeze({
  name: '모티브', registration: '832-29-01450',
  address: '경기도 안산시 상록구 구룡체육관로 22 403호',
  email: 'lsevenn88@gmail.com', representative: '이종석', phone: '070-8098-8730',
  commerceRegistration: '2026-경기안산-1860', commerceStatus: '신고 완료',
});
export const PREMIUM = Object.freeze({name: 'AIFECT Premium', price: 4900, currency: 'KRW', interval: 'month', taxIncluded: true, checkoutAvailable: false, catalogVisible: false});
export const APP_PREMIUM = Object.freeze({...PREMIUM, price: 5900});
export const MONTHLY_ORIGINAL_LIMITS = Object.freeze({free: 3, premium: 10});
export const PREMIUM_RECORDING_BENEFITS = Object.freeze([
  {id: 'vocal_tone', label: '음색 보정'},
  {id: 'punch_in', label: '구간 재녹음'},
  {id: 'segment_crop', label: '구간 크롭'}
].map(Object.freeze));
export const PREMIUM_BENEFITS = Object.freeze([
  {id: 'ad_free', label: '광고 없는 이용'},
  {id: 'high_quality', label: '고음질 스트리밍'},
  {id: 'original_uploads', label: `제작곡 월 ${MONTHLY_ORIGINAL_LIMITS.premium}곡`},
  ...PREMIUM_RECORDING_BENEFITS,
  {id: 'premium_badge', label: '프리미엄 배지'},
  {id: 'gold_nickname', label: '골드 닉네임'},
  {id: 'premium_frame', label: '전용 프로필 테두리'}
].map(Object.freeze));
export function premiumBenefitItemsHTML() {
  return PREMIUM_BENEFITS.map(({label}) => `<li>${escapeHTML(label)}</li>`).join('');
}
export const POLICY_VERSION = '2026-10-11';
// Karaoke MR / cover license accepted per track. Bump when the clause text changes; older consents keep their version.
export const KARAOKE_TERMS_VERSION = '2026-09-24';
export const ORIGINAL_UPLOAD_TERMS_VERSION = '2026-11-23.1';
export const ORIGINAL_UPLOAD_TERMS_TEXT = '이 음원과 가사·이미지를 업로드하고 공개할 권리가 있으며, 무단 복제물이나 허락 없이 복제한 타인의 음성을 사용하지 않았습니다. AIFECT에서 반주(MR)를 만들고 다른 이용자가 커버를 제작·공개하는 데 동의합니다. 또한 아이팩트가 직접 운영하는 게임과 웹사이트에서 이 음원을 사용할 수 있도록 비독점적으로 허락합니다.';
export const AI_UPLOAD_RIGHTS_NOTE = 'Suno 무료 플랜으로 만든 곡은 기본적으로 비상업적 용도로만 이용할 수 있습니다. 다른 AI로 만든 곡도 제작 당시 요금제와 약관에서 상업적 이용과 위 이용허락이 가능한지 확인해 주세요.';
export const KARAOKE_TERMS_TEXT = '이 곡을 AIFECT 노래방에 MR(반주)로 제공하고, 다른 이용자가 이 곡을 커버해 AIFECT에 공개하는 것을 허락합니다. 이 허락에 필요한 권리를 보유하고 있습니다.';
export const escapeHTML = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const policyLinks = [['/pricing','이용권 · 가격'],['/terms','이용약관'],['/privacy','개인정보처리방침'],['/refund','환불 · 해지 정책'],['/contact','고객센터']];
export const SUPPORT_MESSAGE_PREFIX = 'support-inquiry-';
export const SUPPORT_TOPICS = [
  ['headphones','일반 이용 문의','음악 감상, 녹음, 더빙, 노래방 이용 방법을 문의해 주세요.','서비스 이용 문의'],
  ['wallet','결제 및 환불·구독 해지','이용권, 골드 결제 내역이나 구독 해지를 문의하세요.','환불·정기결제 해지 요청'],
  ['wallet','창작자 정산','다이아 전환, 현금 정산 또는 지급 내역을 문의해 주세요.','창작자 정산 문의'],
  ['shield-check','개인정보 및 계정 삭제','개인정보 열람·정정, 탈퇴 또는 계정 삭제를 요청하세요.','개인정보 열람·삭제·탈퇴 요청'],
  ['flag','콘텐츠 신고 및 권리 침해','신고할 곡이나 게시물의 링크와 사유를 알려 주세요.','콘텐츠 권리 침해 신고'],
  ['settings','오류 및 기술 문제','문제가 생긴 화면과 기기, 브라우저 또는 앱 버전을 알려 주세요.','오류 및 기술 문제']
];
export function businessDetailsHTML(){
  const items=[['상호',BUSINESS.name],['대표자',BUSINESS.representative],['사업자등록번호',BUSINESS.registration],['주소',BUSINESS.address],['통신판매업 신고',BUSINESS.commerceRegistration || BUSINESS.commerceStatus],['고객센터 전화',BUSINESS.phone]];
  return `<dl class="business-details">${items.filter(([,value])=>value).map(([label,value])=>`<div><dt>${label}</dt><dd>${escapeHTML(value)}</dd></div>`).join('')}<div><dt>고객센터 이메일</dt><dd><a href="mailto:${BUSINESS.email}">${BUSINESS.email}</a></dd></div></dl>`;
}
export function businessFooterHTML(contactSection=''){
  const details = items => '<dl class="business-details">'+items.map(([label,value])=>'<div><dt>'+label+'</dt><dd>'+escapeHTML(value)+'</dd></div>').join('')+'</dl>';
  const links = contactSection ? '' : `<a href="tel:${BUSINESS.phone}" aria-label="고객센터 전화 ${BUSINESS.phone}">고객센터 전화 ${BUSINESS.phone}</a><a href="mailto:${BUSINESS.email}" aria-label="고객센터 이메일 ${BUSINESS.email}">이메일 ${BUSINESS.email}</a>`;
  return `${contactSection}<div class="footer-top"><p class="footer-product"><span class="footer-free">전체곡 무료 감상</span>${PREMIUM.catalogVisible?`<span class="footer-dot" aria-hidden="true"> · </span><span class="footer-premium"><a href="/pricing" target="_blank" rel="noopener">Premium 월 ${PREMIUM.price.toLocaleString('ko-KR')}원</a> <small class="footer-vat">(부가세 포함)</small></span>`:''}</p><a class="footer-logo" href="/#home" aria-label="AIFECT 홈"><img src="/assets/aifect-wordmark.svg?v=20261007-reference" width="148" height="36" alt="AIFECT"></a></div><nav class="policy-links" aria-label="서비스 안내 및 정책">${[['/music','공개 음악'],['/about','AIFECT 소개'],...policyLinks].map(([url,label])=>`<a href="${url}" target="_blank" rel="noopener"${url==='/privacy'?' class="privacy-link"':''}>${label}</a>`).join('')}</nav><div class="footer-business">${details([['상호',BUSINESS.name],['대표자',BUSINESS.representative],['사업자등록번호',BUSINESS.registration],['통신판매업 신고',BUSINESS.commerceRegistration || BUSINESS.commerceStatus]])}<div class="footer-contact">${details([['주소',BUSINESS.address]])}${links}<p class="footer-copyright">© ${POLICY_VERSION.slice(0,4)} ${BUSINESS.name}. AIFECT.</p></div></div>`;
}
