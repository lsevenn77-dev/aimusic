import {nicknameContext} from './nickname-context.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import * as AifectCommercialUse from '../shared/commercial-use.js';
import * as AifectLyrics from '../shared/lyrics.js';
import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('../dist/actions.js',import.meta.url),'utf8').split('function bindForms(')[0];
test('upload FAQ searches its titles, answer text and aliases within the selected category',()=>{
 const faq=readFileSync(new URL('../dist/upload-faq.js',import.meta.url),'utf8');
 const find=vm.runInNewContext(faq+';findUploadFaq',{AifectCommercialUse});
 assert.deepEqual([0,1,2,3,4,5,6].map(category=>find(category,'').length),[33,5,4,9,3,9,3]);
 for(const [category,query,title] of [
  [0,'음원은어떻게 등록하나요','음원은 어떻게 등록하나요?'],
  [0,'업로드 가이드','음원은 어떻게 등록하나요?'],
  [1,'fLaC','어떤 음원 파일을 등록할 수 있나요?'],
  [1,'업로드한도','한 달에 몇 곡까지 등록할 수 있나요?'],
  [1,'사진','커버 이미지는 어떻게 등록하나요?'],
  [2,'수노','AI 도구를 여러 개 사용했다면 어떻게 하나요?'],
  [5,'ＳＵＮＯ','무료 AI 서비스로 만든 음악도 등록할 수 있나요?'],
  [5,'무료   플랜','무료 AI 서비스로 만든 음악도 등록할 수 있나요?'],
  [5,'저작권','음원을 등록하면 저작권이 아이팩트로 넘어가나요?'],
  [5,'상업적 이용','무료 상업적 이용 허용은 무엇인가요?'],
  [3,'MR','노래방 반주(MR)를 따로 준비해야 하나요?'],
  [3,'가사 오류','가사 등록에 실패하면 어떻게 하나요?'],
  [3,'싱크실패','가사 등록에 실패하면 어떻게 하나요?'],
  [3,'재등록','가사 등록에 실패하면 어떻게 하나요?'],
  [4,'AI가수','아티스트를 반드시 등록해야 하나요?'],
 ])assert.ok(find(category,query).some(item=>item.question===title),query);
 assert.equal(find(1,'suno').length,0);
 assert.equal(find(0,'일치할 수 없는 검색어').length,0);
});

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

test('upload disables MR without timed lyrics and preserves file selection when switching back',()=>{
 const source=readFileSync(new URL('../dist/studio.js',import.meta.url),'utf8');
 const binding=source.slice(source.indexOf('function bindUploadBackingTrack('),source.indexOf('function uploadHTML('));
 const context=vm.createContext({AifectLyrics,lyricEditor:null});vm.runInContext(binding,context);
 let change;
 const mode={value:'auto',addEventListener(event,handler){assert.equal(event,'change');change=handler;}};
 const selected=new File(['local backing track'],'backing.wav'),file={files:[selected],disabled:false};
 const automatic={hidden:false},noLyrics={hidden:true},field={hidden:false};
 const elements={'#lyrics-mode':mode,'[name="initial_mr"]':file,'[data-mr-auto-note]':automatic,'[data-mr-no-lyrics-note]':noLyrics,'[data-mr-upload-field]':field};
 context.bindUploadBackingTrack({querySelector:selector=>elements[selector],querySelectorAll:()=>[{value:'[00:01]유효한 가사'}]});
 for(const value of ['no_lyrics','later','no_lyrics','auto','synced']){
  mode.value=value;change();
  assert.equal(file.disabled,value!=='synced');
  assert.equal(field.hidden,value!=='synced');
  assert.equal(automatic.hidden,value!=='synced');
  assert.equal(noLyrics.hidden,value==='synced');
  assert.equal(file.files[0],selected);
 }
});
