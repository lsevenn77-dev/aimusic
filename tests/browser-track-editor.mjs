import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdir,open} from 'node:fs/promises';
import {resolve} from 'node:path';
import {AI_UPLOAD_RIGHTS_NOTE,ORIGINAL_UPLOAD_TERMS_TEXT,ORIGINAL_UPLOAD_TERMS_VERSION} from '../shared/site-info.js';
import {commercialUseHelp,commercialUseLabel} from '../shared/commercial-use.js';

const {chromium,webkit,devices}=await import(process.env.TRACK_EDITOR_PLAYWRIGHT||'playwright');
const base=process.env.TRACK_EDITOR_TEST_URL||'http://127.0.0.1:4336';
assert.equal(new URL(base).hostname,'127.0.0.1');
const testOutput=process.env.TRACK_EDITOR_SCREENSHOTS;
const chromiumOptions=process.env.TRACK_EDITOR_CHROME?{channel:process.env.TRACK_EDITOR_CHROME}:{};
if(testOutput)await mkdir(testOutput,{recursive:true});

const fixture=async options=>{
 const response=await fetch(base+'/__track-editor-fixture',options===undefined?undefined:{method:'POST',body:JSON.stringify(options)});
 assert.equal(response.status,200);return response.json();
};
const binary=(name,mimeType,buffer)=>({name,mimeType,buffer});
function wav(seconds,name='dalbit.wav'){
 const length=seconds*8000*2,buffer=Buffer.alloc(44+length);
 buffer.write('RIFF');buffer.writeUInt32LE(buffer.length-8,4);buffer.write('WAVEfmt ',8);buffer.writeUInt32LE(16,16);
 buffer.writeUInt16LE(1,20);buffer.writeUInt16LE(1,22);buffer.writeUInt32LE(8000,24);buffer.writeUInt32LE(16000,28);
 buffer.writeUInt16LE(2,32);buffer.writeUInt16LE(16,34);buffer.write('data',36);buffer.writeUInt32LE(length,40);
 return binary(name,'audio/wav',buffer);
}
async function imageFile(page,name='dalbit.png'){
 const data=await page.evaluate(()=>{
  const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;
  const context=canvas.getContext('2d'),sky=context.createLinearGradient(0,0,480,480);
  sky.addColorStop(0,'#242846');sky.addColorStop(1,'#546e7d');context.fillStyle=sky;context.fillRect(0,0,640,480);
  context.fillStyle='#e2e7cd';context.beginPath();context.arc(372,183,66,0,Math.PI*2);context.fill();
  context.fillStyle='#222e46';context.beginPath();context.moveTo(0,430);context.lineTo(165,305);context.lineTo(370,405);context.lineTo(570,270);context.lineTo(640,352);context.lineTo(640,480);context.lineTo(0,480);context.fill();
  return canvas.toDataURL('image/png').split(',')[1];
 });
 return binary(name,'image/png',Buffer.from(data,'base64'));
}
async function session(browser,options={}){
 const context=await browser.newContext({locale:'ko-KR',timezoneId:'Asia/Seoul',serviceWorkers:'block',deviceScaleFactor:1,...options});
 await context.addCookies([{name:'aifect_session',value:options.user||'owner',url:base}]);
 const page=await context.newPage(),errors=[],httpFailures=[],consoleErrors=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('response',response=>{if(response.status()>=400&&response.url().startsWith(base))httpFailures.push([response.status(),new URL(response.url()).pathname]);});
 page.on('console',message=>{
  if(message.type()==='error'&&!/Report Only|Failed to load resource|external load was blocked|Cross-origin/i.test(message.text()))consoleErrors.push(message.text());
 });
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());
  return url.origin===base||['blob:','data:'].includes(url.protocol)?route.continue():route.abort();
 });
 page.setDefaultTimeout(7000);
 return {page,context,errors,httpFailures,consoleErrors};
}
async function goto(page,route){
 await page.goto(base+'/#'+route);
 await page.locator(route==='upload'?'#upload-form':'#track-edit-form').waitFor();
}
const input=(page,name)=>page.locator('input[name="'+name+'"],textarea[name="'+name+'"],select[name="'+name+'"]');
const submit=page=>page.locator('.track-editor-actions button[type=submit]');
const fieldState=page=>page.locator('[data-editor-state]');
const errors=page=>page.locator('.track-editor-workspace > .form-error,[data-upload-error]');
const waitText=(loc,re)=>loc.filter({hasText:re}).waitFor();
const files=loc=>loc.evaluate(el=>[...el.files].map(file=>[file.name,file.size]));
const ensure=async(loc,property)=>assert.equal(await loc.evaluate((el,p)=>el[p],property),true);
async function openSection(page,n){
 const button=page.locator('[data-editor-jump="'+n+'"]');
 if(!await button.isVisible())await page.locator('.track-editor-jump > summary').click();
 await button.click();
}
const genres=page=>page.locator('[name=genres]').evaluateAll(fields=>fields.map(field=>field.value));
const shot=async(page,name)=>{if(testOutput)await page.screenshot({path:resolve(testOutput,name+'.png'),animations:'disabled'});};
async function chooseAudio(page,name='audio',file=wav(8)){
 const field=input(page,name);
 await field.setInputFiles(file);
 await page.waitForFunction(([name,file])=>document.querySelector('[name="'+name+'"]').files[0]?.name===file&&!!document.querySelector('[name="'+name+'"]')._trackDuration,[name,file.name]);
}
async function crop(page,name='cover',image){
 await input(page,name).setInputFiles(image||await imageFile(page));
 const dialog=page.locator('#album-cover-editor[open]');
 await dialog.waitFor();
 const save=dialog.locator('[data-crop-save]');
 if(page.viewportSize().width<=800)await save.tap();else await save.click();
 await dialog.waitFor({state:'detached'});
 await page.waitForFunction(name=>!!document.querySelector('[name="'+name+'"]').files[0]&&!document.querySelector('.album-cover-field').hasAttribute('data-file-pending'),name);
}

async function verifyConsentGuide(page){
 const labels=await page.locator('#upload-form .track-consent-label').allTextContents();
 const step=page.locator('#upload-guide-step-6'),image=step.locator('.upload-guide-shot img');
 assert.deepEqual(await step.locator('.upload-guide-actions strong').allTextContents(),[...labels,await submit(page).textContent()]);
 assert.deepEqual(await step.locator('.upload-guide-actions p').allTextContents(),[
  '상세보기를 눌러 동의 내용을 확인한 후 체크하세요.',
  '공식 SNS를 통한 음악 홍보를 원하는 경우 체크하세요.',
  '제작자의 별도 허락을 조건으로 무료 상업적 이용을 허용하는 경우 체크하세요.',
  '필수 항목을 완료한 후 음원 등록 버튼을 누르세요.'
 ]);
 assert.equal(await step.locator('.upload-guide-tip p').textContent(),'각 항목의 상세보기를 통해 자세한 내용을 확인할 수 있습니다.');
 assert.match(await image.getAttribute('src'),/\/06-consent\.webp\?v=compact-consent-all/);
 assert.match(await image.getAttribute('alt'),/모두 동의.*미체크.*상세보기.*음원 등록 버튼/);
 const markers=await step.locator('.upload-guide-shot').evaluate(async shot=>{
  const image=shot.querySelector('img');
  await image.decode();
  const bounds=image.getBoundingClientRect();
  return {height:image.naturalHeight,width:image.naturalWidth,imageHeight:bounds.height,marks:[...shot.querySelectorAll('.upload-guide-rail span')].map(mark=>{
   const rect=mark.getBoundingClientRect();
   return [mark.textContent,((rect.top+rect.bottom)/2-bounds.top)/bounds.height];
  })};
 });
 assert.deepEqual([markers.width,markers.height],[925,915]);
 assert.deepEqual(markers.marks.map(([number])=>number),['1','2','3','4']);
 // The target centers were measured from the captured controls.
 [0.233,0.381,0.529,0.893].forEach((expected,i)=>{
  assert.ok(Math.abs(markers.marks[i][1]-expected)*markers.imageHeight<2,JSON.stringify(markers.marks));
 });
}

