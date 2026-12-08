// Serve the built client and the actual API handlers with disposable storage on loopback.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fixture} from './fixture.mjs';
import worker from '../server/index.js';

function trackEditorWav(seconds=8){
 const sampleRate=8000,bytes=seconds*sampleRate*2,wav=Buffer.alloc(44+bytes);
 wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);
 wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(sampleRate,24);wav.writeUInt32LE(sampleRate*2,28);
 wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(bytes,40);
 return wav;
}
const cleanups=[],f=await fixture({after(fn){cleanups.push(fn);}}),files=new Map();
const wav=trackEditorWav(),created=Date.parse('2026-06-11T06:00:00Z')/1000;
const encoded=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-f','wav','-i','pipe:0','-c:a','aac','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'],{input:wav,windowsHide:true});
const playable=encoded.status===0?encoded.stdout:wav;
f.sql.prepare(`UPDATE tracks SET title='달빛의 궤도',created=?,duration=8,release_date='2026-07-01',description='별빛을 따라 흐르는 신스와 기타를 담은 곡입니다.',
 genre='Rock',genres_json='["Rock","Indie Pop"]',moods_json='["night","nostalgia"]',tags='밤, 여행',ai_tool='Suno',participation='작사, 믹싱',
 has_cover=1,cover_version='local-cover',cover_type='image/webp',lyrics_mode='synced',lyrics='[00:01.000]별빛 따라\n[00:03.000]밤길을 걸어요',karaoke_at=?,karaoke_terms='2026-11-23.1' WHERE id='one'`).run(created,created);
f.sql.exec("UPDATE producers SET name='테스트 제작자',bio='전자음과 기타를 연주합니다.'; UPDATE artists SET name='테스트 아티스트'; UPDATE tracks SET duration=8 WHERE id IN ('two','three')");
f.sql.prepare("INSERT INTO karaoke_jobs(track_id,id,state,mr_source,mr_ready,active_media,created,updated) VALUES('one','local-mr','ready','upload',1,?,?,?)")
 .run(JSON.stringify({v:'legacy',source:'upload',name:'dalbit-mr.wav',bytes:wav.length}),created,created);
