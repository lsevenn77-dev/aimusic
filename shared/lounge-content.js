import {escapeHTML as esc} from './site-info.js';
import {loungeCode,loungeHref} from './lounge.js';

export * from './lounge.js';

export const loungeDocumentPrefix='AIFECT_LOUNGE_V1:';
export const loungeMedia=node=>node.type==='image'||node.type==='music'||node.type==='youtube';
export const loungeImageAlignments=Object.freeze({left:'왼쪽 정렬',center:'가운데 정렬',right:'오른쪽 정렬'});
export const loungeImageWidth=value=>typeof value==='number'&&value>=1&&value<=100;
export const loungeSizes=Object.freeze({21:'크게',15:'중간',13:'작게'});
export const loungeColors=Object.freeze({
 '#E5E7EB':'기본 본문','#FFFFFF':'흰색','#9CA3AF':'회색','#8EDDD2':'민트',
 '#B89CFF':'보라','#F59BC4':'핑크','#8DC8FF':'하늘색','#FFD166':'노란색',
 '#FFB08A':'코랄','#F87171':'빨간색','#86D39B':'초록색','#C4B5A5':'베이지'
});
export const loungeDefaultColor='#E5E7EB';
export const loungeVideoId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{11}$/.test(id);
export const loungeVideoURL=id=>'https://www.youtube.com/watch?v='+id;

export function parseLoungeVideo(value){
 const href=loungeHref(value);
 if(!href)return null;
 const url=new URL(href),host=url.hostname,parts=url.pathname.split('/').filter(Boolean);
 if(url.port)return null;
 let id,short=false;
 if(host==='youtu.be'){
  if(parts.length===1)id=parts[0];
 }else if(['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com'].includes(host)){
  if(url.pathname==='/watch'&&url.searchParams.getAll('v').length===1)id=url.searchParams.get('v');
  else if(parts.length===2&&(parts[0]==='shorts'||parts[0]==='embed')){
   id=parts[1];short=parts[0]==='shorts';
  }
 }else if(['youtube-nocookie.com','www.youtube-nocookie.com'].includes(host)&&parts.length===2&&parts[0]==='embed')id=parts[1];
 return loungeVideoId(id)?{id,short}:null;
}

export function loungeDocumentText(node){
 if(node.type==='text')return node.text;
 if(node.type==='hard_break')return '\n';
 return (node.content||[]).filter(child=>!loungeMedia(child)).map(loungeDocumentText)
  .join(['paragraph','heading','text_block'].includes(node.type)?'':'\n');
}

export const loungeHasText=text=>/[^\s\p{Default_Ignorable_Code_Point}]/u.test(text);
export const loungeImageURL=(post,id)=>'/api/lounge/'+encodeURIComponent(post)+'/images/'+encodeURIComponent(id);

export function loungeImage(src,alt,{zoom=false}={}){
 const image='<img src="'+esc(src)+'" alt="'+esc(alt)+'" draggable="false"'+(zoom?' loading="lazy"':'')+'>';
 return zoom?'<button type="button" class="lounge-zoom">'+image+'</button>':image;
}

export function renderLoungeDocument(document,{copy=false,image=()=>'',music=()=>'',youtube=()=>''}={}){
 const wrap=(tag,body)=>'<'+tag+'>'+body+'</'+tag+'>';
 const render=node=>{
  switch(node.type){
   case 'text': return (node.marks||[]).reduceRight((body,mark)=>{
    if(mark.type==='strong')return wrap('strong',body);
    if(mark.type==='em')return wrap('em',body);
    if(mark.type==='underline')return wrap('u',body);
    if(mark.type==='size'&&Number.isInteger(mark.attrs?.value)&&Object.hasOwn(loungeSizes,mark.attrs.value))
     return '<span style="font-size:'+mark.attrs.value+'px">'+body+'</span>';
    if(mark.type==='color'&&Object.hasOwn(loungeColors,mark.attrs?.value))
     return '<span style="color:'+mark.attrs.value+'">'+body+'</span>';
    const href=mark.type==='link'&&loungeHref(mark.attrs?.href);
    return href?'<a href="'+esc(href)+'" target="_blank" rel="noopener noreferrer ugc nofollow">'+body+'</a>':body;
   },esc(node.text));
   case 'hard_break': return '<br>';
   case 'text_block': return loungeCode(loungeDocumentText(node),copy);
   case 'image': {
    const {id,width,align}=node.attrs,sized=loungeImageWidth(width);
    return '<figure class="lounge-inline-image'+(sized?' lounge-sized-image':'')+'"'+
     (sized?' style="--lounge-image-width:'+width+'%"':'')+
     (align==='center'||align==='right'?' data-lounge-align="'+align+'"':'')+'>'+image(id)+'</figure>';
   }
   case 'music': return music(node.attrs);
   case 'youtube': return youtube(node.attrs);
   case 'heading': return loungeHasText(loungeDocumentText(node))?
    wrap(node.attrs.level===3?'h3':'h2',(node.content||[]).map(render).join('')):'';
   default: {
    const body=(node.content||[]).map(render).join('');
    if(node.type==='ordered_list')return '<ol'+(node.attrs.order!==1?' start="'+Number(node.attrs.order)+'"':'')+'>'+body+'</ol>';
    const tag={paragraph:'p',blockquote:'blockquote',bullet_list:'ul',list_item:'li'}[node.type];
    return tag?wrap(tag,body):body;
   }
  }
 };
 return render(document);
}