test('viewport geometry and mobile crop on Chromium and iPhone WebKit',async t=>{
 const desktop=await chromium.launch(chromiumOptions),iphone=await webkit.launch();
 t.after(async()=>{await Promise.all([desktop.close(),iphone.close()]);});
 await fixture({artistCards:12});
 t.after(()=>fixture({artistCards:0}));
 for(const [width,height,engine,options] of [
  [1920,1080,desktop,{}],[1440,900,desktop,{}],[1280,650,desktop,{}],[768,1024,desktop,{hasTouch:true}],
  [430,932,desktop,devices['Pixel 7']],[390,844,iphone,devices['iPhone 13']],[320,740,desktop,devices['Pixel 7']]
 ]){
  await t.test(width+'px',async()=>{
   const run=await session(engine,{...options,viewport:{width,height},deviceScaleFactor:1,reducedMotion:'reduce'}),{page}=run;
   try{
    for(const route of ['upload','manage/one']){
     await goto(page,route);
     await page.evaluate(()=>setPlayerVisible(true));
     await page.waitForFunction(()=>parseFloat(document.querySelector('.track-editor-workspace').style.getPropertyValue('--editor-player'))>0);
     const metrics=await page.evaluate(()=>{
      const rail=document.querySelector('.track-editor-rail'),fields=document.querySelector('.track-editor-fields'),form=document.querySelector('.track-editor-workspace');
      const action=document.querySelector('.track-editor-actions').getBoundingClientRect(),player=document.querySelector('.player').getBoundingClientRect();
      return {sticky:getComputedStyle(rail).position,actionPosition:getComputedStyle(document.querySelector('.track-editor-actions')).position,railWidth:rail.offsetWidth,formWidth:form.offsetWidth,
       visualGap:fields.getBoundingClientRect().left-rail.getBoundingClientRect().right,
       expectedGap:parseFloat(getComputedStyle(form).columnGap)*form.getBoundingClientRect().width/form.offsetWidth,
       railBottom:rail.getBoundingClientRect().bottom,fieldsTop:fields.getBoundingClientRect().top,clipped:document.documentElement.scrollWidth>innerWidth+1,actionBottom:action.bottom,playerTop:player.top};
     });
     assert.equal(metrics.clipped,false);
     assert.ok(metrics.formWidth<=1200,JSON.stringify(metrics));
     assert.equal(metrics.actionPosition,'static',JSON.stringify(metrics));
     if(width>800){assert.equal(metrics.sticky,'sticky');assert.ok(route==='upload'?metrics.railWidth<=208:metrics.railWidth===270,JSON.stringify(metrics));assert.ok(Math.abs(metrics.visualGap-metrics.expectedGap)<2,JSON.stringify(metrics));}
     else{assert.equal(metrics.sticky,'static');assert.ok(metrics.railBottom<=metrics.fieldsTop);}
     if(width===1440||width===430){
      if(route==='upload'){await chooseAudio(page);await crop(page);await input(page,'title').fill('달빛 드라이브');}
      if(route!=='upload')await page.locator('[data-cover-preview] img').evaluate(image=>image.decode());
      await page.evaluate(()=>{document.activeElement.blur();scrollTo(0,0);});
      await shot(page,(route==='upload'?'upload':'edit')+(width===1440?'-pc':'-mobile'));
     }
     if(route==='upload'&&(width===390||width===430)){
      if(width===390){await chooseAudio(page);await crop(page);}
      const player=page.locator('#track-section-1 [data-upload-preview]'),media=player.locator('audio');
      await page.waitForFunction(()=>{const m=document.querySelector('#track-section-1 audio');return m.readyState>0||m.error;});
      const loadError=await media.evaluate(el=>el.error?.code||0);
      if(width===390&&process.platform==='win32'&&loadError===4){
       await waitText(page.locator('#track-section-1 [data-file-note]'),/파일을 미리 듣지 못했습니다/);
       await ensure(player.locator('[data-preview-toggle]'),'disabled');
       t.diagnostic('Windows iPhone WebKit reports MEDIA_ERR_SRC_NOT_SUPPORTED for local WAV media.');
      }else{
       assert.equal(loadError,0);
       await player.locator('[data-preview-toggle]').tap();
       await page.waitForFunction(()=>!document.querySelector('#track-section-1 audio').paused);
       await player.locator('[data-preview-toggle]').tap();
       assert.equal(await media.evaluate(el=>el.paused),true);
      }
     }
     if(width===390){
      await input(page,'title').focus();
      await page.evaluate(()=>{
       Object.defineProperty(visualViewport,'height',{configurable:true,value:innerHeight-300});visualViewport.dispatchEvent(new Event('resize'));
      });
      await page.waitForFunction(()=>getComputedStyle(document.querySelector('[data-editor-actions]')).position==='static');
      await page.evaluate(()=>{delete visualViewport.height;visualViewport.dispatchEvent(new Event('resize'));});
     }
     if(route==='upload'&&(width===1440||width===390)){
      const cards=page.locator('.upload-artist-cards');
      assert.ok(await cards.evaluate(row=>row.scrollWidth>row.clientWidth));
      assert.equal(await cards.locator('[aria-pressed=true]').getAttribute('data-artist-choice'),'none');
      if(width===1440)await page.locator('[data-artist-scroll="1"]').click();
      else await cards.evaluate(row=>row.scrollLeft=180);
      await page.waitForFunction(()=>document.querySelector('.upload-artist-cards').scrollLeft>0);
      assert.ok(await cards.evaluate(row=>new Set([...row.children].map(card=>card.offsetTop)).size===1));
     }
     if(width>800){
      await page.evaluate(()=>window.scrollTo({top:window.scrollY+document.querySelector('.track-editor-workspace').getBoundingClientRect().top+80,behavior:'instant'}));
      const y=(await page.locator('.track-editor-rail').boundingBox()).y,header=(await page.locator('.topbar').boundingBox()).height;
      assert.ok(y>=header-2&&y<header+35,'Sticky rail offset '+y+' for header '+header);
     }
     await openSection(page,6);
     await page.waitForFunction(()=>document.querySelector('[data-editor-jump="6"]').getAttribute('aria-current')==='location');
     const target=page.locator('#track-section-6').locator('h2,summary').first();
     assert.equal(await target.isVisible(),true);
     assert.equal(await page.evaluate(()=>document.activeElement.closest('[data-editor-section]')?.id),'track-section-6');
     const consents=page.locator('#track-section-6 .track-consents');
     const rows=consents.locator('.track-consent-setting');
     assert.equal(await rows.count(),route==='upload'?3:2);
     const all=page.getByRole('checkbox',{name:'모두 동의',exact:true});
     assert.equal(await all.count(),route==='upload'?1:0);
     if(route==='upload'){
      const choices=rows.getByRole('checkbox');
      const state=()=>choices.evaluateAll(boxes=>boxes.map(box=>box.checked));
      const toggleAll=()=>width<=800?page.locator('.upload-consent-all').tap():all.press('Space');
      assert.deepEqual(await state(),[false,false,false]);
      assert.equal(await all.isChecked(),false);
      assert.ok(await all.evaluate(el=>{
       const label=el.closest('label').getBoundingClientRect(),heading=el.closest('section').querySelector('h2').getBoundingClientRect();
       return label.left>=heading.right-1&&label.right<=innerWidth&&label.height>=44&&Math.abs(label.top+label.bottom-heading.top-heading.bottom)<3;
      }));
      await toggleAll();
      assert.deepEqual(await state(),[true,true,true]);
      await choices.nth(1).uncheck();
      assert.deepEqual(await state(),[true,false,true]);
      assert.equal(await all.evaluate(el=>el.indeterminate),true);
      await choices.nth(1).check();
      assert.equal(await all.isChecked(),true);
      await toggleAll();
      assert.deepEqual(await state(),[false,false,false]);
      await choices.first().check();
      assert.deepEqual(await state(),[true,false,false]);
      await toggleAll();
      assert.deepEqual(await state(),[true,true,true]);
      await toggleAll();
      assert.equal(await all.evaluate(el=>el.checked||el.indeterminate),false);
     }
     const layout=await consents.evaluate(group=>{
      const bounds=group.getBoundingClientRect();
      return {gap:Number.parseFloat(getComputedStyle(group).rowGap),rows:[...group.children].map(row=>{
       const label=row.querySelector('label').getBoundingClientRect(),toggle=row.querySelector('button');
       const button=toggle.getBoundingClientRect(),checkbox=row.querySelector('input').getBoundingClientRect();
       return {hidden:row.querySelector('.track-consent-details').hidden,height:toggle.offsetHeight,
        fits:label.left>=bounds.left-1&&label.right<=button.left+1&&button.right<=bounds.right+1,
        aligned:Math.abs((checkbox.top+checkbox.bottom)-(button.top+button.bottom))<2};
      })};
     });
     assert.ok(layout.gap>=8&&layout.gap<=12,`Consent row gap: ${layout.gap}px`);
     for(const row of layout.rows){
      assert.ok(row.hidden&&row.height>=44&&row.fits&&row.aligned,JSON.stringify(row));
     }
     if(width===390||width===430){
      for(const row of await rows.all()){
       const toggle=row.getByRole('button',{name:/상세보기/}),check=row.getByRole('checkbox'),detail=row.locator('.track-consent-details');
       const checked=await check.isChecked();
       await toggle.tap();
       assert.equal(await toggle.getAttribute('aria-expanded'),'true');
       assert.equal(await detail.isVisible(),true);
       await toggle.tap();
       assert.equal(await toggle.getAttribute('aria-expanded'),'false');
       assert.equal(await detail.isVisible(),false);
       assert.equal(await check.isChecked(),checked);
      }
     }
     if(route==='upload'&&(width===390||width===430)){
      await page.locator('[data-upload-guide]').tap();
      await page.locator('.upload-guide-nav button').last().tap();
      await verifyConsentGuide(page);
      await page.locator('[data-guide-return]').tap();
     }
     await page.evaluate(()=>window.scrollTo({top:document.scrollingElement.scrollHeight,behavior:'instant'}));
     await page.waitForFunction(()=>{
      const up=document.querySelector('#page-scroll-top'),button=document.querySelector('.track-editor-actions button[type=submit]').getBoundingClientRect();
      const rect=up.getBoundingClientRect();
      return up.hidden||rect.right<=button.left||rect.left>=button.right||rect.bottom<=button.top||rect.top>=button.bottom;
     });
     assert.ok(await page.evaluate(upload=>{
      const panel=document.querySelector('#track-section-6').getBoundingClientRect(),actions=document.querySelector('.track-editor-actions').getBoundingClientRect();
      return upload?actions.bottom<=panel.bottom&&actions.bottom<=document.querySelector('.player').getBoundingClientRect().top:panel.bottom<=actions.top+1;
     },route==='upload'));
    }
    assert.deepEqual(run.errors,[]);
   }finally{await run.context.close();}
  });
 }
});

