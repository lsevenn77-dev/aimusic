// Catalog art is immutable; private candidates exist only in the read-only review document.
function catalogImagePath(path){
 if(typeof path!=='string')return false;
 if(/^\/assets\/[a-zA-Z0-9_./-]+\.(png|apng|webp|jpg|gif)$/.test(path)&&!path.includes('..'))return true;
 if(document.documentElement.hasAttribute?.('data-product-preview')&&
    /^\/api\/product-review\/[A-Za-z0-9_-]{10,768}\.[A-Za-z0-9_-]{43}\/asset\/[a-zA-Z]+\.(png|apng|webp|jpg|gif)$/.test(path))return true;
 const versioned=/^\/api\/(product-assets|admin\/product-files)\/[\w-]+\/[0-9a-f-]{36}\/[a-zA-Z]+\.(webp|png|apng|gif|jpg)$/.exec(path);
 return !!versioned&&(versioned[1]==='product-assets'||document.documentElement.hasAttribute?.('data-product-preview'));
}
// A complete animation and its fallback share one image. Only transparent
// effects (e.g. the space bunny sparkles) need a second visible layer.
const frameEffects=(()=>{
 const effects=new Map();
 function show(base,src){
  if(base.getAttribute('src')!==src)base.src=src;
 }
 function removeLayer(base,e){
  if(e.full){
   if(e.layer){e.layer.onload=e.layer.onerror=null;e.layer=null;}
   if(e.onError){base.removeEventListener('error',e.onError);e.onError=null;}
   if(base.getAttribute('src')===e.src)show(base,e.still);
   return;
  }
  e.layer?.remove();e.layer=null;
 }
 function paint(base,e){
  if(!base.isConnected||!e.visible||document.hidden||document.documentElement.hasAttribute?.('data-aifect-room-inactive')||
   ['low','static'].includes(document.documentElement.dataset?.previewQuality)||globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches||(e.dialog&&!e.dialog.open)){
   removeLayer(base,e);return;
  }
  if(e.full){
   if(e.layer||e.failed)return;
   // Keep the still visible while downloading. Never insert the loader in the DOM.
   const loader=e.layer=document.createElement('img');
   loader.onload=()=>{
    if(e.layer!==loader||!base.isConnected||base.getAttribute('src')!==e.still)return;
    e.onError=()=>{if(e.layer===loader&&base.getAttribute('src')===e.src){e.failed=true;removeLayer(base,e);}};
    base.addEventListener('error',e.onError);
    show(base,e.src);
   };
   loader.onerror=()=>{if(e.layer===loader){e.failed=true;removeLayer(base,e);}};
   loader.src=e.src;
   return;
  }
  if(!e.layer){
   const layer=document.createElement('img');layer.className='frame-fx-layer';layer.alt='';
   layer.setAttribute('aria-hidden','true');layer.decoding='async';layer.src=e.src;
   base.after(layer);e.layer=layer;
  }
 }
 const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
  for(const entry of entries){const e=effects.get(entry.target);if(e){e.visible=entry.isIntersecting;paint(entry.target,e);}}
 }):null;
 function forget(base){const e=effects.get(base);if(!e)return;removeLayer(base,e);observer?.unobserve(base);effects.delete(base);}
 function sweep(){for(const [base,e] of effects){if(!base.isConnected||(e.dialog&&!e.dialog.open))forget(base);else paint(base,e);}}
 document.addEventListener('visibilitychange',sweep);
 document.addEventListener('close',sweep,true);
 return {set(base,src,artwork){
  if(!base)return;
  const previous=effects.get(base);
  if(previous&&previous.src===src&&(!artwork||previous.still===artwork))return;
  forget(base);
  if(artwork)show(base,artwork);
  if(!observer||!catalogImagePath(src))return;
  const still=base.getAttribute('src')||'';
  const full=src.startsWith('/api/')&&/\/base\.[a-z]+$/.test(src);
  effects.set(base,{src,still,full,visible:false,layer:null,dialog:base.closest('dialog')});observer.observe(base);
 },sweep};
})();
// Shared normalized canvas artwork for existing equipped profile frames.
function profileFrameCanvasArtwork(path){
 return AifectPlayer.frameDisplayAssets(path).overlay;
}
// Display-only refresh. This never enters the audio/WebRTC graph or room socket.
(()=>{
 const frames=new Map(),themes=new Map(),assetHealth=new Map();let busy=false,queued=false,lastRead=0;
 const motionPreference=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
 function usableAsset(path){
  if(!validAsset(path))return false;
  if(!assetHealth.has(path)){
   if(assetHealth.size>=256)assetHealth.delete(assetHealth.keys().next().value);
   assetHealth.set(path,'loading');const image=new Image();
   const done=status=>{assetHealth.set(path,status);if(previewPaint)previewPaint();else paintThemes();};
   image.onload=()=>done('ready');image.onerror=()=>done('failed');image.src=path;
  }
  return assetHealth.get(path)!=='failed';
 }
 const validAsset=catalogImagePath;
 // Product thumbnails keep their original artwork. Every equipped avatar uses
 // the same normalized base/effect canvas, whose center is the photo opening.
 const canvasSource=path=>profileFrameCanvasArtwork(path);
 let equipmentVersion=0;
 const expired=(entry,at)=>entry?.expires_at&&entry.expires_at<=at;
 const observed=new Set(),sizeObserver=typeof ResizeObserver==='function'?new ResizeObserver(()=>paintFrames()):null;
 function alignFrame(img,host){
  if(host.classList.contains('profile-frame-canvas'))return;
  host.classList.add('avatar-frame-host');
  // Local layout coordinates share the positioned parent's padding box. Unlike
  // client rects, they are not scaled by page/dialog entrance animations.
  const width=img.offsetWidth,height=img.offsetHeight;
  const scale=AifectPlayer.frameDisplayAssets(null).scale;
  for(const [key,value] of Object.entries({x:img.offsetLeft+width/2,y:img.offsetTop+height/2,width:width*scale,height:height*scale}))host.style.setProperty('--avatar-frame-'+key,value+'px');
  if(sizeObserver&&!observed.has(img)){sizeObserver.observe(img);observed.add(img);}
 }
 const nameSelector='[data-user-nickname],[data-premium-identity]';
 const nameKey=node=>node.dataset.premiumIdentity||node.dataset.profilePreview;
 const validKey=key=>typeof key==='string'&&/^(?:member:)?[-\w]{1,100}$/.test(key)&&key!=='self';
 const activeStyle=(entry,at)=>entry?.premium_style_until>at&&Date.now()-entry.checkedAt<45000;
 function paintFrames(){
  for(const label of document.querySelectorAll(nameSelector)){
   const entry=frames.get(nameKey(label));
   label.toggleAttribute('data-premium-style',activeStyle(entry,Date.now()/1000+(entry?.offset||0)));
  }
  for(const img of observed)if(!img.isConnected){sizeObserver?.unobserve(img);observed.delete(img);}
  for(const img of document.querySelectorAll('img[data-avatar-profile]')){
   if(img.closest('.player-item-preview'))continue;
   const host=img.parentElement,entry=frames.get(img.dataset.avatarProfile),at=Date.now()/1000+(entry?.offset||0);
   // A profile may already have first-paint artwork. Reuse that image once
   // the public lookup resolves, including a confirmed removal or crew exit.
   let overlay=host.querySelector(':scope > .decoration-avatar-overlay')||host.querySelector(':scope > img.player-frame-artwork');
   if(!frames.has(img.dataset.avatarProfile)){if(overlay)alignFrame(img,host);continue;}
   const premiumFrame=entry?.premium_default_frame===1&&activeStyle(entry,at);
   const source=premiumFrame?AifectPlayer.PREMIUM_APPEARANCE.frameArtwork:entry?.artwork;
   if(!source||!premiumFrame&&expired(entry,at)||!validAsset(source)){
    frameEffects.set(overlay,null);overlay?.remove();continue;
   }
   if(!overlay){overlay=document.createElement('img');overlay.alt='';overlay.setAttribute('aria-hidden','true');host.append(overlay);}
   host.classList.add('decoration-avatar-host');
   overlay.className='decoration-avatar-overlay'+(premiumFrame?' premium-default-overlay':'');
   const artwork=canvasSource(source);
   const room=host.closest?.('[data-voice-room]');
   const animated=!room||(room.classList.contains('live-karaoke-room')
    ? room.dataset.singerProfile===img.dataset.avatarProfile
    : Array.from(room.querySelectorAll('#voice-seats [data-avatar-profile]')).some(face=>face.dataset.avatarProfile===img.dataset.avatarProfile));
   frameEffects.set(overlay,animated&&!premiumFrame?canvasSource(entry.effect):null,artwork);
   alignFrame(img,host);
  }
  layoutProfileFrames();
 }
 let previewPaint=null,roomElement=null,resizeFrame=0,sizeChanges=null;
 function paintPackagedTheme(el,t,app){
  if(!globalThis.AifectProductTheme||!t.artwork||expired(t,Date.now()/1000+(t.offset||0)))return false;
  if(roomElement!==el){
   if(!sizeChanges&&typeof ResizeObserver==='function')sizeChanges=new ResizeObserver(()=>{
    cancelAnimationFrame(resizeFrame);resizeFrame=requestAnimationFrame(()=>previewPaint?previewPaint():paintThemes());
   });
   sizeChanges?.disconnect();sizeChanges?.observe(el);roomElement=el;
  }
  const failed=new Set([...assetHealth].filter(([,state])=>state==='failed').map(([src])=>src));
  const quality=document.documentElement.dataset.previewQuality;
  const reducedMotion=document.hidden||document.documentElement.hasAttribute('data-aifect-room-inactive')||motionPreference?.matches||quality==='static';
  const economy=quality==='low'||navigator.connection?.saveData||['slow-2g','2g'].includes(navigator.connection?.effectiveType)||
   (Number.isFinite(navigator.deviceMemory)&&navigator.deviceMemory<=2);
  const dpr=Number(document.documentElement.dataset.previewDpr)||window.devicePixelRatio||1;
  const chosen=AifectProductTheme.resolveProductTheme(t.artwork,{width:el.clientWidth,height:el.clientHeight,dpr,app,economy,reducedMotion,failed});
  if(!chosen||!usableAsset(chosen.src))return false;
  if(assetHealth.get(chosen.src)!=='ready'){
   if(reducedMotion)el.removeAttribute('data-product-theme-effect');
   return true;
  }
  el.dataset.background=t.sku;el.dataset.themeSku=t.sku;
  el.dataset.uiMode=t.uiMode==='light'?'light':'dark';
  el.dataset.productPackage='';el.dataset.productRole=chosen.role;el.dataset.productQuality=chosen.quality;
  el.toggleAttribute('data-product-crop-warning',chosen.warning);
  el.style.setProperty('--product-theme-base','url("'+chosen.src+'")');
  el.style.setProperty('--product-theme-size',chosen.fit);
  el.style.setProperty('--product-theme-position',chosen.focus.map(value=>value*100+'%').join(' '));
  const effect=validAsset(chosen.effect)?chosen.effect:null;
  el.toggleAttribute('data-product-theme-effect',!!effect);
  if(effect)el.style.setProperty('--product-theme-effect','url("'+effect+'")');
  else el.style.removeProperty('--product-theme-effect');
  return true;
 }
 function paintTheme(el,t,card=false){
  if(!t)return;
  let assets=t.assets,sku=t.sku,mode=t.uiMode;
  const small=matchMedia('(max-width:800px)').matches;
  const tall=small&&matchMedia('(max-aspect-ratio: 1/2)').matches;
  const app=document.documentElement.hasAttribute?.('data-aifect-native-room')||document.documentElement.hasAttribute?.('data-aifect-native');
  if(!card&&paintPackagedTheme(el,t,app))return;
  if(!card&&el.hasAttribute('data-product-package')){
   for(const name of ['data-product-package','data-product-role','data-product-quality','data-product-crop-warning'])el.removeAttribute(name);
   for(const name of ['base','size','position'])el.style.removeProperty('--product-theme-'+name);
  }
  const mobile=paths=>app&&paths?.roomApp||paths?.roomMobile;
  const visible=paths=>card?paths?.roomCard:small?(!(app&&paths?.roomApp)&&tall&&paths?.roomMobileTall||mobile(paths)||paths?.roomDesktop):paths?.roomDesktop;
  let active=!expired(t,Date.now()/1000+(t.offset||0))&&usableAsset(visible(assets));
  const paid=active&&t.expires_at>0;
  if(!active){
   const fallback=AifectPlayer.DEFAULT_ROOM_SKIN;
   assets=fallback.assetPaths;sku=fallback.sku;mode=fallback.uiMode;
   active=usableAsset(visible(assets));
  }
  if(card)el.dataset.theme=sku;else el.dataset.background=sku;
  el.dataset.themeSku=sku;
  if(!card)el.dataset.uiMode=active&&mode==='light'?'light':'dark';
  if(paid)el.dataset.paidTheme=sku;else delete el.dataset.paidTheme;
  const artKeys=['card','desktop','mobile','mobile-tall'];
  if(active)el.dataset.roomArtwork='';else delete el.dataset.roomArtwork;
  const paths=[assets?.roomCard,assets?.roomDesktop,mobile(assets),app&&assets?.roomApp?null:assets?.roomMobileTall];
  artKeys.forEach((key,index)=>{
   const value=paths[index];
   if(active&&validAsset(value))el.style.setProperty('--decoration-'+key,`url("${value}")`);
   else el.style.removeProperty('--decoration-'+key);
  });
  if(!card){
   const effect=small?(app&&assets?.roomApp?assets.appEffect:assets?.mobileEffect):assets?.desktopEffect;
   const show=active&&!document.hidden&&!matchMedia('(prefers-reduced-motion: reduce)').matches&&validAsset(effect);
   el.toggleAttribute('data-product-theme-effect',show);
   if(show)el.style.setProperty('--product-theme-effect','url("'+effect+'")');
   else el.style.removeProperty('--product-theme-effect');
  }
 }
 if(document.documentElement.hasAttribute?.('data-product-preview')){
  window.AifectProductThemePreview=(element,theme,avatars)=>{
   for(const data of avatars)frames.set(data.profile_id,{...data,checkedAt:Date.now(),offset:0});
   const paint=previewPaint=()=>{if(element&&theme)paintTheme(element,theme);paintFrames();};
   window.addEventListener('resize',paint);
   window.addEventListener('aifect:room-visibility',()=>{paint();frameEffects.sweep();});
   window.addEventListener('pagehide',()=>sizeChanges?.disconnect(),{once:true});
   document.addEventListener('visibilitychange',paint);
   document.addEventListener('load',event=>{if(event.target.matches?.('img[data-avatar-profile]'))paintFrames();},true);
   paint();
  };
  return;
 }
 function paintThemes(){
  for(const card of document.querySelectorAll('[data-decoration-room]'))paintTheme(card,themes.get(card.dataset.decorationRoom),true);
  const room=document.querySelector('[data-voice-room]');if(room)paintTheme(room,themes.get(room.dataset.voiceRoom));
  else if(roomElement){sizeChanges?.disconnect();roomElement=null;cancelAnimationFrame(resizeFrame);}
 }
 let roomThemeVersion=0;
 const remember=(id,theme)=>{
  if(!theme)return;
  const mode=theme.uiMode;
  if(mode!=null&&mode!=='light'&&mode!=='dark'&&['localhost','127.0.0.1'].includes(location.hostname))console.debug('Invalid room uiMode',mode);
  themes.set(id,{...theme,uiMode:mode==='light'?'light':'dark',offset:theme.server_now-Date.now()/1000});
 };
 async function refresh(force=false){
  if(busy){queued=true;return;}busy=true;
  const versionAtRead=equipmentVersion;
  try{
   const images=[...document.querySelectorAll('img[data-avatar-profile]')].filter(i=>!i.closest('.player-item-preview'));
   // Long charts and comment threads need only the names in or near the viewport.
   const labels=[...document.querySelectorAll(nameSelector)].filter(n=>{
    const bounds=n.getBoundingClientRect();return bounds.height>0&&bounds.bottom>=-innerHeight&&bounds.top<innerHeight*2;
   });
   const profiles=[...new Set([...images.map(i=>i.dataset.avatarProfile),...labels.map(nameKey)].filter(validKey))];
   const fresh=force||Date.now()-lastRead>=15000,missing=profiles.filter(p=>fresh||!frames.has(p));
   for(let i=0;i<missing.length;i+=80){
    const keys=missing.slice(i,i+80);
    const d=await api('/api/decorations/avatars?profiles='+encodeURIComponent(keys.join(',')),'GET',undefined,{fresh:true});
    if(versionAtRead!==equipmentVersion)return; // An equip action superseded this response.
    const checkedAt=Date.now(),offset=d.server_now-checkedAt/1000;
    // Remember missing/deleted profiles until the next refresh as well.
    for(const key of keys)frames.set(key,null);
    for(const p of d.avatars)frames.set(p.lookup_key||p.profile_id,{...p,checkedAt,offset});
   }
   const cards=document.querySelectorAll('[data-decoration-room]');
   if(cards.length&&(fresh||[...cards].some(c=>!themes.has(c.dataset.decorationRoom)))){
    const version=roomThemeVersion,d=await voiceRequest('public-rooms');if(version===roomThemeVersion)for(const r of d.rooms)remember(r.id,r.theme);
   }
   const room=document.querySelector('[data-voice-room]'),rid=room?.dataset.voiceRoom;
   if(rid&&me&&(fresh||!themes.has(rid))){try{const version=roomThemeVersion,d=await voiceRequest('rooms/'+encodeURIComponent(rid)+'/theme');if(version===roomThemeVersion)remember(rid,d.theme);}catch{/* Joining/access errors remain owned by the existing room UI. */}}
   if(fresh)lastRead=Date.now();
  }catch{/* Fail closed for new items; previously verified entries still expire locally. */}
  finally{busy=false;paintFrames();paintThemes();if(queued){queued=false;schedule();}}
 }
 let timer;function schedule(){clearTimeout(timer);timer=setTimeout(()=>void refresh(),80);}
 const observer=new MutationObserver(changes=>{if(changes.some(c=>[...c.addedNodes,...c.removedNodes].some(n=>n.nodeType===1&&!n.classList?.contains('decoration-avatar-overlay')&&!n.classList?.contains('frame-fx-layer')))){frameEffects.sweep();schedule();}});
 observer.observe(document.documentElement,{childList:true,subtree:true});
 document.addEventListener('load',e=>{if(e.target.matches?.('img[data-avatar-profile]'))paintFrames();},true);
 window.addEventListener('resize',()=>{paintFrames();paintThemes();});
 document.addEventListener('visibilitychange',()=>{paintThemes();if(!document.hidden)void refresh(true);});
 window.addEventListener('aifect:room-visibility',()=>{paintThemes();frameEffects.sweep();});
 motionPreference?.addEventListener?.('change',()=>{paintThemes();frameEffects.sweep();});
 window.addEventListener('aifect:equipment',()=>{
  if(!me)return;
  equipmentVersion++;
  const keys=new Set([me.profile_id,'member:'+me.id]);
  for(const key of keys)frames.delete(key);
  // Refresh both forms of the same identity, including an already open profile.
  for(const img of document.querySelectorAll('img[data-avatar-profile]'))if(keys.has(img.dataset.avatarProfile)&&!img.closest('.player-item-preview')){
   const host=img.parentElement;host.querySelectorAll(':scope > .player-frame-artwork,:scope > .decoration-avatar-overlay').forEach(el=>{frameEffects.set(el,null);el.remove();});
   const path=playerFrameURL(me);host.classList.toggle('player-has-frame',!!path);
   // On canvas layouts the equipment refresh owns the paid base and effect together.
   if(path&&!(host.classList.contains('profile-frame-canvas')&&AifectPlayer.PLAYER_ITEMS[me.profile_frame]?.paid)){
    const art=document.createElement('img');art.className='player-frame-artwork';art.src=canvasSource(path);art.alt='';art.setAttribute('aria-hidden','true');host.append(art);alignFrame(img,host);
   }
  }
  layoutProfileFrames();void refresh(true);
 });
 window.addEventListener('aifect:room-theme',e=>{
  const room=e.detail?.room,version=++roomThemeVersion;
  if(!room){themes.clear();void refresh(true);return;}
  if(room.theme){remember(room.id,room.theme);paintThemes();return;}
  // A socket snapshot carries the SKU. Preserve its resolved art and mode across heartbeats.
  const sku=room.theme_sku||room.background;
  if(themes.get(room.id)?.sku===sku){paintThemes();return;}
  void voiceRequest('rooms/'+encodeURIComponent(room.id)+'/theme').then(d=>{
   if(version===roomThemeVersion){remember(room.id,d.theme);paintThemes();}
  }).catch(()=>{});
 });
 setInterval(()=>{if(document.hidden)return;paintFrames();paintThemes();void refresh();if(document.querySelector('#unified-inventory'))window.dispatchEvent(new Event('aifect:inventory-tick'));},1000);
 schedule();
})();

