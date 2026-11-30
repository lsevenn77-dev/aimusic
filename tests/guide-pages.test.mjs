import test from 'node:test';
import assert from 'node:assert/strict';
import { publicPage } from '../server/public-pages.js';
import { guidePresentation } from '../server/guide-pages.js';
import { brandPublicDocument } from '../shared/web-brand.js';
import { BUSINESS,PREMIUM,APP_PREMIUM } from '../shared/site-info.js';
import { WEB_GOLD_PACKS } from '../shared/gifts.js';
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
test('five branded documents retain SEO, shared links and canonical current tabs; other routes keep their original',()=>{
  for(const path of ['/privacy','/contact','/pricing','/terms','/refund']){
    const src=original(path),html=guidePresentation(src,path+'/');
    assert.ok(html.includes('class="legal-site guide-page"'));
    for(const regex of [/<title>.*?<\/title>/,/<meta name="description"[^>]+>/,/<link rel="canonical"[^>]+>/,/<footer[\s\S]*?<\/footer>/])assert.ok(html.includes(src.match(regex)[0]));
    assert.ok(html.includes('href="'+path+'" aria-current="page"'));
    for(const link of links(src))assert.ok(links(html).includes(link),link);
  }
  for (const path of ['/business','/pricing/app']) assert.equal(render(path),original(path));
});
test('comparison discloses both channel prices without enabling recurring sales; review links are separate from real products',()=>{
  const html=render('/pricing');
  assert.ok(html.includes(PREMIUM.price.toLocaleString('ko-KR')));assert.ok(html.includes(APP_PREMIUM.price.toLocaleString('ko-KR')));
  assert.match(html,/data-sales="false" href="\/#membership"/);
  assert.match(html,/웹 Premium 신규 가입 준비 중/);
  assert.doesNotMatch(html,/추천 플레이리스트 저장|공개 목록 저장/);
  assert.match(html,/프리미엄 전용 녹음 편집<\/dt><dd>음색 보정 · 구간 재녹음 · 구간 크롭/);
  for(const path of ['/pricing','/pricing/app'])assert.doesNotMatch(render(path),/싱크 가사 구간 이동/);
  const review=html.match(/<aside class="guide-review"[^>]*>([\s\S]*?)<\/aside>/)[1];
  assert.match(review,/href="\/checkout\/toss\/gold"/);
  assert.doesNotMatch(html.replace(review,''),/href="\/checkout\/toss/);
  for(const p of WEB_GOLD_PACKS)assert.ok(html.includes('/#gold?pack='+p.gold));
  for(const limit of ['월 3곡','월 10곡','무제한'])assert.ok(html.includes(limit));
});
test('guest contact has five addressed email subjects and one visible set of contact details in the footer',()=>{
  const html=render('/contact'),cards=html.match(/<article class="guide-card guide-request">[\s\S]*?<\/article>/g);
  assert.equal(cards.length,5);
  const subjects=cards.map(card=>new URL(links(card)[0]));
  assert.ok(subjects.every(u=>u.protocol==='mailto:'&&u.pathname===BUSINESS.email));
  assert.equal(new Set(subjects.map(u=>u.searchParams.get('subject'))).size,5);
  assert.ok(html.includes('data-copy-email="'+BUSINESS.email+'"'));assert.doesNotMatch(html,/<form\b/);
  const text=html.replace(/<[^>]+>/g,'');
  assert.equal(text.split(BUSINESS.email).length,2);assert.equal(text.split(BUSINESS.phone).length,2);
  assert.match(html,/<footer[^>]*><section class="guide-contact"/);
  assert.match(html,/법정 처리 기한이 있는 요청은 해당 기한에 따라 처리합니다/);
});
test('only a valid member session gets the private inquiry dialog on either contact URL',async t=>{
  const {DB}=await fixture(t);
  for(const [session,path,member] of [['other','/contact',true],['expired','/contact/',false],['','/contact',false]]){
    const response=await worker.fetch(new Request('https://aifect.test'+path,{headers:{cookie:'aifect_session='+session}}),{DB});
    assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-store/);
    assert.match(response.headers.get('vary'),/cookie/i);
    assert.ok(response.headers.get('content-security-policy').includes('https://aifect.test/api/dm/support/inquiry'));
    const html=await response.text();
    assert.equal(html.includes('<dialog class="guide-inquiry"'),member);
    assert.equal([...html.matchAll(/aria-haspopup="dialog"/g)].length,member?5:0);
    if(member)assert.match(html,/data-inquiry="결제 및 환불·구독 해지"/);
  }
});
test('a member inquiry reaches the existing operator conversation once with its category',async t=>{
  const {call,sql}=await fixture(t,{ADMIN_USER_IDS:'missing,owner'});
  const path='/api/dm/support/inquiry',input={category:'결제 및 환불·구독 해지',body:'구독 내역을 확인하고 싶습니다.',request_id:'contact-request-0001'};
  const send=(data=input,user='other')=>call(path,'POST',data,user);
  assert.equal((await send(input,'')).status,401);
  assert.equal((await send({...input,category:'unknown'})).status,400);
  assert.equal((await send({...input,body:'  '})).status,400);
  assert.equal((await send({...input,body:'가'.repeat(2000)})).status,400);
  assert.equal((await send(input,'owner')).status,503);
  const results=await Promise.all([send(),send()]);
  assert.ok(results.every(r=>r.status===201));
  assert.equal(results[0].body.message.id,results[1].body.message.id);
  assert.equal((await send({...input,body:'다른 문의'})).status,409);
  const body='['+input.category+']\n'+input.body;
  assert.equal((await call('/api/dm?notices=unified')).body.conversations.find(c=>c.user_id==='other').last_message,body);
  assert.ok((await call('/api/notices/official','GET',null,'other')).body.items.some(m=>m.mine&&m.body===body));
  sql.prepare('INSERT INTO user_blocks(user_id,blocked_id,created) VALUES(?,?,0)').run('owner','other');
  assert.equal((await send({...input,request_id:'contact-request-0002'})).status,403);
  assert.equal(sql.prepare('SELECT count(*) n FROM direct_messages').get().n,1);
});
test('the designated support recipient receives a normal private message without admin permissions',async t=>{
  const {call}=await fixture(t,{AIFECT_SUPPORT_USER_ID:'owner',ADMIN_USER_IDS:'missing'});
  const data={category:'일반 이용 문의',body:'감상 방법을 알려 주세요.',request_id:'contact-designated-01'};
  assert.equal((await call('/api/dm/support/inquiry','POST',data,'other')).status,201);
  const inbox=await call('/api/dm?notices=unified','GET',null,'other');
  assert.equal(inbox.body.conversations.find(c=>c.user_id==='owner').last_message,'[일반 이용 문의]\n'+data.body);
  assert.equal((await call('/api/me')).body.admin,false);
});
test('staff can review an inquiry sent to a member without a producer profile, while other DMs stay private',async t=>{
  const {call,sql}=await fixture(t,{AIFECT_SUPPORT_USER_ID:'other',ADMIN_USER_IDS:'owner'});
  const inbox='/api/admin/dashboard/contact-inquiries',send='/api/dm/support/inquiry';
  const data={category:'일반 이용 문의',body:'줄바꿈\n문의입니다.',request_id:'contact-operator-test-01'};
  assert.equal((await call(send,'POST',{...data,body:''})).status,400);
  assert.equal(sql.prepare("SELECT id FROM producers WHERE user_id='other'").get(),undefined);
  const sent=await call(send,'POST',data);
  assert.equal(sent.status,201);
  const {id:profile,name}=sql.prepare("SELECT id,name FROM producers WHERE user_id='other'").get();
  assert.equal(name,'other');
  const message=sent.body.message.body;
  assert.equal((await call('/api/dm','GET',null,'other')).body.conversations.find(x=>x.user_id==='owner').last_message,message);
  assert.equal((await call('/api/dm/'+profile,'POST',{body:message,request_id:'support-inquiry-fake-01'})).status,201);
  assert.equal((await call(send,'POST',{...data,request_id:'support-inquiry-fake-01'})).status,409);
  assert.equal((await call(send,'POST',data)).body.message.id,sent.body.message.id);
  assert.equal((await call(inbox,'GET',null,'')).status,401);
  assert.equal((await call(inbox,'GET',null,'other')).status,403);
  assert.equal((await call(inbox,'POST',{})).status,405);
  const {inquiries,next_cursor}= (await call(inbox)).body;
  assert.equal(inquiries.length,1);
  assert.equal(inquiries[0].body,message);
  assert.match(inquiries[0].public_id,/^[A-Z]{3}\d{4}$/);
  assert.equal(next_cursor,null);
  assert.deepEqual((await call(inbox+'?cursor='+inquiries[0].sequence)).body.inquiries,[]);
  assert.equal((await call(inbox+'?cursor=invalid')).status,400);
});
