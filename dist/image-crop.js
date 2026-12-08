// Keep the original album art and its framing while the selected File is in use.
const albumCoverEdits=new WeakMap();
const croppedPhotos=new WeakMap();
async function cropPhotoEditor(file,{shape='square',host,signal,decodeFile,album=false,scene,accept='image/jpeg,image/png,image/webp'}={}){
 const ticket=typeof renderId==='number'?renderId:null;
 if(!scene&&!album&&!decodeFile&&croppedPhotos.get(file)?.has(shape))return croppedPhotos.get(file).get(shape);
 const standard=async f=>{
  if(!['image/jpeg','image/png','image/webp'].includes(f?.type)||f.size>5*1024*1024)throw Error('JPG·PNG·WebP, 5MB 이하 사진을 선택해 주세요.');
  const b=await decodeUploadImage(f);if(!b.width||!b.height||b.width*b.height>64000000){b.close();throw Error('이미지가 너무 큽니다. 가로·세로 크기를 줄여 주세요.');}return b;
 };
 const decode=decodeFile||standard;
 const cancelled=()=>Object.assign(Error('사진 편집을 취소했습니다. 기존 사진은 유지됩니다.'),{name:'AbortError'});
 const prior=scene?.crop||(album&&albumCoverEdits.get(file));
 let original=prior?.original||file,bitmap=await decode(original),zoom=prior?.zoom??1,x=prior?.x??.5,y=prior?.y??.5;
 let fullPhoto=!!prior?.fullPhoto;
 if(signal?.aborted||(ticket!==null&&ticket!==renderId)){bitmap.close();throw cancelled();}
 const albumRect=b=>!album?null:fullPhoto?{x:0,y:0,width:b.width,height:b.height}:albumContentRect(b.source||b,b.width,b.height);
 let artwork=albumRect(bitmap);
 const circle=shape==='circle';
 const modal=document.createElement(host?'section':'dialog');modal.className='photo-crop-dialog'+(host?'':' compact-popup')+(album?' album-crop':'');
 const title=album?'커버 이미지 편집':'사진 편집';
 const help=album?'사진을 끌거나 방향키로 위치를 조정해 주세요. 두 손가락이나 슬라이더로 확대·축소할 수 있습니다.':'사진을 움직이거나 확대·축소해 '+(circle?'원형 가이드 안':'정사각형 안')+'에 맞춰 주세요. 전체 사진 버튼으로 사진을 모두 넣을 수 있습니다.';
 modal.innerHTML=`<h2>${title}</h2>${album?'<div class="album-crop-body">':''}<p>${help}</p><div class="photo-crop-preview"><canvas width="800" height="800" ${album?'tabindex="0"':''} aria-label="저장할 사진 미리보기"></canvas>${circle?'<span class="photo-crop-circle" aria-hidden="true"></span>':''}</div>
 <label>확대·축소<input type="range" min="${album?1:.5}" max="4" step=".001" value="1"></label><div class="photo-crop-tools"><button type="button" class="small-button" data-crop-fit>${album?'정사각형 채우기':'전체 사진'}</button>${album?'<button type="button" class="small-button" data-crop-full>전체 사진 넣기</button>':''}<label class="small-button">다른 사진 선택<input type="file" accept="${accept}" class="sr-only"></label></div>
 <p role="alert"></p>${album?'</div>':''}<div class="inline-actions"><button type="button" class="small-button" data-crop-cancel>취소</button><button type="button" class="primary-button" data-crop-save>${album?'이 이미지 사용':'사진 사용'}</button></div>`;
 if(album){modal.id='album-cover-editor';modal.setAttribute('aria-label',title);}
 if(scene){
  modal.classList.add('scene-crop');modal.setAttribute('aria-label','장면 사진 크롭');
  modal.innerHTML=`<header><h2>장면 사진 크롭</h2><span>${scene.index} / ${scene.total}</span></header>
   <p class="scene-crop-name"></p><div class="photo-crop-preview"><canvas width="800" height="800" tabindex="0" aria-label="정사각형 구도 미리보기"></canvas></div>
   <p class="field-help">사진을 움직여 구도를 맞춰 주세요. (1:1)</p>
   <div class="scene-crop-zoom"><label>확대<input type="range" min="1" max="4" step=".001"></label><output></output><button type="button" class="small-button" data-crop-fit>초기화</button></div>
   <p role="alert"></p><div class="inline-actions"><button type="button" class="small-button" data-crop-cancel>취소</button><button type="button" class="small-button" data-crop-original>원본 사용</button><button type="button" class="primary-button" data-crop-save>${scene.index<scene.total?'적용 후 다음':'적용'}</button></div>`;
  modal.querySelector('.scene-crop-name').textContent=scene.name;
 }
 if(host){host.append(modal);modal.scrollIntoView({block:'nearest'});}else{document.body.append(modal);modal.showModal();}const canvas=modal.querySelector('canvas'),slider=modal.querySelector('[type=range]'),pointers=new Map();
 const fitZoom=()=>{const {width,height}=artwork||bitmap;return Math.min(width,height)/(circle?Math.hypot(width,height):Math.max(width,height));};
 const rect=()=>{const {width,height}=artwork||bitmap,factor=800/Math.min(width,height)*zoom;return {width:width*factor,height:height*factor};};
 const ctx=canvas.getContext('2d');
 if(!ctx){modal.remove();bitmap.close();throw Error('사진 미리보기를 열 수 없습니다. 다른 앱을 닫고 다시 시도해 주세요.');}
 let locked=false;
 const background=album&&getComputedStyle(modal.querySelector('.photo-crop-preview')).backgroundColor;
 const draw=()=>{
  const r=rect();
  const left=(800-r.width)*x,top=(800-r.height)*y;
  if(album){
   const size=Math.max(1,Math.min(1600,Math.round(Math.min(artwork.width,artwork.height)/zoom)));
   if(canvas.width!==size)canvas.width=canvas.height=size;
   ctx.setTransform(size/800,0,0,size/800,0,0);ctx.fillStyle=background;ctx.fillRect(0,0,800,800);
   ctx.drawImage(bitmap.source||bitmap,artwork.x,artwork.y,artwork.width,artwork.height,left,top,r.width,r.height);
  }else{
   ctx.clearRect(0,0,800,800);
   ctx.drawImage(bitmap.source||bitmap,left,top,r.width,r.height);
  }
 };
 const scale=v=>{if(locked)return;const min=album?(fullPhoto?fitZoom():1):scene?1:Math.min(.5,fitZoom());zoom=Math.max(min,Math.min(4,v));slider.min=String(min);slider.value=zoom;if(scene)modal.querySelector('output').textContent=zoom.toFixed(1)+'×';draw();};slider.oninput=()=>scale(Number(slider.value));
 const fit=modal.querySelector('[data-crop-fit]'),full=album?modal.querySelector('[data-crop-full]'):null;
 const setAlbumFraming=entire=>{
  if(locked)return;
  fullPhoto=entire;artwork=albumRect(bitmap);x=y=.5;scale(entire?fitZoom():1);
 };
 fit.onclick=()=>{if(album)setAlbumFraming(false);else{x=y=.5;scale(scene?1:fitZoom());}};
 if(full)full.onclick=()=>setAlbumFraming(true);
 const move=(dx,dy)=>{const r=rect(),shift=(v,delta,length)=>(album&&length<=800||Math.abs(800-length)<.001)?.5:Math.max(0,Math.min(1,v+delta/(800-length)));x=shift(x,dx,r.width);y=shift(y,dy,r.height);draw();};
 if(album||scene)canvas.onkeydown=e=>{
  const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
  if(delta&&!locked){e.preventDefault();const step=e.shiftKey?40:8;move(delta[0]*step,delta[1]*step);}
 };
 canvas.onwheel=e=>{e.preventDefault();scale(zoom-e.deltaY*.002);};
 canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});};
 canvas.onpointermove=e=>{const prev=pointers.get(e.pointerId);if(!prev||locked)return;const points=[...pointers.entries()];if(points.length===2){const other=points.find(([id])=>id!==e.pointerId)[1],before=Math.hypot(prev.x-other.x,prev.y-other.y),after=Math.hypot(e.clientX-other.x,e.clientY-other.y);if(before)scale(zoom*after/before);}else{const ratio=800/canvas.getBoundingClientRect().width;move((e.clientX-prev.x)*ratio,(e.clientY-prev.y)*ratio);}pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});};
 canvas.onpointerup=canvas.onpointercancel=e=>pointers.delete(e.pointerId);
 return new Promise((resolve,reject)=>{
  const save=modal.querySelector('[data-crop-save]'),replace=modal.querySelector('[type=file]'),alert=modal.querySelector('[role=alert]');
  let finished=false,busy=false,selection=0;
  const done=(value,err)=>{
   if(finished)return;finished=true;bitmap.close();signal?.removeEventListener('abort',cancel);
   if(!host)modal.close();modal.remove();
   if(!value){reject(err||cancelled());return;}
   if(album){
    albumCoverEdits.set(value,{original,x,y,zoom,fullPhoto});
    optimizedImages.set(value,value);compatibleImages.set(value,value);
   }else if(!scene&&!decodeFile){for(const f of [file,value]){if(!croppedPhotos.has(f))croppedPhotos.set(f,new Map());croppedPhotos.get(f).set(shape,value);}}
   resolve(value);
  };
  const cancel=()=>done(null);
  const lock=v=>{busy=v;save.disabled=replace.disabled=v;if(album){locked=v;slider.disabled=fit.disabled=full.disabled=v;}};
  if(replace)replace.onchange=async()=>{
   const f=replace.files[0];replace.value='';if(!f||busy)return;
   const attempt=++selection;
   if(album)save.disabled=true;else lock(true);alert.textContent='사진을 열고 있습니다…';
   try{
    const next=await decode(f);if(finished||attempt!==selection){next.close();return;}
    bitmap.close();bitmap=next;fullPhoto=false;artwork=albumRect(bitmap);original=f;x=y=.5;lock(false);scale(1);alert.textContent='';
   }catch(e){if(!finished&&attempt===selection){lock(false);save.disabled=!album;alert.textContent=(e.message||'사진을 열 수 없습니다.')+(album?' 기존 사진을 유지합니다.':' 다른 사진을 선택하거나 취소해 주세요.');}}
  };
  signal?.addEventListener('abort',cancel,{once:true});
  modal.querySelector('[data-crop-cancel]').onclick=cancel;
  modal.oncancel=e=>{
   // A file picker cancellation must not dismiss this editor or its host dialog.
   if(e.target!==modal){e.stopPropagation();return;}
   e.preventDefault();cancel();
  };
  modal.onclick=e=>{if(e.target===modal&&!host){const r=modal.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)cancel();}};
  if(scene)modal.querySelector('[data-crop-original]').onclick=()=>done({crop:null});
  save.onclick=()=>{
   if(busy||save.disabled)return;
   if(scene){done({crop:{x,y,zoom}});return;}
   lock(true);
   const failed=message=>{if(!finished){lock(false);alert.textContent=message||'자른 사진을 파일로 만들지 못했습니다. 다시 시도하거나 다른 사진을 선택해 주세요.';}};
   if(album){uploadCanvasFile(canvas,original).then(value=>done(value),err=>failed(err.message));return;}
   try{canvas.toBlob(blob=>{
    if(finished)return;
    const ext={'image/webp':'webp','image/png':'png','image/jpeg':'jpg'}[blob?.type];
    if(!ext||!blob.size||blob.size>5*1024*1024){failed();return;}
    try{done(new File([blob],'photo.'+ext,{type:blob.type}));}catch{failed();}
   },'image/webp',.9);}catch{failed();}
  };
  try{scale(zoom);}catch{done(null,Error('사진 미리보기를 그리지 못했습니다. 크기를 줄이거나 다른 사진을 선택해 주세요.'));}
 });
}
function photoLightbox(src,label){
 const d=document.createElement('dialog');d.className='photo-lightbox';d.innerHTML='<button class="small-button" aria-label="사진 확대 닫기">닫기</button><img src="'+esc(src)+'" alt="'+esc(label)+'">';document.body.append(d);d.showModal();const originalURL=location.href,marker='photo-'+Date.now();history.pushState({...history.state,photoLightbox:marker},'',location.href);let closed=false;const remove=()=>{if(closed)return;closed=true;d.close();d.remove();window.removeEventListener('popstate',onBack,true);};const onBack=e=>{if(location.href===originalURL){e.photoOverlayHandled=true;e.stopImmediatePropagation();}remove();};const close=()=>{if(history.state?.photoLightbox===marker)history.back();else remove();};d.querySelector('button').onclick=close;d.oncancel=e=>{e.preventDefault();close();};d.onclick=e=>{if(e.target===d)close();};window.addEventListener('popstate',onBack,{once:true,capture:true});
}
document.addEventListener('click',e=>{const b=e.target.closest('.profile-preview-photo');if(b){const img=b.querySelector('img');if(img){e.preventDefault();e.stopPropagation();photoLightbox(img.currentSrc||img.src,img.alt);}}});

const photoCropPending=new WeakMap();
async function cropPhoto(file,options={}){const shape=options.shape==='circle'?'circle':'square';if(!photoCropPending.has(file))photoCropPending.set(file,new Map());const pending=photoCropPending.get(file);if(!pending.has(shape))pending.set(shape,cropPhotoEditor(file,{shape}));try{return await pending.get(shape);}catch(e){pending.delete(shape);throw e;}}
document.addEventListener('change',async e=>{const input=e.target;if(!input.matches('#public-profile-form input[type=file],#profile-gallery-upload input[type=file],input[type=file][name=artist_image],input[type=file][name=producer_image]'))return;const shape=input.matches('#public-profile-form input[type=file],[name=artist_image],[name=producer_image]')?'circle':'square',selected=[...input.files],transfer=new DataTransfer();for(const file of selected){try{const photo=await cropPhoto(file,{shape});transfer.items.add(photo);}catch(err){toast(err.message);}}if(input.isConnected)input.files=transfer.files;});
