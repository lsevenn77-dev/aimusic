import {fail} from './db.js';
import {crc32} from './product-zip.js';

// Only decoded pixels cross this boundary. File containers, metadata and filenames are discarded.
const maxPixels=300000;
export async function evidencePNG(input) {
  if(input==null)return null;
  const {width,height,pixels}=input;
  const size=width*height*4;
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>2048||height>2048||
      width*height>maxPixels||typeof pixels!=='string'||pixels.length!==Math.ceil(size/3)*4)fail(400,'첨부 이미지 크기를 확인해 주세요.');
  let raw;
  try{raw=atob(pixels);}catch{fail(400,'첨부 이미지를 읽을 수 없습니다.');}
  if(raw.length!==size)fail(400,'첨부 이미지의 픽셀 수를 확인해 주세요.');
  const stride=width*4,scan=new Uint8Array(size+height);
  for(let y=0;y<height;y++)for(let x=0;x<stride;x++)scan[y*(stride+1)+1+x]=raw.charCodeAt(y*stride+x);
  const header=new Uint8Array(13),v=new DataView(header.buffer);
  v.setUint32(0,width);v.setUint32(4,height);header[8]=8;header[9]=6;
  const compressed=new Uint8Array(await new Response(new Blob([scan]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const chunk=(type,data)=>{
    const bytes=new Uint8Array(12+data.length),view=new DataView(bytes.buffer);
    view.setUint32(0,data.length);bytes.set(new TextEncoder().encode(type),4);bytes.set(data,8);
    view.setUint32(bytes.length-4,crc32(bytes.subarray(4,-4)));return bytes;
  };
  return new Blob([Uint8Array.of(137,80,78,71,13,10,26,10),chunk('IHDR',header),chunk('IDAT',compressed),chunk('IEND',new Uint8Array())]).arrayBuffer();
}
export const imageResponse=data=>new Response(new Uint8Array(data),{headers:{
  'content-type':'image/png','cache-control':'private, no-store','x-content-type-options':'nosniff',
  'cross-origin-resource-policy':'same-origin','content-security-policy':"default-src 'none'; sandbox"
}});
