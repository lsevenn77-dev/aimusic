import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

function editor(width=1600,height=900){
 const dialogs=[],draws=[],closed=[];
 const sandbox=vm.createContext({File,Blob,URL,decodeUploadImage:async()=>({width,height,close:()=>closed.push(true)}),getComputedStyle:()=>({backgroundColor:'#101820'}),optimizedImages:new WeakMap(),compatibleImages:new WeakMap(),uploadCanvasFile:async()=>new File(['webp'],'album.webp',{type:'image/webp'}),document:{addEventListener(){},querySelectorAll:()=>[],body:{append(){}},createElement(tag){
  if(tag==='canvas'){
   let source;
   return {getContext:()=>({drawImage(image){source=image;},getImageData(){if(!source.pixels)throw new Error('No sample pixels');return {data:source.pixels};}})};
  }
  const nodes=new Map(),canvas={getContext:()=>({setTransform(){},fillRect(){},clearRect(){},drawImage(...args){draws.push(args.slice(1));}}),toBlob(cb){cb(new Blob(['encoded'],{type:'image/webp'}));},getBoundingClientRect:()=>({width:400}),setPointerCapture(){}};
  const dialog={setAttribute(){},showModal(){},close(){},remove(){},querySelector(sel){if(sel==='canvas')return canvas;if(!nodes.has(sel))nodes.set(sel,{});return nodes.get(sel);}};dialogs.push(dialog);return dialog;
 }}});
 vm.runInContext(readFileSync(new URL('../dist/album-artwork.js',import.meta.url),'utf8'),sandbox);
 vm.runInContext(readFileSync(new URL('../dist/image-crop.js',import.meta.url),'utf8'),sandbox);
 return {sandbox,dialogs,draws,closed,file:new File(['fixture'],'photo.png',{type:'image/png'})};
}
const flush=()=>new Promise(r=>setImmediate(r));
test('measured square coverage applies only to the verified artwork version and size',()=>{
 const {verifiedAlbumCrop}=editor().sandbox;
 const path='https://example.test/media/97eec470-d459-438d-b015-162eec664f83/cover';
 const v='d0390f8b-2edc-4e2e-bfe1-f8d9b10eef31';
 assert.deepEqual({...verifiedAlbumCrop(path+'?artwork=track&v='+v,1448,1448)},{x:57,y:58,width:1337,height:1337});
 assert.equal(verifiedAlbumCrop(path+'?v=replacement',1448,1448),null);
 assert.equal(verifiedAlbumCrop(path+'?v='+v,1448,1447),null);
 assert.equal(verifiedAlbumCrop(path+'?artwork=track',1448,1448),null);
 assert.equal(verifiedAlbumCrop('https://example.test/media/another/cover?v='+v,1448,1448),null);
});
test('cancelling a replacement picker preserves the open album editor and its framing',async()=>{
 const h=editor(),pending=h.sandbox.cropPhotoEditor(h.file,{album:true});
 let settled=false;pending.then(()=>{settled=true;},()=>{settled=true;});
 await flush();const d=h.dialogs[0],picker=d.querySelector('[type=file]'),slider=d.querySelector('[type=range]'),canvas=d.querySelector('canvas');
 slider.value=1.7;slider.oninput();
 canvas.onkeydown({key:'ArrowRight',shiftKey:true,preventDefault(){}});
 canvas.onkeydown({key:'ArrowUp',preventDefault(){}});
 const framing=[...h.draws.at(-1)],zoom=slider.value,drawCount=h.draws.length;
 for(const files of [[],[h.file]]){
  picker.files=files;let stopped=false;
  d.oncancel({target:picker,preventDefault(){},stopPropagation(){stopped=true;}});
  await flush();
  assert.equal(settled,false);assert.equal(h.closed.length,0);assert.equal(stopped,true);
  assert.equal(slider.value,zoom);assert.deepEqual(h.draws.at(-1),framing);assert.equal(h.draws.length,drawCount);
 }
 picker.files=[];await picker.onchange();
 assert.equal(settled,false);assert.equal(h.closed.length,0);assert.deepEqual(h.draws.at(-1),framing);
 d.querySelector('[data-crop-save]').onclick();const saved=await pending;
 const reopened=h.sandbox.cropPhotoEditor(saved,{album:true});await flush();const next=h.dialogs[1];
 assert.equal(next.querySelector('[type=range]').value,zoom);assert.deepEqual(h.draws.at(-1),framing);
 let prevented=false;next.oncancel({target:next,preventDefault(){prevented=true;}});
 await assert.rejects(reopened,{name:'AbortError'});assert.equal(prevented,true);
});
test('album framing fills the square, reopens the confirmed crop, and ignores an older replacement',async()=>{
 const h=editor(),original=h.file,seen=[];let finishLate;
 const decode=async f=>{seen.push(f);if(f.name==='slow.png')return new Promise(resolve=>finishLate=()=>resolve({width:30,height:30,close(){}}));return {width:f===original?2800:600,height:f===original?1400:1200,close(){}};};
 const options={album:true,decodeFile:decode};
 const first=h.sandbox.cropPhotoEditor(original,options);await flush();const d=h.dialogs[0];
 const slider=d.querySelector('[type=range]');slider.value=.5;slider.oninput();
 assert.equal(Number(slider.value),1);assert.equal(d.querySelector('canvas').width,1400);
 const fitted=h.draws.at(-1);assert.deepEqual(fitted,[0,0,2800,1400,-400,0,1600,800]);
 d.querySelector('[data-crop-full]').onclick();
 assert.equal(Number(slider.value),.5);assert.deepEqual(h.draws.at(-1),[0,0,2800,1400,0,200,800,400]);
 d.querySelector('[data-crop-fit]').onclick();
 assert.deepEqual(h.draws.at(-1),fitted);
 d.querySelector('[data-crop-save]').onclick();const selected=await first;
 const again=h.sandbox.cropPhotoEditor(selected,options);await flush();const next=h.dialogs[1];
 assert.equal(seen.at(-1),original);assert.deepEqual(h.draws.at(-1),fitted);
 const picker=next.querySelector('[type=file]');picker.files=[new File(['a'],'slow.png')];const late=picker.onchange();
 picker.files=[new File(['b'],'portrait.png')];await picker.onchange();finishLate();await late;
 next.querySelector('[data-crop-fit]').onclick();assert.deepEqual(h.draws.at(-1),[0,0,600,1200,0,-400,800,1600]);assert.equal(next.querySelector('canvas').width,600);
 next.querySelector('[data-crop-cancel]').onclick();await assert.rejects(again,{name:'AbortError'});
 const third=h.sandbox.cropPhotoEditor(selected,options);await flush();assert.equal(seen.at(-1),original);assert.deepEqual(h.draws.at(-1),fitted);
 h.dialogs[2].querySelector('[data-crop-cancel]').onclick();await assert.rejects(third,{name:'AbortError'});
});
test('album crop excludes inset dark margins but accepts ordinary dark and already confirmed art',()=>{
 const {sandbox}=editor();
 function image(width,height,{x=0,y=0,w=width,h=height,on=160}={}){
  const pixels=new Uint8ClampedArray(width*height*4);
  for(let row=0;row<height;row++)for(let col=0;col<width;col++){
   const i=(row*width+col)*4;
   pixels[i]=pixels[i+1]=pixels[i+2]=col>=x&&col<x+w&&row>=y&&row<y+h?on:12;
   pixels[i+3]=255;
  }
  return {width,height,pixels};
 }
 const bounds=img=>({...sandbox.albumContentRect(img,img.width,img.height)});
 assert.deepEqual(bounds(image(100,160,{x:8,y:38,w:84,h:84})),{x:8,y:38,width:84,height:84});
 assert.deepEqual(bounds(image(160,100,{x:38,y:8,w:84,h:84})),{x:38,y:8,width:84,height:84});
 assert.deepEqual(bounds(image(100,160,{on:25})),{x:0,y:0,width:100,height:160});
 assert.deepEqual(bounds(image(100,100,{x:8,y:8,w:84,h:84})),{x:0,y:0,width:100,height:100});
});
test('a failed crop export stays editable, then preserves the actual fallback MIME and filename',async()=>{
 const h=editor(),pending=h.sandbox.cropPhoto(h.file);await flush();
 const d=h.dialogs[0],save=d.querySelector('[data-crop-save]'),canvas=d.querySelector('canvas');
 canvas.toBlob=cb=>cb(null);save.onclick();
 assert.match(d.querySelector('[role=alert]').textContent,/파일로 만들지 못/);
 assert.equal(save.disabled,false);assert.equal(h.closed.length,0);
 canvas.toBlob=cb=>cb(new Blob(['png output'],{type:'image/png'}));save.onclick();
 const result=await pending;assert.equal(result.name,'photo.png');assert.equal(result.type,'image/png');assert.equal(h.closed.length,1);
});
test('round preview fits the entire rectangular photo inside the guide, supports further shrink and exports only the image',async()=>{
 const h=editor(),pending=h.sandbox.cropPhoto(h.file,{shape:'circle'});await flush();const dialog=h.dialogs[0];
 assert.match(dialog.innerHTML,/photo-crop-circle/);dialog.querySelector('[data-crop-fit]').onclick();
 const [x,y,w,height]=h.draws.at(-1);assert.ok(x>=0&&y>=0);assert.ok(Math.abs(Math.hypot(w,height)-800)<.01);
 const slider=dialog.querySelector('[type=range]');assert.ok(Number(slider.min)<1);slider.value=slider.min;slider.oninput();assert.ok(h.draws.at(-1)[2]<=w);
 dialog.querySelector('[data-crop-save]').onclick();const result=await pending;assert.equal(result.type,'image/webp');assert.equal(h.closed.length,1);
 assert.equal(await h.sandbox.cropPhoto(h.file,{shape:'circle'}),result);assert.equal(h.dialogs.length,1);
 const square=h.sandbox.cropPhoto(h.file);await flush();assert.equal(h.dialogs.length,2);assert.doesNotMatch(h.dialogs[1].innerHTML,/class="photo-crop-circle"/);
 h.dialogs[1].querySelector('[data-crop-cancel]').onclick();await assert.rejects(square,/취소/);
});
test('moving a zoomed-out image stays finite and keeps its full image inside the square',async()=>{
 const h=editor(800,800),pending=h.sandbox.cropPhoto(h.file,{shape:'circle'});await flush();const d=h.dialogs[0],slider=d.querySelector('[type=range]'),canvas=d.querySelector('canvas');
 slider.value=.5;slider.oninput();canvas.onpointerdown({pointerId:1,clientX:0,clientY:0});canvas.onpointermove({pointerId:1,clientX:40,clientY:20});
 const [x,y,w,height]=h.draws.at(-1);assert.equal(w,400);assert.equal(height,400);assert.ok(x>200&&x<=400);assert.ok(y>200&&y<=400);
 d.querySelector('[data-crop-cancel]').onclick();await assert.rejects(pending,/취소/);
});
