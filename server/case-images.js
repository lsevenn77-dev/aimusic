import {readImage} from './images.js';
import {fail} from './db.js';
import {loungeLimits} from '../shared/lounge.js';

export const attachmentJSONLimit=Math.ceil(loungeLimits.imageBytes/3)*4*loungeLimits.images+65536;
export const loungeAttachmentJSONLimit=attachmentJSONLimit+loungeLimits.documentBytes;

// Rebuild the still WebP container without color profiles or other metadata.
function cleanWebp(data){
 const view=new DataView(data.buffer,data.byteOffset,data.byteLength);
 let dimensions,extended,alpha=false,profile=false;
 const chunks=[];
 for(let i=12;i<data.length;){
  if(i+8>data.length)return null;
  const tag=new TextDecoder().decode(data.subarray(i,i+4)),n=view.getUint32(i+4,true),p=i+8;
  if(p+n+(n%2)>data.length)return null;
  const end=p+n+(n%2);
  if(tag==='VP8X'&&i===12&&n===10&&(data[p]&~0x30)===0){
   extended=[1+view.getUint16(p+4,true)+65536*data[p+6],1+view.getUint16(p+7,true)+65536*data[p+9]];
  }else if(tag==='ICCP'&&extended&&!profile&&!alpha&&!dimensions){profile=true;i=end;continue;}
  else if(tag==='ALPH'&&extended&&!alpha&&!dimensions&&n>1)alpha=true;
  else if(tag==='VP8 '&&!dimensions&&n>10&&(data[p]&1)===0&&data[p+3]===157&&data[p+4]===1&&data[p+5]===42)
   dimensions=[view.getUint16(p+6,true)&16383,view.getUint16(p+8,true)&16383];
  else if(tag==='VP8L'&&!dimensions&&!alpha&&n>5&&data[p]===47&&(data[p+4]&224)===0){
   const bits=view.getUint32(p+1,true);
   dimensions=[1+(bits&16383),1+((bits>>>14)&16383)];
  }else return null;
  const chunk=data.slice(i,end);
  if(tag==='VP8X')chunk[8]&=0x10;
  chunks.push(chunk);i=end;
 }
 if(!dimensions||dimensions.some(size=>size<1||size>1600)||extended&&!extended.every((v,i)=>v===dimensions[i]))return null;
 const output=new Uint8Array(12+chunks.reduce((sum,c)=>sum+c.length,0));
 output.set(data.subarray(0,12));new DataView(output.buffer).setUint32(4,output.length-8,true);
 let offset=12;for(const c of chunks){output.set(c,offset);offset+=c.length;}
 return output;
}

export async function attachmentBytes(inputs,max=loungeLimits.images){
 if(inputs===undefined)return [];
 if(!Array.isArray(inputs)||inputs.length>max)fail(400,'첨부 이미지는 최대 '+max+'장까지 등록할 수 있습니다.');
 const images=[];
 for(const input of inputs){
  if(typeof input!=='string'||input.length>Math.ceil(loungeLimits.imageBytes/3)*4)fail(400,'첨부 이미지 크기를 확인해 주세요.');
  let bytes;
  try{bytes=Uint8Array.from(atob(input),c=>c.charCodeAt(0));}catch{fail(400,'첨부 이미지를 읽을 수 없습니다.');}
  if(bytes.byteLength>loungeLimits.imageBytes)fail(400,'첨부 이미지 크기를 확인해 주세요.');
  const {data}=await readImage(new Request('https://aifect.invalid/image',{method:'POST',headers:{'content-type':'image/webp'},body:bytes}));
  const safe=cleanWebp(data);
  if(!safe)fail(400,'첨부 이미지 형식을 확인해 주세요.');
  images.push(safe);
 }
 return images;
}

export function attachmentResponse(req,data){
 return new Response(req.method==='HEAD'?null:new Uint8Array(data),{headers:{
  'content-type':'image/webp','cache-control':'private, no-store','x-content-type-options':'nosniff',
  'cross-origin-resource-policy':'same-origin','content-security-policy':"default-src 'none'; sandbox",
  'x-robots-tag':'noindex'
 }});
}
