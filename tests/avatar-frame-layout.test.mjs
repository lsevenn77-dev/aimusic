import {nicknameContext} from './nickname-context.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import * as AifectPlayer from '../shared/player.js';

function display({legacy=true,preview=false,paid=true,canvas=false,frameKey='frame_aurora_ring',lookup}={}){
 let timeout,interval,resize,overlay=null,effect=null,stamp=100000;
 const properties=new Map(),classes=new Set(canvas?['profile-frame-canvas']:[]),events={};
 const item=AifectPlayer.PLAYER_ITEMS[paid?frameKey:'crew-outline'];
 const legacyImage={className:'player-frame-artwork',src:item.display.overlay,isConnected:true,closest:()=>null,
  getAttribute(k){return this[k];},after(el){effect=el;},remove(){this.isConnected=false;}};
 const host={classList:{add:c=>classes.add(c),contains:c=>classes.has(c),toggle(){}},style:{setProperty:(k,v)=>properties.set(k,v)},
  querySelector:s=>thisHostImages().find(image=>s.includes(image.className.split(' ')[0]))||null,
  querySelectorAll:()=>thisHostImages(),append(el){overlay=el;}};
 const thisHostImages=()=>[...(legacy&&legacyImage.isConnected?[legacyImage]:[]),...(overlay?[overlay]:[])];
 const img={isConnected:true,parentElement:host,dataset:{avatarProfile:'person'},offsetLeft:7,offsetTop:9,offsetWidth:88,offsetHeight:88,closest:()=>preview?{}:null,getBoundingClientRect(){throw Error('visual transforms must not enter local frame geometry');}};
 const create=()=>({isConnected:true,closest:()=>null,getAttribute(k){return this[k];},setAttribute(k,v){this[k]=v;},after(el){effect=el;},remove(){if(this===effect)effect=null;else overlay=null;}});
 const document={documentElement:{},hidden:false,querySelectorAll:s=>s==='img[data-avatar-profile]'?[img]:[],querySelector:()=>null,createElement:create,addEventListener:(name,fn)=>events[name]=fn};
 const c=nicknameContext({AifectPlayer,document,me:{id:'uid',profile_id:'person'},playerFrameURL:()=>'',window:{addEventListener:(name,fn)=>events[name]=fn},MutationObserver:class{observe(){}},IntersectionObserver:class{constructor(fn){this.notify=fn;}observe(target){this.notify([{target,isIntersecting:true}]);}unobserve(){}},ResizeObserver:class{constructor(fn){resize=fn;}observe(){}unobserve(){}},Date:{now:()=>stamp*1000},setTimeout:fn=>(timeout=fn,1),clearTimeout(){},setInterval:fn=>(interval=fn,1),api:lookup|| (async()=>({server_now:stamp,avatars:[{profile_id:'person',artwork:item.artwork,effect:item.effect,expires_at:paid?stamp+10:0}]}))});
 vm.runInContext(readFileSync(new URL('../dist/decoration-display.js',import.meta.url),'utf8'),c);
 return {properties,classes,img,legacyImage,events,get overlay(){return host.querySelector('.decoration-avatar-overlay');},get layers(){return thisHostImages().length;},get effect(){return effect;},start:async()=>{timeout();await new Promise(r=>setImmediate(r));},resize:()=>resize(),expire(){stamp+=11;interval();}};
}

test('basic and paid art share the photo local center, independent of transformed visual rectangles',async()=>{
 const f=display();await f.start();assert.ok(f.overlay);assert.ok(f.classes.has('avatar-frame-host'));
 assert.equal(f.properties.get('--avatar-frame-x'),'51px');assert.equal(f.properties.get('--avatar-frame-y'),'53px');
 assert.equal(f.properties.get('--avatar-frame-width'),'132px');assert.equal(f.properties.get('--avatar-frame-height'),'132px');
 assert.equal(f.overlay.src,'/assets/profile-frames-v1/aurora_ring_frame.png');
 f.img.offsetWidth=104;f.img.offsetHeight=104;f.img.offsetLeft=4;f.resize();assert.equal(f.properties.get('--avatar-frame-x'),'56px');assert.equal(f.properties.get('--avatar-frame-width'),'156px');
});

test('normalized home art uses its reserved canvas without legacy image measurements',async()=>{
 const f=display({canvas:true,legacy:false});
 Object.defineProperty(f.img,'offsetWidth',{get(){throw Error('canvas sizing is CSS-owned');}});
 await f.start();assert.equal(f.overlay.src,'/assets/profile-frames-v1/aurora_ring_frame.png');
 assert.equal(f.properties.size,0);f.expire();assert.equal(f.overlay,null);
});