// Shared display geometry only: never changes equipment or ownership.
const profileFrameBounds=new Map();
function frameArtworkBounds(art){
 const metadata=art.dataset.frameBounds?.split(',').map(Number);
 if(metadata?.length===4&&metadata.every(n=>Number.isFinite(n)&&n>=0&&n<=1)&&metadata[0]<=metadata[2]&&metadata[1]<=metadata[3])return metadata;
 const key=art.currentSrc||art.src;
 if(profileFrameBounds.has(key))return profileFrameBounds.get(key);
 if(!art.complete||!art.naturalWidth)return [0,0,1,1];
 try{
  const canvas=document.createElement('canvas');canvas.width=art.naturalWidth;canvas.height=art.naturalHeight;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(art,0,0);
  const {data}=ctx.getImageData(0,0,canvas.width,canvas.height);let l=canvas.width,t=canvas.height,r=0,b=0;
  for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++)if(data[(y*canvas.width+x)*4+3]>0){l=Math.min(l,x);r=Math.max(r,x+1);t=Math.min(t,y);b=Math.max(b,y+1);}
  const bounds=r?[l/canvas.width,t/canvas.height,r/canvas.width,b/canvas.height]:[.5,.5,.5,.5];profileFrameBounds.set(key,bounds);return bounds;
 }catch{return [0,0,1,1];}
}
function layoutProfileFrames(){
 for(const host of document.querySelectorAll('.fan-identity .artist-portrait,.mp-profile .mp-avatar,#public-profile-form .artist-portrait,.profile-preview-photo')){
  const photo=host.querySelector('.profile-avatar-image');if(!photo)continue;
  const rect=photo.getBoundingClientRect(),out={left:0,right:0,top:0,bottom:0};
  for(const art of host.querySelectorAll(':scope > .player-frame-artwork,:scope > .decoration-avatar-overlay:not(.premium-default-overlay)')){
   if(getComputedStyle(art).visibility==='hidden')continue;
   const a=art.getBoundingClientRect(),[l,t,r,b]=frameArtworkBounds(art);
   out.left=Math.max(out.left,rect.left-a.left-a.width*l);out.right=Math.max(out.right,a.left+a.width*r-rect.right);
   out.top=Math.max(out.top,rect.top-a.top-a.height*t);out.bottom=Math.max(out.bottom,a.top+a.height*b-rect.bottom);
  }
  host.classList.add('profile-frame-layout');
  for(const [side,value] of Object.entries(out))host.style.setProperty('--frame-'+side,Math.ceil(Math.max(0,value))+'px');
  const row=host.closest('.mp-profile,.fan-identity'),heading=row?.querySelector('.mp-identity h2,.fan-identity-text h1');
  if(row){
   const space=host.closest('.mp-avatar-space');
   if(space){space.style.setProperty('--frame-span',Math.ceil(rect.width+out.left+out.right)+'px');space.style.setProperty('--frame-height',Math.ceil(rect.height+out.bottom)+'px');}
   if(heading){
    const old=parseFloat(host.style.getPropertyValue('--photo-align'))||0;
    host.style.setProperty('--photo-align',Math.max(0,old+heading.getBoundingClientRect().top-rect.top)+'px');
   }
   row.style.setProperty('--frame-headroom',Math.ceil(out.top)+'px');
  }
 }
}
document.addEventListener('load',e=>{if(e.target.matches?.('.player-frame-artwork,.decoration-avatar-overlay,.profile-avatar-image'))layoutProfileFrames();},true);
