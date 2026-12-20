import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import * as K from '../shared/karaoke-audio.js';

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const worker=read('../shared/vocal-render-worker.js').replace(/^import .*;\r?\n/,'');
const code=read('../dist/video-audio.js');
const context={createBuffer(channels,length,sampleRate){
 assert.equal(channels,1);assert.equal(sampleRate,48000);
 return {length,sampleRate,copyToChannel(samples){this.samples=samples;}};
}};
function fixture(behavior){
 const counts={posts:0,workers:0,terminated:0};
 class Worker {
  constructor(){
   counts.workers++;
   this.scope={postMessage:data=>this.onmessage?.({data})};
   vm.runInNewContext(worker,{...K,self:this.scope,Float32Array});
  }
  postMessage(data){
   counts.posts++;
   if(behavior==='hang')return;
   if(behavior==='error')return this.onerror();
   this.scope.onmessage({data});
  }
  terminate(){counts.terminated++;}
 }
 const {VideoDubVocals,videoTakeSamples}=vm.runInNewContext(code+';({VideoDubVocals,videoTakeSamples})',
  {Worker,AifectKaraoke:K,setTimeout,clearTimeout,DOMException,Float32Array});
 const controller=new AbortController();
 return {fx:new VideoDubVocals(),counts,controller,signal:controller.signal,pcm:videoTakeSamples};
}
function take(line,start,role='a',mute=false){
 const samples=Float32Array.from({length:48000},(_,i)=>mute?0:.16*Math.sin(i*2*Math.PI*230/48000));
 return {line,role,session:1,start,leadMs:80,joined:true,offset:-10,volume:.8,bytes:K.encodeWav([samples],48000),buffer:{}};
}
test('dub | default and reset preserve dry bytes and IDs, preview matches upload after each change',async()=>{
 const {fx,signal,pcm,counts}=fixture(),raw=take('x',100),original=raw.bytes.slice();
 raw.id='old-dry';
 const all=[raw];
 assert.equal(await fx.render(all,signal,context),all);
 assert.equal(counts.posts,0);
 for(const id of ['studio','hall','karaoke']){
  fx.select(id);
  const [wet]=await fx.render(all,signal,context);
  const [upload]=await fx.render(all,signal);
  assert.notDeepEqual(wet.bytes,original);
  assert.deepEqual(wet.buffer.samples,pcm(upload.bytes));
  assert.deepEqual(wet.bytes,upload.bytes);
  assert.equal(upload.bytes.length,original.length);
  assert.equal(upload.id,undefined);
  for(const key of ['line','role','start','leadMs','joined','volume','offset'])assert.equal(wet[key],raw[key]);
 }
 assert.equal(counts.workers,3);
 const [d]=await fx.render(all,signal);d.id='saved-D';
 assert.equal((await fx.render(all,signal))[0].id,'saved-D');
 assert.equal(fx.mix.echo,0);
 fx.change('echo',.65);
 const [e]=await fx.render(all,signal);
 assert.notDeepEqual(e.bytes,d.bytes);
 assert.equal(e.id,undefined);
 assert.equal(fx.mix.roomModel,'sing-c');
 assert.equal(counts.posts,4);
 assert.equal(counts.terminated,counts.workers);
 fx.select('original');
 assert.equal((await fx.render(all,signal))[0].id,'old-dry');
 assert.deepEqual(raw.bytes,original);
});
test('dub | joined lines are a continuous karaoke pass, never share tails with another actor, gap or retake',async()=>{
 const {fx,signal,pcm}=fixture();
 const a=take('first',0),b=take('second',1000,'a',true);
 fx.select('karaoke');fx.change('echo',.5);
 const [wetB,wetA]=await fx.render([b,a],signal);
 const combined=Float32Array.from([...pcm(a.bytes),...pcm(b.bytes)]);
 const reference=K.encodeWav([K.renderVocals(combined,48000,fx.mix)],48000);
 assert.deepEqual(wetA.bytes.subarray(44),reference.subarray(44,44+96000));
 assert.deepEqual(wetB.bytes.subarray(44),reference.subarray(44+96000));
 assert.ok(pcm(wetB.bytes).some(x=>Math.abs(x)>.001));
 for(const separation of [{role:'b'},{start:1200},{session:2}]){
  const other={...b,...separation};
  const [,result]=await fx.render([a,other],signal);
  assert.deepEqual(result.bytes,other.bytes);
 }
});
test('dub | failed processing and closing the recorder stop the worker without returning a dry substitute',async()=>{
 for(const behavior of ['error','hang']){
  const {fx,controller,signal,counts}=fixture(behavior);
  fx.select('karaoke');
  const work=fx.render([take('one',0)],signal);
  if(behavior==='hang')controller.abort();
  await assert.rejects(work,behavior==='hang'?{name:'AbortError'}:/효과/);
  assert.equal(counts.terminated,1);
 }
});
