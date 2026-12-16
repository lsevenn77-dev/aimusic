// Measured against the stored bytes. Replacing the cover invalidates its crop.
const verifiedAlbumCrops=new Map([
 ['/media/97eec470-d459-438d-b015-162eec664f83/cover',{version:'d0390f8b-2edc-4e2e-bfe1-f8d9b10eef31',width:1448,height:1448,square:[57,58,1337]}], // 비익조
 ['/media/32e807ed-0eba-4745-9a91-86af41cda770/cover',{version:'8cefbf89-22d9-4f84-9f67-579aa947a48a',width:1445,height:1451,square:[45,47,1352]}], // 목적지없는밤
 ['/media/72350963-fca8-4e04-81e3-83584f128d2d/cover',{version:'56c729e3-4501-4982-95b0-8ff5fc841844',width:1466,height:1600,square:[0,0,1466]}], // 멈춰진시계의밤
 ['/media/78ef8854-7927-42ba-812e-9d9720e8c2af/cover',{version:'5ae09834-8490-47c9-b366-e3f9aea55a41',width:1080,height:938,square:[100,25,881]}], // 신발끈을 묶고
 ['/media/23a43605-eba5-4638-b577-4ef6cf8c4c8f/cover',{version:'992ab8b7-7e16-49a9-a123-dcac67cfcd7a',width:1254,height:1254,square:[49,49,1156]}] // 미완결
]);

function verifiedAlbumCrop(url,width,height){
 const {pathname,searchParams}=new URL(url);
 const entry=verifiedAlbumCrops.get(pathname);
 if(entry?.version!==searchParams.get('v')||entry.width!==width||entry.height!==height)return null;
 const [x,y,side]=entry.square;
 return {x,y,width:side,height:side};
}

function albumContentRect(source,width,height){
 const full={x:0,y:0,width,height};
 // A square cover can already be the artist's confirmed crop.
 if(width===height)return full;
 const ratio=Math.min(1,512/Math.max(width,height));
 const canvas=document.createElement('canvas');
 const cols=canvas.width=Math.max(1,Math.round(width*ratio)),rows=canvas.height=Math.max(1,Math.round(height*ratio));
 let pixels;
 try{
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(source,0,0,cols,rows);
  pixels=ctx.getImageData(0,0,cols,rows).data;
 }catch{return full;}
 finally{canvas.width=canvas.height=1;}

 function matteRange(horizontal,crossStart,crossEnd){
  const length=horizontal?cols:rows,span=crossEnd-crossStart;
  const from=Math.ceil(crossStart+span*.1),to=Math.floor(crossEnd-span*.1),count=to-from;
  if(count<12)return null;
  function findEdge(start,step){
   let transition=0;
   for(let distance=0;distance<=Math.floor(length*.35);distance++){
    const line=start+step*distance;
    let dark=0,light=0;
    for(let cross=from;cross<to;cross++){
     const i=4*(horizontal?cross*cols+line:line*cols+cross);
     const level=Math.max(pixels[i],pixels[i+1],pixels[i+2]),alpha=pixels[i+3];
     if(alpha<16||level<=48)dark++;
     if(alpha>=224&&level>=64)light++;
    }
    if(light>=count*.55)return distance;
    if(dark<count*.9&&++transition>3)return 0;
   }
   return 0;
  }
  const start=findEdge(0,1),end=findEdge(length-1,-1);
  // Require a clear pair of dark margins so dark artwork is unlikely to be trimmed.
  const min=Math.max(3,Math.ceil(length*.03));
  return Math.min(start,end)>=min&&Math.max(start,end)<=2*Math.min(start,end)?[start,length-end]:null;
 }

 const portrait=height>width;
 const main=matteRange(!portrait,0,portrait?cols:rows);
 if(!main)return full;
 const cross=matteRange(portrait,...main);
 const [left,right]=portrait?(cross||[0,cols]):main;
 const [top,bottom]=portrait?main:(cross||[0,rows]);
 const x=Math.ceil(left*width/cols),y=Math.ceil(top*height/rows);
 return {x,y,width:Math.floor(right*width/cols)-x,height:Math.floor(bottom*height/rows)-y};
}

(() => {
 const selector='.mini-cover > img,.album-art > img,.home-track-art > img,.chart-feature-art > img,.mp-track-cover > img,.work-feed-photo > img,.collection-tile > img,.play-song-art > img,.public-track-art > img,[data-cover-preview] > img';
 const layouts=new Map(),adjusted=new WeakSet();
 const isAlbum=image=>/^\/media\/[\w-]+\/cover(?:\?|$)/.test(image.getAttribute('src')||'');
 function frameArtwork(image){
  if(!image.matches?.(selector))return;
  if(adjusted.delete(image)){
   image.style.removeProperty('object-position');
   image.style.removeProperty('translate');
   image.style.removeProperty('scale');
  }
  const width=image.naturalWidth,height=image.naturalHeight;
  if(!width||!height||!isAlbum(image))return;
  const key=image.currentSrc;
  let crop=layouts.get(key);
  if(!crop){
   crop=verifiedAlbumCrop(key,width,height);
   if(!crop&&width===height)return;
   crop??=albumContentRect(image,width,height);
   if(layouts.size>=128)layouts.delete(layouts.keys().next().value);
   layouts.set(key,crop);
  }
  const aspect=image.closest('.collage-2,.collage-3 > .collection-tile:first-child')?0.5:1;
  const visibleHeight=Math.min(height,width/aspect),visibleWidth=visibleHeight*aspect;
  const halfWidth=visibleWidth/2,halfHeight=visibleHeight/2;
  if(crop.x<=width/2-halfWidth&&crop.y<=height/2-halfHeight&&crop.x+crop.width>=width/2+halfWidth&&crop.y+crop.height>=height/2+halfHeight)return;
  const cropHeight=Math.min(crop.height,crop.width/aspect),cropWidth=cropHeight*aspect;
  const x=crop.x+crop.width/2,y=crop.y+crop.height/2;
  const cx=Math.max(halfWidth,Math.min(width-halfWidth,x)),cy=Math.max(halfHeight,Math.min(height-halfHeight,y));
  const position=(center,half,length)=>length===2*half?50:100*(center-half)/(length-2*half);
  image.style.objectPosition=position(cx,halfWidth,width)+'% '+position(cy,halfHeight,height)+'%';
  image.style.translate=100*(cx-x)/cropWidth+'% '+100*(cy-y)/cropHeight+'%';
  image.style.scale=String(visibleHeight/cropHeight);
  adjusted.add(image);
 }
 function fallback(image){
  if(!image.matches?.(selector)||!isAlbum(image))return;
  if(image.closest('.public-track-art'))image.src='/assets/aifect-mark.svg';
  else if(image.closest('[data-cover-preview]'))image.src='/assets/brand/20261117/aifect-icon-512.png';
 }
 document.addEventListener('load',event=>frameArtwork(event.target),true);
 document.addEventListener('error',event=>fallback(event.target),true);
 document.querySelectorAll(selector).forEach(image=>{
  if(image.complete)(image.naturalWidth?frameArtwork:fallback)(image);
 });
})();
