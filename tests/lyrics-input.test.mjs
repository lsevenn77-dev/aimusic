import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import * as AifectLyrics from '../shared/lyrics.js';
import * as AifectAlignment from '../shared/alignment.js';

function input(value=''){
 return {value,selectionStart:value.length,selectionEnd:value.length,selectionDirection:'none',listeners:{},dataset:{},children:[],isConnected:true,
  setSelectionRange(start,end,direction){this.selectionStart=start;this.selectionEnd=end;this.selectionDirection=direction;},
  addEventListener(name,handler){this.listeners[name]=handler;},setCustomValidity(message){this.validationMessage=message;},removeAttribute(){},dispatchEvent(e){this['on'+e.type]?.(e);},matches(selector){return selector==='.lyric-text-input';}};
}
function editor(initial=''){
 const elements=new Map();
 for(const id of ['lyrics-editor','lyrics-source','lyrics-audio','lyrics-rows','lyrics-editor-error','lyrics-mode','lyrics-build','lyrics-file','lyrics-preview-play','lyrics-preview-seek','lyrics-stamp-next','auto-lyrics-editor','auto-lyrics-source','auto-lyrics-language','alignment-error','alignment-status','auto-lyrics-file','lyrics-cleanup-note'])elements.set('#'+id,input());
 elements.get('#lyrics-editor').dataset.duration='1200';
 elements.get('#auto-lyrics-editor').dataset.job='null';elements.get('#auto-lyrics-editor').dataset.track='';
 elements.set('#auto-lyrics-source',input(initial));elements.get('#auto-lyrics-language').value='ko';
 elements.set('#lyrics-edit-body',input());elements.set('#auto-lyrics-filename',input());elements.set('#auto-lyric-count',input());elements.get('#lyrics-audio').pause=()=>{};
 for(const selector of ['[data-lyrics-note="no_lyrics"]','[data-lyrics-note="later"]','[data-lyrics-manual-help]'])elements.set(selector,input());
 const c=vm.createContext({AifectLyrics,AifectAlignment,audio:{addEventListener(){}},$:selector=>elements.get(selector)||null,esc:s=>s,setTimeout,clearTimeout,FormData,TextDecoder,Event});
 for(const file of ['alignment.js','lyrics.js'])vm.runInContext(readFileSync(new URL('../dist/'+file,import.meta.url),'utf8'),c);
 c.bindLyricsEditor();return {c,elements,auto:elements.get('#auto-lyrics-source'),manual:elements.get('#lyrics-source')};
}
function setValue(el,value){el.value=value;el.selectionStart=value.length;el.selectionEnd=value.length;}

test('moving focus from lyrics to the retry button leaves the touch target in place',()=>{
 const {auto,elements}=editor('첫 구절');let renders=0;
 Object.defineProperty(elements.get('#alignment-status'),'innerHTML',{set(){renders++;}});
 auto.listeners.blur?.();assert.equal(renders,0);
});

test('counter excludes notes and empty rows, and validation selects the actual long source line',()=>{
 const e=editor(),bad='가'.repeat(301),value='[Verse]\n\n실제 첫 줄\n(Bridge)\n'+bad;
 setValue(e.auto,value);e.auto.oninput({isComposing:false});
 assert.match(e.elements.get('#auto-lyric-count').textContent,/실제 가사 2 \/ 200줄/);
 const fd=new FormData();fd.set('lyrics_mode','auto');
 assert.throws(()=>e.c.applyLyrics(fd),/5번째 줄이 300자를/);
 assert.equal(e.auto.value,value);assert.equal(value.slice(e.auto.selectionStart,e.auto.selectionEnd),bad);
});

test('pending TXT and LRC imports respect the most recent file, edit and lyrics mode',async()=>{
 const {elements,auto,manual}=editor(),mode=elements.get('#lyrics-mode'),filename=elements.get('#auto-lyrics-filename');
 const txt=elements.get('#auto-lyrics-file'),lrc=elements.get('#lyrics-file');
 const choose=(picker,file)=>picker.onchange({target:{files:[file]}});
 const select=value=>{mode.value=value;mode.onchange();};
 const delayed={name:'slow.txt',size:12};
 let release;
 delayed.arrayBuffer=()=>new Promise(resolve=>{release=text=>resolve(new TextEncoder().encode(text));});
 select('auto');
 const first=choose(txt,delayed);
 await choose(txt,new File(['마지막 가사'],'last.txt'));
 release('첫 가사');await first;
 assert.equal(auto.value,'마지막 가사');assert.equal(filename.textContent,'last.txt');
 await choose(txt,new File([new Uint8Array([255])],'invalid.txt'));
 assert.equal(auto.value,'마지막 가사');assert.equal(filename.hidden,false);assert.equal(filename.textContent,'last.txt');
 const typing=choose(txt,delayed);
 auto.value='직접 수정';auto.oninput({isComposing:false});
 release('오래된 결과');await typing;assert.equal(auto.value,'직접 수정');
 select('synced');
 await choose(lrc,new File(['[00:01]보존할 가사'],'first.lrc'));
 const previousRows=elements.get('#lyrics-rows').innerHTML;
 await choose(lrc,new File(['[99:99]잘못된 시간'],'invalid.lrc'));
 assert.equal(manual.value,'[00:01]보존할 가사');assert.equal(elements.get('#lyrics-rows').innerHTML,previousRows);
 const reading=choose(lrc,delayed);
 select('no_lyrics');release('[00:02]다른 가사');await reading;
 assert.equal(mode.value,'no_lyrics');assert.equal(manual.value,'[00:01]보존할 가사');
});

