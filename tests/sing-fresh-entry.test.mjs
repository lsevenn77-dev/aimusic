import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

test('normal singing skips saved audio and only explicit draft links restore review',async()=>{
 for(const query of ['mode=solo','mode=duet&part=female','duet=partner']){
  for(const resume of [false,true]){
   const calls=[];
   const c=vm.createContext({document:{addEventListener(){}},window:{addEventListener(){},AifectKaraoke:{restoreVocalMix:()=>({})}},Float32Array,Blob,
    updateTransport(){},renderSingPanel(){},renderDuetGuide(){},drawLyrics(){},singingKey:()=>0,
    setSingStatus(){},record(op,key){calls.push(op);return {key,id:'one',owner:'user',samples:new Float32Array(2),rate:32000,updated:123};}});
   for(const file of ['karaoke','sing-drafts'])vm.runInContext(readFileSync(new URL('../dist/'+file+'.js',import.meta.url),'utf8'),c);
   const data=await c.loadSingRoute('one',new URLSearchParams(query+(resume?'&draft=1':'')),async()=>({track:{id:'one'},duet:query.startsWith('duet=')?{parent_id:'partner'}:null}));
   c.take={data,id:'one',owner:'user',state:'loading',cursor:0,mode:data.mode,part:data.part,parent:data.duet?.parent_id,ctx:{createBuffer:()=>({duration:1,copyToChannel(){}})}};
   vm.runInContext('sing=take;draftOp=record;updateTransport=renderSingPanel=renderDuetGuide=drawLyrics=setSingStatus=()=>{}',c);
   await c.restoreSingDraft(c.take);
   assert.equal(c.take.state,resume?'review':'idle');
   assert.equal(Boolean(c.take.voice),resume);
   await c.removeSingDraft(c.take);
   assert.deepEqual(calls,resume?['get','delete']:[]);
  }
 }
});