test('paid expiry removes only its overlay while basic and preview frames keep their existing ownership behavior',async()=>{
 const f=display({legacy:false});await f.start();assert.ok(f.overlay);f.expire();assert.equal(f.overlay,null);
 const basic=display({paid:false});await basic.start();assert.equal(basic.overlay,basic.legacyImage);assert.equal(basic.layers,1);
 basic.expire();assert.equal(basic.overlay.src,'/assets/profile-frames-v1/crew-basic-v2.webp');assert.ok(basic.classes.has('avatar-frame-host'));
 const preview=display({preview:true});await preview.start();assert.equal(preview.overlay,null);assert.equal(preview.properties.size,0);
});

test('animated space frame uses the same normalized canvas on small photos and hides both layers on expiry',async()=>{
 const f=display({frameKey:'frame_space_bunny'});f.img.offsetWidth=36;f.img.offsetHeight=36;
 await f.start();
 assert.equal(f.overlay.src,'/assets/profile-frames-v1/space_bunny_base.png');
 assert.equal(f.effect.src,'/assets/profile-frames-v1/space_bunny_fx.webp');
 assert.equal(f.properties.get('--avatar-frame-width'),'54px');
 assert.equal(f.properties.get('--avatar-frame-x'),'25px');
 assert.equal(f.legacyImage,f.overlay);assert.equal(f.layers,1);
 f.expire();assert.equal(f.overlay,null);assert.equal(f.effect,null);assert.equal(f.layers,0);
});

test('home canvases show each reward and paid frame without needing profile detail markup',async()=>{
 for(const [frameKey,item] of Object.entries(AifectPlayer.PLAYER_ITEMS)){
  const f=display({legacy:false,canvas:true,frameKey,lookup:async()=>({server_now:100000,avatars:[
   {profile_id:'person',artwork:item.artwork,effect:item.effect,premium_style_until:100090,premium_default_frame:0}
  ]})});
  await f.start();assert.equal(f.overlay.src,item.display.overlay,frameKey);assert.equal(f.layers,1);
  assert.equal(f.effect?.src||null,item.display.effect);
 }
});

test('a confirmed unequip or missing user removes first-paint crew art',async()=>{
 for(const avatars of [[],[{profile_id:'person',artwork:null}]]){
  const f=display({paid:false,lookup:async()=>({server_now:100000,avatars})});
  await f.start();assert.equal(f.layers,0);
 }
});

test('a delayed avatar read cannot reapply old equipment after removal',async()=>{
 const old=Promise.withResolvers();let calls=0;
 const f=display({paid:false,lookup:()=>++calls===1?old.promise:{server_now:100000,avatars:[]}});
 const pending=f.start();f.events['aifect:equipment']();
 old.resolve({server_now:100000,avatars:[{profile_id:'person',artwork:AifectPlayer.PLAYER_ITEMS['crew-outline'].artwork}]});
 await pending;assert.equal(f.layers,0);
 await f.start();assert.equal(calls,2);assert.equal(f.layers,0);
});

test('all equipped frames use the normalized photo opening from the first HTML paint',()=>{
 const c=vm.createContext({AifectPlayer,document:{addEventListener(){}},esc:String});
 vm.runInContext(readFileSync(new URL('../dist/player-progress.js',import.meta.url),'utf8'),c);
 for(const [key,item] of Object.entries(AifectPlayer.PLAYER_ITEMS)){
  const p={profile_frame:key,profile_frame_artwork:item.artwork};
  assert.equal(c.playerFrameURL(p),item.display.overlay,key);
  assert.ok(c.playerBadgeHTML(p).includes('src="'+item.display.overlay+'"'),key);
 }
});

test('profile popup uses the same equipped frame markup as profile portraits',()=>{
 const c=nicknameContext({AifectPlayer,me:{id:'self'},esc:String,number:String,icon:()=>'',avatarImage:()=>'<img class="profile-avatar-image">',document:{addEventListener(){}},window:{addEventListener(){}}});
 vm.runInContext(readFileSync(new URL('../dist/player-progress.js',import.meta.url),'utf8'),c);
 vm.runInContext(readFileSync(new URL('../dist/profile-preview.js',import.meta.url),'utf8'),c);
 const html=c.profilePreviewHTML({profile:{id:'p',user_id:'self',name:'사진',profile_frame:'crew-outline',profile_frame_artwork:'/assets/crew-basic-v2.webp'}});
 assert.match(html,/profile-preview-photo player-avatar player-has-frame/);assert.match(html,/player-frame-artwork/);assert.match(html,/crew-basic-v2.webp/);
});