test('original track workspace in the actual client and local API',async t=>{
 const browser=await chromium.launch(chromiumOptions);
 const run=await session(browser,{viewport:{width:1440,height:900},reducedMotion:'reduce'});
 const {page}=run;
 let savedArtist;
 t.after(async()=>{await run.context.close();await browser.close();});
 await goto(page,'upload');

 await t.test('required field focus, quota rules and existing upload guide, Q&A and terms',async()=>{
  await submit(page).click();
  await waitText(errors(page),/음원 파일/);
  assert.equal(await page.evaluate(()=>document.activeElement.name),'audio');
  const required=input(page,'upload_consent_version'),terms=page.locator('#upload-rights-note');
  const requiredDetails=page.getByRole('button',{name:'상세보기 음원 이용허락 및 등록 동의'});
  const termsLink=page.getByRole('link',{name:'음원 이용허락 약관 보기'});
  assert.equal(await required.inputValue(),ORIGINAL_UPLOAD_TERMS_VERSION);
  assert.equal(await terms.isVisible(),false);
  assert.equal(await termsLink.count(),0);
  await requiredDetails.press('Enter');
  assert.equal(await requiredDetails.getAttribute('aria-expanded'),'true');
  assert.deepEqual(await terms.locator('p').allTextContents(),[ORIGINAL_UPLOAD_TERMS_TEXT,AI_UPLOAD_RIGHTS_NOTE]);
  const [popup]=await Promise.all([page.waitForEvent('popup'),termsLink.click()]);
  await popup.waitForURL(base+'/terms#original-upload');
  await popup.close();
  await requiredDetails.press('Space');
  assert.equal(await requiredDetails.getAttribute('aria-expanded'),'false');
  assert.equal(await required.isChecked(),false);
  const promoDetails=page.getByRole('button',{name:'상세보기 내 음악을 더 많은 사람에게 알리기'});
  await promoDetails.click();await waitText(page.locator('#upload-promo-copy'),/제3자에게 이용권을 제공하지 않습니다/);
  await promoDetails.click();assert.equal(await input(page,'promo_consent').isChecked(),false);
  const commercialDetails=page.getByRole('button',{name:'상세보기 상업적 이용 가능'});
  await commercialDetails.click();
  assert.deepEqual(await page.locator('#commercial-use-details p').allTextContents(),[commercialUseLabel,...commercialUseHelp]);
  await commercialDetails.click();assert.equal(await input(page,'allow_commercial_use').isChecked(),false);
  await waitText(fieldState(page),/필수 입력이 남은 섹션 5개/);
  await page.locator('[data-upload-guide]').click();
  await page.locator('.upload-guide-scroll').waitFor();
  assert.deepEqual(await page.locator('.upload-guide-step h3').allTextContents(),['01음원과 기본 정보','02가사와 노래방 반주','03장르 및 태그','04제작자와 아티스트','05음악 제작 정보','06등록 동의']);
  assert.ok(await page.locator('.upload-guide-shot img').evaluateAll(async images=>{
   await Promise.all(images.map(img=>img.decode()));
   return images.every(img=>{
    const source=img.previousElementSibling, chosen=source&&matchMedia(source.media).matches?source:img;
    return img.naturalWidth===Number(chosen.getAttribute('width'))&&img.naturalHeight===Number(chosen.getAttribute('height'));
   });
  }));
  const currentGuideStep=page.locator('.upload-guide-nav [aria-current=step]');
  const guideProgress=page.locator('.upload-guide-current');
  await waitText(guideProgress,/01 \/ 06 · 음원과 기본 정보/);
  await page.locator('.upload-guide-nav button').last().click();
  await waitText(currentGuideStep,/06/);await waitText(guideProgress,/06 \/ 06 · 등록 동의/);
  await verifyConsentGuide(page);
  await page.locator('.upload-guide-scroll').evaluate(el=>{el.scrollTop=0;});
  await waitText(currentGuideStep,/01/);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(()=>document.activeElement.hasAttribute('data-upload-guide')),true);
  await page.locator('[data-upload-qa]').click();await waitText(page.locator('.upload-qa'),/직접 싱크 등록 \/ LRC/);await page.keyboard.press('Escape');
  assert.match(await page.locator('.upload-quota').textContent(),/0 \/ 3곡/);
  await fixture({quota:true});await page.reload();await page.locator('#upload-form').waitFor();
  await ensure(submit(page),'disabled');await waitText(fieldState(page),/한도를 사용/);
  await fixture({quota:false});await page.reload();await page.locator('#upload-form').waitFor();
 });

 await t.test('file format, size and duration limits keep the selected original and the cover crop',async()=>{
  await chooseAudio(page);
  const field=input(page,'audio'),old=await files(field),audioNote=page.locator('#track-section-1 [data-file-note]');
  await field.setInputFiles(binary('wrong.txt','text/plain',Buffer.from('not audio')));
  await waitText(audioNote,/WAV/);assert.deepEqual(await files(field),old);
  await mkdir('work',{recursive:true});
  const oversized=resolve('work/track-editor-oversized.wav'),sparse=await open(oversized,'w');
  await sparse.truncate(80*1024*1024+1);await sparse.close();
  await field.setInputFiles(oversized);await waitText(audioNote,/80MB/);assert.deepEqual(await files(field),old);
  for(const length of [4,1201]){
   await field.setInputFiles(wav(length,'out-of-range.wav'));await waitText(audioNote,/5초~20분/);
   assert.deepEqual(await files(field),old);
  }
  await field.setInputFiles([]);assert.deepEqual(await files(field),old);
  const image=await imageFile(page);
  await input(page,'cover').setInputFiles(image);
  const dialog=page.locator('#album-cover-editor[open]');await dialog.waitFor();
  await dialog.locator('[data-crop-full]').click();
  assert.ok(Number(await dialog.locator('[type=range]').inputValue())<1);
  await dialog.locator('[data-crop-fit]').click();
  assert.equal(Number(await dialog.locator('[type=range]').inputValue()),1);
  await dialog.locator('[type=range]').fill('1.8');
  const canvas=dialog.locator('canvas');await canvas.focus();await canvas.press('ArrowRight');
  const framing=await canvas.evaluate(el=>el.toDataURL());
  await dialog.locator('[type=file]').dispatchEvent('cancel',{bubbles:true});
  assert.equal(await dialog.isVisible(),true);
  assert.equal(await canvas.evaluate(el=>el.toDataURL()),framing);
  assert.ok(Math.abs(Number(await dialog.locator('[type=range]').inputValue())-1.8)<.002);
  await dialog.locator('[data-crop-save]').click();await dialog.waitFor({state:'detached'});
  const album=await files(input(page,'cover'));assert.ok(album[0][1]>0);
  await input(page,'cover').setInputFiles([]);
  assert.deepEqual(await files(input(page,'cover')),album);
  await input(page,'cover').setInputFiles(await imageFile(page,'another.png'));
  await dialog.waitFor();await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
  assert.deepEqual(await files(input(page,'cover')),album);
  await input(page,'title').fill('가'.repeat(121));assert.equal((await input(page,'title').inputValue()).length,120);
  await input(page,'title').fill('달빛 드라이브');
  await input(page,'description').fill('차분한 새벽을 기록한 곡입니다.');
  await waitText(page.locator('#track-title-count'),/7 \/ 120자/);
  await chooseAudio(page);await page.evaluate(()=>{document.activeElement.blur();scrollTo(0,0);});await shot(page,'upload-pc');
 });

 await t.test('drag-and-drop, TXT and LRC import, all modes and the 10 minute MR threshold',async()=>{
  const region=page.locator('#track-section-1 [data-track-file]');
  await region.evaluate((el,data)=>{
   const bytes=Uint8Array.from(atob(data),char=>char.charCodeAt(0)),dt=new DataTransfer();dt.items.add(new File([bytes],'drop.wav',{type:'audio/wav'}));
   el.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));
  },wav(8).buffer.toString('base64'));
  await waitText(region.locator('[data-file-info]'),/drop\.wav.*0:08/);
  const mode=page.locator('#lyrics-mode'),source=page.locator('#auto-lyrics-source');
  await page.locator('#auto-lyrics-file').setInputFiles(binary('lyrics.txt','text/plain',Buffer.from('[후렴]\n별빛 따라\n\n같이 걸어요')));
  await waitText(page.locator('#auto-lyric-count'),/실제 가사 2/);
  await page.locator('#auto-lyrics-language').selectOption('en');
  for(const value of ['later','no_lyrics','synced','auto']){
   await mode.selectOption(value);
   assert.equal(await source.isVisible(),value==='auto');
   assert.equal(await source.evaluate(el=>el.required),value==='auto');
  }
  assert.match(await source.inputValue(),/\[후렴\]/);
  assert.equal(await page.locator('#auto-lyrics-language').inputValue(),'en');
  await mode.selectOption('synced');
  await page.locator('#lyrics-file').setInputFiles(binary('lyrics.lrc','text/plain',Buffer.from('[00:01.000]별빛 따라\n[00:03.000]같이 걸어요')));
  await page.locator('.lyric-preview summary').click();
  assert.equal(await page.locator('#lyrics-rows .lyric-time-input').first().inputValue(),'00:01.000');
  await mode.selectOption('auto');
  await chooseAudio(page,'audio',wav(600,'threshold.wav'));
  assert.equal(await page.locator('[data-mr-auto-note]').isVisible(),true);
  await chooseAudio(page,'audio',wav(601,'long.wav'));
  assert.equal(await page.locator('[data-mr-auto-note]').isVisible(),false);
  await waitText(page.locator('[data-mr-long-note]'),/10분을 초과/);
  await chooseAudio(page);
  await chooseAudio(page,'initial_mr',wav(8,'backing.wav'));
  await mode.selectOption('no_lyrics');assert.equal(await input(page,'initial_mr').isDisabled(),true);
  await mode.selectOption('auto');assert.equal((await files(input(page,'initial_mr')))[0][0],'backing.wav');
 });

 await t.test('genre search, custom values, suggestions, order, moods and tags use one form',async()=>{
  const search=page.locator('#upload-genre-search'),note=page.locator('#upload-genre-status');
  await search.fill('우리 장르');await search.press('Enter');assert.deepEqual(await genres(page),['우리 장르']);
  await search.fill('록');await page.locator('#upload-genre-results [data-result="Rock"]').click();
  await fixture({aiError:true});await page.locator('[data-genre-auto]').click();
  await waitText(note,/완료하지 못했습니다/);assert.deepEqual(await genres(page),['우리 장르','Rock']);
  await fixture({aiError:false});await page.locator('[data-genre-auto]').click();
  await waitText(note,/분석한 장르를 추가/);assert.deepEqual(await genres(page),['우리 장르','Rock','Pop']);
  const genrePanel=page.locator('[data-classification=genre]');
  assert.equal(await genrePanel.locator('details').evaluate(el=>el.open),false);
  await genrePanel.locator('summary').click();
  await genrePanel.locator('[data-recommend=Dance]').click();await waitText(note,/최대 3개/);
  await genrePanel.locator('[data-recommend=Rock]').click();
  assert.deepEqual(await genres(page),['우리 장르','Pop']);
  await search.fill('우리 장르');await search.press('Enter');await waitText(note,/이미 추가/);
  const moodPanel=page.locator('[data-classification=mood]'),moodSearch=page.locator('#upload-mood-search');
  await moodSearch.fill('새벽 산책');await moodSearch.press('Enter');
  await moodPanel.locator('summary').click();
  for(let i=0;i<4;i++)await moodPanel.locator('[data-recommend]').nth(i).click();
  await waitText(page.locator('#upload-mood-status'),/최대 4개/);
  assert.equal(await page.locator('[name=moods]').count(),4);
  assert.equal(await page.locator('[name=moods]').first().inputValue(),'새벽 산책');
  const tags=input(page,'tags');await tags.fill('새벽, 새벽, 밤');await tags.press('Tab');
  assert.equal(await tags.inputValue(),'새벽, 밤');
  await page.locator('[data-song-tag-suggestions] button').first().waitFor();
  await fixture({fault:{path:'/api/studio/tag-suggestions',method:'POST'}});
  const refresh=page.locator('[data-song-tag-refresh]');await refresh.click();
  await waitText(page.locator('[data-song-tag-status]'),/불러오지 못했습니다/);
  await refresh.click();await page.locator('[data-song-tag-add="새벽"][aria-disabled="true"]').waitFor();
  await page.locator('[data-song-tag-add="별빛"]').click();
  await page.locator('[data-song-tag-remove="밤"]').click();
  assert.equal(await tags.inputValue(),'새벽, 별빛');
 });

 await t.test('producer profile, optional artist and credits remain bound across an artist modal save',async()=>{
  const before=[await files(input(page,'audio')),await files(input(page,'cover')),await page.locator('#auto-lyrics-source').inputValue(),await genres(page)];
  const artistName=page.locator('[data-upload-artist-name]');
  await waitText(artistName,/테스트 제작자/);
  await page.locator('.upload-producer [data-profile-edit]').click();
  const profile=page.locator('.profile-edit-dialog[open]');
  await profile.locator('[name=name]').fill('검증제작자');
  await profile.locator('[name=bio]').fill('로컬 검증 제작자 소개');
  await profile.locator('[name=image]').setInputFiles(await imageFile(page,'producer.png'));
  await profile.locator('img[src^="blob:"]').first().waitFor();
  await profile.locator('button[type=submit]').click();await profile.waitFor({state:'detached'});
  await waitText(artistName,/검증제작자/);
  await page.locator('.upload-producer img[src^="/media/producer/"]').waitFor();
  await page.locator('[data-track-artist-add]').click();
  const dialog=page.locator('dialog[open]').filter({hasText:'아티스트 등록'});
  await dialog.locator('[data-directory-close]').click();await dialog.waitFor({state:'detached'});
  await waitText(artistName,/검증제작자/);
  await page.locator('[data-track-artist-add]').click();
  await dialog.locator('[name=name]').fill('검증 신규 아티스트');
  await dialog.locator('[name=image]').setInputFiles(await imageFile(page,'artist.png'));
  await page.locator('.photo-crop-dialog[open] [data-crop-save]').click();
  await dialog.locator('button[type=submit]').click();await dialog.waitFor({state:'detached'});
  await waitText(artistName,/검증 신규 아티스트/);
  await page.locator('[data-artist-choice][aria-pressed=true] img[src^="/media/artist/"]').waitFor();
  savedArtist=await input(page,'artist_id').inputValue();
  assert.deepEqual([await files(input(page,'audio')),await files(input(page,'cover')),await page.locator('#auto-lyrics-source').inputValue(),await genres(page)],before);
  await page.locator('[data-artist-choice=none]').click();
  await waitText(artistName,/검증제작자/);
  await page.locator('[data-artist-choice]').filter({hasText:'검증 신규 아티스트'}).click();
  await waitText(artistName,/검증 신규 아티스트/);
  await page.locator('label:has([data-ai-tool])').nth(0).click();await page.locator('label:has([data-ai-tool])').nth(1).click();
  assert.equal(await page.locator('[data-ai-tool]:checked').count(),2);
  await page.locator('label:has([data-ai-none])').click();assert.equal(await page.locator('[data-ai-tool]:checked').count(),0);
  await page.locator('label:has([name=participation][value="작사"])').click();
  await submit(page).click();await waitText(errors(page),/동의/);
  assert.equal(await page.evaluate(()=>document.activeElement.name),'upload_consent_version');
  await input(page,'upload_consent_version').check();
 });

 await t.test('lost draft and completion responses, cover failure and retry keep one registration and one quota use',async()=>{
  await fixture({clearCalls:true,fault:{path:'/api/uploads',method:'POST',after:true}});
  await submit(page).click();await waitText(errors(page),/응답 유실/);
  let snapshot=await fixture(),draft=snapshot.tracks.find(track=>track.title==='달빛 드라이브');
  assert.ok(draft);assert.equal(draft.status,'uploading');assert.equal(draft.uploaded_at,0);
  await input(page,'title').fill('달빛 드라이브 최종');
  await fixture({fault:{path:'/api/uploads/'+draft.id+'/cover',method:'PUT'}});
  await submit(page).click();await waitText(errors(page),/저장 실패/);
  assert.equal((await files(input(page,'cover'))).length,1);
  snapshot=await fixture();assert.equal(snapshot.tracks.find(track=>track.id===draft.id).title,'달빛 드라이브 최종');
  assert.equal(snapshot.tracks.find(track=>track.id===draft.id).uploaded_at,0);
  assert.equal(snapshot.tracks.filter(track=>track.title.startsWith('달빛 드라이브')).length,1);
  await fixture({fault:{path:'/api/uploads/'+draft.id+'/complete',method:'POST',after:true}});
  await submit(page).click();await waitText(errors(page),/응답 유실/);
  assert.equal((await fixture()).tracks.find(track=>track.id===draft.id).status,'queued');
  await submit(page).click();await page.waitForURL('**/#studio');await page.locator('#main h1').waitFor();
  snapshot=await fixture();draft=snapshot.tracks.find(track=>track.id===draft.id);
  assert.equal(draft.status,'queued');assert.ok(draft.uploaded_at>0);
  assert.equal(draft.ai_tool,'AI 사용 안 함');assert.equal(draft.participation,'작사');
  assert.equal(draft.artist_id,savedArtist);
  assert.equal(draft.description,'차분한 새벽을 기록한 곡입니다.');
  assert.equal(draft.allow_commercial_use,0);
  assert.deepEqual(JSON.parse(draft.genres_json),['우리 장르','Pop']);
  assert.ok(JSON.parse(draft.moods_json).includes('새벽 산책'));
  assert.equal(snapshot.calls.filter(call=>call.method==='PUT'&&call.path.endsWith('/'+draft.id+'/audio')).length,1);
  assert.equal(snapshot.promo.find(event=>event.track_id===draft.id).promo_consent,0);
  assert.equal(snapshot.producer.find(profile=>profile.id==='producer').bio,'로컬 검증 제작자 소개');
  assert.equal(snapshot.mr.find(job=>job.track_id===draft.id).mr_source,'upload');
 });

 await t.test('a no-lyrics original can register with optional SNS consent enabled',async()=>{
  await goto(page,'upload');await chooseAudio(page);await crop(page);
  await input(page,'title').fill('홍보 동의 검증곡');
  await page.locator('#lyrics-mode').selectOption('no_lyrics');
  await page.locator('[data-classification="genre"] summary').click();
  await page.locator('[data-recommend="Pop"]').click();
  await page.locator('label:has([data-ai-none])').click();
  assert.equal(await input(page,'allow_commercial_use').isChecked(),false);
  await page.getByRole('checkbox',{name:'모두 동의'}).check();
  await submit(page).click();await page.waitForURL('**/#studio');
  const {tracks,promo,mr}=await fixture(),track=tracks.find(item=>item.title==='홍보 동의 검증곡');
  assert.equal(track.status,'queued');assert.equal(track.lyrics_mode,'no_lyrics');
  assert.notEqual(track.artist_id,savedArtist);
  assert.equal(track.karaoke_terms,ORIGINAL_UPLOAD_TERMS_VERSION);
  assert.equal(track.allow_commercial_use,1);
  assert.equal(promo.find(item=>item.track_id===track.id).promo_consent,1);
  assert.equal(mr.some(item=>item.track_id===track.id),false);
 });

 await t.test('edit identity, sections, artist, release date, production credit and partial cover save',async()=>{
  await goto(page,'manage/one');await ensure(submit(page),'disabled');
  assert.equal(await input(page,'title').inputValue(),'달빛의 궤도');
  assert.equal(await page.locator('#track-section-3').evaluate(panel=>panel.open),false);
  await openSection(page,3);assert.equal(await page.locator('#track-section-3').evaluate(panel=>panel.open),true);
  assert.deepEqual(await genres(page),['Rock','Indie Pop']);
  await page.locator('[data-genre-auto]').click();await waitText(page.locator('#upload-genre-status'),/분석한 장르를 추가/);
  assert.deepEqual(await genres(page),['Rock','Indie Pop','Pop']);
  assert.equal(await page.locator('[data-genre-primary]').count(),0);
  await input(page,'tags').fill('저장 태그');await input(page,'tags').press('Tab');
  await input(page,'title').fill('달빛의 궤도 수정');
  await input(page,'release_date').fill('2026-07-15');
  await openSection(page,4);
  assert.equal(await page.locator('[data-artist-choice][aria-pressed=true]').getAttribute('data-artist-choice'),'artist');
  await page.locator('[data-artist-choice=none]').click();
  await openSection(page,5);await page.locator('label:has([data-ai-none])').click();
  await crop(page,'image');
  await openSection(page,6);
  await page.locator('[data-studio-promo]').check();
  await fixture({clearCalls:true,fault:{path:'/api/studio/tracks/one/image',method:'PUT'}});
  const before=(await fixture()).tracks.find(track=>track.id==='one');
  await submit(page).click();await waitText(errors(page),/앨범 커버/);
  let after=await fixture(),track=after.tracks.find(item=>item.id==='one');
  assert.equal(track.title,'달빛의 궤도 수정');assert.equal(track.release_date,'2026-07-15');
  assert.equal(track.ai_tool,'AI 사용 안 함');assert.equal(track.tags,'저장 태그');
  assert.equal(track.created,before.created);assert.equal(track.uploaded_at,before.uploaded_at);assert.equal(track.lyrics,before.lyrics);
  assert.equal(track.cover_version,before.cover_version);assert.notEqual(track.artist_id,before.artist_id);
  assert.equal(after.promo.filter(item=>item.track_id==='one').at(-1).promo_consent,1);
  assert.equal(after.promo.some(item=>item.track_id==='two'),false);
  assert.equal((await files(input(page,'image'))).length,1);
  await submit(page).click();await waitText(fieldState(page),/저장했습니다/);
  after=await fixture();track=after.tracks.find(item=>item.id==='one');
  assert.notEqual(track.cover_version,before.cover_version);
  assert.equal(after.calls.filter(item=>item.method==='PATCH'&&item.path==='/api/studio/tracks/one').length,1);
  assert.equal(after.calls.filter(item=>item.path.endsWith('/promo-consent')).length,1);
  await page.reload();await page.locator('#track-edit-form').waitFor();
  assert.equal(await input(page,'title').inputValue(),track.title);assert.equal(await page.locator('[data-studio-promo]').isChecked(),true);
  await ensure(submit(page),'disabled');
 });

 await t.test('cover and metadata acknowledgements can be recovered, with no duplicate metadata write',async()=>{
  await crop(page,'image',await imageFile(page,'retry.png'));
  await fixture({fault:{path:'/api/studio/tracks/one/image',method:'PUT',after:true}});
  await submit(page).click();await waitText(errors(page),/응답 유실/);
  const version=(await fixture()).tracks.find(track=>track.id==='one').cover_version;
  await submit(page).click();await waitText(fieldState(page),/저장했습니다/);
  assert.equal((await fixture()).tracks.find(track=>track.id==='one').cover_version,version);
  await input(page,'title').fill('응답을 확인한 제목');
  await fixture({fault:{path:'/api/studio/tracks/one',method:'PATCH',after:true}});
  await submit(page).click();await page.locator('[data-check-save]').waitFor();
  await ensure(submit(page),'disabled');
  await page.locator('[data-check-save]').click();await waitText(fieldState(page),/저장을 확인/);
  assert.equal((await fixture()).tracks.find(track=>track.id==='one').title,'응답을 확인한 제목');
 });

 await t.test('existing MR is playable during a failed replacement and a new queued replacement',async()=>{
  await openSection(page,2);
  const mr=page.locator('[data-mr-current] audio');
  await page.locator('[data-mr-current] [data-preview-toggle]').click();
  await page.waitForFunction(()=>!document.querySelector('[data-mr-current] audio').paused);
  await chooseAudio(page,'studio_mr',wav(8,'replacement.wav'));
  const before=(await fixture()).mr.find(job=>job.track_id==='one');
  await fixture({fault:{path:'/api/studio/tracks/one/karaoke/mr',method:'PUT'}});
  await submit(page).click();await waitText(errors(page),/노래방 MR/);
  assert.equal((await fixture()).mr.find(job=>job.track_id==='one').active_media,before.active_media);
  assert.equal((await files(input(page,'studio_mr')))[0][0],'replacement.wav');
  await mr.evaluate(media=>media.pause());
  await submit(page).click();await waitText(fieldState(page),/MR 처리 중/);
  const after=(await fixture()).mr.find(job=>job.track_id==='one');
  assert.equal(after.active_media,before.active_media);assert.equal(after.state,'queued');
  await fixture({failMR:'one'});await page.reload();await page.locator('#track-edit-form').waitFor();await openSection(page,2);
  await waitText(page.locator('[data-mr-current]'),/로컬 반주 처리 실패/);
  await page.locator('[data-mr-retry]').click();
  await waitText(page.locator('[data-mr-current]'),/새 작업 처리 중/);
  assert.equal((await fixture()).mr.find(job=>job.track_id==='one').active_media,before.active_media);
 });

 await t.test('sync editing, failed regeneration, cancel and protected navigation',async()=>{
  const before=(await fixture()).tracks.find(track=>track.id==='one');
  await openSection(page,2);await page.locator('.lyric-preview summary').click();
  await page.locator('#lyrics-rows .lyric-time-input').first().fill('00:01.500');
  await submit(page).click();await waitText(fieldState(page),/저장했습니다/);
  const saved=(await fixture()).tracks.find(track=>track.id==='one');assert.notEqual(saved.lyrics,before.lyrics);
  await page.locator('#lyrics-mode').selectOption('auto');
  await page.locator('#auto-lyrics-source').fill('[후렴]\n가사를 다시 맞춥니다');
  await submit(page).click();await waitText(fieldState(page),/가사 싱크 처리 중/);
  await fixture({failAlignment:'one'});await page.reload();await page.locator('#track-edit-form').waitFor();await openSection(page,2);
  await waitText(page.locator('#alignment-status'),/로컬 싱크 처리 실패/);
  assert.equal((await fixture()).tracks.find(track=>track.id==='one').lyrics,saved.lyrics);
  await page.locator('#align-lyrics').click();await waitText(page.locator('#alignment-status'),/대기 중/);
  await input(page,'title').fill('저장하지 않은 이름');
  page.once('dialog',dialog=>dialog.dismiss());
  await page.locator('.track-editor-links a[href="#studio"]').click();
  await page.waitForURL('**/#manage/one');assert.equal(await input(page,'title').inputValue(),'저장하지 않은 이름');
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('[data-editor-cancel]').click();
  await page.waitForFunction(()=>document.querySelector('#track-edit-form [name=title]')?.value==='응답을 확인한 제목');
  await ensure(submit(page),'disabled');
 });

 await t.test('page audio pauses the mini player, previews are exclusive, and navigation releases playback',async()=>{
  await goto(page,'upload');
  await chooseAudio(page);await chooseAudio(page,'initial_mr',wav(8,'preview-mr.wav'));
  await page.evaluate(()=>play('one'));await page.waitForFunction(()=>!audio.paused);
  const original=page.locator('#track-section-1 [data-upload-preview]'),mr=page.locator('[data-mr-upload-field] [data-upload-preview]');
  const audioPreview=original.locator('audio'),mrPreview=mr.locator('audio');
  assert.equal(await audioPreview.evaluate(el=>el.paused&&!el.controls),true);
  await original.locator('[data-preview-toggle]').click();await page.waitForFunction(()=>audio.paused);
  const seek=original.locator('[data-preview-seek]');await seek.waitFor();await seek.scrollIntoViewIfNeeded();
  const bounds=await seek.boundingBox();await page.mouse.move(bounds.x+bounds.width*.3,bounds.y+bounds.height/2);await page.mouse.down();
  await page.mouse.move(bounds.x+bounds.width*.7,bounds.y+bounds.height/2,{steps:4});await page.mouse.up();
  assert.ok(await audioPreview.evaluate(el=>el.currentTime>5));
  await original.locator('[data-preview-volume]').fill('0.32');
  assert.equal(await audioPreview.evaluate(el=>el.volume),.32);
  const playerBox=await original.boundingBox();
  await original.locator('[data-preview-toggle]').hover();assert.deepEqual(await original.boundingBox(),playerBox);
  await mr.locator('[data-preview-toggle]').click();await page.waitForFunction(()=>document.querySelector('#track-section-1 audio').paused);
  await page.evaluate(()=>playTrackAudio());await page.waitForFunction(()=>document.querySelector('[data-mr-upload-field] audio').paused);
  await mr.locator('[data-preview-toggle]').click();await page.waitForFunction(()=>audio.paused);
  await mr.locator('[data-preview-toggle]').click();assert.equal(await mrPreview.evaluate(el=>el.paused),true);
  await chooseAudio(page,'audio',wav(9,'replacement.wav'));assert.equal(await audioPreview.evaluate(el=>el.paused),true);
  await page.locator('#track-section-1 [data-clear-track-file]').click();
  assert.equal(await original.isVisible(),false);assert.deepEqual(await files(input(page,'audio')),[]);
  await page.evaluate(()=>{window.oldInline=Array.from(document.querySelectorAll('#upload-form audio'));location.hash='studio';});
  await page.waitForFunction(()=>!document.querySelector('#upload-form'));
  assert.equal(await page.evaluate(()=>window.oldInline.every(media=>media.paused&&!media.hasAttribute('src'))),true);
 });

 await t.test('local navigation and public pages remain reachable',async()=>{
  for(const route of ['studio','song/one','charts','artist/artist','karaoke','profile']){
   await page.goto(base+'/#'+route);
   await page.waitForFunction(()=>document.documentElement.dataset.renderState==='ready');
   assert.ok(await page.locator('#main h1').count(),route);
  }
  for(const path of ['/music','/music/one'])assert.equal((await page.request.get(base+path)).status(),200,path);
  assert.deepEqual(run.errors,[]);
  const expected=new Set(['/api/studio/upload-genre-analysis','/api/studio/tag-suggestions','/api/uploads','/api/studio/tracks/one/image','/api/studio/tracks/one','/api/studio/tracks/one/karaoke/mr']);
  assert.deepEqual(run.httpFailures.filter(([,path])=>!expected.has(path)&&!/^\/api\/uploads\/\w+\/(?:complete|cover)$/.test(path)),[]);
  assert.deepEqual(run.consoleErrors,[]);
 });
});

