(() => {
 const accepted=['image/jpeg','image/png','image/webp'];
 const validFile=(file,max)=>accepted.includes(file.type)&&file.size>0&&file.size<=max*1024*1024;
 async function prepare(file,max){
  const image=await optimizeUploadImage(file,{maxInput:max*1024*1024});
  if(image.type!=='image/webp'||image.size>AifectLoungeCore.loungeLimits.imageBytes)throw Error('이미지를 더 작게 편집해 주세요.');
  const bytes=new Uint8Array(await image.arrayBuffer());let binary='';
  for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(binary);
 }
 const input=(max,limit=5,styled=false)=>styled?`<fieldset class="inquiry-file-picker" aria-label="이미지 첨부">
  <div class="inquiry-file-tools"><input data-case-files type="file" accept="${accepted.join(',')}" multiple hidden>
   <button class="small-button" type="button" data-case-pick>이미지 첨부</button>
   <span data-case-count aria-live="polite">0/${limit}장</span></div>
  <small>JPG·PNG·WebP · 한 장당 ${max}MB 이하</small>
  <div data-case-previews class="case-previews"></div><p data-case-image-error role="status"></p>
 </fieldset>`:`<label class="form-field">이미지 첨부 (선택)
  <input data-case-files type="file" accept="${accepted.join(',')}" multiple>
  <small>최대 ${limit}장 · JPG, PNG, WebP · 한 장당 ${max}MB 이하</small></label>
  <div data-case-previews class="case-previews"></div><p data-case-image-error role="status"></p>`;
 function mount(root,{max=5,limit=5,files=[],existing=[],change=()=>{}}={}){
  const fileInput=root.querySelector('[data-case-files]'),previews=root.querySelector('[data-case-previews]'),error=root.querySelector('[data-case-image-error]');
  const pick=root.querySelector('[data-case-pick]'),count=root.querySelector('[data-case-count]');
  if(pick)pick.onclick=()=>fileInput.click();
  const paint=()=>{
   previews.replaceChildren();
   if(count)count.textContent=(existing.length+files.length)+'/'+limit+'장';
   for(const [i,item] of [...existing,...files].entries()){
    const tile=document.createElement('div'),image=new Image(),button=document.createElement('button');
    image.alt='첨부 이미지 '+(i+1);image.src=item.src;button.type='button';button.className='small-button';
    button.textContent='삭제';button.setAttribute('aria-label','첨부 이미지 '+(i+1)+' 삭제');
    button.onclick=()=>{
     if(item.file){URL.revokeObjectURL(item.src);files.splice(files.indexOf(item),1);}
     else existing.splice(existing.indexOf(item),1);
     error.textContent='';paint();change();
    };
    tile.append(image,button);previews.append(tile);
   }
  };
  fileInput.onchange=()=>{
   if(!fileInput.files.length)return;
   error.textContent='';
   for(const file of fileInput.files){
    if(files.length+existing.length>=limit){error.textContent='이미지는 최대 '+limit+'장까지 첨부할 수 있습니다.';break;}
    if(!validFile(file,max)){error.textContent='한 장당 '+max+'MB 이하의 JPG·PNG·WebP 이미지를 선택해 주세요.';continue;}
    files.push({file,src:URL.createObjectURL(file)});
   }
   fileInput.value='';paint();change();
  };
  paint();
  const encode=async()=>{
   const output=[];
   for(const item of files){
    try{
     item.encoded||=await prepare(item.file,max);
     output.push(item.encoded);
    }catch(error){throw new Error('첨부 이미지를 준비하지 못했습니다. '+error.message);}
   }
   return output;
  };
  encode.reset=()=>{clear(files);fileInput.value='';error.textContent='';paint();};
  return encode;
 }
 const clear=files=>files.splice(0).forEach(item=>URL.revokeObjectURL(item.src));
 window.AifectCaseImages={input,mount,clear,accepted,validFile,prepare};
})();
