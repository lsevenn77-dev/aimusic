import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {chromium,webkit,devices} from 'playwright-core';

const base=path.dirname(fileURLToPath(import.meta.url));
const origin='http://127.0.0.1:'+Number(process.env.SCENE_PORT||4762);
const state=await fetch(origin+'/_test-state').then(r=>r.json());
assert.equal(state.original,'one');
const materials=['rain-street.jpg','summer-road.webp','sea-at-dusk.png'];
const files=materials.map(name=>path.join(base,'sample-photos',name));
const out=path.join(base,'candidate');
await mkdir(out,{recursive:true});
const evidence=[],failures=[];
const log=(profile,test,detail)=>{evidence.push({profile,test,detail});console.log(profile,test)};
const tpl='button[data-listening-template="scene-v1"]';
const panel='[data-scene-settings]',range='[data-listening-scene] input[type=range]';
const row='[data-scene-list] li',front='[data-scene-layer]:last-child img:last-child';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(read,passes,description){
 const end=Date.now()+10000;let value;
 do{value=await read();if(passes(value))return value;await wait(80)}while(Date.now()<end);
 throw Error(description+' '+JSON.stringify(value));
}
async function names(page){
 return page.locator(row+' [data-scene-act=preview] span').allTextContents().then(a=>a.map(s=>s.replace(/^\s*\d+\s*·\s*/,'')));
}
async function waitNames(page,want){return until(()=>names(page),got=>JSON.stringify(got)===JSON.stringify(want),'사진 목록 '+want.join(', '));}
async function imgState(page){
 return page.locator('[data-listening-scene]').first().evaluate(node=>{
  const layer=node.querySelector('[data-scene-layer]:last-child'),im=layer?.lastElementChild,blur=layer?.firstElementChild;
  return {src:im?.getAttribute('src')||'',natural:im&&[im.naturalWidth,im.naturalHeight],fit:im&&getComputedStyle(im).objectFit,
   blur:blur?.getAttribute('src'),filter:blur&&getComputedStyle(blur).filter,opacity:layer?.style.opacity,transform:layer?.style.transform,clip:layer?.style.clipPath,
   caption:node.querySelector('.listening-caption').textContent,position:node.querySelector('input[type=range]').value,duration:node.querySelector('[data-listening-duration]').textContent,
   overlay:['.listening-caption','.listening-transport'].map(s=>{const el=node.querySelector(s),r=el.getBoundingClientRect();return [Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)]})};
 });
}
async function snap(page,profile,part){
 await page.evaluate(async()=>{await document.fonts.ready;document.querySelector('#main')?.scrollTo(0,0);window.scrollTo(0,0)});
 await page.locator('#toast.show').waitFor({state:'hidden',timeout:7000}).catch(()=>{});
 await page.waitForTimeout(160);
 await page.screenshot({path:path.join(out,profile+'-'+part+'.png'),fullPage:profile!=='desktop'});
}
async function sceneFile(page,trigger,material){
 const [chooser]=await Promise.all([page.waitForEvent('filechooser'),trigger.click()]);
 await chooser.setFiles(material);
 const count=Array.isArray(material)?material.length:typeof material==='string'?1:0;
 for(let i=0;i<count;i++)await page.locator('dialog.scene-crop [data-crop-original]').click();
}
async function seedDraft(page){
 await page.goto(origin+'/_test-state');
 await page.evaluate(async()=>{
  const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('aifect-recordings',1);req.onupgradeneeded=()=>req.result.createObjectStore('drafts',{keyPath:'key'});req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});
  const rate=32000,samples=Float32Array.from({length:rate*24},(_,i)=>Math.sin(i*220*2*Math.PI/rate)*.015);
  await new Promise((resolve,reject)=>{const tx=db.transaction('drafts','readwrite');tx.objectStore('drafts').put({key:'owner:one',owner:'owner',id:'one',mode:'solo',rate,samples,updated:Date.now(),title:'바람이 머문 자리',listeningTemplate:'cover'});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});db.close();
 });
}
async function route(page,hash){
 await page.goto(origin+'/#'+hash,{waitUntil:'domcontentloaded'});
 const [view,id]=hash.split('/');
 if(view==='manage')await page.locator('#cover-edit-form[data-id="'+id+'"]').waitFor();
 if(view==='song'&&id!=='one')await page.locator('.work-listening [data-like="'+id+'"]').waitFor();
}
async function seek(page,to){
 await until(()=>page.locator('.listening-toggle').first().getAttribute('aria-busy'),s=>s!=='true','직전 재생 명령 완료');
 await page.locator(range).evaluate((slider,n)=>{slider.value=String(n);slider.dispatchEvent(new Event('input',{bubbles:true}));slider.dispatchEvent(new Event('change',{bubbles:true}));},to);
 await until(()=>page.evaluate(()=>audio.currentTime),actual=>Math.abs(actual-to)<.55,'오디오 탐색 '+to);
}
async function draft(page,profile){
 await seedDraft(page);
 await route(page,'sing/one?draft=1');
 await page.locator('[data-step-next]').click();
 await page.locator(tpl).click();
 await sceneFile(page,page.locator('[data-scene-add]'),files);
 await waitNames(page,materials);
 await page.locator(row).last().locator('[data-scene-act=up]').click();
 await page.locator(row).first().locator('[data-scene-act=crop]').click();
 await page.locator('.scene-crop input[type=range]').evaluate(s=>{s.value=2.2;s.dispatchEvent(new Event('input'))});
 await page.locator('.scene-crop [data-crop-save]').click();
 const sorted=[materials[0],materials[2],materials[1]];
 await waitNames(page,sorted);
 await page.locator('#sing-upload-form textarea[name=description]').fill('노래에 담은 풍경');
 await page.locator('#sing-upload-form [data-sing-draft]').click();
 const saved=await until(()=>page.evaluate(async()=>{
  const d=await draftOp('get','owner:one');return {template:d?.listeningTemplate,names:d?.scenePhotos?.map(p=>p.name),files:d?.scenePhotos?.map(p=>p.file instanceof Blob),description:d?.description,length:d?.samples?.length};
 }),d=>d.template==='scene-v1'&&d.description==='노래에 담은 풍경','녹음 초안 저장');
 assert.deepEqual(saved.names,sorted);assert.deepEqual(saved.files,[true,true,true]);assert.equal(saved.length,32000*24);
 await page.locator('#sing-upload-form [data-step-back]').click();
 await page.locator('[data-step-next]').click();await waitNames(page,sorted);
 await page.reload();
 await page.locator('[data-step-next]').click();await waitNames(page,sorted);
 assert.equal(await page.locator(tpl).getAttribute('aria-pressed'),'true');
 await page.locator(row).first().locator('[data-scene-act=crop]').click();
 assert.equal(await page.locator('.scene-crop input[type=range]').inputValue(),'2.2');
 await page.locator('.scene-crop [data-crop-cancel]').click();
 assert.equal(await page.locator('#sing-upload-form textarea[name=description]').inputValue(),saved.description);
 assert.equal(await page.locator('[data-listening-duration]').last().textContent(),'0:24');
 await page.locator(row).first().locator('[data-scene-act=preview]').click();
 await page.locator('[data-listening-scene]').first().scrollIntoViewIfNeeded();
 await until(()=>imgState(page),r=>r.natural?.[0]===580,'세로 사진을 초안에서 복원');
 await snap(page,profile,'publish');
 log(profile,'실제 녹음 초안 왕복, 편집 단계 복귀, 재접속 복원',{...saved});
 if(profile==='ios'&&process.env.DRAFT_RESTORE_ONLY==='1')return;
 const select=page.locator('#sing-upload-form select[name=publish_as]');
 if(await select.isVisible())await select.selectOption('solo');
 await page.locator('#sing-upload-form [data-consent-all]').check();
 const create=page.waitForResponse(r=>r.url()===origin+'/api/covers'&&r.request().method()==='POST',{timeout:60000});
 await page.locator('#sing-upload-form button[type=submit]').click();
 let response;try{response=await create;}catch(e){console.error('게시 오류',await page.locator('#sing-upload-form .form-error').textContent().catch(()=>''));throw e;}
 const payload=await response.json();assert.equal(response.status(),201,JSON.stringify(payload));
 await until(()=>page.evaluate(async id=>(await (await fetch('/api/studio/tracks/'+id)).json()).profile?.status,payload.id),s=>s==='queued'||s==='processing'||s==='published','음원 업로드 완료');
 const studio=await page.evaluate(async id=>(await (await fetch('/api/studio/tracks/'+id)).json()).profile,payload.id);
 assert.equal(studio.listening_template,'scene-v1');assert.deepEqual(studio.scene_photos.map(p=>p.name),sorted);
 assert.deepEqual(studio.scene_photos[0].crop,{x:.5,y:.5,zoom:2.2});
 assert.equal(studio.description,saved.description);
 log(profile,'게시 버튼으로 녹음 업로드·완료 API 및 작품 장면 설정 저장',{status:studio.status,names:studio.scene_photos.map(p=>p.name),note:studio.description});
}

