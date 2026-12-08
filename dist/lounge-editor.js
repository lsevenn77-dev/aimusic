import {DOMParser as EditorParser,Fragment} from 'prosemirror-model';
import {EditorState,NodeSelection,Plugin,Selection} from 'prosemirror-state';
import {EditorView} from 'prosemirror-view';
import {baseKeymap,chainCommands,exitCode,toggleMark} from 'prosemirror-commands';
import {splitListItem} from 'prosemirror-schema-list';
import {closeHistory,history,redo,redoDepth,undo,undoDepth} from 'prosemirror-history';
import {keymap} from 'prosemirror-keymap';
import {loungeSchema as schema,cleanLoungeDocument} from '../shared/lounge-document.js';
import {loungeBody,loungeCategories,loungeColors,loungeDefaultColor,loungeDocumentText,loungeHasText,loungeHref,loungeImage,loungeImageAlignments,loungeImageURL,loungeLimits as limits,loungeSizes,parseLoungeVideo} from '../shared/lounge-content.js';
import {discardDraft,draftKey,readDraft,saveDraft,saveDraftFiles} from './lounge-drafts.js';

const placeholder='자유롭게 이야기를 나눠 보세요.';
const photoHelp='최대 '+limits.images+'장 · JPG, PNG, WebP · 장당 '+limits.imageInputMB+'MB 이하';
const historyKeys={'Mod-z':undo,'Shift-Mod-z':redo,'Mod-y':redo};
const {paragraph,hard_break,list_item,text_block,image,music,youtube}=schema.nodes;
const option=(value,label,selected)=>`<option value="${esc(value)}"${value===selected?' selected':''}>${esc(label)}</option>`;
const ownMedia=[image,music,youtube];
const tool=(name,label,glyph,pressed='')=>`<button type="button" class="lounge-tool" data-lounge-format="${name}" aria-label="${label}" title="${label}"${pressed}>${icon(glyph,17)}</button>`;

export async function loadEditor({member,post,readTrack}){
 const key=draftKey(member,post?.id),draft=await readDraft(key);
 const tracks=new Map((post?.tracks||(post?.track?[post.track]:[])).map(track=>[track.id,track]));
 const draftTracks=new Set((draft?.document?.content||[]).filter(node=>node.type==='music').map(node=>node.attrs?.id));
 if(draft?.track_id)draftTracks.add(draft.track_id);
 await Promise.all([...draftTracks].filter(id=>id&&!tracks.has(id)).slice(0,limits.music).map(async id=>{
  try{tracks.set(id,(await readTrack(id)).track);}
  catch(error){if(error.name==='AbortError')throw error;}
 }));
 return {key,post,draft,tracks,version:draft?.version??post?.version??0};
}

export function editorMarkup({post,draft},help){
 const title=draft?.title??post?.title??'',category=draft?.category??post?.category??'free';
 return `<form class="lounge-form lounge-composer" data-lounge-editor>
  <header class="lounge-composer-header"><h1>${post?'게시글 수정':'글쓰기'}</h1><div>
   <button type="button" class="small-button" data-lounge-cancel>취소</button>
   <button type="submit" class="primary-button" disabled>${post?'저장':'등록'}</button>
  </div></header>
  <div class="lounge-title-fields">
   <select name="category" data-dropdown="md" data-dropdown-width="full" aria-label="말머리">
    ${Object.entries(loungeCategories).filter(([key])=>key!=='notice').map(([key,label])=>option(key,label,category)).join('')}
   </select>
   <input type="text" name="title" required maxlength="${limits.title}" value="${esc(title)}" aria-label="제목" placeholder="제목을 입력해 주세요." autocomplete="off">
  </div>
  <div class="lounge-editor-frame">
   <div class="lounge-edit-tools" role="group" aria-label="본문 서식">
    <div class="lounge-tool-group">
     <button type="button" class="lounge-tool lounge-size-trigger" data-lounge-menu="size" aria-label="글자 크기" title="글자 크기" aria-expanded="false" aria-controls="lounge-sizes"><span>중간</span>${icon('chevron',16)}</button>
     ${tool('bold','굵게','bold',' aria-pressed="false"')}
     <button type="button" class="lounge-tool lounge-color-trigger" data-lounge-menu="color" aria-label="글자 색상" title="글자 색상" aria-expanded="false" aria-controls="lounge-colors"><span aria-hidden="true">A</span></button>
    </div>
    <div class="lounge-tool-group">${tool('undo','실행 취소','undo')}${tool('redo','다시 실행','redo')}</div>
    <div class="lounge-tool-options" id="lounge-sizes" role="group" aria-label="글자 크기 선택" hidden>
     ${[21,15,13].map(size=>`<button type="button" class="lounge-tool" data-lounge-size="${size}" aria-pressed="false" style="font-size:${size}px">${loungeSizes[size]}</button>`).join('')}
    </div>
    <div class="lounge-tool-options lounge-palette" id="lounge-colors" role="group" aria-label="글자 색상 선택" hidden>
     ${Object.entries(loungeColors).map(([color,label])=>`<button type="button" class="lounge-tool lounge-swatch" data-lounge-color="${color}" aria-label="${label}" aria-pressed="false" title="${label}" style="--swatch:${color}"><span>${icon('check',17)}</span></button>`).join('')}
     <button type="button" class="lounge-tool lounge-palette-reset" data-lounge-color="${loungeDefaultColor}">기본 색상으로 초기화</button>
    </div>
   </div>
   <div class="lounge-body lounge-edit-body" data-lounge-body></div>
   <div class="lounge-editor-footer">
    <button type="button" class="lounge-tool lounge-attachment" data-lounge-photos title="${photoHelp}" aria-describedby="lounge-photo-help">${icon('image',17)}사진</button>
    <span id="lounge-photo-help" class="sr-only">${photoHelp}</span>
    <input type="file" data-lounge-files accept="${AifectCaseImages.accepted.join(',')}" multiple hidden>
    <button type="button" class="lounge-tool lounge-attachment" data-lounge-youtube>${icon('lounge-video',17)}유튜브</button>
    <button type="button" class="lounge-tool lounge-attachment" data-lounge-picker-open>${icon('music',17)}아이펙트 음악</button>
   </div>
   <div class="lounge-upload-feedback"><p data-lounge-image-status class="lounge-editor-status" role="status"></p>
    <button type="button" class="lounge-tool lounge-retry-photo" data-lounge-retry-upload hidden>다시 등록</button></div>
  </div>
  <p class="form-error" role="alert"></p><p class="lounge-editor-status" data-lounge-draft-status role="status"></p>
  <p class="lounge-editor-help">서비스 문의와 개선 건의는 고객센터 ${help}를 이용해 주세요.</p>
 </form>`;
}

