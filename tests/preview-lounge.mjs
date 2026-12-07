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
const noticeTitles=['AIFECT 라운지 이용 안내','AIFECT 라운지가 개설되었습니다.'];
const longTitle='긴 제목과 말머리가 좁은 모바일 화면에서 자연스럽게 줄을 바꾸는지 확인하는 라운지 게시글입니다. '.repeat(2).trim();
const categoryColors={notice:'rgb(142, 221, 210)',free:'rgb(184, 156, 255)',music:'rgb(245, 155, 196)',
 tracks:'rgb(141, 200, 255)',questions:'rgb(255, 209, 102)',tips:'rgb(94, 234, 212)',feedback:'rgb(255, 176, 138)'};
const computedColor=el=>el.evaluate(node=>getComputedStyle(node).color);
const teamAvatar=el=>el.evaluate(async img=>{await img.decode();return /\/aifect-icon-512\.png$/.test(img.getAttribute('src'))&&getComputedStyle(img).borderRadius==='50%';});
async function checkPublicBoard(page){
 const table=page.locator('.lounge-board-table'),notices=table.locator('.lounge-board-row-notice');
 assert.deepEqual(await table.locator('th').allTextContents(),['No.','제목','작성자','작성일','좋아요']);
 assert.ok(await table.locator('tbody tr').evaluateAll(rows=>rows.every(row=>row.cells.length===5)));
 const titles=await notices.locator('.lounge-board-title a').allTextContents();
 assert.deepEqual(titles.filter(title=>noticeTitles.includes(title)),noticeTitles);
 assert.ok((await notices.locator('.lounge-board-number').allTextContents()).every(number=>number===''));
 assert.equal(await notices.locator('.lounge-board-title svg').count(),0);
 assert.equal(await notices.locator('.lounge-board-count').count(),0);
 assert.ok((await notices.locator('.lounge-board-author').allTextContents()).every(author=>author==='아이펙트팀'));
 for(const notice of await notices.all()){
  const number=notice.locator('.lounge-board-number'),pin=number.locator('.lounge-board-pin svg');
  const size=await pin.boundingBox(),cell=await number.boundingBox();
  assert.ok(size&&cell&&size.width===16&&size.height===16);
  assert.ok(Math.abs((size.x+size.width/2)-(cell.x+cell.width/2))<1);
  assert.equal(await computedColor(pin),categoryColors.notice);
  assert.ok(await teamAvatar(notice.locator('.lounge-board-author img')));
 }
 const colors=await table.locator('[data-lounge-category]').evaluateAll(labels=>Object.fromEntries(labels.map(el=>[el.dataset.loungeCategory,getComputedStyle(el).color])));
 assert.deepEqual(colors,categoryColors);
}
async function checkNoticeDetail(page,name){
 for(const [index,title] of noticeTitles.entries()){
  await page.getByRole('link',{name:title,exact:true}).click();
  const post=page.locator('.lounge-post');
  await post.getByRole('heading',{name:title,exact:true}).waitFor();
  assert.equal(await post.locator('.lounge-post-meta .lounge-author').textContent(),'아이펙트팀');
  assert.ok(await teamAvatar(post.locator('.lounge-post-meta img')));
  assert.equal(await computedColor(post.locator('.lounge-category')),categoryColors.notice);
  assert.doesNotMatch(await post.locator('.lounge-post-meta').textContent(),/조회/);
  assert.equal(await post.locator('[data-lounge-views],.lounge-board-pin').count(),0);
  assert.equal(await post.locator('[data-lounge-like-count]').textContent(),index?'0':'1');
  assert.equal(await page.locator('.lounge-discussion,[data-lounge-comment-form],[data-lounge-comment-count]').count(),0);
  assert.equal(await page.getByText('이전 공지 댓글입니다.').count(),0);
  if(index===0){
   const heading=post.getByRole('heading',{name:'라운지 이용 방법',exact:true});
   assert.deepEqual(await heading.evaluate(el=>{
    const style=getComputedStyle(el);
    return [style.fontSize,style.fontWeight,style.color];
   }),['19px','600',categoryColors.notice]);
  }
  await snap(page,name+'-공지-'+(index+1));
  await page.locator('.lounge-back').getByRole('link',{name:'목록'}).click();
  await readyList(page);
 }
}
async function chooseAction(page,scope,value,label='게시글 더보기'){
 await scope.getByRole('combobox',{name:label,exact:true}).click();
 const option=page.getByRole('option',{name:value,exact:true});
 await option.waitFor();
 assert.ok(await option.evaluate(el=>{const r=el.closest('.aifect-dropdown-menu').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1;}));
 await option.click();
}
const readyList=page=>page.waitForFunction(()=>{
 const main=document.querySelector('#main'),results=main?.querySelector('[data-lounge-results]');
 return main?.dataset.route===location.hash.slice(1)&&results&&!results.hasAttribute('aria-busy');
});
async function chooseFilter(page,label,value){
 await page.locator('[data-lounge-search]').getByRole('combobox',{name:label,exact:true}).click();
 await page.getByRole('option',{name:value,exact:true}).click();
 await readyList(page);
}
const headerLayout=page=>page.locator('.lounge-board-header').evaluate(header=>{
 const rect=selector=>header.querySelector(selector).getBoundingClientRect();
 const heading=rect('h1'),write=rect('.lounge-board-write'),search=rect('input[type=search]');
 const board=header.parentElement,main=board.closest('#main'),table=board.querySelector('table');
 const {paddingLeft,paddingRight}=getComputedStyle(main);
 const mainContentWidth=main.clientWidth-parseFloat(paddingLeft)-parseFloat(paddingRight);
 const controls=[...header.querySelectorAll('.aifect-dropdown-trigger')].map(el=>el.getBoundingClientRect());
 const center=box=>box.top+box.height/2,style=getComputedStyle(header.querySelector('.lounge-board-write'));
 return {aligned:Math.abs(center(heading)-center(write))<1,
  oneRow:[...controls,search,write].every(box=>Math.abs(center(box)-center(heading))<1),
  filtersBelow:controls.every(box=>box.top>=write.bottom),searchWidth:search.width,
  heights:[...controls,search,write].map(box=>box.height),background:style.backgroundColor,
  font:style.fontSize,titleFont:getComputedStyle(header.querySelector('h1')).fontSize,
  radius:style.borderRadius,tableGap:table.getBoundingClientRect().top-header.getBoundingClientRect().bottom,
  tableWidthRatio:table.getBoundingClientRect().width/mainContentWidth};
});
try{
 const base=(await mf.ready).origin,db=await mf.getD1Database('DB');
 const f=await fixture({after(fn){cleanups.push(fn);}});
 const salt='lounge-fixture-salt';
 const passwordHash=salt+':'+pbkdf2Sync(userPassword+pepper,salt,100000,32,'sha256').toString('hex');
 f.sql.prepare('UPDATE users SET password=? WHERE id=?').run(passwordHash,'other');
 f.sql.prepare("INSERT INTO users(id,email,name,password,created) VALUES('mobile-writer','mobile-writer@example.test','모바일 검수',?,0)").run(passwordHash);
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
 const send=async(path,body,user='owner',method='POST',status)=>{
  const response=await mf.dispatchFetch(base+path,{method,headers:{Origin:base,'Content-Type':'application/json',Cookie:'aifect_session='+user},body:JSON.stringify({request_id:crypto.randomUUID(),...body})});
  const data=await response.json();
  if(status)assert.equal(response.status,status,JSON.stringify(data));else assert.ok(response.ok,JSON.stringify(data));
  return data;
 };
 const seeded=await send('/api/lounge',{title:'추천하는 제작곡과 커버곡',category:'tracks',body:'함께 감상하고 의견을 나눠요.',track_id:'one',images:[picture.toString('base64')]});
 const second=await send('/api/lounge',{title:'가사를 만들 때 쓰는 프롬프트',category:'tips',body:'한 문장씩 쓰고 리듬을 확인합니다.'},'other');
 await send('/api/lounge',{title:'오늘 듣는 곡',category:'music',body:'요즘 즐겨 듣는 곡을 알려 주세요.'},'other');
 for(const [category,title] of [['free','안녕하세요'],['questions','첫 곡을 어떻게 시작할까요?'],['feedback','라운지에 바라는 점']]){
  await send('/api/lounge',{title,category,body:'라운지 말머리 표시를 확인합니다.'},'other');
 }
 const opening=await send('/api/admin/lounge',{title:noticeTitles[1],body:'라운지가 개설되었습니다.',pinned:true});
 await db.prepare('UPDATE lounge_posts SET created=created-86400 WHERE id=?').bind(opening.id).run();
 const notice=await send('/api/admin/lounge',{title:noticeTitles[0],body:'## [mint] 라운지 이용 방법\n\n서비스 문의는 1:1 문의로 남겨 주세요.',pinned:true});
 await db.prepare("INSERT INTO lounge_comments(id,post_id,user_id,body,request_hash,created) VALUES('older-notice-comment',?,'owner','이전 공지 댓글입니다.','fixture',1)").bind(notice.id).run();
 for(const id of [notice.id,opening.id]){
  await send('/api/lounge/'+id+'/comments',{body:'서버의 댓글 차단 확인'},'other','POST',403);
 }
 await send('/api/lounge/'+notice.id+'/comments',{body:'서버의 답글 차단 확인',parent_id:'older-notice-comment'},'owner','POST',403);
 assert.equal((await db.prepare("SELECT count(*) n FROM lounge_comments WHERE post_id=?").bind(notice.id).first()).n,1);
 await send('/api/lounge/'+notice.id+'/like',{},'other','PUT');
 await send('/api/lounge/'+seeded.id+'/comments',{body:'함께 듣고 싶은 곡입니다.'},'other');
 await send('/api/lounge/'+seeded.id+'/comments',{body:'댓글 신고 동작을 확인합니다.'},'owner');
 const widePost=await send('/api/lounge',{title:longTitle,category:'feedback',body:'제목이 길어도 더보기와 댓글 입력을 사용할 수 있습니다.'});
 await send('/api/lounge/'+widePost.id+'/comments',{body:'공지 해제 시 복원되는 댓글입니다.'},'other');
 const earlier=Math.floor(Date.now()/1000)-86400;
 await db.prepare('INSERT INTO lounge_views(post_id,day,count) VALUES(?,?,45)').bind(seeded.id,Math.floor(earlier/86400)).run();
 await db.batch(Array.from({length:26},(_,i)=>db.prepare(
  "INSERT INTO lounge_posts(id,user_id,category,title,body,request_hash,created,updated) VALUES(?,'other','tips',?,'리듬 연습을 기록합니다.','fixture',?,?)"
 ).bind('qa-page-'+i,'라운지 검수 게시글 '+(i+1),earlier-i,earlier-i)));

 const chrome=await chromium.launch({headless:true,...(process.env.AIFECT_CHROME_CHANNEL?{channel:process.env.AIFECT_CHROME_CHANNEL}:{})});sessions.push(chrome);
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
 let documents=0;
 page.on('request',request=>{if(request.resourceType()==='document'&&request.frame()===page.mainFrame())documents++;});
 page.setDefaultTimeout(12000);
 await page.goto(base+'/#home',{waitUntil:'domcontentloaded'});
 await page.locator('#sidebar [data-view="lounge"]').click();
 await text(page,'#main','추천하는 제작곡과 커버곡');
 assert.equal(await page.locator('#sidebar [data-view="lounge"]').getAttribute('aria-current'),'page');
 await checkPublicBoard(page);
 assert.equal(await page.locator('.lounge-board-row:not(.lounge-board-row-notice) .lounge-board-number').first().textContent(),'1');
 const row=page.locator('.lounge-board-row').filter({hasText:'추천하는 제작곡과 커버곡'});
 assert.equal(await row.locator('[title="이미지 첨부"],[title="음악 첨부"],[aria-label="댓글 2개"]').count(),3);
 assert.ok(await row.evaluate(tr=>{
  const title=tr.querySelector('.lounge-board-title a'),category=tr.querySelector('.lounge-category');
  return tr.cells[1].offsetWidth>=tr.offsetWidth*.55&&getComputedStyle(title).fontSize==='14px'&&
   Math.abs(title.getBoundingClientRect().left-category.getBoundingClientRect().right-8)<1;
 }));
 const layout=await headerLayout(page);
 assert.ok(layout.oneRow&&layout.heights.every(height=>height>=36&&height<=38));
 assert.ok(layout.searchWidth>=220&&layout.searchWidth<=260);
 assert.equal(layout.background,'rgb(142, 221, 210)');assert.equal(layout.font,'13px');
 assert.equal(layout.titleFont,'22px');assert.equal(layout.radius,'8px');assert.ok(Math.abs(layout.tableGap-16)<1);
 assert.ok(Math.abs(layout.tableWidthRatio-.94)<.01);
 assert.ok(await row.evaluate(el=>{const h=el.getBoundingClientRect().height;return h>=46&&h<=50;}));
 assert.equal(await page.getByRole('link',{name:'내가 작성한 글'}).count(),0);
 await snap(page,'PC-라운지');
 await page.setViewportSize({width:1024,height:900});
 assert.ok((await headerLayout(page)).oneRow);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await page.setViewportSize({width:1440,height:900});
 const initialDocuments=documents;
 await checkNoticeDetail(page,'PC');
 const read=page.waitForResponse(res=>new URL(res.url()).pathname==='/api/lounge/'+seeded.id+'/views'&&res.request().method()==='POST');
 await page.getByRole('link',{name:'추천하는 제작곡과 커버곡'}).click();
 assert.deepEqual(await (await read).json(),{counted:true});
 assert.ok(await page.locator('.lounge-content:has(>.lounge-post)').evaluate(content=>{
  const style=selector=>getComputedStyle(content.querySelector(selector));
  return style('.lounge-post-title h1').fontSize==='32px'&&style('.lounge-body').fontSize==='16px'&&
   style('.lounge-post-meta').borderBottomWidth==='1px'&&style('.lounge-comments').borderTopWidth==='1px'&&
   style('#lounge-comments-heading').fontSize==='16px';
 }));
 assert.doesNotMatch(await page.locator('.lounge-post-meta').textContent(),/조회/);
 assert.equal(await computedColor(page.locator('.lounge-post .lounge-category')),categoryColors.tracks);
 await page.getByRole('button',{name:'라운지 테스트 제작곡 재생'}).click();
 await page.waitForFunction(()=>!audio.paused&&audio.currentTime>.15);
 const audioBefore=await page.evaluate(()=>{window.aifectQaDocument=crypto.randomUUID();return {doc:window.aifectQaDocument,src:audio.currentSrc,pos:audio.currentTime};});
 await page.locator('#sidebar [data-view="community"]').click();
 await page.locator('#sidebar [data-view="lounge"]').click();
 await text(page,'#main','라운지 이용 안내');
 const audioAfter=await page.evaluate(()=>({doc:window.aifectQaDocument,src:audio.currentSrc,pos:audio.currentTime,playing:!audio.paused}));
 assert.equal(audioAfter.doc,audioBefore.doc);assert.equal(audioAfter.src,audioBefore.src);assert.ok(audioAfter.pos>=audioBefore.pos&&audioAfter.playing);
 await page.evaluate(()=>{
  window.loungeListElements=[document.querySelector('.lounge-board-header'),...document.querySelectorAll('.lounge-board-tools .aifect-dropdown-trigger'),
   document.querySelector('#lounge-search'),document.querySelector('#sidebar'),document.querySelector('.topbar'),document.querySelector('#play-toggle')];
 });
 await chooseFilter(page,'말머리','정보·팁');
 await chooseFilter(page,'정렬','인기글');
 await chooseFilter(page,'검색 범위','제목');
 const search=page.locator('[data-lounge-search]');
 await search.locator('[name=q]').fill('리듬');
 await search.getByRole('button',{name:'검색',exact:true}).click();
 await readyList(page);
 await page.getByText('검색 결과가 없습니다.',{exact:true}).waitFor();
 assert.equal(await page.locator('.lounge-board-empty td').getAttribute('colspan'),'5');
 assert.equal(await page.locator('#main').getByRole('link',{name:'글쓰기',exact:true}).count(),1);
 await chooseFilter(page,'검색 범위','본문');
 await text(page,'#main','가사를 만들 때 쓰는 프롬프트');
 await page.getByRole('link',{name:'다음',exact:true}).click();
 await readyList(page);
 assert.equal(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('page'),'2');
 assert.equal(await page.locator('.lounge-board-row .lounge-board-number').first().textContent(),'26');
 assert.ok(await page.evaluate(()=>{
  const nodes=[document.querySelector('.lounge-board-header'),...document.querySelectorAll('.lounge-board-tools .aifect-dropdown-trigger'),
   document.querySelector('#lounge-search'),document.querySelector('#sidebar'),document.querySelector('.topbar'),document.querySelector('#play-toggle')];
  return nodes.every((node,i)=>node&&node===window.loungeListElements[i]);
 }));
 await page.locator('.lounge-board-title a').first().click();
 await page.locator('.lounge-back').getByRole('link',{name:'목록'}).click();
 await readyList(page);
 assert.equal(await search.locator('[name=q]').inputValue(),'리듬');
 assert.equal(await search.locator('[name=category]').inputValue(),'tips');
 assert.equal(await search.locator('[name=sort]').inputValue(),'popular');
 assert.equal(await search.locator('[name=scope]').inputValue(),'body');
 assert.equal(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('page'),'2');
 await page.getByRole('link',{name:'이전',exact:true}).click();
 await readyList(page);
 await page.evaluate(()=>scrollTo({top:300,behavior:'instant'}));
 const listScroll=await page.evaluate(()=>scrollY);
 assert.ok(listScroll>0);
 await page.locator('.lounge-board-title a').nth(10).click();
 await page.locator('.lounge-back').getByRole('link',{name:'목록'}).click();
 await readyList(page);
 await page.waitForFunction(expected=>Math.abs(scrollY-expected)<3,listScroll);
 assert.equal(documents,initialDocuments);
 const audioAfterFilters=await page.evaluate(()=>({sameAudio:audio.currentSrc,pos:audio.currentTime,playing:!audio.paused}));
 assert.equal(audioAfterFilters.sameAudio,audioBefore.src);
 assert.ok(audioAfterFilters.playing&&audioAfterFilters.pos>=audioBefore.pos);
 await page.locator('#sidebar [data-view="lounge"]').click();
 await readyList(page);
 step('PC 한 줄 상단, 테이블, 필터·정렬·검색·페이지·스크롤 복원, Document 재요청 0, 상단 노드와 재생 유지');

 await page.locator('#main .lounge-board-header').getByRole('link',{name:'글쓰기'}).click();
 await page.getByRole('button',{name:'로그인',exact:true}).click();
 await page.locator('#auth-form input[name=email]').fill('other@example.test');
 await page.locator('#auth-form input[name=password]').fill(userPassword);
 await page.locator('#auth-submit').click();
 await page.locator('[data-lounge-editor]').waitFor();
 const compose=page.locator('[data-lounge-editor]');
 await compose.locator('[name=category]').selectOption('feedback');
 assert.equal(await computedColor(compose.locator('[name=category]')),categoryColors.feedback);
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
 await page.locator('#main .lounge-board-header').getByRole('link',{name:'글쓰기'}).click();
 assert.equal(await compose.locator('[name=title]').inputValue(),'브라우저에서 작성한 라운지 글');
 await compose.getByRole('button',{name:'등록',exact:true}).click();
 await page.locator('.lounge-post').waitFor();
 const postId=new URL(page.url()).hash.split('/').at(-1);
 assert.ok(postId.startsWith('lp_'));
 await chooseAction(page,page.locator('.lounge-post'),'수정하기');
 const edit=page.locator('[data-lounge-editor]');
 assert.equal(await edit.locator('[name=category]').inputValue(),'feedback');
 assert.equal(await computedColor(edit.locator('[name=category]')),categoryColors.feedback);
 await edit.getByRole('link',{name:'취소',exact:true}).click();
 await text(page,'.lounge-post','라운지 테스트 커버곡');
 await ctx.grantPermissions(['clipboard-read','clipboard-write']);
 await page.getByRole('button',{name:'복사',exact:true}).click();
 assert.equal((await page.evaluate(()=>navigator.clipboard.readText())).replace(/\r\n/g,'\n'),'프롬프트 첫 줄\n  두 번째 줄');
 await chooseAction(page,page.locator('.lounge-post'),'링크 복사');
 await page.locator('#toast').getByText('링크가 복사되었습니다.',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),base+'/lounge/'+postId);
 await page.locator('.lounge-post .lounge-zoom').click();
 await page.locator('.photo-lightbox[open]').waitFor();
 await page.getByRole('button',{name:'사진 확대 닫기'}).click();
 await page.locator('.photo-lightbox').waitFor({state:'detached'});
 const like=page.locator('[data-lounge-like]');
 const likeGeometry=await like.evaluate(button=>{
  const b=button.getBoundingClientRect(),[icon,label,count]=Array.from(button.children,n=>n.getBoundingClientRect());
  return {height:b.height,icon:icon.width,gaps:[label.left-icon.right,count.left-label.right],aligned:[icon,label,count].every(r=>Math.abs(r.top+r.height/2-b.top-b.height/2)<1),fill:getComputedStyle(button.querySelector('svg')).fill};
 });
 assert.deepEqual(likeGeometry,{height:38,icon:18,gaps:[6,6],aligned:true,fill:'none'});
 await like.click();
 await page.locator('[data-lounge-like][aria-pressed=true]').waitFor();
 assert.notEqual(await like.locator('svg').evaluate(el=>getComputedStyle(el).fill),'none');
 await like.click();
 await page.locator('[data-lounge-like][aria-pressed=false]').waitFor();
 assert.equal(await like.locator('[data-lounge-like-count]').textContent(),'0');

 await page.getByRole('button',{name:'라운지 테스트 커버곡 재생'}).click();
 await page.waitForFunction(()=>current?.id==='two'&&audio.currentSrc.includes('/two/')&&!audio.paused&&audio.currentTime>.15);
 const detailDocument=documents,detailURL=page.url();
 const livePlayback=await page.evaluate(()=>({src:audio.currentSrc,time:audio.currentTime}));
 const mainComposer=page.locator('.lounge-comments>.lounge-comment-form');
 const mainInput=mainComposer.locator('textarea'),commit=mainComposer.getByRole('button',{name:'등록',exact:true});
 const startHeight=(await mainInput.boundingBox()).height;
 await mainInput.fill('    ');
 assert.ok(await commit.isDisabled());
 const commentText='브라우저에서 등록한 댓글\n댓글 두 번째 줄\n댓글 세 번째 줄';
 await mainInput.fill(commentText);
 assert.ok((await mainInput.boundingBox()).height>startHeight+20);
 const commentsUrl=base+'/api/lounge/'+postId+'/comments';
 await page.route(commentsUrl,route=>route.request().method()==='POST'?route.fulfill({status:503,json:{error:'잠시 후 다시 시도해 주세요.'}}):route.continue(),{times:1});
 await commit.click();
 await mainComposer.getByRole('alert').getByText('잠시 후 다시 시도해 주세요.').waitFor();
 assert.equal(await mainInput.inputValue(),commentText);
 let posts=0;
 const countPosts=request=>{if(request.method()==='POST'&&request.url()===commentsUrl)posts++;};
 page.on('request',countPosts);
 await mainComposer.evaluate(form=>{form.requestSubmit();form.requestSubmit();});
 await text(page,'[data-lounge-comment-list]','댓글 세 번째 줄');
 page.off('request',countPosts);
 assert.equal(posts,1);
 const root=page.locator('[data-lounge-thread]').filter({hasText:'브라우저에서 등록한 댓글'}),rootRow=root.locator(':scope > article');
 const count=page.locator('[data-lounge-comment-count]');
 assert.equal(await count.textContent(),'1');
 const preserved='댓글을 수정하는 동안 입력 중인 글';
 await mainInput.fill(preserved);
 await chooseAction(page,rootRow,'수정하기','댓글 더보기');
 const editRoot=rootRow.locator('[data-lounge-comment-form]');
 assert.equal(await editRoot.locator('textarea').inputValue(),commentText);
 await editRoot.locator('textarea').fill('수정한 원댓글');
 await editRoot.getByRole('button',{name:'저장',exact:true}).click();
 await text(page,'[data-lounge-comment-list]','수정한 원댓글');
 assert.equal(await mainInput.inputValue(),preserved);
 const thread=page.locator('[data-lounge-thread]').filter({hasText:'수정한 원댓글'});
 await thread.locator(':scope > article [data-lounge-reply]').click();
 const replyForm=thread.locator('.lounge-reply-compose form');
 await replyForm.locator('textarea').fill('브라우저에서 남긴 답글');
 await replyForm.getByRole('button',{name:'등록',exact:true}).click();
 await text(page,'[data-lounge-replies]','브라우저에서 남긴 답글');
 assert.equal(await count.textContent(),'2');
 assert.equal(await mainInput.inputValue(),preserved);
 const toggle=thread.locator('[data-lounge-show-replies]');
 assert.equal(await toggle.textContent(),'답글 1개 접기');
 await toggle.click();
 await thread.locator('.song-comment-replies').waitFor({state:'hidden'});
 await toggle.click();
 await thread.locator('.song-comment-replies').waitFor();
 const reply=thread.locator('.is-reply').filter({hasText:'브라우저에서 남긴 답글'});
 await chooseAction(page,reply,'수정하기','댓글 더보기');
 await reply.locator('textarea').fill('수정한 답글');
 await reply.getByRole('button',{name:'저장',exact:true}).click();
 await text(page,'[data-lounge-replies]','수정한 답글');
 if(out){
  await page.evaluate(()=>scrollTo(0,document.querySelector('.lounge-comments').getBoundingClientRect().top+scrollY-220));
  await page.locator('#toast.show').waitFor({state:'hidden'});
  await snap(page,'PC-댓글과-답글');
 }
 await thread.locator('.is-reply').getByRole('button',{name:'답글',exact:true}).click();
 await replyForm.locator('textarea').fill('같은 깊이에 등록한 두 번째 답글');
 await replyForm.getByRole('button',{name:'등록',exact:true}).click();
 await text(page,'[data-lounge-replies]','같은 깊이에 등록한 두 번째 답글');
 assert.equal(await thread.locator('[data-lounge-replies] > article.is-reply').count(),2);
 await Promise.all([page.waitForEvent('dialog').then(d=>d.accept()),chooseAction(page,thread.locator(':scope > article'),'삭제하기','댓글 더보기')]);
 await text(page,'[data-lounge-comment-list]','삭제된 댓글입니다.');
 assert.equal(await count.textContent(),'2');
 for(const body of ['수정한 답글','같은 깊이에 등록한 두 번째 답글']){
  await Promise.all([page.waitForEvent('dialog').then(d=>d.accept()),chooseAction(page,page.locator('.is-reply').filter({hasText:body}),'삭제하기','댓글 더보기')]);
  await page.locator('.is-reply').filter({hasText:body}).waitFor({state:'detached'});
 }
 await page.getByText('아직 댓글이 없습니다.',{exact:true}).waitFor();
 assert.equal(await count.textContent(),'0');
 assert.equal(await mainInput.inputValue(),preserved);
 assert.equal(page.url(),detailURL);
 assert.equal(documents,detailDocument);
 const playback=await page.evaluate(()=>({src:audio.currentSrc,time:audio.currentTime,paused:audio.paused}));
 assert.equal(playback.src,livePlayback.src);
 assert.ok(playback.time>=livePlayback.time&&!playback.paused);
 step('PC 더보기·복사, 좋아요·취소, 공백·중복 저장 방지, 오류 시 초안, 댓글·답글 CRUD와 집계, 재생·문서 유지');

 const staleTrack=page.getByRole('button',{name:'라운지 테스트 커버곡 재생'});
 await staleTrack.waitFor();
 const previousTrack=await page.evaluate(()=>current?.id);
 await send('/api/lounge/'+postId,{version:1,category:'free',title:'브라우저에서 작성한 라운지 글',
  body:'첨부곡을 교체한 게시글 본문입니다.',track_id:'one'},'other','PATCH');
 await staleTrack.click();
 await page.getByText('현재 감상할 수 없는 곡입니다.',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>current?.id),previousTrack);
 step('화면을 연 뒤 첨부곡이 바뀐 경우 기존 재생 버튼 차단');

 await page.evaluate(()=>{location.hash='#song/one';});
 const songComments=page.locator('#comments'),songForm=page.locator('#comment-form');
 await songForm.locator('textarea').fill('곡 이야기 댓글 회귀 확인');
 await songForm.getByText('현재 재생 시간 포함',{exact:true}).click();
 assert.equal(await songForm.locator('[name=with_time]').isChecked(),false);
 await songForm.getByRole('button',{name:'댓글 등록'}).click();
 const songRoot=songComments.locator('[data-comment-card]').filter({hasText:'곡 이야기 댓글 회귀 확인'});
 await songRoot.getByRole('button',{name:'답글',exact:true}).click();
 const songReply=songComments.locator('.song-reply-form');
 await songReply.locator('textarea').fill('곡 이야기 답글 회귀 확인');
 await songReply.getByRole('button',{name:'답글 등록'}).click();
 const songChild=songComments.locator('[data-comment-card]').filter({hasText:'곡 이야기 답글 회귀 확인'});
 await songChild.locator('[data-edit-comment]').click();
 await songChild.locator('textarea').fill('수정한 곡 이야기 답글');
 await songChild.getByRole('button',{name:'저장',exact:true}).click();
 const updatedSong=songComments.locator('[data-comment-card]').filter({hasText:'수정한 곡 이야기 답글'});
 await updatedSong.waitFor();
 await page.locator('.song-main-column .comments-panel').scrollIntoViewIfNeeded();
 await snap(page,'PC-곡-이야기-비교');
 await Promise.all([page.waitForEvent('dialog').then(d=>d.accept()),updatedSong.locator('[data-delete-comment]').click()]);
 await updatedSong.waitFor({state:'detached'});
 assert.equal(documents,detailDocument);
 step('곡 이야기 댓글·인라인 답글 등록·수정·삭제, 문서 재요청 0');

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
 await ops.locator('[data-view=lounge]').click();
 const adminPost=ops.locator('[data-lounge-admin-rows] article').filter({hasText:'추천하는 제작곡과 커버곡'});
 await adminPost.getByText(/조회수 46 · 신고/).waitFor();
 assert.equal(await computedColor(adminPost.locator('.lounge-category')),categoryColors.tracks);
 await snap(ops,'PC-어드민-라운지');
 await ops.getByRole('button',{name:'공지 작성'}).click();
 await ops.locator('#admin-dialog input[name=title]').fill('로컬 운영자 공지');
 await ops.locator('#admin-dialog [name=body]').fill('브라우저 검수용 공지입니다.');
 await ops.locator('#admin-dialog [name=pinned]').check();
 await ops.getByRole('button',{name:'공지 등록'}).click();
 await text(ops,'[data-lounge-admin-rows]','로컬 운영자 공지');
 await ops.getByRole('button',{name:'로컬 운영자 공지',exact:true}).click();
 await ops.getByRole('button',{name:'공지 수정',exact:true}).click();
 const noticeEditor=ops.locator('#admin-dialog');
 const noticeBody=noticeEditor.getByRole('textbox',{name:'본문'});
 const noticeHeading='공지 편집과 운영 이력을 확인합니다.';
 await noticeBody.fill(noticeHeading+'\n\n- [말머리:tracks] — 공개 음악을 소개해 주세요.');
 await noticeBody.evaluate((field,end)=>field.setSelectionRange(0,end),noticeHeading.length);
 await noticeEditor.getByLabel('공지 서식').selectOption('mint');
 await noticeEditor.getByText('본문 미리보기',{exact:true}).click();
 const noticePreview=noticeEditor.locator('[data-notice-preview]');
 const previewHeading=noticePreview.getByRole('heading',{name:noticeHeading,exact:true});
 assert.equal(await computedColor(previewHeading),categoryColors.notice);
 assert.equal(await computedColor(noticePreview.getByText('곡 소개',{exact:true})),categoryColors.tracks);
 await noticeEditor.getByRole('button',{name:'저장',exact:true}).click();
 await text(ops,'[data-lounge-admin-detail]','공지 편집과 운영 이력을 확인합니다.');
 await page.locator('#sidebar [data-view="lounge"]').click();
 await page.getByRole('link',{name:'추천하는 제작곡과 커버곡'}).click();
 await chooseAction(page,page.locator('.lounge-post'),'신고하기');
 await page.locator('#dialog [name=reason]').selectOption('spam');
 await page.locator('#dialog').getByRole('button',{name:'신고 접수'}).click();
 await page.locator('#dialog').waitFor({state:'hidden'});
 await ops.locator('[data-view=moderation]').click();
 await ops.getByRole('button',{name:'콘텐츠 신고',exact:true}).click();
 await ops.locator('#report-filters [name=kind]').selectOption('lounge_post');
 await ops.locator('#report-filters button[type=submit]').click();
 await ops.locator('#report-groups').getByRole('button',{name:'추천하는 제작곡과 커버곡'}).click();
 await text(ops,'#report-group-detail','함께 감상하고 의견을 나눠요.');
 await ops.locator('#lounge-report-badge').waitFor({state:'visible'});
 await ops.locator('[data-view=lounge]').click();
 await ops.getByRole('button',{name:'검토 대상 콘텐츠'}).click();
 await text(ops,'[data-lounge-admin-rows]','미처리 신고');
 await ops.evaluate(()=>scrollTo(0,0));
 await snap(ops,'01-어드민-라운지-관리');
 await ops.getByRole('button',{name:'추천하는 제작곡과 커버곡',exact:true}).click();
 await text(ops,'[data-lounge-admin-detail]','함께 감상하고 의견을 나눠요.');
 await ops.getByRole('button',{name:'검토 완료',exact:true}).click();
 const adminDialog=ops.locator('#admin-dialog');
 await adminDialog.getByRole('button',{name:'조치 확인'}).click();
 await adminDialog.getByRole('button',{name:'조치 적용'}).click();
 await adminDialog.waitFor({state:'hidden'});
 await ops.locator('#lounge-report-badge').waitFor({state:'hidden'});
 await chooseAction(page,page.locator('.lounge-comment').filter({hasText:'댓글 신고 동작을 확인합니다.'}),'신고하기','댓글 더보기');
 await page.locator('#dialog [name=reason]').selectOption('spam');
 await page.locator('#dialog').getByRole('button',{name:'신고 접수'}).click();
 await page.locator('#dialog').waitFor({state:'hidden'});
 assert.equal((await db.prepare("SELECT count(*) n FROM support_reports WHERE target_kind='lounge_comment'").first()).n,1);

 const staffContext=await context(chrome,{viewport:{width:1440,height:900}});
 await staffContext.addCookies([{name:'aifect_session',value:'owner',url:base}]);
 const staffPage=await staffContext.newPage();
 staffPage.on('pageerror',error=>errors.push(error.message));
 await staffPage.goto(base+'/#notifications',{waitUntil:'domcontentloaded'});
 await staffPage.locator('.activity-row').filter({hasText:'추천하는 제작곡과 커버곡'}).first().click();
 await staffPage.waitForFunction(()=>document.activeElement?.matches('[data-lounge-comment]')&&document.activeElement.textContent.includes('함께 듣고 싶은 곡입니다.'));
 const staffDialog=staffPage.locator('#dialog');
 const applyAction=async(scope,action,label,reason)=>{
  await chooseAction(staffPage,scope,action,label);
  if(reason)await staffDialog.locator('[name=reason]').selectOption(reason);
  await staffDialog.getByRole('button',{name:'조치 확인'}).click();
  await staffDialog.getByRole('button',{name:'조치 적용'}).click();
  await staffDialog.waitFor({state:'hidden'});
 };
 const acted=staffPage.locator('.lounge-comment').filter({hasText:'함께 듣고 싶은 곡입니다.'});
 await applyAction(acted,'댓글 비공개','댓글 더보기','spam');
 await acted.getByText('비공개',{exact:true}).waitFor();
 await applyAction(acted,'댓글 공개 복구','댓글 더보기','correction');
 await acted.getByText('비공개',{exact:true}).waitFor({state:'detached'});
 await staffPage.getByRole('button',{name:'라운지 테스트 제작곡 재생'}).click();
 await staffPage.waitForFunction(()=>!audio.paused&&audio.currentTime>.1);
 const playing=await staffPage.evaluate(()=>{window.aifectQaDocument=crypto.randomUUID();return {doc:window.aifectQaDocument,src:audio.currentSrc};});
 await staffPage.evaluate(id=>{location.hash='#lounge/'+id;},widePost.id);
 await staffPage.getByRole('heading',{name:longTitle}).waitFor();
 const wideDetail=staffPage.locator('.lounge-post');
 await applyAction(wideDetail,'공지로 변경');
 await staffPage.locator('.lounge-discussion').waitFor({state:'detached'});
 await send('/api/lounge/'+widePost.id+'/comments',{body:'전환 직후 서버 차단'},'other','POST',403);
 await applyAction(wideDetail,'공지 해제');
 await text(staffPage,'[data-lounge-comment-list]','공지 해제 시 복원되는 댓글입니다.');
 await staffPage.locator('.lounge-comments>.lounge-comment-form').waitFor();
 step('기존 댓글 알림에서 댓글 포커스, 댓글 신고·관리자 비공개와 복구, 공지 전환·해제 복원');
 await staffPage.locator('#sidebar [data-view="lounge"]').click();
 const managedRow=staffPage.locator('.lounge-board-row').filter({hasText:'브라우저에서 작성한 라운지 글'});
 await managedRow.getByRole('combobox',{name:'게시글 관리'}).click();
 await staffPage.getByRole('option',{name:'경고',exact:true}).waitFor();
 await snap(staffPage,'02-게시판-관리자-메뉴');
 await staffPage.getByRole('option',{name:'경고',exact:true}).click();
 const modDialog=staffPage.locator('#dialog');
 await modDialog.getByRole('heading',{name:'경고',exact:true}).waitFor();
 await modDialog.getByLabel('제재 사유').selectOption('spam');
 await modDialog.getByLabel('회원에게 공개할 상세 안내').fill('같은 광고 문구를 반복해서 올리지 않도록 안내드립니다.');
 await modDialog.getByLabel('작성 제한',{exact:true}).selectOption('both');
 await modDialog.getByLabel('제재 기간').selectOption('3');
 await modDialog.getByLabel('운영자 전용 내부 메모').fill('로컬 감사 기록');
 await snap(staffPage,'03-제재-사유-입력');
 await modDialog.getByRole('button',{name:'조치 확인'}).click();
 await modDialog.getByText('다음 조치를 적용하시겠습니까?').waitFor();
 await modDialog.getByRole('button',{name:'조치 적용'}).click();
 await modDialog.waitFor({state:'hidden'});
 assert.deepEqual(await staffPage.evaluate(()=>({doc:window.aifectQaDocument,src:audio.currentSrc,paused:audio.paused})),{...playing,paused:false});

 await page.goto(base+'/#notifications');
 const sanctionCard=page.locator('.activity-row').filter({hasText:'라운지 운영정책 안내'});
 await sanctionCard.waitFor();
 await page.locator('#toast.show').waitFor({state:'hidden'});
 await snap(page,'04-회원-제재-알림');
 await sanctionCard.click();
 await text(page,'.lounge-sanction-detail','같은 광고 문구를 반복해서 올리지 않도록 안내드립니다.');
 assert.equal(await page.getByText('로컬 감사 기록').count(),0);
 const sanctionURL=page.url();
 await snap(page,'05-제재-상세-안내');
 await page.getByRole('link',{name:'고객센터 1:1 문의'}).click();
 await page.waitForURL('**/#support/new?**sanction_id=**');
 await page.locator('[data-support-form]').waitFor();
 await page.goto(base+'/#lounge/write');
 await page.locator('.lounge-restriction').getByText('게시글 및 댓글 작성 제한',{exact:true}).waitFor();
 await page.goto(base+'/#lounge/'+postId);
 await page.locator('.lounge-comments .lounge-restriction').getByText('게시글 및 댓글 작성 제한',{exact:true}).waitFor();
 assert.equal(await page.getByRole('combobox',{name:'게시글 관리',exact:true}).count(),0);
 await ops.locator('[data-view=lounge]').click();
 await ops.getByRole('button',{name:'전체 게시글',exact:true}).click();
 await ops.getByRole('button',{name:'브라우저에서 작성한 라운지 글',exact:true}).click();
 await text(ops,'[data-lounge-admin-detail]','로컬 감사 기록');
 await ops.locator('[data-lounge-admin-detail] [data-lounge-member]').first().click();
 await text(ops,'#member-lounge-detail','누적 경고 1회');
 await text(ops,'#member-lounge-detail','게시글 및 댓글 작성 제한');
 await snap(ops,'06-회원별-제재-이력');
 step('운영자 신고 검토, 라운지 조치 메뉴와 재생 유지, 제재 팝업, 알림·안내·문의와 회원 이력');
 assert.deepEqual(errors,[]);
 step('고객센터, 비공개 이미지와 파기 확인, 답변, 메모, 종결 문의 재접수와 미처리 수, 공지, 신고 원문');

 const safari=await webkit.launch({headless:true});sessions.push(safari);
 for(const [browser,name,device] of [[chrome,'모바일-Chrome','Pixel 7'],[safari,'모바일-WebKit','iPhone 13']]){
  const mobile=await context(browser,{...devices[device],viewport:{width:390,height:844}});
  const devicePage=await mobile.newPage(),failures=[];
  devicePage.on('pageerror',error=>failures.push(error.message));
  let mobileDocuments=0;
  devicePage.on('request',request=>{if(request.resourceType()==='document'&&request.frame()===devicePage.mainFrame())mobileDocuments++;});
  devicePage.setDefaultTimeout(12000);
  await devicePage.goto(base+'/#home',{waitUntil:'domcontentloaded'});
  await devicePage.locator('#menu-toggle').click();
  await devicePage.locator('#sidebar [data-view="lounge"]').click();
  await text(devicePage,'#main','추천하는 제작곡과 커버곡');
  assert.ok(await devicePage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const mobileHeader=await headerLayout(devicePage);
  assert.ok(mobileHeader.aligned&&mobileHeader.filtersBelow&&!mobileHeader.oneRow&&mobileHeader.heights.every(height=>height>=44));
  assert.equal(await devicePage.locator('.lounge-board-row').first().evaluate(el=>getComputedStyle(el).display),'flex');
  assert.equal(await devicePage.locator('.lounge-board-tools select:visible').count(),0);
  await checkPublicBoard(devicePage);
  await devicePage.setViewportSize({width:320,height:844});
  assert.ok(await devicePage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.ok(await devicePage.locator('.lounge-board-pin').first().isVisible());
  await devicePage.setViewportSize({width:390,height:844});
  await snap(devicePage,name+'-라운지');
  const beforeMobileBrowse=mobileDocuments;
  await checkNoticeDetail(devicePage,name);
  await chooseFilter(devicePage,'말머리','곡 소개');
  await chooseFilter(devicePage,'정렬','인기글');
  await chooseFilter(devicePage,'검색 범위','제목');
  await devicePage.locator('#lounge-search').fill('제작곡');
  await devicePage.locator('[data-lounge-search]').getByRole('button',{name:'검색',exact:true}).click();
  await readyList(devicePage);
  await devicePage.getByRole('link',{name:'추천하는 제작곡과 커버곡'}).click();
  await devicePage.getByRole('button',{name:'라운지 테스트 제작곡 재생'}).click();
  await devicePage.waitForFunction(()=>!audio.paused&&audio.currentTime>.1);
  assert.doesNotMatch(await devicePage.locator('.lounge-post-meta').textContent(),/조회/);
  assert.ok(await devicePage.evaluate(()=>document.querySelector('#main .lounge-content').scrollWidth<=innerWidth+1));
  await snap(devicePage,name+'-게시글');
  await devicePage.locator('.lounge-back').getByRole('link',{name:'목록'}).click();
  await readyList(devicePage);
  assert.equal(await devicePage.locator('#lounge-search').inputValue(),'제작곡');
  assert.ok(await devicePage.evaluate(()=>!audio.paused&&audio.currentTime>.1));
  assert.equal(mobileDocuments,beforeMobileBrowse);
  for(const width of [320,768]){
   await devicePage.setViewportSize({width,height:844});
   assert.ok(await devicePage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   assert.ok((await headerLayout(devicePage)).aligned);
  }
  await devicePage.setViewportSize({width:390,height:844});
  await devicePage.getByRole('link',{name:'글쓰기',exact:true}).click();
  await devicePage.getByRole('button',{name:'로그인',exact:true}).click();
  await devicePage.locator('#auth-form input[name=email]').fill('mobile-writer@example.test');
  await devicePage.locator('#auth-form input[name=password]').fill(userPassword);
  await devicePage.locator('#auth-submit').click();
  const mobileEditor=devicePage.locator('[data-lounge-editor]');
  await mobileEditor.locator('[name=title]').fill(name+' 글쓰기 확인');
  await mobileEditor.locator('[name=body]').fill('모바일 레이아웃과 게시글 저장 검수입니다.');
  await mobileEditor.getByRole('button',{name:'등록',exact:true}).click();
  await text(devicePage,'.lounge-post',name+' 글쓰기 확인');
  const beforeComments=mobileDocuments;
  await devicePage.evaluate(id=>{location.hash='#lounge/'+id;},widePost.id);
  const headline=devicePage.getByRole('heading',{name:longTitle});
  await headline.waitFor();
  for(const width of [320,390,768]){
   await devicePage.setViewportSize({width,height:844});
   assert.ok(await devicePage.locator('.lounge-post').evaluate(post=>{
    const title=post.querySelector('h1'),badge=post.querySelector('.lounge-category'),menu=post.querySelector('.aifect-dropdown-trigger');
    const [t,b,m]=[title,badge,menu].map(el=>el.getBoundingClientRect());
    return document.documentElement.scrollWidth<=innerWidth+1&&m.right<=innerWidth&&t.right<=m.left&&
     Math.abs(t.left-b.left)<1&&Math.abs(t.top-b.bottom-8)<1&&getComputedStyle(title).fontSize==='24px';
   }));
  }
  await devicePage.setViewportSize({width:390,height:844});
  await chooseAction(devicePage,devicePage.locator('.lounge-post'),'신고하기');
  await devicePage.locator('#dialog .dialog-close').click();
  const mobileComposer=devicePage.locator('.lounge-comments>.lounge-comment-form');
  const mobileInput=mobileComposer.locator('textarea');
  await mobileInput.fill(name+' 모바일 댓글\n여러 줄 작성 확인');
  await mobileInput.focus();
  await devicePage.setViewportSize({width:390,height:460});
  await devicePage.waitForFunction(()=>{
   const input=document.activeElement?.getBoundingClientRect();
   return input&&input.bottom<=visualViewport.height+1&&input.top>=0;
  });
  await devicePage.setViewportSize({width:390,height:844});
  await mobileComposer.getByRole('button',{name:'등록',exact:true}).click();
  const mobileThread=devicePage.locator('[data-lounge-thread]').filter({hasText:name+' 모바일 댓글'});
  await mobileThread.locator(':scope > article [data-lounge-reply]').click();
  const mobileReply=mobileThread.locator('.lounge-reply-compose form');
  const replyBody=name+' 모바일 답글';
  await mobileReply.locator('textarea').fill(replyBody);
  await mobileReply.getByRole('button',{name:'등록',exact:true}).click();
  await text(devicePage,'[data-lounge-replies]',replyBody);
  assert.equal(mobileDocuments,beforeComments);
  assert.ok(await devicePage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const rootPhoto=await mobileThread.locator(':scope > article .comment-avatar').boundingBox();
  const replyPhoto=await mobileThread.locator('.is-reply .comment-avatar').boundingBox();
  assert.ok(replyPhoto.x-rootPhoto.x>=24&&replyPhoto.x-rootPhoto.x<=32);
  if(out){
   await devicePage.evaluate(()=>scrollTo(0,document.querySelector('.lounge-comments').getBoundingClientRect().top+scrollY-110));
   await devicePage.locator('#toast.show').waitFor({state:'hidden'});
   await snap(devicePage,name+'-댓글과-답글');
  }
  step(name+' 긴 제목과 더보기, 댓글·답글 등록, 입력 중 뷰포트 축소, 문서 재요청 0');
  await mobile.addCookies([{name:'aifect_session',value:'other',url:base}]);
  const recipientPage=new URL(sanctionURL);
  recipientPage.searchParams.set('fixture','recipient');
  await devicePage.goto(recipientPage.href,{waitUntil:'domcontentloaded'});
  await text(devicePage,'.lounge-sanction-detail','게시글 및 댓글 작성 제한');
  assert.ok(await devicePage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await snap(devicePage,name+'-제재-안내');
  await mobile.addCookies([{name:'aifect_session',value:'owner',url:base}]);
  await devicePage.goto(base+'/?fixture=operator#lounge/'+postId,{waitUntil:'domcontentloaded'});
  await chooseAction(devicePage,devicePage.locator('.lounge-post'),'게시글 비공개');
  await devicePage.locator('#dialog').getByRole('heading',{name:'게시글 비공개'}).waitFor();
  assert.ok(await devicePage.evaluate(()=>document.querySelector('#dialog').getBoundingClientRect().width<=innerWidth));
  await snap(devicePage,name+'-제재-팝업');
  await devicePage.locator('#dialog .dialog-close').click();
  if(browser===chrome){
   await devicePage.goto(base+'/admin/dashboard',{waitUntil:'domcontentloaded'});
   await devicePage.locator('#admin-password').fill(operatorPassword);
   await devicePage.locator('#admin-login-form button[type=submit]').click();
   await devicePage.locator('#admin-content').waitFor();
   await devicePage.locator('[data-view=lounge]').click();
   await text(devicePage,'[data-lounge-admin-rows]','브라우저에서 작성한 라운지 글');
   assert.ok(await devicePage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await snap(devicePage,name+'-어드민-라운지');
  }
  assert.deepEqual(failures,[]);
  await mobile.close();
  step(name+' 목록·정렬·검색·글 등록, 재생 유지, 제재 상세·팝업'+(browser===chrome?'·어드민':'')+', 320·390·768px');
 }
 await ops.locator('#member-lounge-detail').getByRole('button',{name:'경고·수정 권고 취소'}).click();
 await adminDialog.getByLabel('취소 사유').selectOption('correction');
 await adminDialog.getByRole('button',{name:'조치 확인'}).click();
 await adminDialog.getByRole('button',{name:'조치 적용'}).click();
 await adminDialog.waitFor({state:'hidden'});
 await text(ops,'#member-lounge-detail','누적 경고 0회');
 await page.goto(sanctionURL);
 await text(page,'.lounge-sanction-detail','경고·수정 권고 취소됨');
 await text(page,'.lounge-sanction-detail','제한 적용 중');
 await page.goto(base+'/#notifications');
 await page.locator('.activity-row').filter({hasText:'라운지 조치 취소 안내'}).click();
 await text(page,'.lounge-sanction-detail','운영 조치 정정');
 assert.deepEqual(errors,[]);
 step('경고 취소 감사 이력과 회원 알림, 함께 적용된 작성 제한 유지');
 const publicDoc=await mf.dispatchFetch(base+'/lounge/'+seeded.id);
 assert.equal(publicDoc.status,200);
 assert.match(await publicDoc.text(),/함께 감상하고 의견을 나눠요/);
 assert.equal((await mf.dispatchFetch(base+'/support/inquiries/'+inquiryId)).headers.get('x-robots-tag'),'noindex, nofollow');
 assert.equal((await mf.dispatchFetch(base+'/lounge/'+second.id)).status,200);
 step('로컬 Worker SSR, 비공개 문의 색인 차단');
}finally{
 await Promise.allSettled(sessions.map(b=>b.close()));
 await mf.dispose();
 cleanups.forEach(fn=>fn());
}
