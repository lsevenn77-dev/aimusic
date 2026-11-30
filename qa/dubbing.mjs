import {chromium,webkit,devices} from 'playwright-core';
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
const project=JSON.parse(await readFile(process.env.SCENE_PARTICIPATION_REPORT||'candidate/participation-final.json','utf8')).dubbing,origin='http://127.0.0.1:'+Number(process.env.SCENE_PORT||4765);
const options=[['desktop',chromium,{channel:'chrome'},{viewport:{width:1440,height:900}}],['mobile',chromium,{channel:'chrome'},{...devices['Pixel 7'],viewport:{width:390,height:844}}],['ios',webkit,{}, {...devices['iPhone 13'],viewport:{width:390,height:844}}]];
const results=[];
for(const [profile,engine,launch,device] of options.filter(a=>a[0]==='ios')){
 const browser=await engine.launch(launch),ctx=await browser.newContext(device);
 await ctx.route(/^https?:\/\/(?!127\.0\.0\.1:)/,r=>r.abort());
 await ctx.addCookies([{url:origin,name:'qa_user',value:'actor2'}]);
 for(const [phase,pid] of Object.entries(project).filter(([key])=>['root','middle','completed'].includes(key))){
  const p=await ctx.newPage(),entry={profile,phase};p.setDefaultTimeout(9000);
  try{
   await p.goto(origin+'/#dubbing/'+pid);await p.locator('.work-listening [data-dubbing-listening-share]').waitFor();
   entry.hasOfflineAudio=await p.evaluate(()=>typeof OfflineAudioContext==='function');
   assert.ok(entry.hasOfflineAudio,'Web Audio must be available');
   const dto=(await(await fetch(origin+'/api/dubbing/projects/'+pid)).json()).project;
   const cues=(await(await fetch(origin+'/api/dubbing/casting/'+pid+'/lines')).json()).lines.filter(l=>l.audioUrl);
   const scene=p.locator('.work-listening [data-listening-scene]'),toggle=scene.locator('.listening-toggle'),range=scene.locator('input[type=range]');
   await toggle.click();await p.waitForFunction(()=>audio.readyState>=2&&audio.currentTime>.12,null,{timeout:12000});
   await toggle.click();await p.waitForFunction(()=>audio.paused);
   entry.kind=await p.evaluate(()=>audio.currentSrc.startsWith('blob:')?'브라우저 합성 WAV':new URL(audio.currentSrc).pathname);
   entry.duration=await p.evaluate(()=>audio.duration);entry.count=dto.scene_photos.length;
   assert.ok(entry.duration>=21.9&&entry.duration<22.1);assert.equal(cues.length,phase==='root'?1:phase==='middle'?2:3);
   const checked=[];
   for(const at of [2.2,4.3,8.2,10.3,14.2]){
    const cue=cues.find(l=>at>=l.start&&at<(l.start+l.duration));
    const expected=cue?.text||'',pic=dto.scene_photos[Math.floor(at/5)%dto.scene_photos.length].url;
    await range.evaluate((el,pos)=>{el.value=String(pos);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));},at);
    await p.waitForFunction(({at,expected,pic})=>{const root=document.querySelector('.work-listening [data-listening-scene]'),layer=root.querySelector('[data-scene-layer]:last-child img:last-child');return Math.abs(audio.currentTime-at)<.12&&root.querySelector('.listening-caption').textContent===expected&&layer.getAttribute('src')===pic&&layer.naturalWidth>0;},{at,expected,pic});
    checked.push({at,dialogue:!!expected,photo:Math.floor(at/5)%dto.scene_photos.length+1});
   }
   entry.cues=checked;entry.apiFinal=!!dto.recording?.final?.audioUrl;
  }catch(error){entry.error=String(error.message);entry.notice=await p.locator('#toast').allTextContents().catch(()=>[]);entry.when=await p.evaluate(()=>({time:audio.currentTime,caption:document.querySelector('.listening-caption')?.textContent})).catch(()=>null);process.exitCode=1;}
  finally{results.push(entry);console.log(JSON.stringify(entry));await p.close();}
 }
 await browser.close();
}
await writeFile('candidate/dubbing-media.json',JSON.stringify(results,null,2));