function initialDocument(post,draft){
 const media=(ids,track,attached)=>[
  ...ids.map(id=>image.create({id})),...(attached?[music.create(track?{id:track}:{unavailable:0})]:[])
 ];
 if(draft?.document||post?.document){
  const doc=schema.nodeFromJSON(draft?.document??post.document);
  doc.check();
  return doc;
 }
 const container=document.createElement('template');
 container.innerHTML=loungeBody(draft?.body??post?.body??'');
 const parsed=EditorParser.fromSchema(schema).parse(container.content);
 return parsed.copy(parsed.content.append(Fragment.from(media(draft?.keep??post?.images??[],
  draft?draft.track_id:post?.track?.id,draft?draft.track_id||draft.trackUnavailable:post?.has_music))));
}

function cleanPaste(html){
 const template=document.createElement('template');
 template.innerHTML=html;
 template.content.querySelectorAll('script,style,iframe,object,embed,svg,math,link,meta,template,img,picture,source,video,audio,input')
  .forEach(element=>element.remove());
 for(const element of template.content.querySelectorAll('*')){
  const {fontWeight,fontSize,color}=element.style;
  const href=element.tagName==='A'&&loungeHref(element.getAttribute('href'));
  const start=element.tagName==='OL'&&element.getAttribute('start');
  for(const name of element.getAttributeNames())element.removeAttribute(name);
  if(href&&loungeHref(element.textContent.trim())===href)element.setAttribute('href',href);
  if(start)element.setAttribute('start',start);
  if(fontWeight==='bold'||Number(fontWeight)>=600)element.style.fontWeight='bold';
  if(fontSize)element.style.fontSize=fontSize;
  if(color)element.style.color=color;
  if(['EM','I','U','S','STRIKE','DEL'].includes(element.tagName))element.replaceWith(...element.childNodes);
 }
 return template.innerHTML;
}