test('licensing controls and inquiry use the saved state on desktop and mobile',async t=>{
 const desktop=await chromium.launch(chromiumOptions),iphone=await webkit.launch();
 t.after(async()=>{await Promise.all([desktop.close(),iphone.close()]);});
 const owner=await session(desktop,{viewport:{width:1440,height:900}}),page=owner.page;
 const listener=await session(iphone,{...devices['iPhone 13'],viewport:{width:390,height:844},user:'other'});
 const guest=await session(desktop,{viewport:{width:390,height:844},user:'guest'});
 t.after(async()=>{await Promise.all([owner.context.close(),listener.context.close(),guest.context.close()]);});
 const setting=input(page,'allow_commercial_use');
 await goto(page,'manage/one');
 const expectedTitle=await input(page,'title').inputValue(),promo=page.locator('[data-studio-promo]');
 const promoState=await promo.isChecked();
 assert.equal(await setting.isChecked(),false);
 assert.equal(await input(page,'upload_consent_version').count(),0);
 await openSection(page,6);await setting.check();
 await submit(page).click();await waitText(fieldState(page),/저장했습니다/);
 await page.reload();await page.locator('#track-edit-form').waitFor();
 assert.equal(await setting.isChecked(),true);
 await page.goto(base+'/#song/one');
 const info=page.locator('.song-credit-card');
 await waitText(info,/제작자 허락 후 무료 상업적 이용 가능/);
 await page.evaluate(()=>document.fonts.ready);
 assert.equal(await info.evaluate(card=>card.offsetWidth),320);
 for(const width of [1440,1180]){
  await page.setViewportSize({width,height:900});
  const geometry=await info.locator('.song-license-value').evaluate(dd=>{
   const rects=(node,start=0)=>{
    const range=document.createRange();
    range.setStart(node,start);range.setEnd(node,node.length);
    return [...range.getClientRects()].filter(rect=>rect.width>0);
   };
   const label=rects(dd.previousElementSibling.firstChild),text=dd.firstChild;
   const ending=rects(text,text.data.indexOf('이용 가능'));
   return {label:label.length,ending:ending.length,separate:label[0].right<dd.getBoundingClientRect().left};
  });
  assert.deepEqual(geometry,{label:1,ending:1,separate:true});
 }
 await page.setViewportSize({width:1440,height:900});
 assert.equal(await info.getByRole('link',{name:'제작자에게 문의하기'}).count(),0);

 const publicPage=listener.page;
 await publicPage.goto(base+'/#song/one');
 const inquiry=publicPage.locator('.song-credit-card').getByRole('link',{name:'제작자에게 문의하기'});
 assert.equal(await inquiry.getAttribute('href'),'#dm/producer');
 await fixture({clearCalls:true});
 const peerResponse=publicPage.waitForResponse(response=>new URL(response.url()).pathname==='/api/dm/producer');
 await inquiry.tap();
 assert.equal((await (await peerResponse).json()).peer.user_id,'owner');
 await publicPage.locator('#chat-compose').waitFor();
 assert.equal((await fixture()).calls.some(call=>call.method==='POST'&&call.path.startsWith('/api/dm/')),false);

 await guest.page.goto(base+'/#song/one');
 await guest.page.getByRole('link',{name:'제작자에게 문의하기'}).click();
 await guest.page.waitForURL('**/#dm/producer');
 await guest.page.locator('#main').getByText(/로그인/,{exact:false}).first().waitFor();

 for(const p of [page,publicPage]){
  await p.goto(base+'/#search');
  const filter=p.getByRole('checkbox',{name:'상업적 이용 가능'});
  await filter.waitFor();assert.equal(await filter.isChecked(),false);
  assert.equal(await p.locator('.search-type-row').evaluate(row=>{
   const filter=row.querySelector('label').getBoundingClientRect(),tabs=row.querySelector('nav').getBoundingClientRect();
   return filter.left>=tabs.right&&Math.abs((filter.top+filter.bottom-tabs.top-tabs.bottom)/2)<3&&document.documentElement.scrollWidth<=innerWidth+1;
  }),true);
  await filter.check();await p.waitForURL(/commercial=1/);
  await p.locator('#search-result-items').getByText(expectedTitle,{exact:true}).waitFor();
  assert.equal(await p.locator('.song-license-inquiry').count(),0);
  assert.doesNotMatch(await p.locator('#search-result-items').innerText(),/상업적 이용|이용허락/);
  await p.locator('.search-type-tabs').getByRole('link',{name:/커버곡/}).click();
  await p.waitForURL(/type=covers/);
  await p.waitForFunction(()=>document.querySelector('[data-search-commercial]')?.disabled);
  assert.equal(await filter.isChecked(),false);
  await p.goto(base+'/#search/'+encodeURIComponent('무료 BGM '+expectedTitle));
  await p.waitForFunction(()=>document.querySelector('[data-search-commercial]')?.checked);
  await p.locator('#search-result-items').getByText(expectedTitle,{exact:true}).waitFor();
  await filter.uncheck();await p.waitForURL(/commercial=0/);
  await p.waitForFunction(()=>document.querySelector('[data-search-commercial]')?.checked===false);
  assert.equal(await filter.isChecked(),false);
 }
 await goto(page,'manage/one');await openSection(page,6);
 assert.equal(await promo.isChecked(),promoState);
 await setting.uncheck();await submit(page).click();await waitText(fieldState(page),/저장했습니다/);
 assert.equal(await promo.isChecked(),promoState);
 await publicPage.goto(base+'/#song/one');await publicPage.locator('.song-credit-card h3').getByText('곡 정보').waitFor();
 assert.doesNotMatch(await publicPage.locator('.song-credit-card').innerText(),/음원 이용허락|상업적 이용|문의하기/);
 for(const choice of [!promoState,promoState]){
  await goto(page,'manage/one');await openSection(page,6);
  await promo.setChecked(choice);await submit(page).click();await waitText(fieldState(page),/저장했습니다/);
  await page.goto(base+'/#song/one');
  assert.equal(await info.locator('dd').last().innerText(),choice?'동의':'미동의');
  assert.doesNotMatch(await info.innerText(),/음원 이용허락/);
 }
 await publicPage.goto(base+'/#search/'+encodeURIComponent('Free Commercial Music '+expectedTitle));
 await publicPage.waitForFunction(()=>document.querySelector('[data-search-commercial]')?.checked);
 assert.equal(await publicPage.locator('#search-result-items').getByText(expectedTitle,{exact:true}).count(),0);
 assert.deepEqual(owner.errors,[]);
 assert.deepEqual(listener.errors,[]);
});

