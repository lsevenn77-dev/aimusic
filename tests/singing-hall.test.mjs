import test from 'node:test';
import assert from 'node:assert/strict';
import {KaraokeHall} from '../shared/karaoke-hall.js';
import {VocalProcessor,renderVocalChannels,recordingPresetMix,defaultVocalMix,presetMix,editVocalMix,restoreVocalMix} from '../shared/vocal-effects.js';

const recording=()=>recordingPresetMix({...defaultVocalMix(),noise:0,tone:0},'karaoke');
const rms=a=>Math.sqrt(a.reduce((t,x)=>t+x*x,0)/a.length);
test('The D/E control is local to singing. Legacy mixes and custom settings survive re-entry',()=>{
 const m=recording();
 assert.equal(m.room,.6);assert.equal(m.size,.65);assert.equal(m.echo,0);
 assert.equal(presetMix(defaultVocalMix(),'karaoke').roomModel,'classic');
 assert.equal(restoreVocalMix({preset:'karaoke',room:.325}).roomModel,'classic');
 const custom=editVocalMix(editVocalMix(editVocalMix(m,'room',.8),'size',.9),'echo',.37);
 const studio=recordingPresetMix(custom,'studio');
 assert.equal(studio.roomModel,'classic');
 const back=recordingPresetMix(restoreVocalMix(JSON.parse(JSON.stringify(studio))),'custom');
 for(const key of ['echo','size','room','roomModel'])assert.equal(back[key],custom[key]);
 assert.equal(back.roomModel,'sing-c');
});
test('stereo singing renders exactly the monitored channels without modifying dry audio',()=>{
 for(const rate of [32000,44100,48000]){
  const x=Float32Array.from({length:rate},(_,i)=>.28*Math.sin(2*Math.PI*i*170/rate)),copy=x.slice();
  const m=recording(),fx=new VocalProcessor(rate,m);
  const [l,r]=renderVocalChannels(x,rate,m);
  assert.deepEqual(x,copy);
  let width=0;
  for(let i=0;i<x.length;i++){
   const y=fx.process(x[i]);
   assert.equal(l[i],Math.fround(y+fx.side));assert.equal(r[i],Math.fround(y-fx.side));
   width+=Math.abs(l[i]-r[i]);
  }
  assert.ok(width>rate*.01);
 }
});
test('echo only, dry bypass, reverb level and decay are independent',()=>{
 const rate=32000,impulse=new Float32Array(rate*2);impulse[0]=.33;
 const fx=overrides=>renderVocalChannels(impulse,rate,{...recording(),...overrides})[0];
 assert.deepEqual(fx({room:0}),impulse);
 const e=fx({room:0,echo:.35});
 assert.equal(e[0],impulse[0]);assert.ok(rms(e.subarray(1200))>0);
 assert.ok(Math.abs(e[7520])<.01,'singing must not add a slap at 235 ms');
 const [classic]=renderVocalChannels(impulse,rate,{...recording(),roomModel:'classic',room:0,echo:.35});
 assert.ok(classic[7520]>.11,'other presets keep their original delay');
 assert.ok(rms(fx({room:.85}).subarray(3000))>rms(fx({room:.2}).subarray(3000))*2);
 assert.ok(rms(fx({size:.95}).subarray(rate/2))>rms(fx({size:.1}).subarray(rate/2))*3);
});
test('live control sweeps keep the stereo signal finite and bounded',()=>{
 const fx=new KaraokeHall(48000);
 for(let i=0;i<144000;i++){
  if(i%8000===0)fx.update(i%16000?.12:1,i%24000?1:0);
  const y=fx.process(i%1029===0?Infinity:Math.sin(i*.03),.3);
  assert.ok(Math.abs(y)+Math.abs(fx.side)<=.985001);
 }
});

test('song echo sweeps from clear D to diffuse E without moving the lead',()=>{
 for(const rate of [32000,44100,48000]){
  const input=new Float32Array(rate);input[0]=.3;
  const samples=[0,.325,.65].map(echo=>{
   const [l,r]=renderVocalChannels(input,rate,{...recording(),echo});
   const side=l.map((x,i)=>(x-r[i])*.5),mid=l.map((x,i)=>(x+r[i])*.5);
   assert.equal(rms(side.subarray(0,Math.round(rate*.035))),0);
   const at=Math.round(rate*.235);
   assert.ok(Math.abs(mid[at])<.01);
   return [l.slice(0,Math.floor(rate*.035)),rms(mid.subarray(Math.floor(rate*.035))),rms(side)];
  });
  for(let i=1;i<samples.length;i++){
   assert.deepEqual(samples[i][0],samples[0][0]);
   for(const j of [1,2])assert.ok(samples[i][j]>samples[i-1][j]*1.05);
  }
 }
});
test('song echo stays on the active custom room after a round trip',()=>{
 const m=editVocalMix(recording(),'echo',.65),classic=presetMix(defaultVocalMix(),'studio');
 const f=new VocalProcessor(48000,classic);
 f.update(restoreVocalMix(JSON.parse(JSON.stringify(m))));
 assert.equal(f.hall.targetEcho,1);
 f.update({...m,echo:.325});assert.equal(f.hall.targetEcho,.5);
 f.update({...m,echo:0});assert.equal(f.hall.targetEcho,0);
 f.update(classic);assert.equal(f.hall,null);
});
