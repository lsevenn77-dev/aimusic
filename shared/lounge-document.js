import {Schema} from 'prosemirror-model';
import {bulletList,listItem,orderedList} from 'prosemirror-schema-list';
import {loungeColors,loungeDocumentPrefix,loungeDocumentText,loungeHref,loungeImageAlignments,loungeImageWidth,loungeLimits,loungeSizes,loungeVideoId} from './lounge-content.js';

const invalid=()=>{throw new Error('본문 서식 또는 첨부 위치를 확인해 주세요.');};
const attrsId=value=>{if(typeof value!=='string'||!(/^[\w-]{1,96}$|^new:[0-4]$/.test(value)))invalid();};
const headingLevel=value=>{if(value!==2&&value!==3)invalid();};
const listOrder=value=>{if(!Number.isInteger(value)||value<1||value>99999)invalid();};
const mark=(tag,extra=[])=>({parseDOM:[{tag},...extra],toDOM:()=>[tag,0]});
const bool=value=>{if(typeof value!=='boolean')invalid();};
const size=value=>{if(!Number.isInteger(value)||!Object.hasOwn(loungeSizes,value))invalid();};
const color=value=>{if(typeof value!=='string'||!Object.hasOwn(loungeColors,value))invalid();};

function colorValue(input){
 const rgb=/^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/i.exec(input);
 return rgb?'#'+rgb.slice(1).map(channel=>Number(channel).toString(16).padStart(2,'0')).join('').toUpperCase():input.toUpperCase();
}

export const loungeSchema=new Schema({
 nodes:{
  doc:{content:'(block | media)+'},
  paragraph:{content:'inline*',group:'block',parseDOM:[{tag:'p'}],toDOM:()=>['p',0]},
  heading:{attrs:{level:{default:2,validate:headingLevel}},content:'inline*',group:'block',defining:true,
   parseDOM:[{tag:'h1',attrs:{level:2}},{tag:'h2',attrs:{level:2}},{tag:'h3',attrs:{level:3}}],
   toDOM:node=>[node.attrs.level===3?'h3':'h2',0]},
  blockquote:{content:'block+',group:'block',defining:true,parseDOM:[{tag:'blockquote'}],toDOM:()=>['blockquote',0]},
  bullet_list:{...bulletList,content:'list_item+',group:'block'},
  ordered_list:{...orderedList,content:'list_item+',group:'block',attrs:{order:{default:1,validate:listOrder}},
   parseDOM:[{tag:'ol',getAttrs:element=>{const order=Number(element.getAttribute('start'));return {order:Number.isInteger(order)&&order>0&&order<=99999?order:1};}}]},
  list_item:{...listItem,content:'paragraph block*'},
  text_block:{content:'text*',marks:'',group:'block',code:true,defining:true,
   parseDOM:[{tag:'pre',preserveWhitespace:'full'}],toDOM:()=>['div',{class:'lounge-code'},['pre',['code',0]]]},
  image:{attrs:{
   id:{validate:attrsId},
   width:{default:null,validate:value=>{if(value!==null&&!loungeImageWidth(value))invalid();}},
   align:{default:'left',validate:value=>{if(typeof value!=='string'||!Object.hasOwn(loungeImageAlignments,value))invalid();}}
  },group:'media',atom:true,toDOM:()=>['figure',{class:'lounge-inline-image'}]},
  music:{attrs:{
   id:{default:'',validate:id=>{if(id!=='')attrsId(id);}},
   unavailable:{default:null,validate:index=>{if(index!==null&&(!Number.isInteger(index)||index<0||index>=loungeLimits.music))invalid();}}
  },group:'media',atom:true,toDOM:()=>['div',{class:'lounge-music'}]},
  youtube:{attrs:{id:{validate:id=>{if(!loungeVideoId(id))invalid();}},short:{default:false,validate:bool}},
   group:'media',atom:true,toDOM:()=>['div',{class:'lounge-video'}]},
  text:{group:'inline'},
  hard_break:{inline:true,group:'inline',selectable:false,linebreakReplacement:true,parseDOM:[{tag:'br'}],toDOM:()=>['br']}
 },
 marks:{
  link:{inclusive:false,attrs:{href:{validate:href=>{if(!loungeHref(href))invalid();}},auto:{default:false,validate:bool}},
   parseDOM:[{tag:'a[href]',getAttrs:element=>{const href=loungeHref(element.getAttribute('href'));return href?{href}:false;}}],
   toDOM:mark=>['a',{href:loungeHref(mark.attrs.href),target:'_blank',rel:'noopener noreferrer ugc nofollow'},0]},
  strong:mark('strong',[{tag:'b'},{style:'font-weight',getAttrs:weight=>weight==='bold'||Number(weight)>=600?null:false}]),
  em:mark('em',[{tag:'i'},{style:'font-style=italic'}]),
  underline:mark('u',[{style:'text-decoration',getAttrs:value=>value.includes('underline')?null:false}]),
  size:{attrs:{value:{validate:size}},parseDOM:[{style:'font-size',getAttrs:input=>{
   const value=Number(input.replace(/px$/,''));
   return input.endsWith('px')&&Object.hasOwn(loungeSizes,value)?{value}:false;
  }}],toDOM:mark=>['span',{style:'font-size:'+mark.attrs.value+'px'},0]},
  color:{attrs:{value:{validate:color}},parseDOM:[{style:'color',getAttrs:input=>{
   const value=colorValue(input);
   return Object.hasOwn(loungeColors,value)?{value}:false;
  }}],toDOM:mark=>['span',{style:'color:'+mark.attrs.value},0]}
 }
});

