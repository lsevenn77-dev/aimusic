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
const snap=async(page,name,fullPage=false)=>{if(out)await page.screenshot({path:join(out,name+'.png'),animations:'disabled',fullPage});};
const text=async (page,selector,value)=>page.locator(selector).getByText(value,{exact:false}).first().waitFor();
const step=name=>process.stdout.write(name+'\n');
const photoFile=(buffer=picture,name='qa.webp')=>({name,mimeType:'image/webp',buffer});
const imageFigures=root=>root.locator('.lounge-inline-image');
const photoPreview=figure=>figure.getByRole('button',{name:'첨부 사진 편집',exact:true});
const photoControl=(figure,name)=>figure.getByRole('button',{name,exact:true});
const photoSize=figure=>figure.locator('.lounge-image-size');
const photoTools=figure=>figure.locator('.lounge-image-tools');
const photoHandles=figure=>figure.locator('[data-lounge-resize]:visible');
async function imageBox(figure){
 return figure.locator('img').evaluate(async img=>{
  await img.decode();
  const figure=img.closest('.lounge-inline-image'),editor=figure.classList.contains('lounge-editor-image');
  const {left,right,width}= (editor?figure:figure.parentElement).getBoundingClientRect();
  const box=img.getBoundingClientRect();
  return {available:width,width:box.width,height:box.height,left:box.left-left,right:right-box.right,
   aspect:img.naturalHeight/img.naturalWidth,previewWidth:img.parentElement.getBoundingClientRect().width};
 });
}
async function assertImageBox(figure,percent,align){
 const box=await imageBox(figure);
 assert.ok(Math.abs(box.width-box.available*percent/100)<1.1,JSON.stringify({percent,box}));
 assert.ok(Math.abs(box.height-box.width*box.aspect)<1.5,JSON.stringify(box));
 assert.ok(Math.abs(box[{left:'left',right:'right'}[align]]??box.left-box.right)<1.1,JSON.stringify({align,box}));
}
async function dragPhoto(page,figure,corner,delta,during){
 const handle=figure.locator('[data-lounge-resize='+corner+']');
 await handle.evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
 const image=await imageBox(figure),{x,y,width,height}=await handle.boundingBox();
 const startX=x+width/2,startY=y+height/2;
 assert.equal(await handle.evaluate((el,{x,y})=>document.elementFromPoint(x,y)===el,{x:startX,y:startY}),true,
  'Pointer hits '+corner+' at '+[startX,startY]);
 await page.mouse.move(startX,startY);
 await page.mouse.down();
 await page.mouse.move(startX+(corner.endsWith('w')?-delta:delta),startY+(corner.startsWith('n')?-delta:delta)*image.aspect,{steps:10});
 const live=await imageBox(figure);
 assert.ok(Math.abs(live.width-Math.min(image.available,image.width+delta))<2.1,JSON.stringify({corner,delta,image,live}));
 await during?.();
 await page.mouse.up();
 assert.ok(Math.abs((await imageBox(figure)).width-live.width)<1);
 return Number((await figure.locator('.lounge-image-preview').evaluate(el=>el.style.getPropertyValue('--lounge-image-width'))).replace('%',''));
}
async function selectText(locator,offset=null){
 await locator.evaluate((element,offset)=>{
  element.closest('[contenteditable=true]').focus();
  const range=document.createRange();
  if(offset===null)range.selectNodeContents(element);
  else{range.setStart(element.firstChild,offset);range.collapse(true);}
  const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
 },offset);
}
async function paste(page,body,html){
 await body.focus();
 const data=await page.evaluateHandle(html=>{
  const data=new DataTransfer();data.setData('text/html',html);return data;
 },html);
 await body.evaluate((element,clipboardData)=>element.dispatchEvent(new ClipboardEvent('paste',{
  clipboardData,bubbles:true,cancelable:true
 })),data);
 await data.dispose();
}
async function sendPhoto(page,body,type,buffer){
 const data=await page.evaluateHandle(bytes=>{
  const data=new DataTransfer();
  data.items.add(new File([new Uint8Array(bytes)],'clipboard.webp',{type:'image/webp'}));
  return data;
 },[...buffer]);
 if(type==='paste')await body.evaluate((element,clipboardData)=>element.dispatchEvent(new ClipboardEvent('paste',{
  clipboardData,bubbles:true,cancelable:true
 })),data);
 else{
  const box=await body.boundingBox();
  await body.dispatchEvent('drop',{dataTransfer:data,clientX:box.x+24,clientY:box.y+25});
 }
 await data.dispose();
}
async function editorLayout(page){
 return page.locator('[data-lounge-editor]').evaluate(form=>{
  const header=form.querySelector('header'),title=header.querySelector('h1'),submit=header.querySelector('[type=submit]');
  const body=form.querySelector('.ProseMirror'),tools=form.querySelector('.lounge-edit-tools'),box=form.getBoundingClientRect();
  return {sameRow:Math.abs((title.getBoundingClientRect().top+title.offsetHeight/2)-
   (submit.getBoundingClientRect().top+submit.offsetHeight/2))<2,bodyHeight:body.clientHeight,
   overflow:document.documentElement.scrollWidth>innerWidth+1||tools.scrollWidth>tools.clientWidth+1,
   touch:[...form.querySelectorAll('.lounge-attachment')].every(button=>button.offsetHeight>=44),
   width:box.width,titleSize:getComputedStyle(title).fontSize,bodySize:getComputedStyle(body).fontSize};
 });
}
async function checkKeyboardViewport(page,body){
 await body.tap();
 for(let i=0;i<14;i++){
  await page.keyboard.insertText('한글 입력 중 커서 위치를 확인합니다.');
  await page.keyboard.press('Enter');
 }
 await page.setViewportSize({width:390,height:430});
 await page.waitForFunction(()=>AifectMobileInput.measure().keyboard);
 await page.keyboard.insertText('마지막 줄');
 await page.waitForFunction(()=>{
  const {top,bottom}=AifectMobileInput.measure(),range=getSelection().getRangeAt(0).cloneRange();
  range.collapse(false);
  const caret=range.getBoundingClientRect(),player=document.querySelector('.player').getBoundingClientRect();
  return !audio.paused&&caret.top>=top&&caret.bottom<=Math.min(bottom,player.top)-4;
 });
 await page.setViewportSize({width:390,height:844});
 await selectText(body);
 await page.keyboard.press('Backspace');
 await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
}

