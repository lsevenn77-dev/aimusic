import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const [checkout,port='4761']=process.argv.slice(2);
if(!checkout||!Number.isInteger(Number(port)))throw Error('사용법: node preview.mjs <빌드된 체크아웃 절대경로> [포트]');
const source=path.resolve(checkout),client=path.join(source,'dist/client');
// The production Worker streaming upload uses this Cloudflare transform.
globalThis.FixedLengthStream??=class extends TransformStream{constructor(){super();}};
const fromSource=file=>import(pathToFileURL(path.join(source,file)));
const [{castingFixture},{default:worker}]=await Promise.all([fromSource('tests/dubbing-casting-fixtures.mjs'),fromSource('server/index.js')]);
const cleanup=[];
const f=await castingFixture({after(callback){cleanup.push(callback)}});
await f.base();
const env=f.env;
if(process.env.SCENE_QA_ACTIONS==='1'){
 f.sql.prepare('INSERT INTO library_unification_state(key,value) VALUES(?,?)').run('my-box:v3:verified',JSON.stringify({mode:'migrated'}));
 f.sql.prepare('INSERT INTO playlists(id,user_id,name,is_public,created) VALUES(?,?,?,?,?)').run('qa-actor-playlist','actor2','장면 검수 재생목록',0,0);
}
const textLines=['새벽 바다 위로 떠오르는 빛','물결 소리 따라 걸어가','멀어진 하늘에 마음을 놓아','이 노래를 기억해 줘'];
const lines=textLines.map((text,i)=>{const start=i*6;return {s:start,e:start+5,w:text.split(' ').map((t,j,a)=>({t,s:start+j*5/a.length,e:start+(j+1)*5/a.length}))};});
const lrc=textLines.map((text,i)=>'[00:'+String(i*6).padStart(2,'0')+'.00]'+text).join('\n');
f.sql.exec("UPDATE users SET premium_until=unixepoch()+3600 WHERE id='owner'; UPDATE producers SET name='로컬 보컬',nickname_confirmed=1 WHERE id='producer'; INSERT INTO producers(id,user_id,name,nickname_confirmed,created) VALUES('friend','other','테스트 음악가',1,0); INSERT INTO artists(id,producer_id,name,created) VALUES('friend-artist','friend','테스트 아티스트',0)");
f.sql.prepare("UPDATE tracks SET user_id='other',producer_id='friend',artist_id='friend-artist',title='바람이 머문 자리',duration=60,genre='Pop',lyrics_mode='synced',lyrics=?,karaoke_at=1,has_cover=1,cover_version='qa',cover_type='image/webp' WHERE id='one'").run(lrc);
f.sql.prepare("INSERT INTO karaoke_jobs(track_id,id,state,mr_ready,lyrics_text,words,words_state,created,updated) VALUES('one','qa-job','ready',1,?,?,'ready',0,0)").run(textLines.join('\n'),JSON.stringify(lines));
for(const [id,uid,pid,mode,open] of [['own-cover','owner','producer','solo',0],['invitation','other','friend','duet',1]]){
 f.sql.prepare("INSERT INTO tracks(id,user_id,producer_id,artist_id,title,genre,ai_tool,rights_accepted,original_ext,original_bytes,created,status,kind,original_id,duration,cover_mode,duet_open,duet_part,lyrics_mode,lyrics,listening_template,description) VALUES(?,?,?,'friend-artist',?,'Pop','',1,'mp3',128,100,'published','cover','one',60,?,?,?, 'synced',?,'cover',?)")
  .run(id,uid,pid,'바람이 머문 자리',mode,open,open?'male':'',lrc,open?'두 번째 파트에서 함께 불러 주세요.':'함께 만든 노래를 남깁니다.');
}
f.sql.exec("INSERT INTO playlists(id,user_id,name,is_public,created) VALUES('qa-playlist','owner','검수용 목록',0,0); INSERT INTO comments(id,track_id,user_id,body,created) VALUES('qa-comment','invitation','owner','두 번째 파트가 기대됩니다.',0)");
const sound=await readFile(path.join(source,'dist/crew-rhythm/double-tap.m4a'));
for(const id of ['one','own-cover','invitation']){
 for(const mode of ['stream','preview'])await env.BUCKET.put(mode+'/'+id+'.m4a',sound);
}
await env.BUCKET.put('karaoke/one/mr.m4a',sound);
await env.BUCKET.put('images/track/one/qa',await readFile(path.join(source,'dist/assets/listening/v1/cover.webp')));
const originalPut=env.BUCKET.put.bind(env.BUCKET);
env.BUCKET.put=async(key,body,options)=>{
 if(body instanceof ReadableStream||body instanceof Blob)body=new Uint8Array(await new Response(body).arrayBuffer());
 return originalPut(key,body,options);
};
const types={'.html':'text/html; charset=utf-8','.txt':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png','.m4a':'audio/mp4','.wasm':'application/wasm'};
const overlay=process.env.SCENE_QA_OVERLAY;
env.ASSETS={async fetch(r){const url=new URL(r.url),file=path.resolve(client,'.'+decodeURIComponent(url.pathname));
 if(!file.startsWith(client+path.sep))return new Response(null,{status:404});
 if(overlay&&/^\/(?:aifect-shell\.txt|aifect-app-[a-f0-9]{16}\.(?:js|css))$/.test(url.pathname)){
  try{return new Response(await readFile(path.join(overlay,path.basename(url.pathname))),{headers:{'content-type':types[path.extname(file)]}});}catch{}
 }
 try{return new Response(await readFile(file),{headers:{'content-type':types[path.extname(file)]||'application/octet-stream'}});}catch{return new Response(null,{status:404});}
}};
const origin='http://127.0.0.1:'+port;
const throttles=new Map();
const uploadAttempts=new Map();
const server=createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,origin);
  const missing=/\bqa_broken=(photo-[\w-]+)/.exec(req.headers.cookie||'')?.[1];
  if(missing&&u.pathname.startsWith('/api/tracks/'+missing+'/scene-photos/')){
   res.writeHead(404,{'cache-control':'private, no-store'});res.end();return;
  }
  if(u.pathname==='/_test-stage-stat'){res.setHeader('content-type','application/json');res.end(JSON.stringify(uploadAttempts.get(u.searchParams.get('key'))||[]));return;}
  const failure=/\bqa_fail=([a-f0-9-]+)/.exec(req.headers.cookie||'')?.[1];
  if(failure&&u.pathname==='/api/listening/photos'&&req.method==='PUT'){
   if(!uploadAttempts.has(failure))uploadAttempts.set(failure,[]);
   const sizes=uploadAttempts.get(failure);sizes.push(Number(req.headers['content-length']));
   if(sizes.length===2){req.resume();res.writeHead(503,{'content-type':'application/json'});res.end(JSON.stringify({error:'로컬 장면 사진 업로드 실패'}));return;}
  }
  if(u.pathname==='/_test-state'){res.setHeader('content-type','application/json');res.end(JSON.stringify({root:f.root,original:'one',edit:'own-cover',invitation:'invitation'}));return;}
  if(u.pathname==='/_test-hold'){
   const id=u.searchParams.get('id');
   if(req.method==='POST'){let release;const promise=new Promise(resolve=>{release=resolve});throttles.set(id,{release,promise,forced:true,blocked:false});setTimeout(release,45000).unref();}
   res.setHeader('content-type','application/json');res.end(JSON.stringify({blocked:throttles.get(id)?.blocked||false}));return;
  }
  if(u.pathname==='/_test-resume'&&req.method==='POST'){
   const id=u.searchParams.get('id');const hold=throttles.get(id);hold?.release();
   res.end('released');return;
  }
  if(u.pathname==='/_test-case'&&req.method==='POST'){
   const id='photo-'+crypto.randomUUID();
   f.sql.prepare("INSERT INTO tracks(id,user_id,producer_id,artist_id,title,genre,ai_tool,rights_accepted,original_ext,original_bytes,created,status,kind,original_id,duration,cover_mode,duet_open,duet_part,lyrics_mode,lyrics,listening_template,description) SELECT ?,user_id,producer_id,artist_id,title,genre,ai_tool,rights_accepted,original_ext,original_bytes,created,status,kind,original_id,duration,cover_mode,duet_open,duet_part,lyrics_mode,lyrics,'cover',description FROM tracks WHERE id='own-cover'").run(id);
   for(const mode of ['stream','preview'])await env.BUCKET.put(mode+'/'+id+'.m4a',sound);
   res.setHeader('content-type','application/json');res.end(JSON.stringify({id}));return;
  }
  const user=/(?:^|;\s*)qa_user=(owner|other|actor[2-7]|guest)(?:;|$)/.exec(req.headers.cookie||'')?.[1]||'owner';
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const r=await worker.fetch(new Request(u,{method:req.method,headers:{...req.headers,cookie:user==='guest'?'':'aifect_session='+user},body:chunks.length?Buffer.concat(chunks):undefined}),env,{waitUntil(p){p.catch(error=>console.error(error.message))}});
  const bytes=Buffer.from(await r.arrayBuffer());
  res.writeHead(r.status,Object.fromEntries(r.headers));
  const requested=/^\/media\/(photo-[\w-]+)\/(?:stream|preview)$/.exec(u.pathname)?.[1];
  const heldId=throttles.get(requested)?.forced?requested:/\bqa_hold=(photo-[\w-]+)/.exec(req.headers.cookie||'')?.[1];
  if(heldId&&requested===heldId&&req.method==='GET'&&r.ok){
   let hold=throttles.get(heldId);
   if(!hold){let release;const promise=new Promise(resolve=>{release=resolve});hold={promise,release};throttles.set(heldId,hold);setTimeout(release,25000).unref();}
   const offset=Number(/^bytes (\d+)/.exec(r.headers.get('content-range')||'')?.[1]||0);
   const cut=hold.forced?0:Math.max(0,Math.min(bytes.length,76000-offset));res.flushHeaders();
   if(cut)res.write(bytes.subarray(0,cut));
   if(cut<bytes.length){hold.blocked=true;await hold.promise;}
   if(!res.destroyed)res.end(bytes.subarray(cut));
  }else res.end(bytes);
 }catch(error){console.error(error);res.writeHead(500);res.end('local fixture error');}
}).listen(Number(port),'127.0.0.1',()=>console.log(JSON.stringify({origin,root:f.root,source,backend:'disposable SQLite and in-memory R2'})));
process.on('SIGINT',()=>server.close(()=>{cleanup.forEach(fn=>fn());process.exit()}));
