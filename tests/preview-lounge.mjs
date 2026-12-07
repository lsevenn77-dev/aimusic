// Real bundled Worker, local D1/R2, and the built client. No production writes.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {pbkdf2Sync} from 'node:crypto';
import {mkdir,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {convertV4MiniflareOptions,Miniflare} from 'miniflare';
import {fixture} from './fixture.mjs';
import {createAdminPasswordHash} from '../server/admin-session.js';

const {chromium,webkit,devices}=await import(process.env.AIFECT_PLAYWRIGHT||'playwright');
const out=process.env.AIFECT_QA_OUT;
if(out)await mkdir(out,{recursive:true});
const config=JSON.parse(await readFile('dist/server/wrangler.json','utf8'));
const userPassword='fixture-review-password',operatorPassword='fixture-console-password',pepper='fixture-only';
const adminHash=await createAdminPasswordHash(operatorPassword);
const mf=new Miniflare({
 ...convertV4MiniflareOptions({modules:true,scriptPath:resolve('dist/server/index.js'),compatibilityDate:config.compatibility_date,
  compatibilityFlags:['nodejs_compat'],port:0,host:'127.0.0.1',d1Databases:['DB'],r2Buckets:['BUCKET'],
  bindings:{ADMIN_USER_IDS:'owner',ADMIN_PASSWORD_HASH:adminHash,AUTH_PEPPER:pepper},
  assets:{...config.assets,directory:resolve('dist/client'),routerConfig:{has_user_worker:true}}})
});
const cleanups=[],sessions=[];
const picture=Buffer.from('UklGRhYCAABXRUJQVlA4WAoAAAAgAAAAAwAAAwAASUNDUMgBAAAAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADZWUDggKAAAAHABAJ0BKgQABAABQCYloAJ0AUAAAP72gRFXq8yr/5Sv/jd/uy5hAAA=','base64');
const snap=async(page,name)=>{if(out)await page.screenshot({path:join(out,name+'.png'),animations:'disabled'});};
const text=async (page,selector,value)=>page.locator(selector).getByText(value,{exact:false}).first().waitFor();
const step=name=>process.stdout.write(name+'\n');
try{
 const base=(await mf.ready).origin,db=await mf.getD1Database('DB');
 const f=await fixture({after(fn){cleanups.push(fn);}});
 const salt='lounge-fixture-salt';
 f.sql.prepare('UPDATE users SET password=? WHERE id=?').run(salt+':'+pbkdf2Sync(userPassword+pepper,salt,100000,32,'sha256').toString('hex'),'other');
 f.sql.exec("UPDATE tracks SET duration=25,title='라운지 테스트 제작곡',karaoke_at=1 WHERE id='one'; UPDATE tracks SET duration=25,title='라운지 테스트 커버곡',kind='cover',original_id='one',cover_mode='solo' WHERE id='two'");
 const schema=f.sql.prepare("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND type!='trigger' ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END,rowid").all();
 for(let i=0;i<schema.length;i+=64)await db.batch(schema.slice(i,i+64).map(item=>db.prepare(item.sql)));
 const inserts=[];
 for(const {name} of f.sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all()){
  for(const row of f.sql.prepare('SELECT * FROM "'+name+'"').all()){
   const columns=Object.keys(row);
   inserts.push(db.prepare('INSERT INTO "'+name+'"('+columns.map(k=>'"'+k+'"').join(',')+') VALUES('+columns.map(()=>'?').join(',')+')').bind(...Object.values(row)));
  }
 }
 await db.batch([db.prepare('PRAGMA defer_foreign_keys=ON'),...inserts]);
 await db.batch(f.sql.prepare("SELECT sql FROM sqlite_master WHERE type='trigger'").all().map(({sql})=>db.prepare(sql)));
 const audio=spawnSync(process.env.AIFECT_QA_FFMPEG||'ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','sine=frequency=330:sample_rate=44100','-t','25','-c:a','aac','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'],{maxBuffer:3000000});
 assert.equal(audio.status,0,audio.stderr?.toString()||audio.error?.message);
 const bucket=await mf.getR2Bucket('BUCKET');
 for(const id of ['one','two'])for(const kind of ['stream','preview'])await bucket.put(kind+'/'+id+'.m4a',audio.stdout);
 const send=async(path,body,user='owner',method='POST')=>{
  const response=await fetch(base+path,{method,headers:{Origin:base,'Content-Type':'application/json',Cookie:'aifect_session='+user},body:JSON.stringify({request_id:crypto.randomUUID(),...body})});
  const data=await response.json();assert.ok(response.ok,JSON.stringify(data));return data;
 };
 const seeded=await send('/api/lounge',{title:'추천하는 제작곡과 커버곡',category:'tracks',body:'함께 감상하고 의견을 나눠요.',track_id:'one'});
 const second=await send('/api/lounge',{title:'가사를 만들 때 쓰는 프롬프트',category:'tips',body:'한 문장씩 쓰고 리듬을 확인합니다.'},'other');
 await send('/api/lounge',{title:'오늘 듣는 곡',category:'music',body:'요즘 즐겨 듣는 곡을 알려 주세요.'},'other');
 await send('/api/admin/lounge',{title:'라운지 이용 안내',body:'서비스 문의는 1:1 문의로 남겨 주세요.',pinned:true});

 const chrome=await chromium.launch({headless:true});sessions.push(chrome);
 async function context(browser,options){
  const ctx=await browser.newContext(options);
  await ctx.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin!==base&&!['fonts.googleapis.com','fonts.gstatic.com'].includes(url.hostname))return route.abort();
   return route.continue();
  });
  return ctx;
 }
 const ctx=await context(chrome,{viewport:{width:1440,height:900}});
 const page=await ctx.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.setDefaultTimeout(12000);
 await page.goto(base+'/#home',{waitUntil:'domcontentloaded'});
 await page.locator('#sidebar [data-view="lounge"]').click();
 await text(page,'#main','추천하는 제작곡과 커버곡');
 assert.equal(await page.locator('#sidebar [data-view="lounge"]').getAttribute('aria-current'),'page');
 assert.equal(await page.locator('.lounge-row').first().getByText('라운지 이용 안내').count(),1);
 await snap(page,'PC-라운지');
 await page.getByRole('link',{name:'추천하는 제작곡과 커버곡'}).click();
 await page.getByRole('button',{name:'라운지 테스트 제작곡 재생'}).click();
 await page.waitForFunction(()=>!audio.paused&&audio.currentTime>.15);
 const audioBefore=await page.evaluate(()=>{window.aifectQaDocument=crypto.randomUUID();return {doc:window.aifectQaDocument,src:audio.currentSrc,pos:audio.currentTime};});
 await page.locator('#sidebar [data-view="community"]').click();
 await page.locator('#sidebar [data-view="lounge"]').click();
 await text(page,'#main','라운지 이용 안내');
 const audioAfter=await page.evaluate(()=>({doc:window.aifectQaDocument,src:audio.currentSrc,pos:audio.currentTime,playing:!audio.paused}));
 assert.equal(audioAfter.doc,audioBefore.doc);assert.equal(audioAfter.src,audioBefore.src);assert.ok(audioAfter.pos>=audioBefore.pos&&audioAfter.playing);
 await page.getByRole('link',{name:'정보·팁',exact:true}).click();
 await text(page,'#main','가사를 만들 때 쓰는 프롬프트');
 const search=page.locator('[data-lounge-search]');
 await search.locator('[name=q]').fill('리듬');
 await search.locator('button[type=submit]').click();
 await page.waitForURL('**/#lounge?**q=**');
 await page.getByRole('link',{name:'가사를 만들 때 쓰는 프롬프트'}).click();
 await page.locator('.lounge-back').getByRole('link',{name:'목록'}).click();
 await search.locator('[name=q]').waitFor();
 assert.equal(await search.locator('[name=q]').inputValue(),'리듬');
 assert.equal(await page.getByRole('link',{name:'정보·팁',exact:true}).getAttribute('aria-current'),'page');
 await page.locator('#sidebar [data-view="lounge"]').click();
 step('PC 목록, 검색과 말머리 복원, 사이드바, 공지, 플레이어 상태 유지');

 await page.locator('#main .lounge-header').getByRole('link',{name:'글쓰기'}).click();
 await page.getByRole('button',{name:'로그인',exact:true}).click();
 await page.locator('#auth-form input[name=email]').fill('other@example.test');
 await page.locator('#auth-form input[name=password]').fill(userPassword);
 await page.locator('#auth-submit').click();
 await page.locator('[data-lounge-editor]').waitFor();
 const compose=page.locator('[data-lounge-editor]');
 await compose.locator('[name=title]').fill('브라우저에서 작성한 라운지 글');
 const fence=String.fromCharCode(96).repeat(3);
 await compose.locator('[name=body]').fill('본문 **강조**\n\n'+fence+'\n프롬프트 첫 줄\n  두 번째 줄\n'+fence);
 await compose.locator('[data-case-files]').setInputFiles({name:'qa.webp',mimeType:'image/webp',buffer:picture});
 await compose.locator('[data-case-files]').setInputFiles([]);
 assert.equal(await compose.locator('[data-case-previews] img').count(),1);
 await compose.getByRole('button',{name:'공개 음악 검색'}).click();
 const picker=page.locator('#dialog');
 await picker.locator('[name=kind]').selectOption('cover');
 await picker.getByRole('button',{name:'검색',exact:true}).click();
 await text(page,'#dialog','라운지 테스트 커버곡');
 await picker.getByRole('button',{name:'첨부',exact:true}).click();
 await Promise.all([page.waitForEvent('dialog').then(d=>d.dismiss()),page.locator('#sidebar [data-view="lounge"]').click()]);
 await page.waitForURL('**/#lounge/write');
 assert.equal(await compose.locator('[name=title]').inputValue(),'브라우저에서 작성한 라운지 글');
 await Promise.all([page.waitForEvent('dialog').then(d=>d.accept()),page.locator('#sidebar [data-view="lounge"]').click()]);
 await text(page,'#main','라운지 이용 안내');
 await page.locator('#main .lounge-header').getByRole('link',{name:'글쓰기'}).click();
 assert.equal(await compose.locator('[name=title]').inputValue(),'브라우저에서 작성한 라운지 글');
 await compose.getByRole('button',{name:'등록',exact:true}).click();
 await page.locator('.lounge-post').waitFor();
 const postId=new URL(page.url()).hash.split('/').at(-1);
 assert.ok(postId.startsWith('lp_'));
 await text(page,'.lounge-post','라운지 테스트 커버곡');
 await ctx.grantPermissions(['clipboard-read','clipboard-write']);
 await page.getByRole('button',{name:'복사',exact:true}).click();
 assert.equal((await page.evaluate(()=>navigator.clipboard.readText())).replace(/\r\n/g,'\n'),'프롬프트 첫 줄\n  두 번째 줄');
 await page.getByRole('button',{name:'링크 복사'}).click();
 assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),base+'/lounge/'+postId);
 await page.locator('.lounge-post .lounge-zoom').click();
 await page.locator('.photo-lightbox[open]').waitFor();
 await page.getByRole('button',{name:'사진 확대 닫기'}).click();
 await page.locator('.photo-lightbox').waitFor({state:'detached'});
 await page.locator('[data-lounge-like]').click();
 await page.locator('[data-lounge-like][aria-pressed=true]').waitFor();
 await page.locator('[data-lounge-comment-form] textarea').fill('브라우저에서 등록한 댓글');
 await page.locator('[data-lounge-comment-form] button[type=submit]').click();
 await text(page,'[data-lounge-comment-list]','브라우저에서 등록한 댓글');
 step('로그인 복귀, 임시 글, 첨부, 텍스트와 링크 복사, 좋아요, 댓글');

 const staleTrack=page.getByRole('button',{name:'라운지 테스트 커버곡 재생'});
 await staleTrack.waitFor();
 const previousTrack=await page.evaluate(()=>current?.id);
 await send('/api/lounge/'+postId,{version:1,category:'free',title:'브라우저에서 작성한 라운지 글',
  body:'첨부곡을 교체한 게시글 본문입니다.',track_id:'one'},'other','PATCH');
 await staleTrack.click();
 await page.getByText('현재 감상할 수 없는 곡입니다.',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>current?.id),previousTrack);
 step('화면을 연 뒤 첨부곡이 바뀐 경우 기존 재생 버튼 차단');

 await page.goto(base+'/contact');
 await page.getByRole('link',{name:'1:1 문의',exact:true}).first().click();
 const inquiryForm=page.locator('[data-support-form]');
 await inquiryForm.locator('[name=category]').selectOption('billing');
 await inquiryForm.locator('[name=title]').fill('제작곡 결제 문의');
 await inquiryForm.locator('[name=body]').fill('골드 결제 내역을 확인해 주세요.');
 await inquiryForm.locator('[data-case-files]').setInputFiles({name:'receipt.webp',mimeType:'image/webp',buffer:picture});
 await inquiryForm.getByRole('button',{name:'문의 등록',exact:true}).click();
 await page.getByRole('link',{name:'제작곡 결제 문의'}).click();
 const inquiryId=new URL(page.url()).hash.split('/').at(-1);
 assert.ok(inquiryId.startsWith('iq_'));
 await text(page,'#main','골드 결제 내역을 확인해 주세요.');

 const operators=await context(chrome,{viewport:{width:1440,height:900}});
 const ops=await operators.newPage();ops.on('pageerror',error=>errors.push(error.message));
 ops.setDefaultTimeout(12000);
 await ops.goto(base+'/admin/dashboard');
 await ops.locator('#admin-password').fill(operatorPassword);
 await ops.locator('#admin-login-form button[type=submit]').click();
 await ops.locator('#inquiry-badge').waitFor({state:'visible'});
 assert.equal(await ops.locator('#inquiry-badge').textContent(),'1');
 await ops.locator('[data-view="moderation"]').click();
 await ops.getByRole('button',{name:'1:1 문의',exact:true}).click();
 await ops.getByRole('button',{name:'제작곡 결제 문의'}).click();
 await text(ops,'#support-thread','골드 결제 내역을 확인해 주세요.');
 await ops.getByRole('button',{name:'회원 결제 내역'}).click();
 await text(ops,'#support-thread','확인할 결제 내역이 없습니다.');
 await ops.locator('[data-support-action="note"] textarea').fill('운영자 검수 메모');
 await ops.getByRole('button',{name:'메모 저장'}).click();
 await text(ops,'#support-thread','운영자 검수 메모');
 await ops.locator('[data-support-action="answer"] [data-support-template]').selectOption('billing');
 assert.ok((await ops.locator('[data-support-action="answer"] textarea').inputValue()).includes('결제 경로'));
 await ops.locator('[data-support-action="answer"] textarea').fill('결제 경로를 확인했습니다.');
 await ops.getByRole('button',{name:'답변 등록'}).click();
 await ops.locator('#inquiry-badge').waitFor({state:'hidden'});

 await page.goto(base+'/#notifications');
 await page.locator('.activity-row').filter({hasText:'문의하신 내용에 답변이 등록되었습니다.'}).click();
 await page.waitForURL('**/#support/inquiries/'+inquiryId);
 await text(page,'#main','결제 경로를 확인했습니다.');
 assert.equal(await page.getByText('운영자 검수 메모').count(),0);
 await snap(page,'PC-내-문의');
 await send('/api/admin/support/inquiries/'+inquiryId+'/messages',{version:3,action:'close',body:'문의 처리가 끝났습니다.'});
 await page.reload();
 await text(page,'#main','문의 처리가 끝났습니다.');
 await page.locator('[data-support-form] textarea').fill('추가 영수증이 필요하신가요?');
 await page.getByRole('button',{name:'추가 문의 등록'}).click();
 await text(page,'#main','추가 영수증이 필요하신가요?');
 await ops.getByRole('button',{name:'1:1 문의',exact:true}).click();
 await ops.getByRole('button',{name:'제작곡 결제 문의'}).click();
 await text(ops,'#support-thread','추가 영수증이 필요하신가요?');
 await ops.locator('#inquiry-badge').waitFor({state:'visible'});
 assert.equal(await ops.locator('#inquiry-badge').textContent(),'1');
 await ops.evaluate(()=>scrollTo(0,0));
 await snap(ops,'PC-어드민-문의');
 await ops.locator('[data-support-image]').click();
 const imageDialog=ops.locator('.admin-case-image');
 await imageDialog.waitFor({state:'visible'});
 await snap(ops,'PC-문의-첨부-파기');
 ops.once('dialog',dialog=>dialog.dismiss());
 await imageDialog.getByRole('button',{name:'첨부 파기'}).click();
 assert.equal(await imageDialog.isVisible(),true);
 ops.once('dialog',dialog=>dialog.accept());
 await imageDialog.getByRole('button',{name:'첨부 파기'}).click();
 await imageDialog.waitFor({state:'detached'});
 await text(ops,'#support-thread','처리 및 보존 필요가 끝난 첨부 이미지를 파기했습니다.');
 assert.equal(await ops.locator('[data-support-image]').count(),0);
 await ops.getByRole('button',{name:'라운지 관리',exact:true}).click();
 await ops.getByRole('button',{name:'공지 작성'}).click();
 await ops.locator('[data-lounge-admin-detail] input[name=title]').fill('로컬 운영자 공지');
 await ops.locator('[data-lounge-admin-detail] [name=body]').fill('브라우저 검수용 공지입니다.');
 await ops.locator('[data-lounge-admin-detail] [name=pinned]').check();
 await ops.getByRole('button',{name:'공지 등록'}).click();
 await text(ops,'[data-lounge-admin-rows]','로컬 운영자 공지');
 await page.locator('#sidebar [data-view="lounge"]').click();
 await page.getByRole('link',{name:'추천하는 제작곡과 커버곡'}).click();
 await page.locator('.lounge-post .support-options summary').click();
 await page.locator('.lounge-post').getByRole('button',{name:'신고하기'}).click();
 await page.locator('#dialog [name=reason]').selectOption('spam');
 await page.locator('#dialog').getByRole('button',{name:'신고 접수'}).click();
 await page.locator('#dialog').waitFor({state:'hidden'});
 await ops.getByRole('button',{name:'콘텐츠 신고',exact:true}).click();
 await ops.locator('#report-filters [name=kind]').selectOption('lounge_post');
 await ops.locator('#report-filters button[type=submit]').click();
 await ops.locator('#report-groups').getByRole('button',{name:'추천하는 제작곡과 커버곡'}).click();
 await text(ops,'#report-group-detail','함께 감상하고 의견을 나눠요.');
 assert.deepEqual(errors,[]);
 step('고객센터, 비공개 이미지와 파기 확인, 답변, 메모, 종결 문의 재접수와 미처리 수, 공지, 신고 원문');

 const safari=await webkit.launch({headless:true});sessions.push(safari);
 for(const [browser,name,device] of [[chrome,'모바일-Chrome','Pixel 7'],[safari,'모바일-WebKit','iPhone 13']]){
  const mobile=await context(browser,{...devices[device],viewport:{width:390,height:844}});
  const devicePage=await mobile.newPage(),failures=[];
  devicePage.on('pageerror',error=>failures.push(error.message));
  devicePage.setDefaultTimeout(12000);
  await devicePage.goto(base+'/#home',{waitUntil:'domcontentloaded'});
  await devicePage.locator('#menu-toggle').click();
  await devicePage.locator('#sidebar [data-view="lounge"]').click();
  await text(devicePage,'#main','추천하는 제작곡과 커버곡');
  assert.ok(await devicePage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.equal(await devicePage.locator('[data-lounge-search] button').evaluate(el=>getComputedStyle(el).whiteSpace),'nowrap');
  await snap(devicePage,name+'-라운지');
  await devicePage.getByRole('link',{name:'추천하는 제작곡과 커버곡'}).click();
  await devicePage.getByRole('button',{name:'라운지 테스트 제작곡 재생'}).click();
  await devicePage.waitForFunction(()=>!audio.paused&&audio.currentTime>.1);
  assert.ok(await devicePage.evaluate(()=>document.querySelector('#main .lounge-content').scrollWidth<=innerWidth+1));
  await snap(devicePage,name+'-게시글');
  for(const width of [320,768]){
   await devicePage.setViewportSize({width,height:844});
   assert.ok(await devicePage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  assert.deepEqual(failures,[]);
  await mobile.close();
  step(name+' 메뉴, 목록과 상세, 음원 재생, 390px·320px·768px');
 }
 const publicDoc=await fetch(base+'/lounge/'+seeded.id);
 assert.equal(publicDoc.status,200);
 assert.match(await publicDoc.text(),/함께 감상하고 의견을 나눠요/);
 assert.equal((await fetch(base+'/support/inquiries/'+inquiryId)).headers.get('x-robots-tag'),'noindex, nofollow');
 assert.equal((await fetch(base+'/lounge/'+second.id)).status,200);
 step('로컬 Worker SSR, 비공개 문의 색인 차단');
}finally{
 await Promise.allSettled(sessions.map(b=>b.close()));
 await mf.dispose();
 cleanups.forEach(fn=>fn());
}
