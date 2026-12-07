import test from 'node:test';
import assert from 'node:assert/strict';
import { publicPage } from '../server/public-pages.js';
import { guidePresentation } from '../server/guide-pages.js';
import { brandPublicDocument } from '../shared/web-brand.js';
import { BUSINESS,PREMIUM,APP_PREMIUM } from '../shared/site-info.js';
import { WEB_GOLD_PACKS } from '../shared/gifts.js';
import { eventEnd } from '../server/premium-event.js';
import {fixture} from './fixture.mjs';
import worker from '../server/index.js';

const original=path=>brandPublicDocument(publicPage(path));
const render=path=>guidePresentation(original(path),path);
const links=s=>[...s.matchAll(/<a\b[^>]* href="([^"]+)"/g)].map(m=>m[1]);
test('privacy retains the exact effective note, complete disclosure and anchors, including notices added later',()=>{
  const source=original('/privacy').replace('</main>','<section id="future"><h2>11. 추가 고지</h2><p>추가 안내</p></section></main>');
  const page=guidePresentation(source,'/privacy');
  const [,date,legal]=source.match(/<\/nav>(<p class="legal-fine">[^<]+<\/p>)([\s\S]*?)<\/main>/);
  assert.ok(page.includes(date));assert.ok(page.includes('<article class="guide-clauses">'+legal+'</article>'));
  for(const [,id] of legal.matchAll(/<section id="([^"]+)"/g)) assert.ok(page.includes('href="#'+id+'"'));
});
test('terms and refunds retain every byte of the effective notice and policy body, including nested anchors and the refund formula',()=>{
  for(const path of ['/terms','/refund']){
    const src=original(path), html=render(path);
    const [,date,body]=src.match(/<\/nav>(<p class="legal-fine">[^<]+<\/p>)([\s\S]*?)<\/main>/);
    assert.ok(html.includes(date));
    assert.ok(html.includes('<article class="guide-clauses">'+body+'</article>'));
    for(const [,id] of body.matchAll(/<section id="([^"]+)"/g)){
      assert.ok(html.includes('href="#'+id+'"'));
    }
  }
});
test('withdrawal guidance links to pre-deletion payouts and distinguishes statutory retention from account deletion',async t=>{
  const {DB}=await fixture(t);
  for(const [session,isMember] of [['',false],['other',true]]){
    const page=await worker.fetch(new Request('https://aifect.test/account/delete',{headers:{cookie:'aifect_session='+session}}),{DB});
    assert.equal(page.status,200);
    assert.match(page.headers.get('cache-control'),/no-store/);
    const html=await page.text();
    assert.match(html,/id="before-withdrawal"/);
    assert.match(html,/탈퇴 후에는 계정에서 새 현금 정산을 신청할 수 없습니다/);
    assert.match(html,/href="\/#studio\/payouts"/);
    assert.match(html,/href="\/contact">고객센터<\/a>에 접수할 수 있습니다/);
    assert.equal(html.includes('id="delete-account"'),isMember);
    if(isMember)assert.ok(html.indexOf('id="before-withdrawal"')<html.indexOf('id="delete-account"'));
  }
  const terms=render('/terms'),privacy=render('/privacy');
  assert.match(terms,/href="\/account\/delete#before-withdrawal"/);
  assert.match(terms,/탈퇴를 이유로 법정 환불 권리가 사라지지 않습니다/);
  assert.match(privacy,/계약·청약철회 기록[^<]*<\/td><td>5년/);
  assert.match(privacy,/소비자 불만·분쟁 처리 기록<\/td><td>3년/);
  assert.match(privacy,/표시·광고 기록<\/td><td>6개월/);
  assert.match(privacy,/법정신고기한이 지난 날부터 5년/);
});
test('five branded documents retain SEO, shared links and canonical current tabs; other routes keep their original',()=>{
  for(const path of ['/privacy','/contact','/pricing','/terms','/refund']){
    const src=original(path),html=guidePresentation(src,path+'/');
    assert.ok(html.includes('class="legal-site guide-page"'));
    for(const regex of [/<title>.*?<\/title>/,/<meta name="description"[^>]+>/,/<link rel="canonical"[^>]+>/,/<footer[\s\S]*?<\/footer>/])assert.ok(html.includes(src.match(regex)[0]));
    assert.ok(html.includes('href="'+path+'" aria-current="page"'));
    for(const link of links(src))assert.ok(links(html).includes(link),link);
  }
  assert.equal(render('/business'),original('/business'));
  const app=render('/pricing/app');
  assert.ok(app.includes('href="/pricing" aria-current="location"'));
  for(const href of links(original('/pricing/app')))assert.ok(links(app).includes(href),href);
});
test('app prices use the shared guide with local fonts and official purchase and refund routes',async t=>{
 const {DB}=await fixture(t);
 for(const method of ['GET','HEAD']){
  const response=await worker.fetch(new Request('https://aifect.test/pricing/app/',{method}),{DB});
  assert.equal(response.status,200);
  const csp=response.headers.get('content-security-policy');
  assert.ok(csp.includes("default-src 'none'"));
  assert.ok(csp.includes('script-src https://aifect.test/guide-pages.js'));
  if(method==='GET'){
   const html=await response.text();
   assert.ok(html.includes('src="/guide-pages.js'));
   assert.ok(!html.includes('src="/scroll-top.js"')&&!html.includes('src="/footer-layout.js"'));
   assert.doesNotMatch(html,/fonts\.googleapis\.com|fonts\.gstatic\.com/);
   assert.match(html,/앱 상품 설정가/);
   assert.ok(html.includes('https://reportaproblem.apple.com/'));
   assert.ok(html.includes('https://support.google.com/googleplay/answer/2479637'));
  }
 }
});
test('both channel guides display free Premium only through the final KST second',t=>{
 const cutoff=Date.parse('2027-01-01T00:00:00+09:00');
 const clock=t.mock.method(Date,'now',()=>cutoff-1);
 for(const path of ['/pricing','/pricing/app']){
  const html=render(path);assert.equal(html.split('id="premium-event"').length,2);
  assert.match(html,/카드 등록은 필요하지 않습니다/);assert.match(html,/기존 유료 구독은 원래 계약/);
 }
 clock.mock.mockImplementation(()=>cutoff);
 for(const path of ['/pricing','/pricing/app'])assert.doesNotMatch(render(path),/id="premium-event"/);
});
test('comparison discloses both channel prices without enabling recurring sales; review links are separate from real products',()=>{
  const html=render('/pricing');
  assert.ok(html.includes(PREMIUM.price.toLocaleString('ko-KR')));assert.ok(html.includes(APP_PREMIUM.price.toLocaleString('ko-KR')));
  assert.match(html,/data-sales="false" href="\/#account"/);
  assert.match(guidePresentation(original('/pricing'),'/pricing',true),/data-sales="false" href="\/#membership"/);
  assert.match(html,/웹 Premium 신규 가입 준비 중/);
  assert.doesNotMatch(html,/추천 플레이리스트 저장|공개 목록 저장/);
  assert.match(html,/녹음 편집<\/th><td>기본 편집<\/td><td>기본 편집과 음색 보정 · 구간 재녹음 · 구간 크롭/);
  assert.match(html,/골드 닉네임 · Premium 배지 · 문라이트 골드 테두리/);
  assert.equal(html.match(/class="guide-price-table"/g).length,1);
  assert.doesNotMatch(html,/PC 웹 2줄|모바일 웹 1줄/);
  for(const path of ['/pricing','/pricing/app'])assert.doesNotMatch(render(path),/싱크 가사 구간 이동/);
  const review=html.match(/<aside class="guide-review"[^>]*>([\s\S]*?)<\/aside>/)[1];
  assert.match(review,/href="\/checkout\/toss\/gold"/);
  assert.doesNotMatch(html.replace(review,''),/href="\/checkout\/toss/);
  for(const p of WEB_GOLD_PACKS)assert.ok(html.includes('/#gold?pack='+p.gold));
  for(const limit of ['월 3곡','월 10곡','무제한'])assert.ok(html.includes(limit));
});
test('the pricing event disappears at the same KST cutoff as the server entitlement',t=>{
  let at=eventEnd*1000-1;
  t.mock.method(Date,'now',()=>at);
  assert.match(render('/pricing'),/data-event-end="\d+"><strong>2026년 12월 31일까지 Premium 무료/);
  at++;
  assert.doesNotMatch(render('/pricing'),/data-event-end/);
  assert.match(render('/pricing'),/웹 Premium 신규 가입 준비 중/);
});
test('guest contact has six addressed email subjects and one visible set of contact details in the footer',()=>{
  const html=render('/contact'),cards=html.match(/<article class="guide-card guide-request">[\s\S]*?<\/article>/g);
  assert.equal(cards.length,6);
  for(const card of cards)assert.match(card,/>문의하기<\/a>/);
  const subjects=cards.map(card=>new URL(links(card)[0]));
  assert.ok(subjects.every(u=>u.protocol==='mailto:'&&u.pathname===BUSINESS.email));
  assert.equal(new Set(subjects.map(u=>u.searchParams.get('subject'))).size,6);
  assert.ok(subjects.some(u=>u.searchParams.get('subject').includes('정산')));
  assert.ok(html.includes('data-copy-email="'+BUSINESS.email+'"'));assert.doesNotMatch(html,/<form\b/);
  const text=html.replace(/<[^>]+>/g,'');
  assert.equal(text.split(BUSINESS.email).length,2);assert.equal(text.split(BUSINESS.phone).length,2);
  assert.match(html,/<footer[^>]*><section class="guide-contact"/);
  assert.match(html,/법정 처리 기한이 있는 요청은 해당 기한에 따라 처리합니다/);
});
test('the six contact links open the private inquiry form for members and retain guest email',async t=>{
  const {DB}=await fixture(t);
  for(const [session,path,member] of [['other','/contact',true],['expired','/contact/',false],['','/contact',false]]){
    const response=await worker.fetch(new Request('https://aifect.test'+path,{headers:{cookie:'aifect_session='+session}}),{DB});
    assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-store/);
    assert.match(response.headers.get('vary'),/cookie/i);
    assert.ok(response.headers.get('content-security-policy').includes('https://aifect.test/api/support/inquiries'));
    const html=await response.text();
    assert.ok(html.includes('/support-ui.js'));
    assert.equal([...html.matchAll(/href="\/support\/new\?category=/g)].length,member?6:0);
    assert.match(html,/href="\/support\/inquiries"/);
    assert.match(html,/href="mailto:/);
  }
});
test('prior contact clients open one case and get one receipt, independently of a DM recipient',async t=>{
  const {call,sql}=await fixture(t,{ADMIN_USER_IDS:'owner',AIFECT_SUPPORT_USER_ID:'missing'});
  const path='/api/dm/support/inquiry',input={category:'결제 및 환불·구독 해지',body:'구독 내역을 확인하고 싶습니다.',request_id:'contact-request-0001'};
  const send=(data=input,user='other')=>call(path,'POST',data,user);
  assert.equal((await send(input,'')).status,401);
  assert.equal((await send({...input,category:'unknown'})).status,400);
  assert.equal((await send({...input,body:'  '})).status,400);
  assert.equal((await send({...input,body:'가'.repeat(4001)})).status,400);
  const results=await Promise.all([send(),send()]);
  assert.ok(results.every(r=>[200,201].includes(r.status)));
  const id=results[0].body.message.id;
  assert.equal(id,results[1].body.id);
  assert.equal((await send({...input,body:'다른 문의'})).status,409);
  assert.equal((await call('/api/admin/support/inquiries')).body.items[0].category,'billing');
  assert.equal((await call('/api/support/inquiries/'+id,'GET',null,'other')).body.messages[0].body,input.body);
  assert.equal(sql.prepare('SELECT count(*) n FROM direct_messages').get().n,0);
  assert.equal(sql.prepare("SELECT count(*) n FROM activity_notifications WHERE kind='inquiry_received' AND recipient='other'").get().n,1);
});
test('import-free contact history stays private and old retries preserve their original message',async t=>{
  const {call,sql}=await fixture(t,{ADMIN_USER_IDS:'owner'});
  const inbox='/api/admin/dashboard/contact-inquiries',send='/api/dm/support/inquiry';
  const data={category:'일반 이용 문의',body:'줄바꿈\n문의입니다.',request_id:'contact-operator-test-01'};
  const message='['+data.category+']\n'+data.body;
  const insert=sql.prepare('INSERT INTO direct_messages(id,sender_id,recipient_id,body,request_id,created) VALUES(?,?,?,?,?,1)');
  insert.run('support-inquiry-old-01','other','owner',message,data.request_id);
  insert.run('ordinary-message-01','other','owner',message,'support-inquiry-fake-01');
  assert.equal((await call(send,'POST',data,'other')).body.message.id,'support-inquiry-old-01');
  assert.equal((await call(send,'POST',{...data,body:'바뀜'},'other')).status,409);
  assert.equal((await call(send,'POST',{...data,request_id:'support-inquiry-fake-01'},'other')).status,409);
  assert.equal(sql.prepare('SELECT count(*) n FROM support_inquiries').get().n,0);
  assert.equal((await call(inbox,'GET',null,'')).status,401);
  assert.equal((await call(inbox,'GET',null,'other')).status,403);
  assert.equal((await call(inbox,'POST',{})).status,405);
  const {inquiries,next_cursor}=(await call(inbox)).body;
  assert.equal(inquiries.length,1);
  assert.equal(inquiries[0].body,message);
  assert.equal(next_cursor,null);
  assert.deepEqual((await call(inbox+'?cursor='+inquiries[0].sequence)).body.inquiries,[]);
  assert.equal((await call(inbox+'?cursor=invalid')).status,400);
});