const autoLink=new Plugin({
 appendTransaction(transactions,previous,state){
  if(!transactions.some(tr=>tr.getMeta('lounge-autolink')||tr.docChanged&&!tr.getMeta('composition')))return;
  const {link}=schema.marks,tr=state.tr;
  state.doc.descendants((node,pos)=>{
   if(!node.isTextblock||node.type===text_block)return;
   const old=[],manual=[],links=[],start=pos+1;
   node.forEach((child,offset)=>{
    const mark=link.isInSet(child.marks);
    if(!mark)return;
    const from=start+offset,to=from+child.nodeSize;
    const list=mark.attrs.auto?old:manual,last=list.at(-1);
    if(last&&last.to===from&&last.href===mark.attrs.href)last.to=to;
    else list.push({from,to,href:mark.attrs.href});
   });
   const text=node.textBetween(0,node.content.size,'',' ');
   for(const match of text.matchAll(/https?:\/\/[^\s<>"'\u3000]+/gi)){
    let value=match[0].replace(/[.,!?;:。！？、]+$/g,'');
    while(value.endsWith(')')&&value.split(')').length>value.split('(').length)value=value.slice(0,-1);
    const href=loungeHref(value),from=start+match.index,to=from+value.length;
    if(href&&!manual.some(range=>range.from<to&&range.to>from))links.push({from,to,href});
   }
   const absent=(list,entry)=>!list.some(item=>item.from===entry.from&&item.to===entry.to&&item.href===entry.href);
   for(const entry of old.filter(item=>absent(links,item)))tr.removeMark(entry.from,entry.to,link.create({href:entry.href,auto:true}));
   for(const entry of links.filter(item=>absent(old,item)))tr.addMark(entry.from,entry.to,link.create({href:entry.href,auto:true}));
   return false;
  });
  if(tr.docChanged)return tr.setStoredMarks(state.storedMarks);
 }
});

const mediaPositions=doc=>{
 const entries=[];
 doc.forEach((node,pos)=>{if(ownMedia.includes(node.type))entries.push({node,pos});});
 return entries;
};
function within(selection,type){
 for(let depth=selection.$from.depth;depth>0;depth--)if(selection.$from.node(depth).type===type)return true;
 return false;
}

function addTrailingParagraph(tr){
 if(ownMedia.includes(tr.doc.lastChild?.type)||tr.doc.lastChild?.type===text_block)
  tr.insert(tr.doc.content.size,paragraph.create());
 return tr;
}

const mediaButton=(action,label,glyph,disabled=false)=>`<button type="button" class="lounge-tool" data-lounge-media="${action}"
 aria-label="${label}" title="${label}"${disabled?' disabled':''}>${icon(glyph,17)}</button>`;
const photoSizes=[25,50,75,100];
const photoCorners=['nw','ne','sw','se'];
const photoPercent=(width,available)=>Math.max(1,Math.min(100,Math.round(width/available*1000)/10));
const photoOption=(action,value,label,glyph)=>`<button type="button" class="lounge-tool" data-lounge-media="${action}"
 value="${value}" aria-pressed="false" aria-label="${label}" title="${label}">${glyph?icon(glyph,17):label}</button>`;

export function mountEditor(root,{post,draft,key,tracks,version},{cancel,submit,complete,openPicker,renderMusic,playMusic,renderVideo,hydrateVideo}){
 const form=root.querySelector('[data-lounge-editor]'),toolbar=form.querySelector('.lounge-edit-tools');
 const host=form.querySelector('[data-lounge-body]'),status=form.querySelector('[data-lounge-image-status]');
 const draftStatus=form.querySelector('[data-lounge-draft-status]'),fileInput=form.querySelector('[data-lounge-files]');
 const categoryMenu=AifectDropdown.mount(form.elements.category);
 const submitButton=form.querySelector('button[type=submit]'),cancelButton=form.querySelector('[data-lounge-cancel]');
 const local={form,dirty:!!draft,hash:location.hash};
 const photos=new Map((post?.images||[]).map(id=>[id,{src:loungeImageURL(post.id,id)}]));
 for(const [id,file] of draft?.files||[])photos.set(id,{file,src:URL.createObjectURL(file)});
 const originals=new Set(post?.images||[]),mediaViews=new Set(),max=limits.imageInputMB;
 const originalTracks=new Set((post?.tracks||(post?.track?[post.track]:[])).map(track=>track.id));
 let request=draft?.request||crypto.randomUUID(),persistedFiles='',selectionFrame=0,disposed=false,modal=null,uploading=false;
 const conflict=version!==(post?.version||0);
 if(conflict)draftStatus.textContent='게시글이 다른 곳에서 수정되었습니다. 임시 작성 내용을 복사한 뒤 게시글을 다시 열어 주세요.';
 const storageError=()=>{if(!disposed&&!conflict)draftStatus.textContent='이 브라우저에서 임시 내용을 보관하지 못했습니다.';};
 const ownPopup=dialog=>{modal={dialog,content:dialog.querySelector('.support-case')};};
 const mediaControls=(first,last,name)=>
  `<div class="lounge-media-actions" role="group" aria-label="${name} 위치 및 삭제">
   ${mediaButton('up',name+' 위로 이동','chevron',first)}${mediaButton('down',name+' 아래로 이동','chevron',last)}
   ${mediaButton('remove',name+' 삭제','trash')}</div>`;
 const photoOptions=`<div class="lounge-tool-group lounge-image-sizes" role="group" aria-label="사진 크기">
   ${photoSizes.map(value=>photoOption('width',value,value+'%')).join('')}
   <output class="lounge-image-size" aria-label="현재 사진 크기" aria-live="off" hidden></output></div>
  <div class="lounge-tool-group" role="group" aria-label="사진 정렬">
   ${Object.entries(loungeImageAlignments).map(([value,label])=>photoOption('align',value,label,'align-'+value)).join('')}</div>`;
 function mediaView(node,editor,getPos){
  const photo=node.type===image,video=node.type===youtube,dom=document.createElement(photo?'figure':'div');
  let displayed='',resize=null;
  dom.contentEditable='false';
  dom.className=photo?'lounge-inline-image lounge-editor-image':video?'lounge-inline-video':'lounge-inline-music';
  function paintPhoto(width=node.attrs.width){
   const preview=dom.querySelector('.lounge-image-preview');
   if(!preview)return;
   preview.style.setProperty('--lounge-image-width',width===null?'':width+'%');
   preview.classList.toggle('lounge-sized-image',width!==null);
   preview.dataset.loungeAlign=node.attrs.align;
   for(const button of dom.querySelectorAll('[aria-pressed]')){
    const pressed=button.dataset.loungeMedia==='width'?Number(button.value)===width:button.value===node.attrs.align;
    button.setAttribute('aria-pressed',String(pressed));
   }
   const output=dom.querySelector('.lounge-image-size');
   output.hidden=width===null||photoSizes.includes(width);
   output.value=output.hidden?'':width+'%';
  }
  function changePhoto(action,value){
   const pos=getPos();
   if(form._busy||typeof pos!=='number'||node.attrs[action]===value)return;
   const tr=closeHistory(editor.state.tr).setNodeAttribute(pos,action,value);
   editor.dispatch(tr.setSelection(NodeSelection.create(tr.doc,pos)));
  }
  function resizeWidth(event){
   const {x,y,signX,signY,aspect,width,available}=resize;
   const dx=(event.clientX-x)*signX,dy=(event.clientY-y)*signY;
   // Project the pointer motion onto the image's diagonal.
   return photoPercent(width+(dx+dy*aspect)/(1+aspect*aspect),available);
  }
  if(photo){
   dom.addEventListener('pointerdown',event=>{
    const corner=event.target.closest('[data-lounge-resize]')?.dataset.loungeResize;
    if(!corner||event.button!==0||event.pointerType==='touch'||resize||form._busy)return;
    const rect=dom.querySelector('img').getBoundingClientRect(),available=dom.clientWidth;
    if(!rect.width||!rect.height||!available)return;
    event.preventDefault();
    resize={pointerId:event.pointerId,x:event.clientX,y:event.clientY,width:rect.width,available,aspect:rect.height/rect.width,
     signX:corner.endsWith('w')?-1:1,signY:corner.startsWith('n')?-1:1,preview:node.attrs.width};
    dom.setPointerCapture(event.pointerId);
   });
   dom.addEventListener('pointermove',event=>{
    if(resize?.pointerId!==event.pointerId)return;
    resize.preview=resizeWidth(event);paintPhoto(resize.preview);
   });
   const endResize=event=>{
    if(resize?.pointerId!==event.pointerId)return;
    const next=event.type==='pointerup'?resizeWidth(event):null,start=photoPercent(resize.width,resize.available);
    resize=null;
    if(next!==null&&next!==start)changePhoto('width',next);
    paintPhoto();
   };
   for(const type of ['pointerup','pointercancel','lostpointercapture'])dom.addEventListener(type,endResize);
  }
  function paint(){
   const pos=getPos();
   if(typeof pos!=='number')return;
   const index=editor.state.doc.resolve(pos).index(),first=!index,last=index===editor.state.doc.childCount-1||
    index===editor.state.doc.childCount-2&&editor.state.doc.lastChild.eq(paragraph.create());
   let markup;
   if(photo){
    const item=photos.get(node.attrs.id),message=item?.error||(item?.preparing?'사진 준비 중…':uploading&&item?.file?'사진 업로드 중…':'');
    markup=`<div class="lounge-image-preview"><button type="button" aria-label="첨부 사진 편집" data-lounge-photo>${item?.src?
     loungeImage(item.src,'게시글 첨부 사진'):'임시 사진을 다시 첨부해 주세요.'}</button>${item?.src?
     photoCorners.map(corner=>`<span data-lounge-resize="${corner}" aria-hidden="true"></span>`).join(''):''}</div>`+
     `<figcaption>${message?'<span role="status">'+esc(message)+'</span>':''}
      ${item?.error?'<button type="button" class="lounge-tool lounge-retry-photo" data-lounge-media="retry">다시 시도</button>':''}
      <div class="lounge-image-tools" role="group" aria-label="사진 편집 도구">
       ${photoOptions}${mediaControls(first,last,'사진')}</div></figcaption>`;
   }else if(video){
    markup=renderVideo(node.attrs,mediaControls(first,last,'영상'));
   }else{
    markup=renderMusic(tracks.get(node.attrs.id),mediaControls(first,last,'음악'));
   }
   if(markup!==displayed){
    dom.innerHTML=displayed=markup;
    if(video)hydrateVideo(dom.querySelector('[data-lounge-video]'));
   }
   if(photo)paintPhoto(resize?resize.preview:node.attrs.width);
  }
  dom.addEventListener('click',event=>{
   const button=event.target.closest('button');if(!button||form._busy)return;
   const {loungeMedia:action,loungePlay:track}=button.dataset,pos=getPos();
   if(track){
    button.disabled=true;void playMusic(track).catch(error=>toast(error.message)).finally(()=>{button.disabled=false;});return;
   }
   if(typeof pos!=='number')return;
   if(photo){
    const focusEditor=()=>{if(event.detail&&matchMedia('(pointer:fine)').matches)editor.focus();};
    if(button.hasAttribute('data-lounge-photo')){
     editor.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc,pos)));
     focusEditor();return;
    }
    if(action==='width'||action==='align'){
     changePhoto(action,action==='width'?Number(button.value):button.value);
     focusEditor();return;
    }
   }
   if(!action)return;
   if(action==='retry'){void preparePhoto(node.attrs.id);return;}
   const tr=editor.state.tr;
   if(action==='remove'){
    if(photo)status.textContent='';
    tr.delete(pos,pos+node.nodeSize);
    tr.setSelection(Selection.near(tr.doc.resolve(Math.min(pos,tr.doc.content.size))));
   }else{
    const delta=action==='up'?-1:1,index=tr.doc.resolve(pos).index(),other=tr.doc.maybeChild(index+delta);
    if(!other)return;
    const start=delta===-1?pos-other.nodeSize:pos,end=delta===-1?pos+node.nodeSize:pos+node.nodeSize+other.nodeSize;
    tr.replaceWith(start,end,delta===-1?[node,other]:[other,node]);
    tr.setSelection(NodeSelection.create(tr.doc,delta===-1?start:pos+other.nodeSize));
   }
   editor.dispatch(addTrailingParagraph(tr));
   if(!photo||event.detail&&matchMedia('(pointer:fine)').matches)editor.focus();
  });
  mediaViews.add(paint);queueMicrotask(()=>{if(mediaViews.has(paint))paint();});
  return {dom,stopEvent:event=>(!photo||event.type!=='drop'&&event.type!=='paste')&&!!event.target.closest?.('button,[data-lounge-resize]'),
   ignoreMutation:record=>record.type!=='selection',
   ...(photo&&{
    selectNode(){dom.classList.add('ProseMirror-selectednode');},
    deselectNode(){dom.classList.remove('ProseMirror-selectednode');resize=null;paintPhoto();}
   }),
   update(value){if(photo?value.type!==image||value.attrs.id!==node.attrs.id:!value.sameMarkup(node))return false;node=value;return true;},
   destroy(){mediaViews.delete(paint);}};
 }

 const keys={
  ...historyKeys,'Mod-b':toggleMark(schema.marks.strong),'Mod-Enter':exitCode,
  Enter:splitListItem(list_item),'Shift-Enter':chainCommands((state,dispatch)=>{
   if(within(state.selection,text_block))return false;
   if(dispatch)dispatch(state.tr.replaceSelectionWith(hard_break.create()).scrollIntoView());
   return true;
  },baseKeymap.Enter)
 };
 let doc=initialDocument(post,draft);
 if(ownMedia.includes(doc.lastChild?.type)||doc.lastChild?.type===text_block)doc=doc.copy(doc.content.append(Fragment.from(paragraph.create())));
 const editor=new EditorView(host,{
  state:EditorState.create({schema,doc,plugins:[history(),autoLink,keymap(keys),keymap(baseKeymap)]}),
  attributes:{role:'textbox','aria-label':'본문','aria-multiline':'true','aria-placeholder':placeholder},
  editable:()=>!form._busy,
  nodeViews:{image:mediaView,music:mediaView,youtube:mediaView},
  handleClickOn(_view,_pos,node){return node.type===image;},
  transformPastedHTML:cleanPaste,
  handleDOMEvents:{
   paste(_view,event){return attachFiles(event,event.clipboardData);},
   drop(_view,event){return attachFiles(event,event.dataTransfer,editor.posAtCoords({left:event.clientX,top:event.clientY})?.pos);}
  },
  dispatchTransaction(transaction){
   const previous=editor.state;
   editor.updateState(previous.apply(transaction));
   if(!previous.doc.eq(editor.state.doc)){
    for(const paint of mediaViews)paint();
    persist();
   }else sync();
   if(transaction.selectionSet)revealSoon();
  }
 });

 function insertMedia(nodes,position=editor.state.selection.to){
  const point=editor.state.doc.resolve(position);
  if(point.depth&&point.parent.isTextblock){
   if(point.parentOffset===0)position=point.before();
   else if(point.parentOffset===point.parent.content.size)position=point.after();
  }
  const tr=editor.state.tr.replaceWith(position,position,nodes);
  addTrailingParagraph(tr);
  const end=tr.mapping.map(position,1);
  tr.setSelection(Selection.near(tr.doc.resolve(Math.min(end,tr.doc.content.size))));
  editor.dispatch(tr);
 }

 function attachFiles(event,data,position){
  const files=Array.from(data?.files||[]);
  if(!files.length)return false;
  event.preventDefault();
  if(!form._busy)addPhotos(files,position);
  return true;
 }
 function addPhotos(files,position){
  const available=limits.images-mediaPositions(editor.state.doc).filter(e=>e.node.type===image).length;
  const valid=files.filter(file=>AifectCaseImages.validFile(file,max));
  status.textContent=valid.length!==files.length?'장당 '+max+'MB 이하의 JPG·PNG·WebP 사진을 선택해 주세요.':
   valid.length>available?'사진은 최대 '+limits.images+'장까지 첨부할 수 있습니다.':'';
  const nodes=valid.slice(0,available).map(file=>{
   const id=crypto.randomUUID();
   photos.set(id,{file,src:URL.createObjectURL(file),preparing:true});
   return image.create({id});
  });
  if(!nodes.length)return;
  insertMedia(nodes,position);
  for(const node of nodes)void preparePhoto(node.attrs.id);
 }
 async function preparePhoto(id){
  const item=photos.get(id);
  item.preparing=true;item.error='';
  for(const paint of mediaViews)paint();
  sync();
  try{item.encoded=await AifectCaseImages.prepare(item.file,max);}
  catch(error){item.error=error.message;}
  finally{
   item.preparing=false;
   if(!disposed){for(const paint of mediaViews)paint();sync();}
  }
 }

 const commands={bold:keys['Mod-b'],undo,redo};
 const buttonMap=new Map(Array.from(toolbar.querySelectorAll('[data-lounge-format]'),button=>[button.dataset.loungeFormat,button]));
 const sizeButton=toolbar.querySelector('[data-lounge-menu=size]'),colorButton=toolbar.querySelector('[data-lounge-menu=color]');
 const sizeOptions=[...toolbar.querySelectorAll('[data-lounge-size]')],swatches=[...toolbar.querySelectorAll('.lounge-swatch')];
 const documentJSON=()=>editor.state.doc.toJSON();
 const snapshot=()=>({title:form.elements.title.value,category:form.elements.category.value,document:documentJSON()});
 const signature=value=>JSON.stringify(value);
 const baselineDoc=initialDocument(post,null);
 const initialDoc=ownMedia.includes(baselineDoc.lastChild?.type)||baselineDoc.lastChild?.type===text_block?
  baselineDoc.copy(baselineDoc.content.append(Fragment.from(paragraph.create()))):baselineDoc;
 const baseline=signature({title:post?.title||'',category:post?.category||'free',document:initialDoc.toJSON()});
 let previous=signature(snapshot());
 const retry=form.querySelector('[data-lounge-retry-upload]');
 function sync(){
  const {selection,storedMarks,doc}=editor.state,text=loungeDocumentText(documentJSON());
  editor.dom.toggleAttribute('data-empty',doc.childCount===1&&doc.firstChild.eq(paragraph.create()));
  const {strong,size,color}=schema.marks;
  const marks=storedMarks||(!selection.empty&&selection.$from.nodeAfter?.marks)||selection.$from.marks();
  const activeSize=size.isInSet(marks)?.attrs.value||15,activeColor=color.isInSet(marks)?.attrs.value||loungeDefaultColor;
  sizeButton.querySelector('span').textContent=loungeSizes[activeSize];
  sizeButton.setAttribute('aria-label','글자 크기, '+loungeSizes[activeSize]);
  colorButton.setAttribute('aria-label','글자 색상, '+loungeColors[activeColor]);
  colorButton.style.setProperty('--lounge-text-color',activeColor);
  for(const button of sizeOptions)button.setAttribute('aria-pressed',String(Number(button.dataset.loungeSize)===activeSize));
  for(const button of swatches)button.setAttribute('aria-pressed',String(button.dataset.loungeColor===activeColor));
  sizeButton.disabled=colorButton.disabled=!!form._busy;
  if(text.length>limits.body){
   status.textContent='본문은 '+limits.body.toLocaleString('ko-KR')+'자까지 입력할 수 있습니다.';
   status.dataset.limit='true';
  }else if(status.dataset.limit){delete status.dataset.limit;status.textContent='';}
  for(const [name,button] of buttonMap){
   if(name==='bold')button.setAttribute('aria-pressed',String(selection.empty?!!strong.isInSet(marks):doc.rangeHasMark(selection.from,selection.to,strong)));
   button.disabled=!!form._busy||(name==='undo'&&!undoDepth(editor.state))||(name==='redo'&&!redoDepth(editor.state));
  }
  const ready=mediaPositions(doc).every(({node})=>{
   if(node.type===music)return node.attrs.unavailable!==null||tracks.has(node.attrs.id)||originalTracks.has(node.attrs.id);
   if(node.type===youtube)return true;
   const item=photos.get(node.attrs.id);
   return !!item&&(!item.file||!!item.encoded);
  });
  submitButton.disabled=!!form._busy||conflict||!form.elements.title.value.trim()||!loungeHasText(text)||text.length>limits.body||!ready;
  retry.disabled=submitButton.disabled;
 }

 function persist(){
  const value=snapshot(),current=signature(value);
  if(current!==previous){request=crypto.randomUUID();previous=current;retry.hidden=true;}
  local.dirty=current!==baseline||conflict;
  if(!local.dirty){
   discardDraft(key);persistedFiles='';sync();return;
  }
  try{saveDraft(key,{...value,version,request});}catch{storageError();}
  const files=value.document.content.filter(node=>node.type==='image'&&photos.get(node.attrs.id)?.file)
   .map(node=>[node.attrs.id,photos.get(node.attrs.id).file]).sort(([a],[b])=>a.localeCompare(b));
  const fileSignature=files.map(([id])=>id).join(',');
  if(fileSignature!==persistedFiles){
   persistedFiles=fileSignature;
   void saveDraftFiles(key,files).catch(()=>{persistedFiles='';storageError();});
  }
  sync();
 }

 let openMenu;
 function closeMenu(){
  if(!openMenu)return;
  openMenu.setAttribute('aria-expanded','false');
  document.getElementById(openMenu.getAttribute('aria-controls')).hidden=true;
  openMenu=null;
 }
 const outside=event=>{
  if(!toolbar.contains(event.target))closeMenu();
  const {selection,tr}=editor.state;
  if(!(selection instanceof NodeSelection)||selection.node.type!==image)return;
  const hit=event.target.closest?.('.lounge-image-preview,figcaption');
  if(hit&&editor.nodeDOM(selection.from)?.contains(hit))return;
  const cursor=Selection.findFrom(selection.$to,1,true)||Selection.findFrom(selection.$from,-1,true);
  if(cursor)editor.dispatch(tr.setSelection(cursor));
 };
 const escapeMenu=event=>{
  if(event.key!=='Escape'||!openMenu)return;
  event.preventDefault();
  const button=openMenu;
  closeMenu();button.focus();
 };
 document.addEventListener('pointerdown',outside,true);
 document.addEventListener('keydown',escapeMenu);
 function applyStyle(mark,value,isDefault){
  const {from,to,empty,$from}=editor.state.selection,tr=editor.state.tr;
  if(empty){
   tr.removeStoredMark(mark);
   if(!isDefault&&$from.parent.type.allowsMarkType(mark))tr.addStoredMark(mark.create({value}));
  }else{
   tr.removeMark(from,to,mark);
   if(!isDefault)tr.addMark(from,to,mark.create({value}));
  }
  editor.dispatch(tr);editor.focus();revealSoon();
 }

 toolbar.addEventListener('mousedown',event=>{if(event.target.closest('button'))event.preventDefault();});
 toolbar.addEventListener('click',event=>{
  const button=event.target.closest('button');
  if(!button||form._busy)return;
  const {loungeFormat,loungeMenu,loungeSize,loungeColor}=button.dataset,show=loungeMenu&&button!==openMenu;
  closeMenu();
  if(show){
   openMenu=button;
   button.setAttribute('aria-expanded','true');
   const options=document.getElementById(button.getAttribute('aria-controls'));
   options.hidden=false;
   if(!event.detail)options.querySelector('[aria-pressed=true]')?.focus();
  }else if(loungeSize)applyStyle(schema.marks.size,Number(loungeSize),loungeSize==='15');
  else if(loungeColor)applyStyle(schema.marks.color,loungeColor,loungeColor===loungeDefaultColor);
  else if(loungeFormat){
   commands[loungeFormat](editor.state,editor.dispatch,editor);editor.focus();revealSoon();
  }
 });
 host.addEventListener('click',event=>{if(event.target.closest('a'))event.preventDefault();});
 form.addEventListener('input',event=>{if(event.target.name==='title'||event.target.name==='category')persist();});
 form.querySelector('[data-lounge-photos]').onclick=()=>fileInput.click();
 fileInput.onchange=()=>{
  addPhotos(Array.from(fileInput.files));fileInput.value='';
 };
 form.querySelector('[data-lounge-youtube]').onclick=()=>{
  if(mediaPositions(editor.state.doc).filter(({node})=>node.type===youtube).length>=limits.videos){
   toast('유튜브 영상은 최대 '+limits.videos+'개까지 첨부할 수 있습니다.');return;
  }
  const dialog=AifectSupport.popup('유튜브 영상 첨부',`<form class="lounge-video-form">
   <p>첨부할 유튜브 영상 또는 쇼츠의 링크를 입력해 주세요.</p>
   <input name="url" type="text" inputmode="url" maxlength="2048" autocomplete="off" aria-label="유튜브 URL" autofocus placeholder="https://www.youtube.com/watch?v=…" required>
   <p class="form-error" role="alert"></p><div class="lounge-actions">
    <button type="button" class="small-button" data-youtube-close>닫기</button>
    <button type="submit" class="primary-button">영상 첨부</button></div></form>`);
  ownPopup(dialog);
  const videoForm=dialog.querySelector('form');
  videoForm.querySelector('[data-youtube-close]').onclick=()=>dialog.close();
  videoForm.elements.url.oninput=()=>{videoForm.querySelector('.form-error').textContent='';};
  videoForm.onsubmit=event=>{
   event.preventDefault();
   if(disposed||form._busy)return;
   const data=parseLoungeVideo(videoForm.elements.url.value.trim());
   if(!data){videoForm.querySelector('.form-error').textContent='유튜브 영상 또는 쇼츠의 주소를 확인해 주세요.';return;}
   insertMedia([youtube.create(data)]);
   dialog.close();editor.focus();
  };
 };
 form.querySelector('[data-lounge-picker-open]').onclick=()=>{
  if(mediaPositions(editor.state.doc).filter(({node})=>node.type===music).length>=limits.music){
   toast('아이펙트 음악은 최대 '+limits.music+'곡까지 첨부할 수 있습니다.');return;
  }
  ownPopup(openPicker(track=>{
   if(disposed||form._busy)return;
   if(mediaPositions(editor.state.doc).some(({node})=>node.type===music&&node.attrs.id===track.id)){
    toast('이미 첨부한 곡입니다.');return;
   }
   tracks.set(track.id,track);
   insertMedia([music.create({id:track.id})]);
  }));
 };
 cancelButton.onclick=()=>{
  if(form._busy||local.dirty&&!confirm('작성 중인 글을 폐기하시겠습니까?'))return;
  discardDraft(key);local.dirty=false;cancel();
 };
 retry.onclick=()=>form.requestSubmit(submitButton);
 form._lockWorkspace=busy=>{
  uploading=busy&&mediaPositions(editor.state.doc).some(({node})=>node.type===image&&photos.get(node.attrs.id)?.file);
  categoryMenu.set({disabled:busy});form.elements.title.readOnly=busy;
  for(const button of form.querySelectorAll('[data-lounge-cancel],[data-lounge-photos],[data-lounge-youtube],[data-lounge-picker-open]'))button.disabled=busy;
  editor.setProps({editable:()=>!busy});
  for(const paint of mediaViews)paint();
  sync();
 };
 const save=busyForm(form,async()=>{
  const {document,title,category}=snapshot(),keep_images=[],images=[];
  for(const node of document.content){
   if(node.type!=='image')continue;
   const id=node.attrs.id;
   if(originals.has(id))keep_images.push(id);
   else{node.attrs={...node.attrs,id:'new:'+images.length};images.push(photos.get(id).encoded);}
  }
  const outgoing={request_id:request,title,category,document:cleanLoungeDocument(document,{pending:true}),keep_images,images,
   ...(post?{version}:{})};
  status.textContent=images.length?'사진을 업로드하고 있습니다.':'게시글을 저장하고 있습니다.';
  retry.hidden=true;
  try{
   const result=await submit(outgoing);
   discardDraft(key);local.dirty=false;if(!disposed)complete(result);
  }catch(error){
   status.textContent=images.length?'사진이 포함된 글의 등록을 완료하지 못했습니다.':'';
   if(images.length)retry.hidden=false;
   throw error;
  }
 });
 form.onsubmit=event=>{if(submitButton.disabled){event.preventDefault();return;}return save(event);};

 function revealSoon(){
  if(selectionFrame||!window.AifectMobileInput?.isMobile()||!editor.hasFocus())return;
  selectionFrame=requestAnimationFrame(()=>{
   selectionFrame=0;
   if(disposed||editor.composing||!editor.hasFocus())return;
   const viewport=window.AifectMobileInput.measure();
   if(!viewport.keyboard)return;
   const caret=editor.coordsAtPos(editor.state.selection.head);
   const player=document.querySelector('.player:not([hidden])')?.getBoundingClientRect();
   const bottom=player?.height&&player.top>=viewport.top&&player.top<viewport.bottom?player.top:viewport.bottom;
   const covered=caret.bottom-bottom+18;
   if(covered>0)window.scrollBy({top:covered,behavior:'instant'});
  });
 }
 window.visualViewport?.addEventListener('resize',revealSoon);
 editor.dom.addEventListener('input',revealSoon);
 editor.dom.addEventListener('compositionend',()=>{
  requestAnimationFrame(()=>{
   if(disposed||editor.composing)return;
   editor.dispatch(editor.state.tr.setMeta('lounge-autolink',true));revealSoon();
  });
 });
 const warn=event=>{if(local.dirty){event.preventDefault();event.returnValue='';}};
 window.addEventListener('beforeunload',warn);
 registerRouteCleanup(()=>{
  disposed=true;cancelAnimationFrame(selectionFrame);window.visualViewport?.removeEventListener('resize',revealSoon);
  document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',escapeMenu);
  window.removeEventListener('beforeunload',warn);
  if(modal?.content?.isConnected&&modal.dialog.open)modal.dialog.close();
  editor.destroy();categoryMenu.destroy();
  for(const item of photos.values())if(item.file)URL.revokeObjectURL(item.src);
 });
 sync();
 for(const {node} of mediaPositions(editor.state.doc))if(node.type===image&&photos.get(node.attrs.id)?.file)void preparePhoto(node.attrs.id);
 return local;
}