test('auto editor preserves source annotations and reports the exclusion used for alignment',async()=>{
 const e=editor('[male]\n첫 가사'),source=e.auto;assert.equal(source.value,'[male]\n첫 가사');
 setValue(source,'첫 [female][기타]가사\n[Chorus]다음 가사');source.oninput({isComposing:false});
 assert.match(source.value,/\[female\]/);assert.match(e.elements.get('#lyrics-cleanup-note').textContent,/3개/);
 setValue(source,'[Guitar Solo]\n첫 가사');source.listeners.paste();await new Promise(resolve=>setTimeout(resolve,5));
 const fd=new FormData();fd.set('lyrics_mode','auto');e.c.applyLyrics(fd);
 assert.equal(fd.get('lyrics_source'),source.value);assert.equal(AifectAlignment.plainLyrics(source.value),'첫 가사');
});

test('both source editors keep Korean composition and the direct LRC as entered',()=>{
 const e=editor();
 for(const source of [e.auto,e.manual]){
  setValue(source,'앞 [남성]뒤');source.oninput({isComposing:true});source.listeners.compositionend();assert.equal(source.value,'앞 [남성]뒤');
  setValue(source,'[00:12.500][male]안녕 [기타]');source.oninput({isComposing:false});assert.equal(source.value,'[00:12.500][male]안녕 [기타]');
 }
 const fd=new FormData();fd.set('lyrics_mode','auto');assert.throws(()=>e.c.applyLyrics(fd),/LRC/);
});

test('editing an individual lyric row clears annotations without rebuilding and discarding row edits',()=>{
 const e=editor(),row=input('나의 [male]노래'),box=e.elements.get('#lyrics-rows');
 box.listeners.input({target:row,isComposing:false});assert.equal(row.value,'나의 노래');assert.equal(row.selectionStart,5);
 setValue(row,'나의 [female]노래');box.listeners.input({target:row,isComposing:true});assert.equal(row.value,'나의 [female]노래');
 box.listeners.compositionend({target:row});assert.equal(row.value,'나의 노래');assert.equal(vm.runInContext('lyricEditor.dirty',e.c),false);
});

test('lyrics mode changes keep draft text and show only the relevant guidance and required fields',()=>{
 const e=editor('입력해 둔 자동 싱크 가사'),mode=e.elements.get('#lyrics-mode');
 e.elements.get('#lyrics-editor').dataset.track='';
 e.manual.value='[00:01]입력해 둔 직접 싱크 가사';
 for(const selected of ['synced','no_lyrics','later','auto']){
  e.auto.setCustomValidity('자동 싱크 오류');e.manual.setCustomValidity('직접 싱크 오류');
  mode.value=selected;mode.onchange();
  assert.equal(e.auto.required,selected==='auto');
  assert.equal(e.manual.required,selected==='synced');
  assert.equal(e.auto.disabled,selected!=='auto');assert.equal(e.manual.disabled,selected!=='synced');
  if(e.auto.disabled)assert.equal(e.auto.validationMessage,'');
  if(e.manual.disabled)assert.equal(e.manual.validationMessage,'');
  assert.equal(e.elements.get('[data-lyrics-manual-help]').hidden,selected!=='synced');
  assert.equal(e.elements.get('[data-lyrics-note="no_lyrics"]').hidden,selected!=='no_lyrics');
  assert.equal(e.elements.get('[data-lyrics-note="later"]').hidden,selected!=='later');
  e.elements.get('#lyrics-audio').onerror();
  assert.equal(Boolean(e.elements.get('#lyrics-editor-error').textContent),selected==='synced');
  assert.equal(e.auto.value,'입력해 둔 자동 싱크 가사');
  assert.equal(e.manual.value,'[00:01]입력해 둔 직접 싱크 가사');
 }
});