const bucket={
 async put(key,value,options){
  if(options?.onlyIf&&files.has(key))return null;
  const bytes=Buffer.from(await new Response(value).arrayBuffer()),size=bytes.length;
  const file={bytes,size,etag:createHash('sha256').update(bytes).digest('hex'),httpMetadata:options?.httpMetadata};files.set(key,file);return file;
 },
 async head(key){return files.get(key)||null;},
 async get(key,options){
  const item=files.get(key);if(!item)return null;
  const range=options?.range,bytes=range?item.bytes.subarray(range.offset,range.offset+range.length):item.bytes;
  return {...item,body:bytes,arrayBuffer:()=>new Response(bytes).arrayBuffer()};
 },
 async delete(key){files.delete(key);}
};
globalThis.FixedLengthStream=class extends TransformStream{constructor(){super();}};
for(const id of ['one','two','three']){
 await bucket.put('original/'+id+'.wav',wav);
 for(const key of ['stream/'+id+'.m4a','preview/'+id+'.m4a'])await bucket.put(key,playable);
}
await bucket.put('karaoke/one/mr.m4a',playable);
const cover=await readFile(resolve('dist/assets/listening/v1/cover-thumb.webp'));
await bucket.put('images/track/one/local-cover',cover,{httpMetadata:{contentType:'image/webp'}});
const root=resolve('dist/client'),types={'.txt':'text/html;charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};
let fault=null,aiError=false;
const calls=[];
globalThis.fetch=async(input,options)=>{
 const url=new URL(input instanceof Request?input.url:input);
 if(url.hostname!=='generativelanguage.googleapis.com')throw Error('External fetch blocked by local fixture');
 if(aiError)return new Response('',{status:503});
 const request=JSON.parse(options.body);
 const result=request.input?.some?.(item=>item.type==='audio')?{genres:['Pop','Dance'],moods:['drive'],reason:'테스트 응답',suggested_genre:''}:{tags:['별빛','새벽','여행']};
 return Response.json({output_text:JSON.stringify(result),candidates:[{content:{parts:[{text:JSON.stringify(result)}]}}]});
};
const env={DB:f.DB,BUCKET:bucket,GEMINI_API_KEY:'local-fixture',ASSETS:{async fetch(req){
 const file=resolve(root,'.'+new URL(req.url).pathname);
 if(!file.startsWith(root+sep))return new Response('',{status:404});
 try{return new Response(await readFile(file),{headers:{'content-type':types[extname(file)]||'application/octet-stream'}});}
 catch{return new Response('',{status:404});}
}}};
const send=(res,data,status=200)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(data));};
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://127.0.0.1:'+server.address().port),parts=[];
  for await(const part of req)parts.push(part);
  const bytes=Buffer.concat(parts),path=url.pathname;
  if(path==='/__track-editor-fixture'){
   if(req.method==='POST'){
    const options=JSON.parse(bytes);
    if('fault' in options)fault=options.fault;
    if('aiError' in options)aiError=!!options.aiError;
    if('quota' in options){
     for(const id of ['one','two','three','hidden'])f.sql.prepare('UPDATE tracks SET uploaded_at=? WHERE id=?').run(options.quota?Math.floor(Date.now()/1000):0,id);
    }
    if(options.clearCalls)calls.length=0;
    if(Number.isInteger(options.artistCards)){
     f.sql.exec("DELETE FROM artists WHERE id LIKE 'preview-artist-%'");
     const insert=f.sql.prepare("INSERT INTO artists(id,producer_id,name,genre,created) VALUES(?,'producer',?,'Pop',0)");
     for(let i=0;i<options.artistCards;i++)insert.run('preview-artist-'+i,'검증 아티스트 '+i);
    }
    if(options.failAlignment)f.sql.prepare("UPDATE lyric_jobs SET state='failed',error='로컬 싱크 처리 실패' WHERE track_id=?").run(options.failAlignment);
    if(options.failMR)f.sql.prepare("UPDATE karaoke_jobs SET state='failed',error='로컬 반주 처리 실패' WHERE track_id=?").run(options.failMR);
   }
   return send(res,{calls,tracks:f.sql.prepare('SELECT * FROM tracks').all(),mr:f.sql.prepare('SELECT * FROM karaoke_jobs').all(),promo:f.sql.prepare('SELECT * FROM track_promo_events').all(),producer:f.sql.prepare('SELECT * FROM producers').all()});
  }
  if(path.startsWith('/api/')&&req.method!=='GET')calls.push({method:req.method,path,query:url.search,body:req.headers['content-type']==='application/json'&&bytes.length?JSON.parse(bytes):undefined});
  const failure=fault?.path===path&&fault.method===req.method?fault:null;
  if(failure){fault=null;if(!failure.after)return send(res,{error:'로컬 테스트 저장 실패'},failure.status||503);}
  const response=await worker.fetch(new Request(url,{method:req.method,headers:{...req.headers,origin:url.origin,...(req.headers.cookie?{}:{cookie:'aifect_session=owner'})},...(bytes.length?{body:bytes}:{})}),env,{waitUntil(p){p.catch(()=>{});}});
  if(failure?.after){await response.body?.cancel();return send(res,{error:'로컬 테스트 응답 유실'},failure.status||503);}
  res.writeHead(response.status,Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
 }catch(error){console.error(error);if(!res.headersSent)send(res,{error:'Local preview error'},500);else res.end();}
});
server.listen(Number(process.env.TRACK_EDITOR_PORT||4336),'127.0.0.1',()=>console.log('Track editor QA: http://127.0.0.1:'+server.address().port));
process.on('SIGINT',()=>server.close(()=>{cleanups.forEach(fn=>fn());process.exit(0);}));
