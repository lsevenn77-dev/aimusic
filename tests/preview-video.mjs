// Loopback-only QA. In-memory SQLite/R2/DO, isolated fake accounts, real Site API.
import {WebSocketServer} from 'ws';
import {mock} from 'node:test';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {liveFixture} from './live-karaoke-fixture.mjs';
import {memoryBucket} from './dubbing-fixtures.mjs';
import worker from '../server/index.js';
const cleanup=[],f=await liveFixture({mock,after(fn){cleanup.push(fn);}});
const storage=memoryBucket(),base=resolve('dist/client');
globalThis.FixedLengthStream=class extends TransformStream{constructor(){super();}};
const env={...f.siteEnv,TRANSCODER_TOKEN:'local-video-fixture',ADMIN_USER_IDS:'owner',DUBBING_ENABLED:'true',DUBBING_RECORDING_ENABLED:'true',
 BUCKET:{...storage,put:async(k,v,m)=>storage.put(k,new Uint8Array(await new Response(v).arrayBuffer()),m)},
 ASSETS:{async fetch(req){
  const file=resolve(base,'.'+decodeURIComponent(new URL(req.url).pathname));
  if(!file.startsWith(base+sep))return new Response('',{status:404});
  try{return new Response(await readFile(file),{headers:{'content-type':({'.js':'text/javascript','.css':'text/css','.html':'text/html; charset=utf-8','.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2'})[extname(file)]||'application/octet-stream'}});}
  catch{return new Response('not found',{status:404});}
 }}};
const origin='http://127.0.0.1:4188';
const server=createServer(async(req,res)=>{
 try{
  if(req.headers.host!=='127.0.0.1:4188'){res.writeHead(403);res.end();return;}
  const chunks=[];for await(const c of req)chunks.push(c);
  const headers={...req.headers,cookie:/aifect_session=other\b/.test(req.headers.cookie||'')?'aifect_session=other':'aifect_session=owner'};
  const r=await worker.fetch(new Request(origin+req.url,{method:req.method,headers,body:chunks.length?Buffer.concat(chunks):undefined}),env,{waitUntil(p){p.catch(()=>{});}});
  if(/^\/(api\/video|internal\/video|api\/voice)/.test(req.url))console.log(req.method,req.url.split('?')[0],r.status,headers.cookie.endsWith('other')?'other':'owner');
  res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
 }catch(e){console.error(e.message);res.writeHead(500);res.end();}
});
// Adapt DO snapshots to local WebSockets. Do not emulate an audio SFU.
const sockets=new WebSocketServer({server});
sockets.on('connection',(ws,req)=>{
 const target=new URL(req.url,origin),room=f.rooms.get(target.pathname.split('/')[4]);
 const uid=/aifect_session=other\b/.test(req.headers.cookie||'')?'other':'owner';
 const generation=target.searchParams.get('generation');let last=-1;
 const tick=setInterval(()=>{
  if(!room||ws.readyState!==1||room.data.members[uid]?.generation!==generation){clearInterval(tick);ws.close(4001);return;}
  if(last!==room.data.revision){last=room.data.revision;ws.send(JSON.stringify({type:'state',state:room.snapshot({id:uid})}));}
 },100);
 ws.on('close',()=>clearInterval(tick));
});
server.listen(4188,'127.0.0.1',()=>console.log(origin+'/#video-dubbing/home'));
process.on('SIGINT',()=>server.close(()=>{mock.restoreAll();cleanup.forEach(fn=>fn());process.exit(0);}));