async function checkEditorFormat(page,compose,body){
 const button=name=>compose.getByRole('button',{name,exact:true});
 const first=body.locator('p').first(),content='처음 듣는 멜로디';
 await body.fill(content);
 await selectText(first);
 await button('굵게').click();
 assert.equal(await first.locator('strong').innerText(),content);
 await page.keyboard.press('Control+b');
 assert.equal(await first.locator('strong').count(),0);
 await page.keyboard.press('Control+z');
 assert.equal(await first.locator('strong').innerText(),content);
 await button('다시 실행').click();
 assert.equal(await first.locator('strong').count(),0);
 await selectText(first);
 await compose.locator('[data-lounge-menu=size]').click();
 await snap(page,'PC-글자-크기');
 for(const [name,pixels] of [['작게',13],['크게',21],['중간',15],['크게',21]]){
  const menu=compose.locator('#lounge-sizes');
  if(!await menu.isVisible())await compose.locator('[data-lounge-menu=size]').click();
  await menu.getByRole('button',{name,exact:true}).click();
  assert.equal(await first.evaluate(el=>getComputedStyle(el.querySelector('[style*="font-size"]')||el).fontSize),pixels+'px');
  assert.equal(await page.evaluate(()=>getSelection().toString()),content);
 }
 await compose.locator('[data-lounge-menu=color]').click();
 await snap(page,'PC-색상-팔레트');
 await compose.getByRole('button',{name:'민트',exact:true}).click();
 assert.equal(await computedColor(first.locator('[style*="color"]')),'rgb(142, 221, 210)');
 await compose.locator('[data-lounge-menu=color]').click();
 await button('기본 색상으로 초기화').click();
 assert.equal(await first.locator('[style*="color"]').count(),0);
 await compose.locator('[data-lounge-menu=color]').click();
 await button('민트').click();
 await button('굵게').click();
 await page.keyboard.press('ArrowRight');
 assert.ok(await page.evaluate(()=>getSelection().isCollapsed));
 await page.keyboard.press('Enter');
 const ime=await page.context().newCDPSession(page);
 await ime.send('Input.imeSetComposition',{text:'한ㄱ',selectionStart:2,selectionEnd:2});
 await ime.send('Input.imeSetComposition',{text:'한글',selectionStart:2,selectionEnd:2});
 await ime.send('Input.insertText',{text:'띄어쓰기와 한국어 🎵'});
 await ime.detach();
 await page.keyboard.press('Enter');
 await paste(page,body,'<p>공연 정보 https://example.org/live?q=1. <b>함께 보기</b></p>');
 assert.equal(await body.locator('a').first().getAttribute('href'),'https://example.org/live?q=1');
 assert.equal(await body.getByText('함께 보기',{exact:true}).evaluate(el=>el.closest('strong')?.tagName),'STRONG');
 assert.equal(await first.textContent(),content);
}
async function attachVideo(page,compose,url,afterOpen){
 await compose.getByRole('button',{name:'유튜브',exact:true}).click();
 const popup=page.locator('#dialog'),field=popup.getByRole('textbox',{name:'유튜브 URL'});
 await field.fill(url);
 if(afterOpen)await afterOpen(popup,field);
 await popup.getByRole('button',{name:'영상 첨부'}).click();
 await popup.waitFor({state:'hidden'});
}

const noticeTitles=['AIFECT 라운지 이용 안내','AIFECT 라운지가 개설되었습니다.'];
const longTitle='긴 제목과 말머리가 좁은 모바일 화면에서 자연스럽게 줄을 바꾸는지 확인하는 라운지 게시글입니다. '.repeat(2).trim();
const categoryColors={notice:'rgb(142, 221, 210)',free:'rgb(184, 156, 255)',music:'rgb(245, 155, 196)',
 tracks:'rgb(141, 200, 255)',questions:'rgb(255, 209, 102)',tips:'rgb(94, 234, 212)',feedback:'rgb(255, 176, 138)'};
