import {nicknameContext} from './nickname-context.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('../dist/actions.js',import.meta.url),'utf8').split('function bindForms(')[0];
test('each upload guide action has a numbered location in a shipped WebP capture',()=>{
 const guide=readFileSync(new URL('../dist/upload-guide.js',import.meta.url),'utf8');
 const {steps,screens}=vm.runInNewContext(guide+';({steps:uploadGuideSteps,screens:uploadGuideScreens})');
 assert.equal(steps.length,6);
 for(const {groups} of steps){
  let next=1;
  for(const {images,actions,start=1} of groups){
   assert.equal(start,next);
   const shot=screens[images];
   assert.ok(shot.alt.length>0);
   for(const {name,width,height,marks} of [shot,shot.wide].filter(Boolean)){
    const bytes=readFileSync(new URL('../dist/assets/upload-guide/'+name+'.webp',import.meta.url));
    assert.equal(bytes.toString('ascii',0,4),'RIFF');
    assert.equal(bytes.toString('ascii',8,12),'WEBP');
    assert.ok(width>0&&height>0);
    assert.deepEqual(Array.from(marks,([number])=>number),Array.from({length:actions.length},(_,i)=>start+i));
    for(const [,y] of marks)assert.ok(y>0&&y<100);
   }
   next+=actions.length;
  }
 }
});
function harness(){
 const mainError={textContent:'',scrollIntoView(){}},hiddenError={textContent:''},status={textContent:''},bar={removeAttribute(){delete this.value;}},panel={hidden:true,dataset:{},querySelector:s=>s==='p'?status:bar};
 const button={innerHTML:'음원 업로드',disabled:false,attrs:{},setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){delete this.attrs[k];}};
 const form={querySelector(s){if(s===':scope > .form-error')return mainError;if(s==='.form-error')return hiddenError;if(s==='.upload-progress')return panel;if(s.startsWith('button'))return button;},addEventListener(){}};
 const context=nicknameContext({$:()=>null,FormData:class{},window:{addEventListener(){},removeEventListener(){}},toast(){},setTimeout});vm.runInContext(code,context);
 return {context,form,button,mainError,hiddenError,status,panel};
}
test('upload feedback is immediate, prevents double submits and exposes errors outside hidden lyrics editor',async()=>{
 const h=harness();let reject,calls=0;const pending=new Promise((_,r)=>reject=r),submit=h.context.busyForm(h.form,()=>{calls++;return pending;});
 const event={preventDefault(){},submitter:h.button};const work=submit(event);assert.equal(h.button.disabled,true);assert.equal(h.panel.hidden,false);assert.match(h.status.textContent,/확인/);
 await submit(event);assert.equal(calls,1);reject(Error('가사 입력을 확인해주세요.'));await work;
 assert.equal(h.mainError.textContent,'가사 입력을 확인해주세요.');assert.equal(h.hiddenError.textContent,'');assert.equal(h.panel.dataset.state,'error');assert.equal(h.button.disabled,false);assert.equal(h.button.innerHTML,'음원 업로드');
 let retry=0;await h.context.busyForm(h.form,async()=>{retry++;})(event);assert.equal(retry,1);
});
test('an actual submit button is disabled instead of a nested lyric-result button',async()=>{
 const h=harness();let finish;const work=h.context.busyForm(h.form,()=>new Promise(r=>finish=r))({preventDefault(){}});assert.equal(h.button.disabled,true);finish();await work;assert.equal(h.button.disabled,false);
});

test('a no-lyrics upload omits a custom MR while switching back preserves the selected file',()=>{
 const source=readFileSync(new URL('../dist/studio.js',import.meta.url),'utf8');
 const binding=source.slice(source.indexOf('function bindUploadBackingTrack('),source.indexOf('function uploadHTML('));
 const context=vm.createContext({});vm.runInContext(binding,context);
 let change;
 const mode={value:'auto',addEventListener(event,handler){assert.equal(event,'change');change=handler;}};
 const selected=new File(['local backing track'],'backing.wav'),file={files:[selected],disabled:false};
 const automatic={hidden:false},noLyrics={hidden:true},field={hidden:false};
 const elements={'#lyrics-mode':mode,'[name="initial_mr"]':file,'[data-mr-auto-note]':automatic,'[data-mr-no-lyrics-note]':noLyrics,'[data-mr-upload-field]':field};
 context.bindUploadBackingTrack({querySelector:selector=>elements[selector]});
 for(const value of ['no_lyrics','later','no_lyrics','auto','synced']){
  mode.value=value;change();
  assert.equal(file.disabled,value==='no_lyrics');
  assert.equal(field.hidden,value==='no_lyrics');
  assert.equal(automatic.hidden,value==='no_lyrics');
  assert.equal(noLyrics.hidden,value!=='no_lyrics');
  assert.equal(file.files[0],selected);
 }
});