test('mobile registration validates consent and saves the optional settings',async t=>{
 const desktop=await chromium.launch(chromiumOptions),iphone=await webkit.launch();
 t.after(async()=>{await Promise.all([desktop.close(),iphone.close()]);});
 const mobile=await session(desktop,{...devices['Pixel 7'],viewport:{width:390,height:844},reducedMotion:'reduce'});
 const editor=await session(iphone,{...devices['iPhone 13'],reducedMotion:'reduce'});
 t.after(async()=>{await Promise.all([mobile.context.close(),editor.context.close()]);});
 const page=mobile.page;
 await goto(page,'upload');
 await chooseAudio(page);await crop(page);
 const title='모바일 등록 동의 검증곡';
 await input(page,'title').fill(title);
 await page.locator('#lyrics-mode').selectOption('no_lyrics');
 await page.locator('[data-classification="genre"] summary').tap();
 await page.locator('[data-recommend="Pop"]').tap();
 await page.locator('label:has([data-ai-none])').tap();

 await fixture({clearCalls:true});
 await submit(page).tap();await waitText(errors(page),/동의/);
 assert.equal(await page.evaluate(()=>document.activeElement.name),'upload_consent_version');
 assert.equal((await fixture()).calls.some(call=>call.path==='/api/uploads'),false);
 const rights=page.getByRole('checkbox',{name:'음원 이용허락 및 등록 동의 (필수)'});
 const promo=page.getByRole('checkbox',{name:'내 음악을 더 많은 사람에게 알리기 (선택)'});
 const commercial=page.getByRole('checkbox',{name:'상업적 이용 가능 (선택)'});
 assert.equal(await promo.isChecked(),false);
 assert.equal(await commercial.isChecked(),false);
 await page.getByRole('checkbox',{name:'모두 동의'}).tap();
 assert.equal(await rights.isChecked(),true);
 assert.equal(await promo.isChecked(),true);
 assert.equal(await commercial.isChecked(),true);
 const toggle=page.getByRole('button',{name:'상세보기 상업적 이용 가능'});
 await toggle.tap();await toggle.tap();
 assert.equal(await commercial.isChecked(),true);
 await submit(page).tap();await page.waitForURL('**/#studio');
 let snapshot=await fixture();
 const track=snapshot.tracks.find(row=>row.title===title);
 assert.equal(track.status,'queued');
 assert.equal(track.karaoke_terms,ORIGINAL_UPLOAD_TERMS_VERSION);
 assert.equal(track.allow_commercial_use,1);
 const event=snapshot.promo.find(row=>row.track_id===track.id);
 assert.equal(event.promo_consent,1);

 const edit=editor.page;
 await goto(edit,'manage/'+track.id);await openSection(edit,6);
 assert.equal(await input(edit,'upload_consent_version').count(),0);
 assert.equal(await edit.locator('[data-studio-promo]').isChecked(),true);
 assert.equal(await input(edit,'allow_commercial_use').isChecked(),true);
 const editToggle=edit.getByRole('button',{name:'상세보기 내 음악을 더 많은 사람에게 알리기'});
 await editToggle.tap();await editToggle.tap();
 assert.equal(await submit(edit).isDisabled(),true);
 await input(edit,'allow_commercial_use').uncheck();
 await submit(edit).tap();await waitText(fieldState(edit),/저장했습니다/);
 await edit.reload();await edit.locator('#track-edit-form').waitFor();
 assert.equal(await input(edit,'allow_commercial_use').isChecked(),false);
 assert.equal(await edit.locator('[data-studio-promo]').isChecked(),true);
 snapshot=await fixture();
 assert.deepEqual(snapshot.promo.filter(row=>row.track_id===track.id),[event]);
 assert.deepEqual(mobile.errors,[]);
 assert.deepEqual(editor.errors,[]);
});