const ctx=await webkit.launchPersistentContext(await mkdtemp(path.join(tmpdir(),'scene-webkit-')),{...devices['iPhone 13'],viewport:{width:390,height:844},deviceScaleFactor:1});
try {
 await ctx.addCookies([{name:'qa_user',value:'owner',url:origin}]);
 await ctx.route(/^https?:\/\/(?!127\.0\.0\.1:)/,r=>r.abort());
 const page=await ctx.newPage();
 page.setDefaultTimeout(20000);
 page.on('pageerror',e=>{throw e});
 await page.goto(origin+'/_test-state');
 console.log('Web Audio support',await page.evaluate(()=>[typeof AudioContext, typeof OfflineAudioContext]));
 try {await draft(page,'ios');}
 catch(error){
  console.log('Draft diagnostics',await page.evaluate(async()=>{
    const form=document.querySelector('#sing-upload-form');
    const state={message:form?.querySelector('.form-error')?.textContent,toast:document.querySelector('#toast')?.innerText,status:document.querySelector('[data-save-status]')?.innerText,state:sing?.state};
    try{await saveSingDraft();}catch(e){state.storage=e.name+' '+e.message;state.stack=e.stack;}
    return state;
  }));
  await page.screenshot({path:path.join(out,'ios-draft-failure.png')});
  throw error;
 }
 await writeFile(path.join(out,'mac-webkit-draft.json'),JSON.stringify(evidence,null,2));
} finally {await ctx.close();}
