(() => {
 const accepted=['image/jpeg','image/png','image/webp'];
 const input=(max,limit=5)=>`<label class="form-field">이미지 첨부 (선택)
  <input data-case-files type="file" accept="${accepted.join(',')}" multiple>
  <small>최대 ${limit}장 · JPG, PNG, WebP · 한 장당 ${max}MB 이하</small></label>
  <div data-case-previews class="case-previews"></div><p data-case-image-error role="status"></p>`;
 function mount(root,{max=5,limit=5,files=[],existing=[],change=()=>{}}={}){
  const fileInput=root.querySelector('[data-case-files]'),previews=root.querySelector('[data-case-previews]'),error=root.querySelector('[data-case-image-error]');
  const paint=()=>{
   previews.replaceChildren();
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
    if(!accepted.includes(file.type)||file.size<1||file.size>max*1024*1024){error.textContent='한 장당 '+max+'MB 이하의 JPG·PNG·WebP 이미지를 선택해 주세요.';continue;}
    files.push({file,src:URL.createObjectURL(file)});
   }
   fileInput.value='';paint();change();
  };
  paint();
  return async()=>{
   const output=[];
   for(const item of files){
    try{
     if(!item.encoded){
      const image=await optimizeUploadImage(item.file,{maxInput:max*1024*1024});
      if(image.type!=='image/webp'||image.size>AifectLoungeCore.loungeLimits.imageBytes)throw Error('이미지를 더 작게 편집해 주세요.');
      const bytes=new Uint8Array(await image.arrayBuffer());let binary='';
      for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
      item.encoded=btoa(binary);
     }
     output.push(item.encoded);
    }catch(error){throw new Error('첨부 이미지를 준비하지 못했습니다. '+error.message);}
   }
   return output;
  };
 }
 const clear=files=>files.splice(0).forEach(item=>URL.revokeObjectURL(item.src));
 window.AifectCaseImages={input,mount,clear};
})();