const computedColor=el=>el.evaluate(node=>getComputedStyle(node).color);
const teamAvatar=el=>el.evaluate(async img=>{await img.decode();return /\/aifect-icon-512\.png$/.test(img.getAttribute('src'))&&getComputedStyle(img).borderRadius==='50%';});
async function checkPublicBoard(page){
 const table=page.locator('.lounge-board-table'),notices=table.locator('.lounge-board-row-notice');
 assert.deepEqual(await table.locator('th').allTextContents(),['제목','작성자','작성일','좋아요']);
 assert.ok(await table.locator('tbody tr').evaluateAll(rows=>rows.every(row=>row.cells.length===5)));
 const titles=await notices.locator('.lounge-board-title a').allTextContents();
 assert.deepEqual(titles.filter(title=>noticeTitles.includes(title)),noticeTitles);
 const markers=table.locator('.lounge-board-row:not(.lounge-board-row-notice) .lounge-board-pin-cell');
 assert.ok(await markers.evaluateAll(cells=>cells.length>0&&cells.every(cell=>!cell.hasChildNodes())));
 const starts=await table.locator('.lounge-board-row').evaluateAll(rows=>rows.map(row=>
  ['.lounge-category','.lounge-board-title a'].map(selector=>Math.round(row.querySelector(selector).getBoundingClientRect().left))));
 for(const start of starts)assert.deepEqual(start,starts[0]);
 assert.equal(await notices.locator('.lounge-board-title svg').count(),0);
 assert.equal(await notices.locator('.lounge-board-count').count(),0);
 assert.ok((await notices.locator('.lounge-board-author').allTextContents()).every(author=>author==='아이펙트팀'));
 for(const notice of await notices.all()){
  const marker=notice.locator('.lounge-board-pin-cell'),pin=marker.locator('.lounge-board-pin svg');
  const size=await pin.boundingBox(),cell=await marker.boundingBox();
  assert.ok(size&&cell&&size.width===16&&size.height===16);
  assert.equal(cell.width,page.viewportSize().width>960?36:16);
  assert.ok(Math.abs(size.x+size.width-cell.x-cell.width)<1);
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
 const fence=String.fromCharCode(96).repeat(3);
 const second=await send('/api/lounge',{title:'가사를 만들 때 쓰는 프롬프트',category:'tips',
  body:'한 문장씩 쓰고 **리듬**을 확인합니다.\n\n> 먼저 읽어 봅니다.\n\n- 가사\n- 리듬\n\n'+fence+'\n  원래 가사  \n'+fence,
  track_id:'one',images:[picture.toString('base64')]},'other');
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
   if(url.origin!==base&&!['fonts.googleapis.com','fonts.gstatic.com','i.ytimg.com'].includes(url.hostname))return route.abort();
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
 const row=page.locator('.lounge-board-row').filter({hasText:'추천하는 제작곡과 커버곡'});
 assert.equal(await row.locator('.lounge-board-title a').getAttribute('href'),'/lounge/'+seeded.id);
 assert.equal(await row.locator('[title="이미지 첨부"],[title="음악 첨부"],[aria-label="댓글 2개"]').count(),3);
 assert.ok(await row.evaluate(tr=>{
  const title=tr.querySelector('.lounge-board-title a'),category=tr.querySelector('.lounge-board-category');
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
 assert.ok(await page.locator('.lounge-board-row .lounge-board-pin-cell').evaluateAll(cells=>cells.length>0&&cells.every(cell=>!cell.hasChildNodes())));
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

 const compose=page.locator('[data-lounge-editor]'),body=compose.getByRole('textbox',{name:'본문'});
 const title=compose.locator('[name=title]'),button=name=>compose.getByRole('button',{name,exact:true}),register=button('등록');
 await body.waitFor();
 assert.ok(await register.isDisabled());
 const layoutAtStart=await editorLayout(page);
 assert.ok(layoutAtStart.sameRow&&!layoutAtStart.overflow&&layoutAtStart.bodyHeight>=280&&layoutAtStart.bodyHeight<=320);
 assert.deepEqual([layoutAtStart.titleSize,layoutAtStart.bodySize],['25px','15px']);
 assert.deepEqual(await compose.locator('[data-lounge-format]').evaluateAll(nodes=>nodes.map(n=>n.dataset.loungeFormat)),['bold','undo','redo']);
 assert.equal(await compose.locator('.lounge-editor-help a').textContent(),'1:1 문의');
 await snap(page,'PC-빈-글쓰기');
 await chooseAction(page,compose,'음악 이야기','말머리');
 await title.fill('작은 녹음실에서 시작한 첫 곡');
 await body.fill('    ');
 assert.ok(await register.isDisabled());
 await checkEditorFormat(page,compose,body);
 await page.evaluate(()=>scrollTo(0,0));

 const displayPhoto=await readFile('dist/assets/products/starlight_lounge_mobile.webp');
 const landscape=await readFile('dist/assets/products/cherry_blossom_lounge_card.webp');
 const fileInput=compose.locator('[data-lounge-files]');
 const chooser=page.waitForEvent('filechooser');
 await button('사진').click();
 await (await chooser).setFiles([photoFile(displayPhoto,'portrait.webp'),photoFile(landscape,'landscape.webp'),photoFile(picture,'square.webp')]);
 const photos=imageFigures(body),photo=photos.first(),wide=photos.nth(1),square=photos.nth(2);
 await square.locator('img').waitFor();
 const chosen=await photo.locator('img').getAttribute('src');
 await page.waitForFunction(()=>!document.querySelector('[data-lounge-editor] [type=submit]').disabled);
 assert.equal(await body.locator('.lounge-image-tools:visible').count(),0);
 await photoPreview(photo).click();
 assert.equal(await photoHandles(photo).count(),4);
 assert.equal(await photo.locator('.lounge-image-preview').evaluate(el=>getComputedStyle(el).outlineColor),'rgb(142, 221, 210)');
 assert.equal(await photoHandles(photo).first().evaluate(el=>getComputedStyle(el,'::before').backgroundColor),'rgb(142, 221, 210)');
 const originalPhoto=await imageBox(photo);
 assert.ok(Math.abs(originalPhoto.previewWidth-originalPhoto.width)<1,JSON.stringify(originalPhoto));
 for(const width of [25,50,75,100,25]){
  await photoControl(photo,width+'%').click();
  await assertImageBox(photo,width,'left');
  assert.equal(await photoControl(photo,width+'%').getAttribute('aria-pressed'),'true');
  assert.equal(await computedColor(photoControl(photo,width+'%')),'rgb(142, 221, 210)');
 }
 for(const [label,align] of [['가운데 정렬','center'],['오른쪽 정렬','right'],['왼쪽 정렬','left'],['오른쪽 정렬','right']]){
  await photoControl(photo,label).click();
  await assertImageBox(photo,25,align);
  assert.equal(await photoControl(photo,label).getAttribute('aria-pressed'),'true');
  assert.equal(await photoControl(photo,label).getAttribute('title'),label);
 }
 const gap=await photo.boundingBox(),image=await photo.locator('img').boundingBox();
 await page.mouse.click(gap.x+8,image.y+12);
 assert.equal(await photoTools(photo).isVisible(),false);
 await photoPreview(square).click();
 await photoControl(square,'25%').click();
 await assertImageBox(square,25,'left');
 assert.equal((await imageBox(square)).aspect,1);
 await photoPreview(wide).click();
 await photoControl(wide,'50%').click();
 await photoControl(wide,'가운데 정렬').click();
 await photoControl(wide,'사진 위로 이동').click();
 const movedPhoto=photos.first();
 await assertImageBox(movedPhoto,50,'center');
 await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
 await photoTools(movedPhoto).scrollIntoViewIfNeeded();
 if(out)await page.locator('#toast.show').waitFor({state:'hidden'});
 await snap(page,'PC-사진-50-가운데');
 const textSelection=()=>page.evaluate(()=>{
  const s=getSelection();
  return [s.anchorNode?.nodeName,s.anchorOffset,s.focusNode?.nodeName,s.focusOffset];
 });
 const beforeDragSelection=await textSelection();
 const resized=await dragPhoto(page,movedPhoto,'se',-42,async()=>{
  assert.match(await photoSize(movedPhoto).textContent(),/^\d+(?:\.\d+)?%$/);
  assert.equal(await computedColor(photoSize(movedPhoto)),'rgb(142, 221, 210)');
  assert.deepEqual(await textSelection(),beforeDragSelection);
  await snap(page,'PC-사진-드래그');
 });
 assert.ok(resized<50);
 await page.keyboard.press('Control+z');
 await assertImageBox(movedPhoto,50,'center');
 await page.keyboard.press('Control+Shift+z');
 await assertImageBox(movedPhoto,resized,'center');
 for(const corner of ['nw','ne','sw'])await dragPhoto(page,movedPhoto,corner,-22);
 await photoControl(movedPhoto,'75%').click();
 await dragPhoto(page,movedPhoto,'se',(await imageBox(movedPhoto)).available*.3);
 await photoControl(movedPhoto,'사진 아래로 이동').click();
 await assertImageBox(wide,100,'center');
 await assertImageBox(square,25,'left');
 await assertImageBox(photo,25,'right');
 await title.click();
 assert.equal(await body.locator('.lounge-image-tools:visible,[data-lounge-resize]:visible').count(),0);
 step('PC 네 모서리 드래그·실시간 비율, 상한 제한, 취소·다시 실행, 이미지별 크기·정렬 및 선택 해제');
 await snap(page,'PC-사진-첨부');
 const cancelChooser=page.waitForEvent('filechooser');
 await button('사진').click();
 await (await cancelChooser).setFiles([]);
 assert.equal(await body.locator('.lounge-inline-image img').count(),3);
 await fileInput.setInputFiles(photoFile(Buffer.alloc(5*1024*1024+1),'too-large.webp'));
 await compose.getByText('장당 5MB 이하의 JPG·PNG·WebP 사진을 선택해 주세요.').waitFor();
 assert.equal(await imageFigures(body).count(),3);
 await sendPhoto(page,body,'paste',picture);
 await sendPhoto(page,body,'drop',picture);
 await body.locator('.lounge-inline-image img').nth(4).waitFor();
 await fileInput.setInputFiles(photoFile());
 await compose.getByText('사진은 최대 5장까지 첨부할 수 있습니다.').waitFor();
 const extras=photos.filter({hasNot:page.locator('img[src="'+chosen+'"]')});
 for(let i=0;i<4;i++){
  await photoPreview(extras.last()).click();
  await photoControl(extras.last(),'사진 삭제').click();
 }
 assert.equal(await body.locator('.lounge-inline-image').count(),1);
 await photoPreview(photo).click();
 const earlierPhoto=photo.getByRole('button',{name:'사진 위로 이동'}),laterPhoto=photo.getByRole('button',{name:'사진 아래로 이동'});
 const photoBefore=await photo.evaluate(el=>[...el.parentElement.children].indexOf(el));
 if(await earlierPhoto.isEnabled()){
  await earlierPhoto.click();
  assert.equal(await photo.evaluate(el=>[...el.parentElement.children].indexOf(el)),photoBefore-1);
  await laterPhoto.click();
 }else{await laterPhoto.click();await earlierPhoto.click();}
 await fileInput.setInputFiles({name:'invalid.webp',mimeType:'image/webp',buffer:Buffer.from([0,1,2])});
 await body.getByRole('button',{name:'다시 시도',exact:true}).waitFor();
 assert.ok(await register.isDisabled());
 await body.getByRole('button',{name:'다시 시도',exact:true}).click();
 await body.getByRole('button',{name:'다시 시도',exact:true}).waitFor();
 const broken=extras.last();
 await photoPreview(broken).click();
 await photoControl(broken,'사진 삭제').click();

 await attachVideo(page,compose,'https://example.org/watch?v=M7lc1UVf-VE',async(popup,field)=>{
  await popup.getByRole('button',{name:'영상 첨부'}).click();
  await popup.getByRole('alert').getByText('유튜브 영상 또는 쇼츠의 주소를 확인해 주세요.').waitFor();
  await field.fill('https://youtu.be/M7lc1UVf-VE?si=fixture');
  await snap(page,'PC-유튜브-첨부');
 });
 await body.locator('[data-lounge-video=M7lc1UVf-VE]').waitFor();
 assert.equal(await body.locator('iframe').count(),0);
 await attachVideo(page,compose,'https://www.youtube.com/shorts/aqz-KE-bpKQ?feature=share');
 await body.locator('.lounge-video-short').getByRole('button',{name:'영상 위로 이동'}).click();
 await body.locator('.lounge-video-short').getByRole('button',{name:'영상 삭제'}).click();
 await compose.getByRole('button',{name:'유튜브',exact:true}).click();
 await page.locator('.lounge-video-form').getByRole('button',{name:'닫기',exact:true}).click();
 assert.equal(await body.locator('[data-lounge-video]').count(),1);

 await button('아이펙트 음악').click();
 const picker=page.locator('#dialog'),covers=picker.locator('.lounge-music').filter({hasText:'라운지 테스트 커버곡'});
 await chooseAction(page,picker,'커버곡','음악 유형');
 await picker.getByRole('button',{name:'검색',exact:true}).click();
 await covers.waitFor();
 await snap(page,'PC-아이펙트-음악-검색');
 await covers.getByRole('button',{name:'첨부',exact:true}).click();
 await body.getByText('라운지 테스트 커버곡').waitFor();
 await button('아이펙트 음악').click();
 const originals=picker.locator('.lounge-music').filter({hasText:'라운지 테스트 제작곡'});
 await originals.getByRole('button',{name:'첨부',exact:true}).click();
 const originalCard=body.locator('.lounge-music').filter({hasText:'라운지 테스트 제작곡'});
 await originalCard.getByRole('button',{name:'음악 위로 이동'}).click();
 await originalCard.getByRole('button',{name:'음악 삭제'}).click();
 await button('아이펙트 음악').click();
 await picker.locator('.dialog-close').click();
 assert.equal(await body.locator('.lounge-music').count(),1);
 await photoPreview(photo).click();
 const bodyText=await body.locator('p,strong').allTextContents();
 const blockOrder=await body.locator(':scope > *').evaluateAll(nodes=>nodes.map(n=>n.tagName+':'+n.className.replace(' ProseMirror-selectednode','')));
 const finalWidth=await dragPhoto(page,photo,'sw',26,async()=>{
  assert.deepEqual(await body.locator('p,strong').allTextContents(),bodyText);
  assert.equal(await body.locator('.lounge-inline-video [data-lounge-resize],.lounge-inline-music [data-lounge-resize]').count(),0);
 });
 assert.deepEqual(await body.locator(':scope > *').evaluateAll(nodes=>nodes.map(n=>n.tagName+':'+n.className.replace(' ProseMirror-selectednode',''))),blockOrder);
 assert.equal(await photo.locator('img').getAttribute('src'),chosen);
 await assertImageBox(photo,finalWidth,'right');

 await Promise.all([page.waitForEvent('dialog').then(d=>d.dismiss()),page.locator('#sidebar [data-view="lounge"]').click()]);
 await page.waitForURL('**/#lounge/write');
 await Promise.all([page.waitForEvent('dialog').then(d=>d.accept()),page.locator('#sidebar [data-view="lounge"]').click()]);
 await readyList(page);
 await page.getByRole('link',{name:'글쓰기',exact:true}).click();
 await body.locator('.lounge-inline-image img').waitFor();
 assert.equal(await title.inputValue(),'작은 녹음실에서 시작한 첫 곡');
 assert.equal(await compose.locator('[name=category]').inputValue(),'music');
 await assertImageBox(photo,finalWidth,'right');
 await body.locator('[data-lounge-video]').waitFor();
 await body.getByText('라운지 테스트 커버곡').waitFor();
 assert.equal(documents,initialDocuments);

 page.once('dialog',dialog=>dialog.accept());
 await page.reload({waitUntil:'domcontentloaded'});
 await body.locator('.lounge-inline-image img').waitFor();
 assert.equal(await title.inputValue(),'작은 녹음실에서 시작한 첫 곡');
 await body.getByText('라운지 테스트 커버곡').waitFor();
 assert.equal(documents,initialDocuments+1);
 assert.equal(await body.locator('p').first().textContent(),'처음 듣는 멜로디');
 await assertImageBox(photo,finalWidth,'right');
 await page.waitForFunction(()=>!document.querySelector('[data-lounge-editor] [type=submit]').disabled);
 await page.evaluate(()=>scrollTo(0,0));
 await snap(page,'PC-글쓰기',true);

 const attempts=[];
 const failOnce=async route=>{
  if(route.request().method()!=='POST')return route.continue();
  attempts.push(route.request().postDataJSON().request_id);
  if(attempts.length===1){
   await new Promise(resolve=>setTimeout(resolve,260));
   return route.fulfill({status:503,json:{error:'등록이 지연되고 있습니다. 다시 시도해 주세요.'}});
  }
  const response=await route.fetch();
  if(!response.ok())step('Lounge retry HTTP '+response.status()+' '+await response.text());
  return route.fulfill({response});
 };
 await page.route('**/api/lounge',failOnce);
 await register.click();
 await page.waitForFunction(()=>document.querySelector('[data-lounge-editor] button[type=submit]').disabled);
 await compose.evaluate(form=>form.requestSubmit());
 await compose.getByText('등록이 지연되고 있습니다.',{exact:false}).waitFor();
 assert.equal(attempts.length,1);
 assert.equal(await title.inputValue(),'작은 녹음실에서 시작한 첫 곡');
 assert.equal(await body.locator('.lounge-inline-image img').count(),1);
 await button('다시 등록').click();
 await page.locator('.lounge-post').waitFor().catch(async error=>{
  step('Retry view '+await page.locator('#main').innerText());throw error;
 });
 assert.equal(attempts.length,2);
 await page.unroute('**/api/lounge',failOnce);
 assert.equal(attempts[0],attempts[1]);
 assert.equal(documents,initialDocuments+1);
 const postId=new URL(page.url()).hash.split('/').at(-1);
 assert.ok(postId.startsWith('lp_'));

 const detailBody=page.locator('.lounge-post .lounge-rich-body');
 await detailBody.getByText('처음 듣는 멜로디').waitFor();
 assert.equal(await detailBody.locator('[style*="font-size"]').first().evaluate(el=>getComputedStyle(el).fontSize),'21px');
 assert.equal(await computedColor(detailBody.locator('[style*="color"]').first()),'rgb(142, 221, 210)');
 assert.equal(await detailBody.locator('[data-lounge-media],iframe').count(),0);
 const savedPhoto=imageFigures(detailBody);
 await savedPhoto.scrollIntoViewIfNeeded();
 await assertImageBox(savedPhoto,finalWidth,'right');
 const savedImageURL=await savedPhoto.locator('img').getAttribute('src');
 await snap(page,'PC-게시글-상세',true);
 await chooseAction(page,page.locator('.lounge-post'),'수정하기');
 const edit=page.locator('[data-lounge-editor]');
 await edit.getByRole('textbox',{name:'본문'}).getByText('처음 듣는 멜로디').waitFor();
 assert.equal(await edit.locator('[name=category]').inputValue(),'music');
 const editPhoto=imageFigures(edit);
 await assertImageBox(editPhoto,finalWidth,'right');
 await photoPreview(editPhoto).click();
 assert.equal(await photoSize(editPhoto).textContent(),finalWidth+'%');
 assert.equal(await photoControl(editPhoto,'오른쪽 정렬').getAttribute('aria-pressed'),'true');
 await photoControl(editPhoto,'50%').click();
 await photoControl(editPhoto,'가운데 정렬').click();
 await photoTools(editPhoto).scrollIntoViewIfNeeded();
 await snap(page,'PC-게시글-수정-사진');
 await edit.locator('[name=title]').fill('작은 녹음실에서 시작한 첫 곡 (수정)');
 const patchRequest=page.waitForRequest(req=>req.method()==='PATCH'&&new URL(req.url()).pathname==='/api/lounge/'+postId);
 await edit.getByRole('button',{name:'저장',exact:true}).click();
 const patched=(await patchRequest).postDataJSON();
 assert.deepEqual(patched.images,[]);
 assert.equal(patched.keep_images.length,1);
 await page.getByRole('heading',{name:'작은 녹음실에서 시작한 첫 곡 (수정)'}).waitFor();
 assert.ok(page.url().endsWith(postId));
 await savedPhoto.scrollIntoViewIfNeeded();
 await assertImageBox(savedPhoto,50,'center');
 assert.equal(await savedPhoto.locator('img').getAttribute('src'),savedImageURL);
 step('드래그 중 서식·영상·음악·사진 순서 유지, 임시 글 복구, 등록·상세·수정, 원본 파일 재전송 없음');
 await ctx.grantPermissions(['clipboard-read','clipboard-write']);
 await chooseAction(page,page.locator('.lounge-post'),'링크 복사');
 await page.locator('#toast').getByText('링크가 복사되었습니다.',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),base+'/lounge/'+postId);
 await page.locator('.lounge-post .lounge-zoom').scrollIntoViewIfNeeded();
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
 const card=detailBody.locator('[data-lounge-video]');
 await page.route('https://www.youtube.com/iframe_api',route=>route.fulfill({contentType:'application/javascript',
  body:"window.YT={PlayerState:{PLAYING:1},Player:class{constructor(_,options){window.youtubeFixture={player:this,events:options.events,pauses:0};queueMicrotask(()=>options.events.onReady({target:this}));}pauseVideo(){window.youtubeFixture.pauses++;}destroy(){}}};window.onYouTubeIframeAPIReady();"}));
 await page.route('https://www.youtube.com/embed/**',route=>route.fulfill({status:200,contentType:'text/html',body:'<title>Video fixture</title>'}));
 assert.equal(await card.locator('iframe').count(),0);
 await card.getByRole('button',{name:'유튜브 영상 재생'}).click();
 const iframe=card.locator('iframe');
 await iframe.waitFor();
 assert.equal(new URL(await iframe.getAttribute('src')).searchParams.get('autoplay'),'0');
 await page.waitForFunction(()=>!!window.youtubeFixture);
 assert.ok(await page.evaluate(()=>!audio.paused));
 await page.evaluate(()=>{const demo=window.youtubeFixture;demo.events.onStateChange({data:1,target:demo.player});});
 await page.waitForFunction(()=>audio.paused);
 await page.getByRole('button',{name:'라운지 테스트 커버곡 재생'}).click();
 await page.waitForFunction(()=>!audio.paused&&window.youtubeFixture.pauses>0);
 await page.evaluate(()=>window.youtubeFixture.events.onError({data:150}));
 await card.getByText('이 영상은 YouTube에서 감상할 수 있습니다.').waitFor();
 assert.ok(await card.getByRole('link',{name:'YouTube에서 보기'}).isVisible());
 await card.getByRole('button',{name:'유튜브 영상 재생'}).click();
 await iframe.waitFor();
 await page.evaluate(()=>window.youtubeFixture.events.onError({data:100}));
 await card.getByText('삭제되었거나 비공개된 영상입니다.').waitFor();
 step('유튜브 지연 로딩·자동 재생 없음, 제한·비공개 응답, 음악 플레이어 양방향 제어');
 const detailDocument=documents,detailURL=page.url();
 const livePlayback=await page.evaluate(()=>({src:audio.currentSrc,time:audio.currentTime}));
 const mainComposer=page.locator('.lounge-comments>.lounge-comment-form');
 const mainInput=mainComposer.locator('textarea'),commit=mainComposer.getByRole('button',{name:'등록',exact:true});
 const startHeight=(await mainInput.boundingBox()).height;
 const border=()=>mainInput.evaluate(el=>getComputedStyle(el).border);
 const outline=()=>mainInput.evaluate(el=>getComputedStyle(el).outlineStyle);
 const idleBorder=await border();
 await mainInput.click();
 await page.keyboard.type('a');
 assert.equal(await border(),idleBorder);
 assert.equal(await outline(),'none');
 assert.ok(await mainComposer.evaluate(form=>{
  const input=form.elements.body.getBoundingClientRect(),button=form.querySelector('[type=submit]').getBoundingClientRect();
  return input.height===button.height&&input.top===button.top&&input.right<button.left;
 }));
 await page.keyboard.press('Tab');
 await page.keyboard.press('Shift+Tab');
 assert.equal(await mainInput.evaluate(el=>el===document.activeElement),true);
 assert.notEqual(await outline(),'none');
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
 await thread.locator('.is-reply .lounge-reply-compose textarea').fill('첫 답글에 단 두 번째 답글');
 await replyForm.getByRole('button',{name:'등록',exact:true}).click();
 await text(page,'[data-lounge-replies]','첫 답글에 단 두 번째 답글');
 assert.equal(await thread.locator('[data-lounge-replies] > article.is-reply').count(),2);
 await thread.locator('.lounge-nested .lounge-reply-target').waitFor({state:'visible'});
 await Promise.all([page.waitForEvent('dialog').then(d=>d.accept()),chooseAction(page,thread.locator(':scope > article'),'삭제하기','댓글 더보기')]);
 await text(page,'[data-lounge-comment-list]','삭제된 댓글입니다.');
 assert.equal(await count.textContent(),'2');
 for(const body of ['수정한 답글','첫 답글에 단 두 번째 답글']){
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
 const detail=await fetch(base+'/api/lounge/'+postId).then(response=>response.json());
 await send('/api/lounge/'+postId,{version:detail.post.version,category:detail.post.category,title:detail.post.title,
  document:{...detail.post.document,content:detail.post.document.content.map(node=>
   node.type==='music'?{...node,attrs:{id:'one'}}:node)},keep_images:detail.post.images},'other','PATCH');
 await staleTrack.click();
 await page.getByText('현재 감상할 수 없는 곡입니다.',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>current?.id),previousTrack);
 step('화면을 연 뒤 첨부곡이 바뀐 경우 기존 재생 버튼 차단');

 await page.evaluate(id=>{location.hash='#lounge/'+id;},second.id);
 const legacy=page.locator('.lounge-post');
 await legacy.getByRole('heading',{name:'가사를 만들 때 쓰는 프롬프트'}).waitFor();
 assert.equal(await legacy.locator('.lounge-images .lounge-zoom').count(),1);
 assert.equal(await legacy.locator('blockquote').textContent(),'먼저 읽어 봅니다.');
 await legacy.getByRole('button',{name:'복사',exact:true}).click();
 assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'  원래 가사  ');
 await chooseAction(page,legacy,'수정하기');
 const legacyEditor=page.locator('[data-lounge-editor]');
 await legacyEditor.locator('pre').waitFor();
 assert.equal(await legacyEditor.locator('ul li').count(),2);
 assert.equal(await legacyEditor.locator('strong').first().textContent(),'리듬');
 await legacyEditor.locator('[name=title]').fill('가사를 만들 때 쓰는 프롬프트 (수정)');
 await legacyEditor.getByRole('button',{name:'저장',exact:true}).click();
 await legacy.getByRole('heading',{name:'가사를 만들 때 쓰는 프롬프트 (수정)'}).waitFor();
 assert.equal(await legacy.locator('pre').textContent(),'  원래 가사  ');
 assert.ok(page.url().endsWith(second.id));
 await legacy.locator('.lounge-inline-image img').waitFor();
 assert.equal(await legacy.locator('.lounge-sized-image,[data-lounge-align]').count(),0);
 await legacy.getByRole('button',{name:'라운지 테스트 제작곡 재생'}).waitFor();
 step('기존 게시글 수정 후 원문 인용·목록·복사·사진·음악 및 ID 유지');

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
 const managedRow=staffPage.locator('.lounge-board-row').filter({hasText:'작은 녹음실에서 시작한 첫 곡 (수정)'});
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
 const postSearch=ops.locator('[data-admin-lounge-search]');
 await postSearch.getByRole('combobox',{name:'검색 범위',exact:true}).selectOption('post');
 await postSearch.getByRole('searchbox',{name:'라운지 검색',exact:true}).fill(postId);
 await postSearch.getByRole('button',{name:'조회',exact:true}).click();
 const postResults=ops.locator('[data-lounge-admin-rows]');
 await postResults.getByText('게시글 ID '+postId,{exact:false}).waitFor();
 assert.equal(await postResults.locator('[data-lounge-row]').count(),1);
 await ops.getByRole('button',{name:'작은 녹음실에서 시작한 첫 곡 (수정)',exact:true}).click();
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
  const mobileBody=mobileEditor.getByRole('textbox',{name:'본문'});
  await mobileBody.waitFor();
  const composeDocuments=mobileDocuments;
  const mobileEditorLayout=await editorLayout(devicePage);
  assert.ok(mobileEditorLayout.sameRow&&mobileEditorLayout.touch&&!mobileEditorLayout.overflow);
  assert.ok(mobileEditorLayout.bodyHeight>=280&&mobileEditorLayout.bodyHeight<=320);
  assert.equal(await mobileEditor.locator('select:visible,input[type=file]:visible').count(),0);
  for(const width of [320,768]){
   await devicePage.setViewportSize({width,height:844});
   const layout=await editorLayout(devicePage);
   assert.ok(layout.sameRow&&!layout.overflow,JSON.stringify({width,layout}));
  }
  await devicePage.setViewportSize({width:390,height:844});
  await checkKeyboardViewport(devicePage,mobileBody);
  if(out)await devicePage.locator('#toast.show').waitFor({state:'hidden'});
  await snap(devicePage,name+'-빈-글쓰기');
  await mobileEditor.locator('[name=title]').fill(name+' 글쓰기 확인');
  await mobileBody.tap();
  await devicePage.keyboard.insertText('모바일에서 쓴 한글 이야기');
  await selectText(mobileBody.locator('p').first());
  await mobileEditor.getByRole('button',{name:'굵게',exact:true}).tap();
  assert.equal(await mobileBody.locator('strong').innerText(),'모바일에서 쓴 한글 이야기');
  const beforePopup=await devicePage.evaluate(()=>{scrollTo(0,0);return scrollY;});
  await mobileEditor.getByRole('button',{name:'아이펙트 음악',exact:true}).tap();
  const musicPopup=devicePage.locator('#dialog');
  await musicPopup.locator('.lounge-music').filter({hasText:'라운지 테스트 제작곡'}).getByRole('button',{name:'첨부',exact:true}).tap();
  await musicPopup.waitFor({state:'hidden'});
  await mobileBody.getByText('라운지 테스트 제작곡').waitFor();
  assert.ok(Math.abs(await devicePage.evaluate(()=>scrollY)-beforePopup)<3);
  assert.ok(await devicePage.evaluate(()=>!audio.paused&&current?.id==='one'));
  await mobileEditor.locator('[data-lounge-files]').setInputFiles(photoFile(displayPhoto));
  await mobileBody.locator('.lounge-inline-image img').waitFor();
  await devicePage.waitForFunction(()=>!document.querySelector('[data-lounge-editor] [type=submit]').disabled);
  const mobilePhoto=imageFigures(mobileBody);
  await photoPreview(mobilePhoto).tap();
  assert.equal(await photoHandles(mobilePhoto).count(),0);
  for(const width of [25,50,75,100,50]){
   await photoControl(mobilePhoto,width+'%').tap();
   await assertImageBox(mobilePhoto,width,'left');
  }
  for(const [label,align] of [['가운데 정렬','center'],['오른쪽 정렬','right'],['왼쪽 정렬','left'],['오른쪽 정렬','right']]){
   await photoControl(mobilePhoto,label).tap();
   await assertImageBox(mobilePhoto,50,align);
  }
  for(const width of [320,390,768]){
   await devicePage.setViewportSize({width,height:844});
   assert.ok(await photoTools(mobilePhoto).evaluate(tools=>{
    const rect=tools.getBoundingClientRect();
    return rect.left>=0&&rect.right<=innerWidth&&document.documentElement.scrollWidth<=innerWidth+1&&
     Array.from(tools.querySelectorAll('button')).every(button=>{
      const box=button.getBoundingClientRect();
      return box.width>=44&&box.height>=44&&box.left>=rect.left&&box.right<=rect.right;
     });
   }),name+' 사진 도구 '+width+'px');
   await assertImageBox(mobilePhoto,50,'right');
  }
  await devicePage.setViewportSize({width:390,height:844});
  await photoTools(mobilePhoto).scrollIntoViewIfNeeded();
  await snap(devicePage,name+'-사진-50-오른쪽');
  await mobileEditor.locator('[name=title]').tap();
  assert.equal(await photoTools(mobilePhoto).isVisible(),false);
  await devicePage.evaluate(()=>scrollTo(0,0));
  await snap(devicePage,name+'-글쓰기');
  await attachVideo(devicePage,mobileEditor,'https://www.youtube.com/shorts/NEYdWBk2GFc?feature=share');
  const portrait=mobileBody.locator('.lounge-video-short .lounge-video-screen');
  const videoBox=await portrait.boundingBox();
  assert.ok(videoBox&&Math.abs(videoBox.width/videoBox.height-9/16)<.01);
  await portrait.scrollIntoViewIfNeeded();
  await snap(devicePage,name+'-쇼츠-미리보기');
  await mobileEditor.getByRole('button',{name:'등록',exact:true}).click();
  await text(devicePage,'.lounge-post',name+' 글쓰기 확인');
  assert.equal(await devicePage.locator('.lounge-post .lounge-video-short').count(),1);
  assert.equal(await devicePage.locator('.lounge-post iframe').count(),0);
  assert.equal(mobileDocuments,composeDocuments);
  const readPhoto=imageFigures(devicePage.locator('.lounge-post'));
  await readPhoto.scrollIntoViewIfNeeded();
  await assertImageBox(readPhoto,50,'right');
  await devicePage.evaluate(id=>{location.hash='#lounge/'+id;},postId);
  await text(devicePage,'.lounge-post','작은 녹음실에서 시작한 첫 곡 (수정)');
  await readPhoto.scrollIntoViewIfNeeded();
  await assertImageBox(readPhoto,50,'center');
  if(browser===safari)await snap(devicePage,'모바일-WebKit-게시글-사진-정렬');
  step(name+' 사진 크기·정렬 터치, 44px 버튼, 320·390·768px 가로 넘침 없음, PC 저장 비율 적용');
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
  assert.ok(await mobileReply.evaluate(form=>form.querySelector('[type=submit]').getBoundingClientRect().top>form.elements.body.getBoundingClientRect().bottom));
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
   await text(devicePage,'[data-lounge-admin-rows]','작은 녹음실에서 시작한 첫 곡 (수정)');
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