export function cleanLoungeDocument(value,{pending=false}={}){
 // Bound depth and breadth before the editor model traverses client JSON.
 let nodes=0,characters=0;
 const inspect=(node,depth)=>{
  if(!node||typeof node!=='object'||++nodes>12000||depth>24)invalid();
  if(typeof node.text==='string'&&(characters+=node.text.length)>loungeLimits.body)invalid();
  if(node.marks!==undefined&&(!Array.isArray(node.marks)||node.marks.length>6))invalid();
  if(node.type==='image'&&!pending&&String(node.attrs?.id).includes(':'))invalid();
  if(node.type==='music'&&(String(node.attrs?.id||'').includes(':')||
   (node.attrs?.unavailable!=null&&(!pending||node.attrs.id))))invalid();
  if(node.content!==undefined){
   if(!Array.isArray(node.content))invalid();
   for(const child of node.content)inspect(child,depth+1);
  }
 };
 inspect(value,0);
 const doc=loungeSchema.nodeFromJSON(value);
 if(doc.type!==loungeSchema.topNodeType)invalid();
 doc.check();
 const clean=doc.toJSON();
 // Keep the serialized form of unstyled images stable for existing posts and request hashes.
 for(const node of clean.content){
  if(node.type!=='image')continue;
  const {id,width,align}=node.attrs;
  node.attrs={id,...(width!==null?{width}:{}),...(align!=='left'?{align}:{})};
 }
 const text=loungeDocumentText(clean);
 if(text.length>loungeLimits.body||new TextEncoder().encode(JSON.stringify(clean)).length>loungeLimits.documentBytes)invalid();
 return clean;
}

export function encodeLoungeDocument(document){
 return loungeDocumentPrefix+JSON.stringify({text:loungeDocumentText(document),document});
}

export function readLoungeDocument(body){
 if(!body.startsWith(loungeDocumentPrefix))return null;
 try{return cleanLoungeDocument(JSON.parse(body.slice(loungeDocumentPrefix.length)).document);}
 catch{return null;}
}

export function loungeStoredText(body,document=readLoungeDocument(body)){
 return document?loungeDocumentText(document):body;
}
