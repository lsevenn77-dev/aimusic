import test from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {httpFixture} from './http-fixture.mjs';
import {liveFixture} from './live-karaoke-fixture.mjs';
import {encodeWav,placeChunks} from '../shared/karaoke-audio.js';
import {videoTurns,videoRecordingWindows,videoCueEnd,videoCountInMs,videoActingTimeline} from '../shared/dubbing.js';
import {hash} from '../server/auth.js';
import {memoryBucket} from './dubbing-fixtures.mjs';
import worker from '../server/index.js';
const video='/api/video/posts',data=(n=3)=>({
 title:'구름 너머',description:'테스트',credit:'fixture',rights:true,job:'job',
 roles:Array.from({length:n},(_,i)=>({id:'r'+i,name:'배역 '+i})),
 lines:Array.from({length:n},(_,i)=>({id:'l'+i,text:'안녕하세요',role:'r'+i,start:i*1000,end:i*1000+850}))
});
async function seed(f,n=3){
 f.sql.prepare("INSERT INTO video_jobs(id,owner,fingerprint,options,state,info,created,updated) VALUES('job','owner','a','{}','ready',?,0,0)").run(JSON.stringify({ms:9000,guide:true}));
 f.sql.exec("INSERT INTO users(id,email,name,created) VALUES('third','three@example.test','세번째',0)");
 f.sql.prepare("INSERT INTO sessions(token,user_id,expires) VALUES(?,'third',?)").run(await hash('third'),Math.floor(Date.now()/1000)+3600);
 const res=await f.call(video,'POST',data(n));assert.equal(res.status,201,JSON.stringify(res.body));return res.body.id;
}
const wav=(ms=850)=>encodeWav([Float32Array.from({length:ms*48},(_,i)=>Math.sin(i/40)*.3)],48000);
async function upload(f,pid,i,who='owner',params='',status=201,ms=850){
 const path=video+'/'+pid+'/takes/l'+i+params,body=wav(ms),origin=f.origin||'https://aifect.test';
 const request=new Request(origin+path,{method:'PUT',headers:{'Content-type':'audio/wav','Content-Length':body.length,Cookie:'aifect_session='+who,Origin:origin},body});
 const r=f.origin?await fetch(request):await worker.fetch(request,f.siteEnv,{waitUntil(p){p.catch(()=>{});}});
 const result=await r.json();assert.equal(r.status,status,JSON.stringify(result));return result.id;
}
test('video | one shared source, immutable branching casting, consent, versioning, range and takedown',async t=>{
 const f=await httpFixture(t),pid=await seed(f),src=video+'/'+pid;
 const bad=data();bad.lines[1].end=11000;assert.equal((await f.call(video,'POST',bad)).status,400);
 assert.equal((await f.call(src,'GET',null,'')).status,401);
 const a=await upload(f,pid,0),a2=await upload(f,pid,0);
 const work=(url,takes,who='owner',consent='reuse')=>f.call(url+'/works','POST',{title:'합작',publish:consent!=='private',consent,takes},who);
 assert.equal((await work(src,[a],'other')).status,403);
 assert.equal((await work(src,[a],'owner','public')).status,403);
 const priv=await work(src,[a],'owner','private');
 assert.equal((await f.call(video+'/'+priv.body.id,'GET',null,'other')).status,404);
 const post=await work(src,[a2]);assert.equal(post.status,201,JSON.stringify(post));assert.equal(post.body.kind,'open');
 const open=video+'/'+post.body.id;
 const [b,c]=await Promise.all(['other','third'].map(async uid=>work(open,[await upload(f,pid,1,uid)],uid)));
 assert.equal(b.status,201,JSON.stringify(b));assert.notEqual(b.body.id,c.body.id);
 const done=await work(video+'/'+b.body.id,[await upload(f,pid,2,'third')],'third','public');
 assert.equal(done.body.kind,'complete',JSON.stringify(done));
 const final=video+'/'+done.body.id;
 const browse=async (params='type=dubbing',who='owner')=>{
  const r=await f.call('/api/play/works?'+params,'GET',null,who);
  assert.equal(r.status,200,JSON.stringify(r.body));
  return r.body.works.filter(w=>w.format==='video');
 };
 for(const type of ['all','dubbing']){
  const results=await browse('tab=latest&type='+type);
  assert.deepEqual(results.map(w=>w.id),[done.body.id]);
  assert.equal(results[0].type,'dubbing');
  assert.equal(results[0].ownerId,'third');
 }
 assert.deepEqual(await browse('type=dubbing',''),[]);
 assert.deepEqual(await browse('type=solo'),[]);
 assert.deepEqual(await browse('type=duet'),[]);
 assert.deepEqual(await browse('type=dubbing&q=unknown'),[]);
 assert.equal((await browse('type=dubbing&q='+encodeURIComponent('합작'))).length,1);
 assert.deepEqual(await browse('type=dubbing&tab=following'),[]);
 f.sql.exec("INSERT INTO producers(id,user_id,name,created) VALUES('caster','third','Voice',0);INSERT INTO follows VALUES('owner','producer','caster',0)");
 assert.deepEqual((await browse('type=dubbing&tab=following')).map(w=>w.id),[done.body.id]);
 f.sql.prepare("UPDATE video_posts SET visibility='private' WHERE id=?").run(done.body.id);
 assert.deepEqual(await browse('type=all','third'),[]);
 assert.deepEqual(await browse(),[]);
 f.sql.prepare("UPDATE video_posts SET visibility='public' WHERE id=?").run(done.body.id);
 assert.equal((await f.call(open)).body.tracks.length,1);
 assert.equal((await f.call(final)).body.tracks.length,3);
 assert.equal((await f.call(video+'?kind=complete')).body.items.length,1);
 assert.equal((await f.call(final+'/like','PUT',{})).status,200);
 assert.equal((await browse('type=dubbing&tab=popular'))[0].likes,1);
 assert.equal((await f.call(final+'/comments','POST',{body:'멋져요!'})).status,201);
 assert.equal((await f.call(video,'POST',{...data(),previous:pid,title:'수정'})).status,201);
 assert.equal((await f.call(final)).body.version,pid);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM video_jobs').get().n,1);
 const get=(id,method='GET')=>fetch(f.origin+final+'/media/'+id,{method,headers:{Cookie:'aifect_session=other',Range:'bytes=15-30'}});
 const part=await get(a2);assert.equal(part.status,206);assert.equal((await part.arrayBuffer()).byteLength,16);
 assert.equal((await get(a)).status,404);assert.equal((await get('guide')).status,404);
 f.sql.prepare('UPDATE video_posts SET blocked=1 WHERE id=?').run(pid);
 assert.equal((await get(a2,'HEAD')).status,404);
 assert.deepEqual(await browse(),[]);
 assert.equal((await f.call(video+'?kind=complete')).body.items.length,0);
 f.sql.prepare('UPDATE video_posts SET blocked=0 WHERE id=?').run(pid);
 assert.equal((await get(a2)).status,206);
 assert.equal((await f.call(open+'/withdraw','POST',{})).status,200);
 assert.equal((await get(a2)).status,404);
 assert.deepEqual(await browse('type=all'),[]);
 assert.equal(f.sql.prepare('select count(*) n from video_takes').get().n,5);
});
test('video | a legacy open work and its completed branch render distinct protected voice mixes',async t=>{
 const f=await httpFixture(t),pid=await seed(f,2),src=video+'/'+pid;
 const take=await upload(f,pid,0),open=(await f.call(src+'/works','POST',{
  takes:[take],title:'반곡',publish:true,consent:'reuse',mix:{r0:{volume:1.4,offset:50}}
 })).body.id;
 const headers={Authorization:'Bearer local-transcoder-test'};
 const claim=async(opt='?mix=1')=>(await (await fetch(f.origin+'/internal/video/claim'+opt,{method:'POST',headers})).json()).job;
 const input=(job,token=job.lease_token)=>fetch(f.origin+'/internal/video/mix/'+job.id+'/parts/0',{headers:{...headers,'x-job-token':token}});
 const save=job=>fetch(f.origin+'/internal/video/mix/'+job.id+'/audio',{method:'PUT',
  headers:{...headers,'x-job-token':job.lease_token,'Content-Type':'audio/mp4'},body:Buffer.concat([Buffer.from('0000ftyp'),Buffer.alloc(256)])});
 const media=(id,method='GET',who='other')=>fetch(f.origin+video+'/'+id+'/media/mix',{method,headers:{Cookie:'aifect_session='+who,Range:'bytes=0-15'}});
 // Simulate an open cast saved before renders existed.
 f.sql.prepare("DELETE FROM video_events WHERE target=? AND action='mix_pending'").run(open);
 assert.equal((await f.call(video+'/'+open)).body.mixReady,undefined);
 await f.call(video+'/'+open);
 assert.equal((await media(open)).status,404);
 assert.equal(await claim(''),null);
 const a=await claim();assert.equal(a.id,open);assert.equal(await claim(),null);
 assert.deepEqual(a.parts,[{at:50,skip:0,ms:850,volume:1.4}]);
 assert.equal((await input(a,'invalid')).status,409);
 assert.deepEqual(new Uint8Array(await (await input(a)).arrayBuffer()),wav());
 assert.equal((await save(a)).status,200);assert.equal((await save(a)).status,409);
 assert.equal((await f.call(video+'/'+open)).body.mixReady,true);
 const clip=await media(open);assert.equal(clip.status,206);assert.equal(clip.headers.get('cache-control'),'private, no-store');
 const other=await upload(f,pid,1,'other');
 const done=(await f.call(video+'/'+open+'/works','POST',{takes:[other],title:'완성',publish:true,consent:'public'},'other')).body.id;
 const b=await claim();assert.equal(b.id,done);assert.equal(b.parts.length,2);assert.deepEqual(b.parts[0],a.parts[0]);
 assert.equal((await save(b)).status,200);
 assert.equal((await media(pid)).status,404);assert.equal((await media(done)).status,206);
 assert.equal((await f.call(video+'/'+done+'/private','POST',{},'other')).status,200);
 assert.equal((await media(done,'HEAD','owner')).status,404);assert.equal((await media(done)).status,206);
 await f.call(video+'/'+open+'/withdraw','POST',{});
 assert.equal((await media(open)).status,404);assert.equal((await media(done,'HEAD')).status,404);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM video_takes').get().n,2);
});
test('video | upload, duplicate jobs, lease, cancellation, no stale writes',async t=>{
 const f=await httpFixture(t),url='/api/video/jobs';
 const spec={sha256:'a'.repeat(64),from:0,ms:300000,guide:true,stt:true,mr:false,rights:true};
 assert.equal((await f.call(url,'POST',{...spec,ms:300001})).status,400);
 const job=(await f.call(url,'POST',spec)).body.id;
 assert.ok(job);assert.equal((await f.call(url,'POST',spec)).body.id,job);
 const r=await fetch(f.origin+url+'/'+job+'/source',{method:'PUT',headers:{Cookie:'aifect_session=owner',Origin:f.origin,'Content-type':'video/mp4'},body:'temporary bytes'});assert.equal(r.status,200,await r.text());
 const claim=()=>fetch(f.origin+'/internal/video/claim',{method:'POST',headers:{Authorization:'Bearer local-transcoder-test'}}).then(r=>r.json());
 const {job:j}=await claim();assert.equal(j.id,job);assert.equal((await claim()).job,null);
 const guide=size=>fetch(f.origin+'/internal/video/'+job+'/guide',{method:'PUT',
  headers:{Authorization:'Bearer local-transcoder-test','X-Job-Token':j.lease_token,'Content-Type':'audio/mp4'},body:Buffer.alloc(size)});
 assert.equal((await guide(4_900_000)).status,200);
 assert.equal((await guide(5*1024*1024+1)).status,413);
 assert.equal((await fetch(f.origin+url+'/'+job,{method:'DELETE',headers:{Cookie:'aifect_session=owner',Origin:f.origin}})).status,200);
 const stale=await fetch(f.origin+'/internal/video/'+job+'/source',{headers:{Authorization:'Bearer local-transcoder-test','X-Job-Token':j.lease_token}});assert.equal(stale.status,409);
});
for(const mode of ['blind','live'])test('video room | '+mode+' | signed bridge, seating, isolation, reveal, chat, consent',async t=>{
 const f=await liveFixture(t),pid=await seed(f,2);
 f.siteEnv.BUCKET=memoryBucket();
 const r=await f.create({mode:'talk',videoMode:mode}),other=await f.join(r),watch=await f.join(r,'third');
 const base='/api/video/rooms/'+r.state.room.id;
 const states={owner:r.state,other,third:watch};
 let d=r.state.dub;
 assert.ok(d);
 async function call(op,extra={},uid='owner',expected=200){
  const response=await f.call(base+'/'+op,'POST',{generation:states[uid].generation,session:d.session,...extra},uid);
  assert.equal(response.status,expected,op+' '+JSON.stringify(response.body).slice(0,300));
  if(response.body.dub)d=response.body.dub;
  return response.body;
 }
 await call('select',{version:pid});await call('assign',{role:'r0',target:'owner'});
 await call('request',{role:'r1'},'other');await call('assign',{role:'r1',target:'other'});
 await call('start',{},'other',403);
 await call('ready',{scope:'public'});await call('start',{},'owner',409);
 await call('ready',{scope:'public'},'other');await call('start');
 assert.ok(d.start>Date.now()+2300);
 const sf=await f.call(r.root+'publish','POST',{generation:watch.generation},'third');assert.equal(sf.status,403);
 assert.equal(r.state.room.videoMode,'blind');
 assert.equal(d.phase,'recording');
 {
  await call('activity',{activity:'mic'});assert.equal(d.activity.owner,'mic');
  await call('activity',{activity:'mic'},'third',409);
  await call('react',{reaction:'fire'},'third',409);
  for(const route of ['publish','subscribe','answer'])assert.equal((await f.call(r.root+route,'POST',{generation:r.state.generation})).status,403);
 }
 await call('pause',{},'owner',400);await call('resume',{},'owner',400);
 assert.equal((await f.call(r.root+'self-mute','POST',{generation:r.state.generation,muted:false})).status,403);
 assert.ok((await f.call(r.root+'chat','POST',{generation:watch.generation,body:'응원해요',request_id:crypto.randomUUID()},'third')).status<300);
 r.room.data.dub.start=Date.now()-100;
 const params=uid=>'?room='+r.state.room.id+'&generation='+states[uid].generation+'&session='+d.session;
 const a=await upload(f,pid,0,'owner',params('owner'));
 await call('finish',{takes:[a]});
 assert.ok(!d.takes);
 const url=()=>base+'/media/'+a+params('third');
 assert.equal((await f.call(url(),'GET',null,'third')).status,403);
 assert.ok(!JSON.stringify((await f.call(r.root+'state','GET',null,'third')).body).includes(a));
 const b=await upload(f,pid,1,'other',params('other'));await call('finish',{takes:[b]},'other');
 assert.equal(d.phase,'review');assert.equal(d.takes.length,2);
 const res=await worker.fetch(new Request('https://aifect.test'+url(),{headers:{Cookie:'aifect_session=third'}}),f.siteEnv,{waitUntil(p){p.catch(()=>{});}});
 assert.equal(res.status,200);assert.equal((await res.arrayBuffer()).byteLength,wav().length);
 await call('poll');await call('vote',{target:'other'},'third');assert.equal(d.totals.other,1);
 await call('react',{reaction:'clap'},'third');assert.equal(d.reactions.clap,1);
 await call('results',{},'third',403);await call('results');assert.equal(d.results,true);assert.equal(d.voting,false);
 await call('vote',{target:'owner'},'third',409);await call('replay');assert.equal(d.results,false);
 await call('publish',{},'owner',201);
 f.sql.prepare('UPDATE video_posts SET blocked=1 WHERE id=?').run(pid);
 assert.equal((await f.call(url(),'GET',null,'third')).status,410);
 assert.equal(r.room.data.dub.material,undefined);
});

test('video | server moderation, appeals visibility, upload suspension and audit',async t=>{
 const {fixture}=await import('./fixture.mjs'),f=await fixture(t,{ADMIN_USER_IDS:'owner'});
 const pid=await seed(f),path='/api/admin/video/',src=video+'/'+pid,reason='사용 권한 확인';
 assert.equal((await f.call(path+'overview','GET',null,'other')).status,403);
 const filed=await f.call('/api/support/reports','POST',{request_id:crypto.randomUUID(),type:'video',target_id:pid,reason:'copyright',details:reason},'other');
 assert.equal(filed.status,201,JSON.stringify(filed));
 const dashboard=await f.call(path+pid);
 assert.equal(dashboard.status,200,JSON.stringify(dashboard));
 assert.equal(dashboard.body.reports[0].target_id,pid);
 for(const [target,action] of [[pid,'block'],[pid,'restore'],['owner','suspend'],['owner','resume']]){
  assert.equal((await f.call(path+target,'POST',{action,reason})).status,200);
  if(target===pid)assert.equal((await f.call(src)).status,action==='block'?404:200);
  if(action==='suspend')assert.equal((await f.call(video,'POST',{...data(),previous:pid})).status,403);
 }
 assert.equal((await f.call(path+'overview')).body.history.length,4);
 const decision=await f.call('/api/admin/support/reports/decision','POST',{request_id:crypto.randomUUID(),action:'removed',reports:[{id:filed.body.id,version:1}],note:reason,confirm:true});
 assert.equal(decision.status,200,JSON.stringify(decision));
 assert.equal((await f.call(src)).status,404);
 assert.equal((await f.call(video+'?kind=source')).body.items.length,0);
});
test('video | eight performers, late spectators, full room, withdrawal and round invalidation',async t=>{
 const f=await liveFixture(t),version=await seed(f,8),uids=['owner','other','third'];
 for(let i=3;i<=30;i++){
  const u='person'+i;uids.push(u);
  f.sql.prepare('INSERT INTO users(id,email,name,created) VALUES(?,?,?,0)').run(u,u+'@example.test',u);
  f.sql.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)').run(await hash(u),u,Math.floor(Date.now()/1000)+3600);
 }
 const r=await f.create({mode:'talk',videoMode:'blind'}),base='/api/video/rooms/'+r.state.room.id;
 const seats=[r.state];
 let d=r.state.dub;
 async function act(i,op,body={}){
  const a=await f.call(base+'/'+op,'POST',{session:d.session,generation:seats[i].generation,...body},uids[i]);
  assert.equal(a.status,200,op+' '+JSON.stringify(a.body).slice(0,240));d=a.body.dub;
 }
 await act(0,'select',{version});
 for(let i=0;i<8;i++){
  const role='r'+i;
  if(i){seats.push(await f.join(r,uids[i]));await act(i,'request',{role});}
  await act(0,'assign',{target:uids[i],role});await act(i,'ready',{scope:'room'});
 }
 await act(0,'start');
 const old=d.session;
 for(let i=8;i<30;i++){
  const state=await f.join(r,uids[i]);assert.equal(state.dub.phase,'recording');assert.equal(state.dub.start,d.start);assert.ok(!state.dub.takes);
 }
 assert.equal(Object.keys(r.room.data.members).length,30);
 const overflow=await f.call(r.root+'join','POST',{request_id:crypto.randomUUID()},uids[30]);
 assert.ok(overflow.status>=400&&overflow.status<500,'over capacity '+overflow.status);
 await act(7,'withdraw');assert.notEqual(d.session,old);
 assert.equal(d.phase,'waiting');assert.equal(d.ready.length,0);assert.equal(Object.keys(d.cast).length,7);
 assert.equal((await f.call(base+'/start','POST',{session:old,generation:seats[0].generation})).status,409);
});


test('video | public legacy script can be read in a blind room, never grants publishing rights',async t=>{
 const {options,sampleScript}=await import('./dubbing-fixtures.mjs'),BUCKET=memoryBucket();
 const f=await liveFixture(t,{DUBBING_ENABLED:'true',BUCKET}),id=crypto.randomUUID(),sid='script_'+id;
 const created=await f.call('/api/dubbing/projects','POST',{id,options,script:sampleScript()});
 assert.equal(created.status,201,JSON.stringify(created.body).slice(0,200));
 assert.equal((await f.call(video+'/'+sid)).status,404);
 assert.equal((await f.call('/api/dubbing/projects/'+id+'/publish','POST',{revision:created.body.project.revision,rightsAccepted:true})).status,200);
 const s=(await f.call(video+'/'+sid)).body;assert.equal(s.isScript,true,JSON.stringify(s).slice(0,200));assert.ok(s.lines[0].end<s.lines[1].start);
 const r=await f.create({mode:'talk',videoMode:'blind'}),other=await f.join(r),base='/api/video/rooms/'+r.state.room.id;
 let d=r.state.dub;
 async function act(op,body={},uid='owner',status=200){
  const a=await f.call(base+'/'+op,'POST',{session:d.session,generation:(uid==='owner'?r.state:other).generation,...body},uid);
  assert.equal(a.status,status,op+' '+JSON.stringify(a.body).slice(0,240));if(a.body.dub)d=a.body.dub;
 }
 await act('select',{version:sid});await act('assign',{role:'r0',target:'owner'});
 await act('request',{role:'r1'},'other');await act('assign',{role:'r1',target:'other'});
 await act('ready',{scope:'public'},'owner',403);await act('ready',{scope:'room'});await act('ready',{scope:'room'},'other');await act('start');
 r.room.data.dub.start=Date.now()-100;
 for(const [i,uid] of ['owner','other'].entries()){
  const args='?room='+r.state.room.id+'&generation='+(i?other:r.state).generation+'&session='+d.session;
  const take=await upload(f,sid,i,uid,args,201,13000);await act('finish',{takes:[take]},uid);
 }
 assert.equal(d.phase,'review');assert.equal(d.canPublish,false);await act('publish',{},'owner',403);
 f.sql.prepare("UPDATE dubbing_projects SET visibility='private' WHERE id=?").run(id);
 await act('replay',{},'owner',410);
});
test('video | a private recording needs explicit consent for release and revocation is permanent',async t=>{
 const f=await httpFixture(t),pid=await seed(f,1),src=video+'/'+pid,a=await upload(f,pid,0);
 const w=await f.call(src+'/works','POST',{takes:[a],title:'테스트',publish:false,consent:'private'});
 const path=video+'/'+w.body.id;
 assert.equal((await f.call(video+'?kind=mine')).body.items.length,2);
 assert.equal((await f.call(path+'/publish','POST',{consent:'reuse'})).status,403);
 assert.equal((await f.call(path+'/publish','POST',{consent:'public'})).status,200);
 assert.equal((await f.call(src+'/private','POST',{})).status,200);
 assert.equal((await f.call(src)).status,200);
 assert.equal((await f.call(path,'GET',null,'other')).status,404);
 assert.equal((await f.call(src+'/publish','POST',{consent:'rights'})).status,200);
 assert.equal((await f.call(path,'GET',null,'other')).status,200);
 assert.equal((await f.call(path+'/withdraw','POST',{})).status,200);
 assert.equal((await f.call(path+'/publish','POST',{consent:'public'})).status,404);
});

test('video | portraits are bounded, role-specific and preserved on derived works only for this version',async t=>{
 const f=await httpFixture(t),previous=await seed(f,2);
 const spec={...data(2),previous},[first,second]=spec.roles;
 const left={x:0,y:10000,size:600},right={x:10000,y:0,size:10000};
 Object.assign(first,{frame:0,crop:{...left,extra:'ignore'}});
 Object.assign(second,{frame:8999,crop:right});
 for(const patch of [{frame:-1},{frame:9000},{frame:1.5},...[{size:599},{size:10001},{x:-1},{x:10001},{y:2.5},{y:'2'},{x:undefined}].map(item=>({crop:{...left,...item}}))]){
  const invalid={...spec,roles:[{...first,...patch},second]};
  assert.equal((await f.call(video,'POST',invalid)).status,400,JSON.stringify(patch));
 }
 const created=await f.call(video,'POST',spec);
 assert.equal(created.status,201,JSON.stringify(created.body));
 const read=async id=>(await f.call(video+'/'+id,'GET',null,'other')).body.roles;
 const id=created.body.id,roles=await read(id);
 assert.deepEqual(roles.map(({frame,crop})=>({frame,crop})),[{frame:0,crop:left},{frame:8999,crop:right}]);
 assert.ok((await read(previous)).every(r=>!r.crop));
 const post=await f.call(video+'/'+id+'/works','POST',{title:'배역 모집',publish:true,consent:'reuse',takes:[await upload(f,id,0)]});
 assert.equal(post.status,201,JSON.stringify(post.body));
 assert.deepEqual(await read(post.body.id),roles);
});

test('video room | search across pages counts only public, enabled sources before pagination',async t=>{
 const f=await httpFixture(t),previous=await seed(f,2);
 for(let i=0;i<31;i++){
  const result=await f.call(video,'POST',{...data(1),previous,title:'개울가 '+i,tags:'방학',allows:i!==30});
  assert.equal(result.status,201);
 }
 const search=async query=>(await f.call(video+'?'+new URLSearchParams({kind:'source',room:1,stats:1,...query}),'GET',null,'other')).body;
 const recent=await search({});
 assert.equal(recent.total,31);assert.equal(recent.items.length,30);assert.equal(recent.more,true);
 assert.ok(recent.items.every(p=>p.enabled&&p.id!==previous));
 assert.deepEqual((await search({offset:30})).items.map(p=>p.id),[previous]);
 assert.deepEqual((await search({q:'구름',roles:2})).items.map(p=>p.id),[previous]);
 assert.equal((await search({q:'방학',roles:1})).total,30);
 assert.equal((await search({q:'구름',roles:1})).total,0);
 assert.equal((await search({q:'개울가 30'})).total,0);
 assert.equal((await search({room:0,q:'개울가 30'})).total,1);
 assert.equal((await search({q:recent.items[0].name})).total,31);
 await f.call(video+'/'+previous+'/private','POST',{});
 assert.equal((await search({q:'구름'})).total,0);
});

test('video | reject overlapping roles and malformed words, allow manual silence, bound daily processing',async t=>{
 const f=await httpFixture(t),pid=await seed(f,1),spec={...data(1),previous:pid};
 const l=spec.lines[0];
 assert.equal((await f.call(video,'POST',{...spec,lines:[l,{...l,id:'collision'}]})).status,400);
 assert.equal((await f.call(video,'POST',{...spec,lines:[{...l,words:[{text:l.text,start:40,end:1700}]}]})).status,400);
 assert.equal((await f.call(video,'POST',{...spec,lines:[]})).status,201);
 for(let i=0;i<=20;i++){
  const response=await f.call('/api/video/jobs','POST',{sha256:i.toString(16).padStart(64,'0'),from:0,ms:9000,mr:false,guide:true,stt:false,rights:true});
  assert.equal(response.status,i===20?429:201);
 }
});
test('video | worker retries reuse caption checkpoint, reject stale lease and remove abandoned media',async t=>{
 const {cleanVideo}=await import('../server/video-jobs.js');
 const f=await httpFixture(t),base='/api/video/jobs',j=(await f.call(base,'POST',{sha256:'c'.repeat(64),from:0,ms:2000,mr:true,guide:false,stt:true,rights:true})).body;
 const source=await fetch(f.origin+base+'/'+j.id+'/source',{method:'PUT',headers:{Origin:f.origin,Cookie:'aifect_session=owner','Content-Type':'video/mp4'},body:'local test bytes'});
 assert.equal(source.status,200);
 const call=(url,data={},token='')=>fetch(f.origin+'/internal/video/'+url,{method:'POST',headers:{Authorization:'Bearer local-transcoder-test','X-Job-Token':token,'Content-Type':'application/json'},body:JSON.stringify(data)});
 const claim=async()=>((await (await call('claim')).json()).job);
 const first=await claim(),token=first.lease_token;
 assert.equal((await call(j.id+'/progress',{step:'separate',captions:[{text:'테스트'}],stt:'manual'},token)).status,200);
 assert.equal((await call(j.id+'/fail',{reason:'시험 중단'},token)).status,200);
 assert.equal((await f.call(base+'/'+j.id+'/retry','POST',{})).status,200);
 const next=await claim();assert.notEqual(next.lease_token,token);assert.equal(next.info.captions[0].text,'테스트');
 assert.equal((await call(j.id+'/progress',{step:'encode'},token)).status,409);
 assert.equal((await call(j.id+'/finish',{ms:2000,video:'h264',audio:'silent',fps:45,width:1920,height:1080},next.lease_token)).status,400);
 f.sql.prepare('UPDATE video_jobs SET updated=0 WHERE id=?').run(j.id);
 const removed=[];await cleanVideo({DB:f.DB,BUCKET:{delete:async keys=>removed.push(...keys)}});
 assert.ok(removed.includes('vd/tmp/'+j.id+'/source'));
 assert.equal((await f.call(base+'/'+j.id)).body.state,'cancelled');
});

test('video | clip browser filters and totals obey visibility and per-user favorites',async t=>{
 const f=await httpFixture(t),pid=await seed(f,2);
 const m=await f.call(video,'POST',{...data(2),title:'애니메이션 더빙',previous:pid,language:'ko',genre:'애니메이션',tags:'연습'});
 assert.equal(m.status,201);
 const path=video+'/'+m.body.id;
 await f.call(path+'/save','PUT',{},'other');
 const query=video+'?kind=source&roles=2&length=short&guide=1&language=ko&favorite=1&stats=1&facets=1&genre='+encodeURIComponent('애니메이션');
 const match=await f.call(query,'GET',null,'other');
 assert.equal(match.status,200);assert.equal(match.body.total,1);assert.equal(match.body.items[0].id,m.body.id);
 assert.deepEqual(match.body.genres,['애니메이션']);
 assert.equal((await f.call(query)).body.total,0);
 assert.equal((await f.call(query+'&bg=1','GET',null,'other')).body.total,0);
 assert.equal((await f.call(video+'?kind=mine&stats=1&facets=1')).body.total,2);
 await f.call(video+'/'+pid+'/private','POST',{});
 assert.equal((await f.call(query,'GET',null,'other')).body.total,0);
});

test('video | estimate separates transfer, queue and measured processing without disclosing other jobs',async t=>{
 const f=await httpFixture(t),now=Math.floor(Date.now()/1000),api='/api/video/jobs/';
 const url=api+'estimate?ms=90000&stt=1&guide=1';
 assert.equal((await f.call(url,'GET',null,'')).status,401);
 for(const ms of ['','200','300001','Infinity','1.5'])assert.equal((await f.call(api+'estimate?ms='+ms)).status,400);
 const base=(await f.call(url)).body;
 assert.equal(base.ahead,0);assert.equal(base.measured,false);assert.ok(base.wait>0);
 assert.ok((await f.call(url+'&mr=1')).body.seconds>base.seconds);
 assert.ok((await f.call(api+'estimate?ms=9000')).body.seconds<base.seconds);
 const add=(id,state,age,attempts=0,until=0,duration=0)=>f.sql.prepare(
  'INSERT INTO video_jobs (id,owner,fingerprint,options,state,step,info,created,updated,attempts,until) VALUES(?,?,?,?,?,?,?,?,?,?,?)'
 ).run(id,id==='myjob'?'owner':'other',id,JSON.stringify({ms:90000,stt:true,mr:false,guide:true}),
   state,'encode',JSON.stringify({processingMs:duration,captions:['never exposed']}),now-age,now-age,attempts,until);
 add('sample1','ready',900,1,0,60000);add('sample2','ready',800,1,0,61000);
 assert.equal((await f.call(url)).body.measured,false);
 add('sample3','ready',700,1,0,900000);
 const measured=(await f.call(url)).body;
 assert.equal(measured.measured,true);assert.equal(measured.seconds,61);
 add('sensitive-id','running',13,1,now+900);
 add('expired','running',12,1,now-1);add('expired-too-many','running',11,4,now-1);
 add('failed','failed',10);add('cancelled','cancelled',10);
 add('myjob','queued',8);add('later','queued',8);add('later2','queued',4);
 const status=api+'myjob?timing=1';
 assert.equal((await f.call(status,'GET',null,'other')).status,404);
 const body=(await f.call(status)).body;
 assert.ok(body.stepSeconds>=8);assert.equal(body.timing.ahead,2);assert.ok(body.timing.wait>measured.seconds);
 assert.doesNotMatch(JSON.stringify(body),/sensitive-id|never exposed|other|processingMs|fingerprint/);
 assert.equal((await f.call(api+'myjob')).body.timing,undefined);
 assert.equal((await f.call(url)).body.ahead,5);
 f.sql.exec("UPDATE video_jobs SET state='running' WHERE id='myjob'");
 assert.equal((await f.call(status)).body.timing.wait,0);
 f.sql.exec("UPDATE video_jobs SET state='cancelled' WHERE id='myjob'");
 assert.equal((await f.call(status)).body.timing,undefined);
 for(let i=0;i<52;i++)add('excess'+i,'queued',5);
 const capped=(await f.call(url)).body;
 assert.equal(capped.ahead,50);assert.equal(capped.wait,null);
});

test('video | upload progress uses transferred bytes and elapsed time, then waits for server confirmation',async()=>{
 const script=readFileSync(new URL('../dist/video-dubbing.js',import.meta.url),'utf8');
 let xhr,at=0;
 const messages=[];
 const context=vm.createContext({
  XMLHttpRequest:class{
   upload={};
   open(method,path){xhr=this;assert.equal(method,'PUT');assert.equal(path,'/source');}
   setRequestHeader(k,v){assert.equal(k,'Content-Type');assert.equal(v,'video/mp4');}
   send(file){assert.equal(file.size,8000000);}
  },
  performance:{now:()=>at},showTime:(...args)=>messages.push(args)
 });
 const timing=script.slice(script.indexOf(' const timeLabel='),script.indexOf(' async function studio('));
 const progress=script.slice(script.indexOf('  function transfer('),script.indexOf('  function showJob('));
 const send=vm.runInContext(timing+progress+";()=>sendVideo('/source',{type:'video/mp4',size:8000000},transfer)",context);
 const transfer=send();
 const emit=(loaded,ms)=>{at=ms;xhr.upload.onprogress({loaded,lengthComputable:false});};
 emit(0,0);emit(2000000,10000);emit(8000000,40000);
 assert.match(messages[0][2],/측정/);
 assert.equal(messages[1][1],'25%');assert.match(messages[1][2],/2.0 MB .*8.0 MB .*약 20초~40초/);
 assert.equal(messages[2][3],100);assert.match(messages[2][0],/서버 수신 확인/);
 xhr.status=200;xhr.response={id:'ok',state:'queued'};xhr.onload();
 assert.equal((await transfer).state,'queued');
 const retry=send();xhr.onerror();await assert.rejects(retry,/전송이 중단/);
 const bad=send();xhr.status=415;xhr.response={error:'지원하지 않는 형식'};xhr.onload();await assert.rejects(bad,/지원하지 않는/);
});

function turnFixture(){
 const script=data(2);
 script.lines=['r0','r0','r0','r1','r0','r0'].map((role,i)=>({
  id:'l'+i,role,start:500+1000*i,end:1300+1000*i,text:['어, 누굴까?','손가락에 반지가 없는 거 보니','미나구나?','어떻게 알았어?','당연히','농담이지.'][i]
 }));
 return script;
}

test('video | group adjacent cues before casting, keep timing and individual line mode',()=>{
 const {lines}=turnFixture(),before=structuredClone(lines);
 const turns=videoTurns(lines),mine=turns.filter(x=>x.role==='r0');
 assert.deepEqual(turns.map(x=>x.parts.length),[3,1,2]);
 assert.deepEqual(mine.map(x=>[x.start,x.end]),[[500,3300],[4500,6300]]);
 assert.equal(mine[0].text,'어, 누굴까? 손가락에 반지가 없는 거 보니 미나구나?');
 assert.deepEqual(videoRecordingWindows(mine).map(l=>[l.id,l.end]),[['l0',1500],['l1',2500],['l2',3300],['l4',5500],['l5',6300]]);
 assert.deepEqual(videoRecordingWindows(videoTurns(lines,false)),before);
 assert.deepEqual(lines,before);
 assert.equal(videoTurns([{...lines[0],scene:'1'},{...lines[1],scene:'2'}]).length,2);
 assert.equal(videoCueEnd(lines[0],{...lines[1],start:90000}),48500);
 assert.equal(videoCueEnd(lines[0],{...lines[1],start:1300}),1300);
 assert.equal(videoTurns([]).length,0);
});

function capturedVideoClock(source,sensitivity=1){
 const code=readFileSync(new URL('../dist/video-audio.js',import.meta.url),'utf8');
 const Clock=vm.runInNewContext(code+';VideoDubClock',{AifectKaraoke:{encodeWav,placeChunks},setTimeout:()=>{}});
 const clock=Object.create(Clock.prototype),stop={disconnect(){},stop(){}};
 const rate=48000;
 clock.ctx={sampleRate:rate,createBuffer(){return {copyToChannel(value){this.samples=value;}};}};
 const cap=clock.capture={started:true,zero:5,chunks:[{t:5,d:source}],mic:stop,mute:stop,inputGain:{...stop,gain:{value:sensitivity}},stream:{getTracks:()=>[stop]},
  node:{...stop,port:{postMessage(message){assert.equal(message,'stop');cap.done();}}}};
 return clock;
}

test('video | one uninterrupted microphone stream survives the two subtitle gaps with no preroll or tail',async()=>{
 const source=Float32Array.from({length:4*48000},(_,i)=>Math.sin(i/37)*.4),clock=capturedVideoClock(source);
 const turns=videoTurns(turnFixture().lines);
 const result=await clock.finish(videoRecordingWindows([turns[0]]));
 assert.equal(result.length,3);
 const combined=Buffer.concat(Array.from(result,t=>Buffer.from(t.bytes.subarray(44))));
 const expected=encodeWav([source.subarray(500*48,3300*48)],clock.ctx.sampleRate);
 assert.equal(Buffer.compare(combined,expected.subarray(44)),0);
 assert.equal(clock.capture,null);
});

test('video | joined uploads are bounded by the source timeline, compatible with single retakes and async casting',async t=>{
 const f=await httpFixture(t),previous=await seed(f,2);
 const source=await f.call(video,'POST',{...turnFixture(),previous});
 assert.equal(source.status,201);
 const pid=source.body.id,joined='?joined=1';
 await upload(f,pid,0,'owner','',400,1000);
 await upload(f,pid,0,'owner',joined,400,1010);
 await upload(f,pid,0,'owner',joined,400,800);
 await upload(f,pid,2,'owner',joined,400,1000);
 await upload(f,pid,5,'owner',joined,400,1000);
 const ids=[];
 for(const i of [0,1,2,4,5]){
  const next=[0,1,4].includes(i);
  ids.push(await upload(f,pid,i,'owner',next?joined:'',201,next?1000:800));
 }
 const original=ids[1];ids[1]=await upload(f,pid,1,'owner','',201,800);
 const create=async takes=>f.call(video+'/'+pid+'/works','POST',{title:'묶음 녹음',publish:true,consent:'reuse',takes});
 assert.equal((await create(ids.slice(1))).status,409);
 const open=await create(ids);assert.equal(open.status,201);
 assert.equal(open.body.kind,'open');
 const detail=(await f.call(video+'/'+open.body.id,'GET',null,'other')).body;
 assert.deepEqual(detail.lines.map(x=>x.end),turnFixture().lines.map(x=>x.end));
 assert.deepEqual(detail.tracks.sort((a,b)=>a.line.localeCompare(b.line)).map(x=>x.take),ids);
 assert.deepEqual(detail.tracks.map(x=>x.ms),[1000,800,800,1000,800]);
 assert.equal((await f.call(video+'/'+open.body.id+'/media/'+original)).status,404);
 const other=await upload(f,pid,3,'other','',201,800);
 const final=await f.call(video+'/'+open.body.id+'/works','POST',{title:'이어서 완성',takes:[other],publish:true,consent:'public'},'other');
 assert.equal(final.body.kind,'complete');
 assert.equal((await f.call(video+'/'+final.body.id)).body.tracks.length,6);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM video_jobs').get().n,1);
});

test('video | lift a quiet performance once across cues, exclude preroll and save the preview PCM',async()=>{
 const lines=videoRecordingWindows([videoTurns(turnFixture().lines)[0]]);
 const input=Float32Array.from({length:4*48000},(_,i)=>Math.sin(i/37)*(i<24000||i>=3300*48 ? .95 : i<72000 ? .03 : .055));
 const raw=input.slice();
 const corrected=await capturedVideoClock(input).finish(lines,true);
 const manual=await capturedVideoClock(input).finish(lines,false);
 const gain=corrected[0].level.gain;
 assert.ok(gain>3.8&&gain<4.3);
 for(const [i,take] of corrected.entries()){
  assert.equal(take.level.gain,gain);
  assert.equal(take.volume,1);
  assert.equal(take.level.weak,false);
  assert.equal(take.bytes.length,manual[i].bytes.length);
  assert.equal(manual[i].level,null);
  assert.equal(Buffer.compare(take.bytes,encodeWav([take.buffer.samples],48000)),0);
  assert.ok(Math.abs(take.buffer.samples[100]-gain*manual[i].buffer.samples[100])<1e-6);
 }
 assert.deepEqual(input,raw);
});

test('video | voice lift respects the sensitivity control, headroom, noise floor and sample rate',()=>{
 const code=readFileSync(new URL('../dist/video-audio.js',import.meta.url),'utf8');
 const {measure,apply}=vm.runInNewContext(code+';({measure:videoVoiceLevel,apply:videoApplyLevel})');
 for(const rate of [44100,48000]){
  const tone=amp=>Float32Array.from({length:rate},(_,i)=>amp*Math.sin(2*Math.PI*300*i/rate));
  const level=(samples,sensitivity=1)=>measure([samples],rate,sensitivity);
  assert.equal(level(tone(.4)).gain,1);
  assert.equal(level(tone(.008)).gain,24);
  assert.equal(level(tone(.001)).gain,1);
  assert.equal(level(new Float32Array(rate)).weak,true);
  assert.equal(level(new Float32Array(rate).fill(.25)).gain,1);
  const click=new Float32Array(rate);click[20]=.4;
  assert.equal(level(click).gain,1);
  const hot=tone(.03);hot[rate/2]=1.25;
  const gain=level(hot).gain;
  assert.ok(gain>6);
  apply(hot,rate,gain);
  assert.ok(hot.every(x=>Math.abs(x)<.891));
  assert.ok(hot.slice(-rate/5).some(x=>Math.abs(x)>.18));
  assert.ok(Math.abs(level(tone(.05)).gain-level(tone(.10),2).gain)<.001);
 }
});

test('video | recording guide starts at half the former 30 percent, independent of reference, partner and playback',()=>{
 const code=readFileSync(new URL('../dist/video-dubbing.js',import.meta.url),'utf8');
 const initial=Number(code.match(/range\('guideVol','[^']+',([.\d]+)\)/)?.[1]);
 assert.equal(initial,.30/2);
 const volume=code.slice(code.indexOf('  const guideLevel='),code.indexOf('  async function devices(){'));
 const layers=code.slice(code.indexOf("    const layers=which==='listen'"),code.indexOf('    if(rec){',code.indexOf("    const layers=which==='listen'")));

 const select=vm.runInNewContext("((which,on,vol)=>{const is=()=>on,text=()=>vol;"+volume+"const guide={volume:guideLevel()};"+layers+"return layers.map(x=>x.volume)})",{
  el:{},partner:[{volume:.7}],takes:new Map([['a',{volume:.9}]]),playback:()=>[{volume:.65}],l:{}
 });
 for(const which of ['rec','redo']){
  assert.deepEqual(Array.from(select(which,true,initial)),[.7,.15]);
  assert.deepEqual(Array.from(select(which,false,.7)),[.7,0]);
  assert.deepEqual(Array.from(select(which,true,.4)),[.7,.4]);
 }
 assert.deepEqual(Array.from(select('listen',false,initial)),[1]);
 assert.deepEqual(Array.from(select('check',true,initial)),[.65]);
 assert.deepEqual(Array.from(select('preview',true,initial)),[.7,.9]);
});


const videoClockCode=readFileSync(new URL('../dist/video-audio.js',import.meta.url),'utf8');
test('video | reference gain uses only my exact speaking windows, with fallback and an independent manual mode',async()=>{
 const target=[{id:'a',start:500,end:1500}],rate=48000;
 const sig=(amp,i)=>amp*Math.sin(i*2*Math.PI*400/rate);
 const pcm=Float32Array.from({length:rate*2},(_,i)=>sig(.018,i));
 const ref=Float32Array.from(pcm,(_,i)=>sig((i<24000||i>=72000) ? .98 : .29,i));
 const guide={sampleRate:rate,getChannelData:()=>ref};
 const [t]=await capturedVideoClock(pcm).finish(target,true,guide);
 const [noGuide]=await capturedVideoClock(pcm).finish(target,true);
 const [manual]=await capturedVideoClock(pcm).finish(target,false,guide);
 assert.ok(Math.abs(t.level.gain-.29/.018)<.01);
 assert.ok(t.level.gain>noGuide.level.gain&&noGuide.level.gain>8);
 assert.ok(Math.abs(t.buffer.samples[30]-.29)<.0001);
 assert.equal(manual.level,null);
 assert.equal(Buffer.compare(t.bytes,encodeWav([t.buffer.samples],rate)),0);
 assert.ok(ref[30]>.97);
});

function plannedVideoTakes(timeline,{kind='open',role='mine',continuous=false,which='rec'}={}){
 const code=readFileSync(new URL('../dist/video-dubbing.js',import.meta.url),'utf8');
 const lines=videoTurns(timeline).filter(l=>l.role===role);
 const part=code.slice(code.indexOf('  function captureWindows('),code.indexOf('   const recordingNote='));
 const plan=vm.runInNewContext(part+'return list;}perform',{
  AifectDubbing:{videoRecordingWindows,videoCountInMs},timeline,lines,p:{kind,lines:timeline},
  personal:kind==='source',whole:false,token:0,focused:()=>lines[0],countInMs:0,
  is:k=>k==='continuous'&&continuous,rawMode:()=>kind==='source'
 });
 return plan(which);
}

test('video | original, room and cast use free time to give short cues a second without moving word timestamps',()=>{
 const lines=[
  {id:'a',role:'a',start:0,end:100},
  {id:'b',role:'b',start:1500,end:1850,words:[{start:1550,end:1700,text:'네'}]},
  {id:'c',role:'a',start:3000,end:3499},
  {id:'d',role:'b',start:3600,end:4400},
  {id:'e',role:'a',start:4800,end:5800},
  {id:'f',role:'b',start:5800,end:7100},
  {id:'g',role:'a',start:8750,end:8990}
 ];
 const prior=structuredClone(lines);
 const expanded=videoActingTimeline(lines,9000);
 assert.deepEqual(expanded.map(c=>[c.start,c.end]),[[0,1000],[1500,2500],[2600,3600],[3600,4600],[4800,5800],[5800,7100],[8000,9000]]);
 assert.deepEqual(expanded[1].words,lines[1].words);
 assert.deepEqual(lines,prior);
 assert.deepEqual(videoTurns(expanded).map(t=>t.end-t.start),[1000,1000,1000,1000,1000,1300,1000]);
 assert.equal(videoCountInMs(expanded,6,9000),250);
 assert.equal(videoCountInMs(expanded,2,3600),100);
 const dense=[{role:'a',start:0,end:2000},{role:'b',start:1400,end:1700},{role:'c',start:2050,end:2200},{role:'d',start:2300,end:2500}];
 const short=videoActingTimeline(dense,2520);
 assert.deepEqual(short.map(x=>[x.start,x.end]),[[0,2000],[1400,1700],[2000,2200],[2200,2520]]);
 assert.equal(videoCountInMs(short,2,2200),0);
 assert.deepEqual(videoActingTimeline([],130),[]);
 const same=videoActingTimeline([{role:'a',start:0,end:150},{role:'a',start:350,end:500},{role:'b',start:1600,end:2100}],3300);
 assert.deepEqual(videoRecordingWindows(videoTurns(same)).map(c=>[c.start,c.end]),[[0,350],[350,1350],[1600,2600]]);
 assert.equal(videoTurns(same)[0].end,1350);
});

test('video | 350 ms cue retains a full second of original-speed samples after the countdown for all capture modes',async()=>{
 const script=[{id:'a',role:'other',start:0,end:1500},{id:'b',role:'mine',start:2600,end:2950},{id:'c',role:'other',start:3600,end:4800}];
 const timeline=videoActingTimeline(script,5000);
 const pcm=Float32Array.from({length:4800*48},(_,i)=>.05*Math.sin(i/11));
 for(const kind of ['source','open'])for(const which of ['rec','redo'])for(const continuous of [false,true]){
  const windows=await plannedVideoTakes(timeline,{kind,continuous,which});
  assert.deepEqual([windows[0].start,windows[0].end,windows[0].leadMs],[2600,3600,1000]);
  const [take]=await capturedVideoClock(pcm).finish(windows,false);
  assert.deepEqual(take.buffer.samples,pcm.slice(1600*48,3600*48));
  assert.equal(take.bytes.length,44+2000*96);
 }
});

test('video | one-second takes validate against saved cues and render in place, including an early opening at film end',async t=>{
 const f=await httpFixture(t),previous=await seed(f,2),script=data(2);
 script.lines=[
  {...script.lines[0],start:0,end:200},
  {...script.lines[1],start:1100,end:1450},
  {...script.lines[0],id:'l2',start:4700,end:4950},
  {...script.lines[0],id:'l3',start:6100,end:6500},
  {...script.lines[1],id:'l4',start:8870,end:9000}
 ];
 const pid=(await f.call(video,'POST',{...script,previous})).body.id,flag='?minCue=1';
 await upload(f,pid,0,'owner','',201,200);
 await upload(f,pid,0,'owner',flag,400,999);
 await upload(f,pid,0,'owner',flag,400,1001);
 await upload(f,pid,0,'owner','?minCue=2',400,1000);
 await upload(f,pid,1,'owner',flag+'&countIn=2',400,1800);
 await upload(f,pid,1,'owner',flag+'&countIn=1',400,1100);
 const takes=[];
 for(const [i,extra,ms] of [[0,'',1000],[1,'&countIn=2',1100],[2,'&joined=1&countIn=2',2400],[3,'',1000],[4,'&countIn=2',1130]]){
  takes.push(await upload(f,pid,i,'owner',flag+extra,201,ms));
 }
 const work=await f.call(video+'/'+pid+'/works','POST',{takes,publish:true,title:'짧은 대사',consent:'public'});
 assert.equal(work.status,201,JSON.stringify(work.body));
 const detail=(await f.call(video+'/'+work.body.id)).body;
 assert.equal(detail.kind,'complete');
 assert.deepEqual(detail.lines.map(c=>[c.start,c.end]),script.lines.map(c=>[c.start,c.end]));
 const last=detail.tracks.find(t=>t.line==='l4');
 assert.deepEqual([last.ms,last.leadMs,last.offset],[1130,1000,-1000]);
 const claim=await fetch(f.origin+'/internal/video/claim?mix=1',{method:'POST',headers:{Authorization:'Bearer local-transcoder-test'}});
 const {job}=await claim.json();
 assert.equal(job.ms,9000);
 assert.deepEqual(job.parts.map(p=>[p.at,p.ms,p.skip]).sort((a,b)=>a[0]-b[0]),[[0,1000,0],[1000,1100,0],[3700,2400,0],[6100,1000,0],[7870,1130,0]]);
});

test('video | keep early speech and exact final samples with or without a pause, never copy unrelated countdown audio',async()=>{
 const rate=48000,tone=(i,hz)=>.075*Math.sin(i*2*Math.PI*hz/rate);
 for(const pause of [true,false]){
  const src=Float32Array.from({length:2*rate},(_,i)=>{
   const ms=i/48;
   if(ms<310)return tone(i,110);
   if(ms<380||pause&&ms>=690&&ms<950)return 0;
   return tone(i,ms<500?440:220);
  });
  const windows=await plannedVideoTakes([{id:'prev',role:'other',start:0,end:370},{id:'line',role:'mine',start:500,end:1500}]);
  const [audio]=await capturedVideoClock(src).finish(windows,false);
  const out=audio.buffer.samples;
  assert.equal(audio.leadMs,130);
  assert.equal(out.length,1130*48);
  assert.equal(audio.bytes.byteLength,44+1130*96);
  assert.deepEqual(out,src.slice(370*48,1500*48));
  assert.ok(out.slice(0,480).every(x=>x===0));
  assert.deepEqual(out.slice(480,480*7),src.slice(380*48,440*48));
  assert.deepEqual(out.slice(-960),src.slice(1480*48,1500*48));
  if(pause)assert.deepEqual(out.slice(-rate/2),src.slice(rate,rate*1.5));
 }
});

test('video | retain an early attack at film zero, exclude stopped sounds, constant noise and other joined lines',async()=>{
 const {recover,append}=vm.runInNewContext(videoClockCode+';({recover:videoRecoverOnset,append:videoAppendChunk})');
 for(const rate of [44100,48000]){
  const frame=rate/100,sine=i=>.03*Math.sin(2*Math.PI*440*i/rate);
  const cap={started:false,chunks:[],rate};
  for(let i=-300;i<0;i++)append(cap,{t:5+i/100,d:Float32Array.from({length:frame},(_,j)=>i<-9?0:sine(j))});
  assert.ok(cap.chunks.length>=110&&cap.chunks.length<=122);
  const before=placeChunks(cap.chunks,5-.22,rate,22*frame);
  const raw=Float32Array.from({length:rate},(_,i)=>i<frame*4?sine(i)*2:0);
  const samples=raw.slice();recover(samples,before,rate);
  assert.notDeepEqual(samples,raw);
  assert.deepEqual(samples.slice(frame,2*frame),before.slice(-9*frame,-8*frame));
  const stopped=before.slice();stopped.fill(0,-2*frame);
  for(const other of [stopped,Float32Array.from(before,(_,i)=>sine(i)),new Float32Array(before.length)]){
   const keep=raw.slice();recover(keep,other,rate);assert.deepEqual(keep,raw);
  }
  const n=cap.chunks.length;cap.prior=[];append(cap,{t:1,d:raw});
  cap.started=true;cap.windows=[{start:-Infinity,end:2,shift:0}];append(cap,{t:2,d:raw});
  assert.equal(cap.chunks.length,n);
 }
 const lines=videoRecordingWindows([videoTurns(turnFixture().lines)[0]]);
 const raw=Float32Array.from({length:48000*4},(_,i)=>i<1.4*48000?0:.08*Math.sin(i/42));
 const takes=await capturedVideoClock(raw).finish(lines,false);
 assert.deepEqual(takes[1].buffer.samples,raw.slice(1500*48,2500*48));
});

test('video | isolate voice check and restore mute state, room and personal use the same levelled recorder',()=>{
 const code=readFileSync(new URL('../dist/video-dubbing.js',import.meta.url),'utf8');
 const start=code.slice(code.indexOf('  let activity='),code.indexOf('  const complete='));
 for(const muted of [false,true]){
  const v={muted},configured={v,backing:true,is:k=>k==='monitor'};
  const actions=vm.runInNewContext(start+';({setRecordingSound,restoreVideoMute})',configured);
  actions.setRecordingSound('check',false,false);assert.equal(v.muted,true);
  actions.restoreVideoMute();actions.restoreVideoMute();assert.equal(v.muted,muted);
  actions.setRecordingSound('listen',false,false);assert.equal(v.muted,muted);
  actions.setRecordingSound('rec',true,true);assert.equal(v.muted,muted);
  actions.restoreVideoMute();assert.equal(v.muted,muted);
  configured.is=()=>false;actions.setRecordingSound('rec',true,true);assert.equal(v.muted,true);
  actions.restoreVideoMute();assert.equal(v.muted,muted);
 }
 assert.match(code,/clock\.stop\(\);restoreVideoMute\(\)/);
 assert.match(code,/playing=recording=false;restoreVideoMute\(\)/);
 assert.match(code,/clock\.finish\(list,is\('autoLevel'\),guide\?\.buffer\)/);
 assert.match(code,/c\.videoDispose=recorder\(inner,p,chosen/);
 assert.doesNotMatch(code,/const capture=!blind|동시 연기|실시간만 · 저장 안 함/);
 assert.match(code,/videoMode:'blind'/);
});

test('video | short buffering at the cue boundary never drops a full recorder message',()=>{
 const {Clock,append}=vm.runInNewContext(videoClockCode+';({Clock:VideoDubClock,append:videoAppendChunk})',{
  AbortController,document:new EventTarget(),window:new EventTarget(),requestAnimationFrame:()=>0
 });
 const rate=48000;
 const video=Object.assign(new EventTarget(),{paused:false,seeking:false,currentTime:.02,readyState:4,playbackRate:1});
 const clock=new Clock(video);
 const cap=clock.capture={started:true,zero:5,rate,chunks:[]};
 clock.ctx={currentTime:5.02};clock.until=1000;
 video.dispatchEvent(new Event('waiting'));
 video.dispatchEvent(new Event('waiting'));
 clock.ctx.currentTime=5.03;
 video.dispatchEvent(new Event('playing'));
 const data=Float32Array.from({length:4096},(_,i)=>i<960 ? .1 : i<1440 ? .95 : .2);
 append(cap,{t:5,d:data});
 append(cap,{t:5+4096/rate,d:new Float32Array(4096).fill(.35)});
 const actual=placeChunks(cap.chunks,5,rate,4096*2-480);
 assert.equal(actual.length,7712);
 assert.ok(actual.subarray(0,960).every(x=>Math.abs(x-.1)<1e-6));
 assert.ok(actual.subarray(960,3616).every(x=>Math.abs(x-.2)<1e-6));
 assert.ok(actual.subarray(3616).every(x=>Math.abs(x-.35)<1e-6));
});


test('video | onset keeps the leading count-in consonant across a pause, even on short lines',async()=>{
 for(const early of [120,350,650,950,1000]){
  const rate=48000,ms=1200;
  const signal=Float32Array.from({length:rate*3},(_,i)=>{
   const at=i/48-ms;
   if(at< -early||at>700||at>=-40&&at<20)return 0;
   return .04*Math.sin(2*Math.PI*(at< -early+60?730:250)*at/1000);
  });
  const windows=await plannedVideoTakes([{id:'early',role:'mine',start:ms,end:ms+950}]);
  const [take]=await capturedVideoClock(signal).finish(windows,false);
  const offset=1000-early;
  const attack=take.buffer.samples.slice(offset*48,(offset+30)*48);
  assert.deepEqual(attack,signal.slice((ms-early)*48,(ms-early+30)*48));
  assert.equal(take.bytes.length,44+1950*96);
  assert.deepEqual(take.buffer.samples,signal.slice((ms-1000)*48,(ms+950)*48));
 }
});

test('video | a 400 ms early start on an 800 ms cue leaves speech, pauses and the cue end at 1x',async()=>{
 const timeline=[
  {id:'a',role:'other',start:0,end:300},
  {id:'b',role:'mine',start:1500,end:2300},
  {id:'c',role:'other',start:2300,end:2860},
  {id:'d',role:'mine',start:3000,end:3600}
 ];
 const pcm=Float32Array.from({length:3600*48},(_,i)=>{
  const ms=i/48;
  if(ms<1100)return 0;
  return .07*Math.sin(i*2*Math.PI*(ms>=1300&&ms<1900?900:250)/48000);
 });
 for(const kind of ['open','source'])for(const which of ['rec','redo'])for(const continuous of [true,false]){
  const windows=await plannedVideoTakes(timeline,{kind,which,continuous});
  const takes=await capturedVideoClock(pcm).finish(windows,false);
  assert.equal(takes.length,continuous&&which==='rec'?2:1);
  for(const [i,take] of takes.entries()){
   const [from,to]=i?[2860,3600]:[500,2300];
   assert.equal(take.start,from);
   assert.equal(take.leadMs,i?140:1000);
   const expected=pcm.slice(from*48,to*48);
   assert.deepEqual(take.buffer.samples,expected);
   assert.deepEqual(take.bytes,encodeWav([expected],48000));
  }
 }
});

test('video | film zero may use a silent tail but never shortens a word or the pause inside it',async()=>{
 for(const rate of [44100,48000]){
  const frame=rate/100;
  const recover=vm.runInNewContext(videoClockCode+';videoRecoverOnset');
  const before=Float32Array.from({length:110*frame},(_,i)=>i<70*frame?0:.07*Math.sin(i/8));
  const speech=Float32Array.from({length:80*frame},(_,i)=>i>=10*frame&&i<17*frame?0:.06*Math.sin(i/31));
  const full=speech.slice();
  assert.equal(recover(full,before,rate),false);
  assert.deepEqual(full,speech);
  const fits=speech.slice();fits.fill(0,40*frame);
  assert.equal(recover(fits,before,rate),true);
  assert.deepEqual(fits.subarray(0,40*frame),before.subarray(70*frame));
  assert.deepEqual(fits.subarray(40*frame),speech.subarray(0,40*frame));
 }
 const pcm=Float32Array.from({length:2000*48},(_,i)=>i<800*48?0:.05*Math.sin(i/18));
 const clock=capturedVideoClock(pcm);
 clock.capture.chunks[0].t-=1.2;
 const [take]=await clock.finish([{id:'first',start:0,end:800}],false);
 assert.equal(take.earlyOverflow,true);
 assert.deepEqual(take.buffer.samples,pcm.slice(1200*48));
});

test('video | onset ignores isolated taps, steady noise and the count before one',()=>{
 const recover=vm.runInNewContext(videoClockCode+';videoRecoverOnset');
 for(const rate of [44100,48000]){
  const frame=rate/100,before=new Float32Array(110*frame);
  for(let i=0;i<6*frame;i++)before[i]=.2*Math.sin(i/20);
  before[100*frame]=.9;
  const out=Float32Array.from({length:rate},(_,i)=>.06*Math.sin(i/15));
  const original=out.slice();recover(out,before,rate);assert.deepEqual(out,original);
  before.set(Float32Array.from(before,(_,i)=>.012*Math.sin(i/15)));
  recover(out,before,rate);assert.deepEqual(out,original);
 }
});

function auditionClock(){
 const {Clock}=vm.runInNewContext(videoClockCode+';({Clock:VideoDubClock})',{
  AbortController,document:new EventTarget(),window:new EventTarget(),requestAnimationFrame:()=>0,setTimeout,clearTimeout
 });
 const video=Object.assign(new EventTarget(),{
  paused:true,seeking:false,currentTime:0,duration:10,readyState:4,playbackRate:1,
  play(){this.paused=false;return Promise.resolve();},pause(){this.paused=true;}
 });
 const clock=new Clock(video),starts=[];
 clock.ctx={state:'running',currentTime:10,sampleRate:48000,createBuffer:()=>({warm:true}),
  createBufferSource(){return {playbackRate:{},connect(x){return x;},stop(){this.stopped=true;},disconnect(){},
   start(time,offset){if(!this.buffer.warm)starts.push({time,offset,src:this});}};},
  createGain(){return {gain:{},connect(){},disconnect(){}};}
 };
 return {clock,video,starts};
}
test('video | a room screening and individual WAV playback protect overlapping voices without changing quiet audio or timing',()=>{
 const protect=vm.runInNewContext(videoClockCode+';videoCastHeadroom');
 for(const rate of [44100,48000]){
  const input=new Float32Array(rate).fill(.05);
  input.fill(.7,Math.round(.35*rate),Math.round(.4*rate));
  const copy=input.slice(),buffer={sampleRate:rate,duration:1,getChannelData(){return input;}};
  const a={start:200,offset:-100,buffer,baseVolume:1},b={start:100,buffer,gain:1,volume:.25};
  assert.equal(protect([a],1300),null);
  assert.equal(protect([a,{...b,skipMs:410}],1300),null);
  assert.equal(protect([a,{...b,offset:420}],1300),null);
  const curve=protect([a,b],1300);
  assert.equal(curve[61],1);
  assert.ok(curve[230]>.999);
  for(let i=90;i<=100;i++)assert.ok(Math.abs(curve[i]*1.4-.89)<.0001);
  assert.deepEqual(input,copy);
  const {clock,video,starts}=auditionClock();
  const curves=[];
  let disconnected=0;
  clock.ctx.createGain=()=>({gain:{setValueCurveAtTime(...args){curves.push(args);}},connect(){},disconnect(){disconnected++;}});
  clock.layers=[a,b];clock.protectCast(1300);
  video.paused=false;video.currentTime=.453;
  clock.align();
  assert.equal(starts.length,2);
  assert.ok(Math.abs(starts[0].offset-.353)<1e-6);
  const [values,wall,duration]=curves[0];
  assert.equal(wall,10);assert.ok(Math.abs(duration-.85)<1e-6);
  assert.ok(values[0]<.64&&values[1]<.64);
  clock.silence();assert.equal(disconnected,3);
 }
});

test('video | audition schedules every sample from zero despite video delay, seek, stall and early end',async()=>{
 const {clock,video,starts}=auditionClock();
 let done=0;
 const layers=[{start:300,buffer:{duration:.55}},{start:850,buffer:{duration:.75}}];
 await clock.play(300,1600,layers,1,()=>done++,true);
 assert.equal(starts.length,2);
 assert.deepEqual(starts.map(x=>x.offset),[0,0]);
 assert.ok(Math.abs(starts[1].time-starts[0].time-.55)<1e-6);
 clock.ctx.currentTime=starts[0].time+.2;clock.advanceAudition();
 video.currentTime=.76;
 for(const k of ['playing','waiting','seeked','playing','ended'])video.dispatchEvent(new Event(k));
 assert.equal(starts.length,2);
 assert.ok(starts.every(x=>!x.src.stopped));assert.equal(done,0);
 clock.ctx.currentTime=starts[1].time+.74;clock.advanceAudition();assert.equal(done,0);
 clock.ctx.currentTime=starts[1].time+.80;clock.advanceAudition();
 assert.equal(done,1);assert.equal(clock.audition,null);assert.equal(video.paused,true);
});

test('video | audition cancelled during seek or warm-up cannot start or leak audio later',async()=>{
 const {clock,video,starts}=auditionClock();
 const layers=[{start:0,buffer:{duration:.45}}];
 video.seeking=true;
 const pending=clock.play(0,450,layers,1,()=>assert.fail('cancelled'),true);
 await Promise.resolve();clock.stop();video.seeking=false;video.dispatchEvent(new Event('seeked'));await pending;
 assert.equal(starts.length,0);
 await clock.play(0,450,layers,1,()=>assert.fail('stopped'),true);
 assert.equal(starts[0].offset,0);clock.stop();
 assert.equal(starts[0].src.stopped,true);assert.equal(clock.audition,null);
});

test('video | opt-in noise suppression retains speaker echo cancellation, selected device and independent levelling',async()=>{
 const requests=[];
 const denied=new Error('Stop before opening a real microphone');
 const Clock=vm.runInNewContext(videoClockCode+';VideoDubClock',{
  navigator:{mediaDevices:{getUserMedia:async({audio})=>{requests.push(audio);throw denied;}}}
 });
 const clock=Object.create(Clock.prototype);
 clock.unlock=()=>Promise.resolve();
 for(const settings of [undefined,{noise:false},{noise:true,device:'studio'},{noise:false}]){
  await assert.rejects(clock.arm(null,settings),denied);
 }
 assert.deepEqual(requests.map(x=>x.noiseSuppression),[false,false,true,false]);
 assert.ok(requests.every(x=>x.echoCancellation===true&&x.autoGainControl===false));
 assert.equal(requests[2].deviceId.exact,'studio');
 assert.equal(requests[3].deviceId,undefined);
});

test('video | solo and room record locally without live microphone publishing',()=>{
 const ui=readFileSync(new URL('../dist/video-dubbing.js',import.meta.url),'utf8');
 const checkbox=ui.match(/const checked=.*;/)[0];
 const defaults=ui.match(/checked\('noise','소음 억제'[^)]*\)/)[0];
 assert.doesNotMatch(vm.runInNewContext(checkbox+defaults),/\schecked\b/);
 assert.match(ui,/clock\.arm\(mic,\{[^}]*noise:is\('noise'\)/);
 assert.match(ui,/c\.videoDispose=recorder\(inner,p,chosen/);
 assert.doesNotMatch(ui,/clock\.arm\(null|roomNoise|talkVol/);
 const recording=ui.slice(ui.indexOf('function recorder('),ui.indexOf('async function lobby('));
 assert.match(recording,/clock\.arm\(mic/);
 assert.doesNotMatch(recording,/toggleMic\(|enableMic\(|roomVoice|micSender|publishAfterCleanup/);
 assert.match(ui,/\.vd-room-mic'\)\.onclick=[^;]*[\s\S]*?c\.toggleMic\(\)/);
});

test('video | count one captures the entire second before a 6.9s grouped cue without altering later syllables',async()=>{
 const cues=[[6900,7800],[8000,9000],[9200,10100]].map(([start,end],i)=>({start,end,role:'r0',id:'l'+i,text:'word'}));
 const windows=videoRecordingWindows(videoTurns(cues));
 const leadMs=videoCountInMs(cues,0,windows[0].end);
 assert.equal(leadMs,1000);
 windows[0]={...windows[0],leadMs};
 const input=Float32Array.from({length:10200*48},(_,i)=>{
  const t=i/48-6900;
  if(t< -1000||t>=3200)return .9;
  if(t< -954||t>=-610&&t< -560)return .0012*Math.sin(i/6);
  if(t>=55&&t<155)return .009*Math.sin(i/10);
  if(t<590)return 0;
  return .018*Math.sin(i/19);
 });
 const recorded=await capturedVideoClock(input).finish(windows,false);
 assert.deepEqual(Array.from(recorded,t=>t.start),[5900,8000,9200]);
 assert.deepEqual(Array.from(recorded,t=>t.leadMs),[1000,0,0]);
 const bytes=Buffer.concat(Array.from(recorded,t=>Buffer.from(t.bytes.subarray(44))));
 assert.equal(bytes.length,4200*96);
 assert.equal(Buffer.compare(bytes,encodeWav([input.slice(5900*48,10100*48)],48000).subarray(44)),0);
 const [normal]=await capturedVideoClock(input).finish(windows,true);
 input.fill(.8,5900*48,6900*48);
 const [differentLead]=await capturedVideoClock(input).finish(windows,true);
 assert.equal(normal.level.gain,differentLead.level.gain);
});

test('video | count-in respects film start, previous takes, joined gaps and the 48 s limit',()=>{
 const lines=turnFixture().lines;
 assert.equal(videoCountInMs(lines,0,1500),500);
 assert.equal(videoCountInMs(lines,1,2500),0);
 assert.equal(videoCountInMs(lines,4,5500),200);
 assert.equal(videoCountInMs(lines,4,5500,true),1000);
 assert.equal(videoCountInMs(lines,4,lines[4].start+47800),200);
 assert.equal(videoCountInMs(lines,4,lines[4].start+48000),0);
 assert.equal(videoCountInMs(data().lines,0,850),0);
 lines[3].end=3900;
 lines[2].end=4100;
 assert.equal(videoCountInMs(lines,4,5500),400);
});

test('video | count-in uploads and existing casts use the same clock across private, public and inherited works',async t=>{
 const f=await httpFixture(t),previous=await seed(f,2);
 const result=await f.call(video,'POST',{...turnFixture(),previous});
 assert.equal(result.status,201);
 const pid=result.body.id,route=video+'/'+pid;
 const counted='?joined=1&countIn=1';
 await upload(f,pid,0,'owner',counted,400,1499);
 await upload(f,pid,0,'owner',counted,400,1501);
 await upload(f,pid,1,'owner',counted,400,1000);
 await upload(f,pid,4,'owner','?joined=1',400,2000);
 const submit=async(privateOnly)=>{
  const takes=[];
  for(const [i,params,ms] of [[0,counted,1500],[1,'?joined=1',1000],[2,'',800],[4,'?countIn=1',1800],[5,'',800]]){
   takes.push(await upload(f,pid,i,'owner',params,201,ms));
  }
  const post=await f.call(route+'/works','POST',{takes,title:'앞 1초',publish:!privateOnly,consent:privateOnly?'private':'reuse',mix:{r0:{offset:45}}});
  assert.equal(post.status,201,JSON.stringify(post.body));
  return video+'/'+post.body.id;
 };
 const offsets=async(path,user)=>{
  const r=await f.call(path,'GET',null,user);assert.equal(r.status,200);
  const items=r.body.tracks.filter(t=>t.role==='r0').sort((a,b)=>a.line.localeCompare(b.line));
  assert.deepEqual(items.map(t=>[t.ms,t.offset]),[[1500,-455],[1000,45],[800,45],[1800,-955],[800,45]]);
  return items;
 };
 const draft=await submit(true);
 const items=await offsets(draft,'owner');
 assert.equal((await f.call(draft+'/media/'+items[0].take,'GET',null,'other')).status,404);
 const open=await submit(false);
 await offsets(open,'other');
 const partner=await upload(f,pid,3,'other','',201,800);
 const completed=await f.call(open+'/works','POST',{takes:[partner],title:'함께',publish:true,consent:'public'},'other');
 assert.equal(completed.status,201);
 await offsets(video+'/'+completed.body.id,'owner');
});


test('video | raw mic requests unprocessed audio even with a previous noise preference',async()=>{
 const requests=[],stop=Error('synthetic only');
 const Clock=vm.runInNewContext(videoClockCode+';VideoDubClock',{
  navigator:{mediaDevices:{getUserMedia:async({audio})=>{requests.push(audio);throw stop;}}}
 });
 const clock=Object.create(Clock.prototype);
 clock.unlock=()=>Promise.resolve();
 for(const raw of [true,false,true]){
  await assert.rejects(clock.arm(null,{raw,noise:true,device:'desk'}),stop);
 }
 assert.deepEqual(requests.map(a=>[a.echoCancellation,a.noiseSuppression,a.autoGainControl,a.deviceId.exact]),[
  [false,false,false,'desk'],[true,true,false,'desk'],[false,false,false,'desk']
 ]);
});

test('video | personal raw mode keeps only the optional separated backing, restoring mute on cancel, error and success',async()=>{
 const code=readFileSync(new URL('../dist/video-dubbing.js',import.meta.url),'utf8');
 const between=(a,b)=>code.slice(code.indexOf(a),code.indexOf(b,code.indexOf(a)));
 assert.match(code,/personal\?`<label [^>]+>녹음 방식<select name="captureMode"><option value="raw" selected>마이크 원음/);
 const definitions=between('  const personal=','  const selected=turn')+
  between('  const captureMode=','  function syncCaptureMode()')+
  between('  let activity=','  const complete=')+
  between('  async function cancel(){','  function mixer(){');
 const line={id:'a',start:6900,end:10100},guide={volume:.15,buffer:{}},take={volume:.9};
 async function attempt(which,{room=null,kind='source',isScript=false,value='raw',mr=false,monitor=true,muted=false,denied=false,cancel=false,forced=false,continuous=false}={}){
  const v={muted,pause(){}},events=[],warning={hidden:true};
  const clock={
   async arm(mic,settings){
    events.push(['arm',settings.raw,v.muted]);
    if(denied)throw Error('denied');
    this.capture={stream:{getAudioTracks:()=>[forced?{getSettings:()=>({echoCancellation:true})}:{}]}};
   },
   async seek(){},async unlock(){},stop(){},silence(){},
   async play(from,end,layers,speed,done){
    events.push(['play',v.muted,...layers.map(item=>item.volume)]);
    if(!cancel)await done();
   },
   async finish(list,autoLevel,reference){
    if(!list)return [];
    assert.equal(reference,guide.buffer);assert.equal(autoLevel,true);
    return [{line:'a'}];
   }
  };
  const context={room,p:{kind,isScript,mr,ms:12000,lines:[line]},v,clock,el:{closest:()=>null},mic:null,guide,lines:[line],
   input:()=>({value}),is:k=>k==='autoLevel'||k==='continuous'&&continuous||k==='monitor'&&monitor,text:()=>1,
   AifectDubbing:{videoActingTimeline,videoRecordingWindows:l=>l,videoCountInMs:()=>1000},
   one:(el,q)=>q==='[data-mic-processing]'?warning:{getBoundingClientRect:()=>({top:0})},
   preroll:3000,focused:()=>line,btn:()=>({}),playback:()=>[take],takes:new Map([['a',take]]),partner:[],
   run:(el,fn)=>fn(),devices(){},note(){},update(){},token:0,destroyed:false,playing:false,recording:false,preparing:false,mode:'',candidate:null
  };
  const actions=vm.runInNewContext(definitions+';({perform,cancel})',context);
  if(denied)await assert.rejects(actions.perform(which),/denied/);
  else await actions.perform(which);
  if(cancel)await actions.cancel();
  assert.equal(v.muted,muted);
  assert.equal(warning.hidden,!forced);
  return events;
 }
 const silent=[['arm',true,true],['play',true]],mrOnly=[['arm',true,false],['play',false]];
 assert.match(code,/checked\('monitor','녹음 중 배경음·효과음',true\)\+range\('bg','배경음·효과음 음량',\.3\)/);
 for(const which of ['rec','redo']){
  assert.deepEqual(await attempt(which,{mr:true}),mrOnly);
  assert.deepEqual(await attempt(which,{mr:true,continuous:true}),mrOnly);
  assert.deepEqual(await attempt(which,{mr:true,monitor:false}),silent);
  assert.deepEqual(await attempt(which,{mr:true,muted:true}),silent);
  assert.deepEqual(await attempt(which,{mr:true,cancel:true}),mrOnly);
  assert.deepEqual(await attempt(which,{mr:true,denied:true}),[mrOnly[0]]);
  assert.deepEqual(await attempt(which,{mr:true,value:'guide'}),[['arm',false,false],['play',false,.15]]);
  assert.deepEqual(await attempt(which,{mr:true,monitor:false,value:'guide'}),[['arm',false,true],['play',true,.15]]);
 }
 assert.deepEqual(await attempt('listen',{mr:true,monitor:false}),[['play',false,1]]);
 assert.deepEqual(await attempt('check',{mr:true}),[['play',true,.9]]);
 assert.deepEqual(await attempt('preview',{mr:true,monitor:false}),[['play',false,.9]]);
 assert.deepEqual(await attempt('rec'),silent);
 assert.deepEqual(await attempt('rec',{cancel:true}),silent);
 assert.deepEqual(await attempt('redo',{forced:true}),silent);
 assert.deepEqual(await attempt('rec',{continuous:true,muted:true}),silent);
 assert.deepEqual(await attempt('rec',{denied:true}),[silent[0]]);
 assert.deepEqual(await attempt('rec',{room:{}}),silent);
 assert.deepEqual(await attempt('rec',{room:{},mr:true}),mrOnly);
 for(const options of [{value:'guide'},{room:{},value:'guide'},{kind:'open'},{isScript:true}]){
  assert.deepEqual(await attempt('rec',options),[['arm',false,false],['play',false,.15]]);
 }
 assert.deepEqual(await attempt('listen'),[['play',false,1]]);
 assert.deepEqual(await attempt('check'),[['play',true,.9]]);
 assert.deepEqual(await attempt('preview'),[['play',false,.9]]);
});

test('video | all earlier speakers bound new lead-ins and old playback skips only the interfering prefix',async()=>{
 const {lines}=turnFixture();
 const js=readFileSync(new URL('../dist/video-dubbing.js',import.meta.url),'utf8');
 const {castLayer,myRecording}=vm.runInNewContext(js.slice(js.indexOf(' function castLayer('),js.indexOf(' async function detail('))+';({castLayer,myRecording})',{AifectDubbing:{videoCountInMs}});
 const legacy={take:'t',line:'l4',role:'r0',owner:'a',offset:-1000,leadMs:1000};
 const p={lines,roles:[{id:'r0',name:'하늘'}],tracks:[legacy]};
 const track=castLayer(p,legacy);
 assert.equal(track.skipMs,800);assert.equal(track.offset,-1000);
 assert.equal(myRecording(p,'a').from,4100);
 assert.equal(myRecording(p,'b'),null);
 assert.equal(castLayer(p,{...legacy,leadMs:0,offset:-350}).skipMs,0);
 assert.equal(castLayer(p,{...legacy,leadMs:200,offset:-200}).skipMs,0);
 for(const [from,time,offset] of [[0,14.3,.8],[4,10.3,.8],[4.45,10,.95]]){
  const {clock,video,starts}=auditionClock();
  video.paused=false;video.currentTime=from;clock.layers=[{...track,buffer:{duration:1.8}}];clock.align();
  assert.equal(starts.length,1);
  assert.ok(Math.abs(starts[0].time-time)<1e-6);
  assert.ok(Math.abs(starts[0].offset-offset)<1e-6);
 }
 lines[3].end=4500;
 assert.equal(videoCountInMs(lines,4,5300),0);
 const input=Float32Array.from({length:5300*48},(_,i)=>i>=4100*48&&i<4500*48?.1*Math.sin(i/6):0);
 const [take]=await capturedVideoClock(input).finish([{...lines[4],protectPrevious:true}],false);
 assert.ok(take.buffer.samples.every(s=>s===0));
 lines[3].end=3700;lines.splice(2,0,{role:'third',start:1800,end:4800});
 assert.equal(videoCountInMs(lines,5,5300),0);
});

test('video | guarded count-in has an exact server length and legacy tracks keep explicit lead metadata',async t=>{
 const f=await httpFixture(t),previous=await seed(f,2);
 const pid=(await f.call(video,'POST',{...turnFixture(),previous})).body.id;
 await upload(f,pid,4,'owner','?countIn=2',400,1800);
 await upload(f,pid,4,'owner','?countIn=3',400,1000);
 for(const [version,duration,lead] of [[2,1000,200],[1,1800,1000]]){
  const takes=[];
  for(const [i,ms] of [[0,800],[1,800],[2,800],[4,duration],[5,800]]){
   takes.push(await upload(f,pid,i,'owner',i===4?'?countIn='+version:'',201,ms));
  }
  const work=await f.call(video+'/'+pid+'/works','POST',{title:'겹침 확인',takes,publish:true,consent:'reuse'});
  assert.equal(work.status,201);
  const detail=(await f.call(video+'/'+work.body.id)).body;
  const row=detail.tracks.find(r=>r.line==='l4');
  assert.equal(row.leadMs,lead);assert.equal(row.offset,-lead);assert.equal(row.ms,duration);
  assert.ok(!('object_key' in row));
  assert.equal(detail.tracks.find(r=>r.line==='l1').leadMs,0);
 }
});

test('video | owner can remove an open post, preserving the original and existing collaborations only',async t=>{
 const f=await httpFixture(t),pid=await seed(f,2),source=video+'/'+pid;
 const a=await upload(f,pid,0),b=await upload(f,pid,1,'other');
 const first=await f.call(source+'/works','POST',{takes:[a],title:'반곡',publish:true,consent:'reuse'});
 const open=video+'/'+first.body.id;
 const done=await f.call(open+'/works','POST',{takes:[b],title:'합작',publish:true,consent:'public'},'other');
 const child=video+'/'+done.body.id;
 assert.equal(done.status,201);
 for(const [path,actor] of [[source,'owner'],[open,'other'],[child,'other']]){
  assert.equal((await f.call(path+'/recruitment','DELETE',null,actor)).status,403);
 }
 assert.equal((await f.call(open+'/recruitment','DELETE')).status,200);
 for(const who of ['owner','other']){
  assert.equal((await f.call(open,'GET',null,who)).status,404);
  assert.equal((await f.call(open+'/media/'+a,'GET',null,who)).status,404);
  const audio=await fetch(f.origin+child+'/media/'+a,{headers:{Cookie:'aifect_session='+who}});
  assert.equal(audio.status,200);assert.equal((await audio.arrayBuffer()).byteLength,44+850*96);
  assert.equal((await f.call(child,'GET',null,who)).body.tracks.length,2);
  assert.equal((await f.call(source,'GET',null,who)).status,200);
 }
 assert.equal((await f.call(open+'/works','POST',{takes:[b]},'other')).status,404);
 for(const kind of ['mine','open']){
  assert.equal((await f.call(video+'?kind='+kind)).body.items.some(x=>x.id===first.body.id),false);
 }
 const fresh=await upload(f,pid,0);
 const retry=await f.call(source+'/works','POST',{takes:[fresh],title:'새 녹음',publish:true,consent:'reuse'});
 const again=video+'/'+retry.body.id;
 const other=await upload(f,pid,1,'other');
 const derived=await f.call(again+'/works','POST',{takes:[other],title:'두 번째 합작',publish:true,consent:'public'},'other');
 assert.equal((await f.call(again+'/private','POST',{})).status,200);
 assert.equal((await f.call(again+'/recruitment','DELETE')).status,200);
 assert.equal((await f.call(video+'/'+derived.body.id,'GET',null,'other')).status,404);
});

function castAudioHarness(decodeBuffer){
 const js=readFileSync(new URL('../dist/video-dubbing.js',import.meta.url),'utf8');
 const parts=js.slice(js.indexOf(' async function audioRequest('),js.indexOf(' function memberProfile('))+
  js.slice(js.indexOf(' function castLayer('),js.indexOf(' function myRecording('))+
  js.slice(js.indexOf(' function joinAudio('),js.indexOf(' function wave('));
 return vm.runInNewContext(parts+';({joinAudio,decodeTracks,audioRequest})',{
  media:(p,key)=>key,setTimeout,clearTimeout,AbortController,DOMException,VideoDubClock:{decodeBuffer}
 });
}

test('video | joining an open role reuses pending and ready audio with the current recorder context',async()=>{
 for(const mixReady of [false,true]){
  const calls=[],progress=[];
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  const {joinAudio}=castAudioHarness(async(key,signal,context)=>{
   calls.push(key);await gate;
   assert.equal(signal.aborted,false);assert.equal(context(),'recorder');
   return {duration:9};
  });
  const p={kind:'open',ms:9000,mixReady,tracks:[{line:1,take:'a'},{line:2,take:'b'}],lines:[{id:1,start:0},{id:2,start:1000}]};
  const audio=joinAudio(p),recorder={context:()=>'recorder'};
  const first=audio.load({context:()=>'detail'},()=>assert.fail('stale detail progress'));
  const next=audio.load(recorder,n=>progress.push(n));
  assert.equal(first,next);
  release();
  const layers=await next;
  assert.equal(await audio.load(recorder),layers);
  assert.equal(layers.length,mixReady?1:2);
  assert.deepEqual(calls,mixReady?['mix']:['a','b']);
  assert.deepEqual(progress,mixReady?[]:[1,2]);
  audio.close();assert.equal(audio.count,0);
 }
});

test('video | leaving the recorder aborts pending partner audio without retrying or calling stale UI',async()=>{
 const calls=[];
 const {joinAudio}=castAudioHarness((key,signal)=>new Promise((resolve,reject)=>{
  calls.push(key);signal.onabort=()=>reject(new DOMException('closed','AbortError'));
 }));
 const audio=joinAudio({kind:'open',mixReady:true,tracks:[{line:1,take:'a'}]});
 const pending=audio.load({},()=>assert.fail('closed progress'));
 audio.close();
 await assert.rejects(pending,e=>e.name==='AbortError');
 assert.deepEqual(calls,['mix']);
});

test('video | cast loading is bounded, counts decoded files and only retries missing files in cue order',async()=>{
 const {decodeTracks,audioRequest}=castAudioHarness();
 const tracks=Array.from({length:31},(_,i)=>({line:i,take:i})),p={tracks,lines:tracks.map(t=>({id:t.line,start:t.line*300}))};
 const cache=new Map(),progress=[],attempts=new Map();let active=0,highest=0;
 const clock={aborter:new AbortController(),async decode(key){
  active++;highest=Math.max(highest,active);attempts.set(key,(attempts.get(key)||0)+1);
  await new Promise(ok=>setTimeout(ok,key%4));active--;
  if(key===2&&attempts.get(key)===1)throw Error('offline');
  return 'audio'+key;
 }};
 await assert.rejects(decodeTracks(p,clock,n=>progress.push(n),cache),/offline/);
 assert.ok(cache.size>0&&cache.size<31);
 const loaded=await decodeTracks(p,clock,n=>progress.push(n),cache);
 assert.equal(highest,4);assert.deepEqual(progress,tracks.map(t=>t.line+1));
 for(const t of tracks){assert.equal(loaded[t.line].buffer,'audio'+t.line);assert.equal(attempts.get(t.take),t.take===2?2:1);}
 const calls=[],ready={...p,kind:'open',ms:9000,mixReady:true};
 const both={...clock,async decode(key){calls.push(key);return {duration:9};}};
 const mix=await decodeTracks(ready,both);
 assert.equal(mix.length,1);assert.equal(mix[0].baseVolume,1);assert.deepEqual(calls,['mix']);
 const fallback=await decodeTracks({...ready,ms:12000},both);
 assert.equal(fallback.length,31);assert.equal(calls.length,33);
 await assert.rejects(audioRequest(clock.aborter.signal,s=>new Promise((resolve,reject)=>s.onabort=()=>reject(Error('stop'))),4),/시간이 초과/);
 clock.aborter.abort();
 await assert.rejects(audioRequest(clock.aborter.signal,()=>assert.fail('closed')),e=>e.name==='AbortError');
});

test('video | a 71.3s subtitle-free recording round-trips every sample as one performance with no script changes',async t=>{
 const f=await httpFixture(t),previous=await seed(f,1),ms=71300;
 f.sql.prepare('UPDATE video_jobs SET info=? WHERE id=?').run(JSON.stringify({ms,guide:true}),'job');
 const post=await f.call(video,'POST',{...data(1),previous,lines:[]});
 assert.equal(post.status,201);
 const path=video+'/'+post.body.id,source=(await f.call(path)).body;
 assert.deepEqual(source.lines,[]);
 const turns=videoTurns(source.recordingLines),windows=videoRecordingWindows(turns);
 assert.equal(turns.length,1);
 assert.deepEqual(windows.map(w=>[w.start,w.end]),[[0,35650],[35650,ms]]);
 const samples=Float32Array.from({length:ms*48},(_,i)=>.25*Math.sin(i/30));
 const recorded=await capturedVideoClock(samples).finish(windows,false);
 const put=async (line,body)=>fetch(f.origin+path+'/takes/'+line,{method:'PUT',headers:{
  'Content-Type':'audio/wav',Cookie:'aifect_session=owner',Origin:f.origin},body});
 assert.equal((await put('unknown',recorded[0].bytes)).status,400);
 assert.equal((await put(recorded[0].line,wav(35649))).status,400);
 const takes=[];
 const save=()=>f.call(path+'/works','POST',{title:'전체 녹음',takes,publish:false,consent:'private'});
 for(const part of recorded){
  const uploaded=await put(part.line,part.bytes);
  assert.equal(uploaded.status,201);
  takes.push((await uploaded.json()).id);
  if(takes.length===1)assert.equal((await save()).status,409);
 }
 const saved=await save();
 assert.equal(saved.status,201);assert.equal(saved.body.kind,'complete');
 const work=video+'/'+saved.body.id,view=(await f.call(work)).body;
 assert.deepEqual(view.lines,[]);assert.deepEqual(view.recordingLines,windows);
 assert.equal(view.version,source.id);assert.equal(view.tracks.length,2);
 const pcm=[];
 for(const w of windows){
  const track=view.tracks.find(t=>t.line===w.id);
  assert.equal(track.ms,w.end-w.start);assert.equal(track.offset,0);
  const r=await fetch(f.origin+work+'/media/'+track.take,{headers:{Cookie:'aifect_session=owner'}});
  assert.equal(r.status,200);pcm.push(Buffer.from(await r.arrayBuffer()).subarray(44));
 }
 assert.equal(Buffer.compare(Buffer.concat(pcm),encodeWav([samples],48000).subarray(44)),0);
 assert.deepEqual((await f.call(path)).body.lines,[]);
 assert.equal((await f.call(work,'GET',null,'other')).status,404);
});

test('video | empty scripts have gapless full-length windows per role at WAV boundaries, scripted clips are unchanged',async t=>{
 const f=await httpFixture(t),previous=await seed(f,2);
 assert.equal((await f.call(video+'/'+previous)).body.recordingLines,undefined);
 for(const ms of [300,48000,48001,96001,150000,300000]){
  f.sql.prepare('UPDATE video_jobs SET info=? WHERE id=?').run(JSON.stringify({ms}),'job');
  const {body}=await f.call(video,'POST',{...data(2),previous,lines:[]});
  const p=(await f.call(video+'/'+body.id)).body;
  assert.deepEqual(p.lines,[]);
  assert.equal(new Set(p.recordingLines.map(x=>x.id)).size,p.recordingLines.length);
  const turns=videoTurns(p.recordingLines);
  assert.equal(turns.length,2);
  for(const [i,turn] of turns.entries()){
   assert.equal(turn.role,'r'+i);assert.equal(turn.start,0);assert.equal(turn.end,ms);
   let last=0;
   for(const part of videoRecordingWindows([turn])){
    assert.equal(part.start,last);assert.ok(part.end-last>=100&&part.end-last<=48000);
    last=part.end;
   }
   assert.equal(last,ms);
  }
 }
});

test('video | owner menus protect private and shared work, retake the original roles and remove a single listing',async t=>{
 const f=await httpFixture(t),pid=await seed(f,2),source=video+'/'+pid;
 const make=async(path,who,take,consent)=>f.call(path+'/works','POST',{takes:[take],title:'같이 해요',consent,publish:consent!=='private'},who);
 const original=await upload(f,pid,0),parent=(await make(source,'owner',original,'reuse')).body;
 const open=video+'/'+parent.id;
 const partner=await upload(f,pid,1,'other'),work=(await make(open,'other',partner,'public')).body;
 const child=video+'/'+work.id;
 const info=async(path,who='owner')=>(await f.call(path+'/manage','GET',null,who)).body;
 assert.equal((await info(source)).linked,2);assert.equal((await info(open)).linked,1);
 assert.equal((await f.call(source+'/manage','GET',null,'other')).status,403);
 assert.equal((await f.call(child+'/manage','GET',null,'third')).status,403);
 const actor=await info(child),author=await info(child,'other');
 assert.equal(actor.owner,false);assert.deepEqual(actor.roles,['r0']);assert.equal(actor.target,pid);
 assert.equal(author.owner,true);assert.deepEqual(author.roles,['r1']);assert.equal(author.target,parent.id);
 assert.equal(author.shared,true);assert.equal(author.otherAuthors,false);
 assert.equal((await f.call(child+'/remove?kind=complete&visibility=public','DELETE')).status,403);
 assert.equal((await f.call(open+'/remove?kind=open&visibility=public','DELETE')).status,200);
 assert.equal((await info(child,'other')).target,pid);
 assert.equal((await f.call(child+'/private','POST',{},'other')).status,200);
 assert.equal((await f.call(child+'/remove?kind=complete&visibility=public','DELETE',null,'other')).status,409);
 assert.equal((await info(child,'other')).visibility,'private');
 assert.equal((await f.call(child+'/publish','POST',{consent:'public'},'other')).status,200);
 assert.equal((await f.call(child+'/remove?kind=complete&visibility=public','DELETE',null,'other')).status,200);
 assert.equal((await f.call(child,'GET',null,'other')).status,404);
 assert.equal((await f.call(child+'/media/'+partner,'GET',null,'other')).status,404);
 assert.equal((await f.call(source)).status,200);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM video_takes WHERE id IN (?,?)').get(original,partner).n,2);
 for(const who of ['owner','other']){
  const mine=(await f.call(video+'?kind=mine','GET',null,who)).body.items;
  assert.equal(mine.some(x=>x.id===work.id||x.id===parent.id),false);
 }
});

test('video | retiring a public source stops new recording, preserves existing work and moderation across versions',async t=>{
 const f=await httpFixture(t),pid=await seed(f,2),source=video+'/'+pid;
 const next=(await f.call(video,'POST',{...data(2),previous:pid})).body.id;
 const a=await upload(f,pid,0),b=await upload(f,pid,1,'other'),c=await upload(f,pid,1,'third');
 const open=video+'/'+(await f.call(source+'/works','POST',{takes:[a],title:'원작',publish:true,consent:'reuse'})).body.id;
 const child=video+'/'+(await f.call(open+'/works','POST',{takes:[b],title:'합작',publish:true,consent:'public'},'other')).body.id;
 const remove=source+'/remove?kind=source&visibility=public';
 assert.equal((await f.call(remove,'DELETE',null,'other')).status,403);
 assert.equal((await f.call(source+'/remove?kind=complete&visibility=public','DELETE')).status,409);
 assert.equal((await f.call(remove,'DELETE')).status,200);
 for(const who of ['owner','other']){
  for(const suffix of ['','/media/movie','/media/poster','/media/guide','/manage']){
   assert.equal((await f.call(source+suffix,'GET',null,who)).status,404);
  }
  const view=(await f.call(child,'GET',null,who)).body;
  assert.equal(view.tracks.length,2);assert.equal(view.sourceRemoved,1);assert.equal(view.enabled,0);
  assert.equal((await f.call(child+'/manage','GET',null,who)).body.target,null);
  const media=await fetch(f.origin+child+'/media/'+a,{headers:{Cookie:'aifect_session='+who}});
  assert.equal(media.status,200);assert.equal((await media.arrayBuffer()).byteLength,44+850*96);
  assert.equal((await f.call(video+'/'+next,'GET',null,who)).status,200);
 }
 assert.equal((await f.call(video+'?kind=open')).body.items.length,0);
 assert.deepEqual((await f.call(video+'?kind=source')).body.items.map(p=>p.id),[next]);
 assert.equal((await f.call(open+'/works','POST',{takes:[c],title:'차단',publish:true,consent:'public'},'third')).status,409);
 await upload(f,pid,0,'owner','',404);
 assert.equal((await f.call('/api/play/works?type=dubbing&tab=latest')).body.works.some(w=>child===video+'/'+w.id),true);
 f.sql.prepare('UPDATE video_posts SET blocked=1 WHERE id=?').run(pid);
 assert.equal((await f.call(child)).status,404);
 assert.equal((await f.call(video+'/'+next)).status,404);
});

test('video | removing a private source never revives its derivatives, and private takes can be removed',async t=>{
 const f=await httpFixture(t),pid=await seed(f,1),src=video+'/'+pid;
 const create=async publish=>video+'/'+(await f.call(src+'/works','POST',{
  takes:[await upload(f,pid,0)],title:'새 작품',publish,consent:publish?'public':'private'})).body.id;
 const draft=await create(false),done=await create(true);
 assert.equal((await f.call(draft+'/manage')).body.target,pid);
 assert.equal((await f.call(draft+'/remove?kind=complete&visibility=private','DELETE')).status,200);
 assert.equal((await f.call(draft)).status,404);
 assert.equal((await f.call(src+'/private','POST',{})).status,200);
 assert.equal((await f.call(src+'/manage')).body.target,null);
 assert.equal((await f.call(src+'/remove?kind=source&visibility=private','DELETE')).status,200);
 for(const who of ['owner','other']){
  assert.equal((await f.call(done,'GET',null,who)).status,404);
  assert.equal((await f.call(src,'GET',null,who)).status,404);
 }
 assert.equal((await f.call(src+'/publish','POST',{consent:'rights'})).status,404);
});

async function reissueFixture(t){
 const f=await httpFixture(t),jobs='/api/video/jobs';
 const options={sha256:'7'.repeat(64),from:0,ms:90720,guide:true,stt:true,mr:true,rights:true};
 const register=()=>f.call(jobs,'POST',options);
 const job=(await register()).body.id,api=jobs+'/'+job;
 const captions=[{text:'자동 자막',start:60,end:980,words:[{text:'자동',start:60,end:308},{text:' 자막',start:320,end:980}]}];
 const base=f.origin+'/internal/video/',auth={Authorization:'Bearer local-transcoder-test'};
 f.sql.prepare("UPDATE video_jobs SET state='queued' WHERE id=?").run(job);
 const claim=await fetch(base+'claim',{method:'POST',headers:auth}).then(r=>r.json());
 const headers={...auth,'X-Job-Token':claim.job.lease_token};
 for(const [part,type] of [['movie','video/mp4'],['guide','audio/mp4'],['poster','image/webp']]){
  const r=await fetch(base+job+'/'+part,{method:'PUT',headers:{...headers,'Content-Type':type},body:new Uint8Array([1,2,3,4,5,6])});
  assert.equal(r.status,200);
 }
 const finish=await fetch(base+job+'/finish',{method:'POST',headers,body:JSON.stringify({
  ms:90720,video:'h264',audio:'aac',fps:25,width:640,height:480,guide:true,mr:true,captions
 })});
 assert.equal(finish.status,200);
 const publish=(previous)=>f.call(video,'POST',{...data(2),job,previous});
 const first=(await publish()).body.id,source=video+'/'+first;
 const movie=(who='owner',method='GET')=>fetch(f.origin+api+'/movie',{method,headers:{Cookie:'aifect_session='+who,Range:'bytes=1-2'}});
 const remove=(visibility='public')=>f.call(source+'/remove?kind=source&visibility='+visibility,'DELETE');
 return {f,api,first,job,source,options,captions,register,movie,remove,publish};
}
function sourcePlayer(){
 const js=readFileSync(new URL('../dist/video-dubbing.js',import.meta.url),'utf8');
 const parts=js.slice(js.indexOf(' async function audioRequest('),js.indexOf(' function memberProfile('))+
  js.slice(js.indexOf(' function hasSourceVoice('),js.indexOf(' function relatedWorks('));
 return vm.runInNewContext(parts+';({hasSourceVoice,sourceVoice})',{
  media:(p,key)=>video+'/'+p.id+'/media/'+key,setTimeout,clearTimeout,AbortController,DOMException
 });
}
test('video | source without captions plays the permitted voice from zero with movie volume and mute',async t=>{
 const {f,source}=await reissueFixture(t);
 const {hasSourceVoice,sourceVoice}=sourcePlayer();
 const p=(await f.call(source,'GET',null,'other')).body;
 assert.ok(hasSourceVoice(p));
 p.lines=[];assert.ok(hasSourceVoice(p));
 for(const patch of [{guide:false},{enabled:0},{kind:'open'},{kind:'complete'},{tracks:[{}]},{isScript:true}]){
  assert.equal(hasSourceVoice({...p,...patch}),false);
 }
 const player=Object.assign(new EventTarget(),{volume:1,muted:false});
 const levels=[],aborter=new AbortController();
 const [layer]=await sourceVoice(p,{video:player,aborter,volume:(track,level)=>levels.push([track,level]),
  async decode(path,signal){
   assert.equal(path,source+'/media/guide');
   const res=await fetch(f.origin+path,{signal,headers:{Cookie:'aifect_session=other'}});
   assert.equal(res.status,200);
   assert.equal(res.headers.get('content-type'),'audio/mp4');
   return new Uint8Array(await res.arrayBuffer());
  }});
 assert.deepEqual([...layer.buffer],[1,2,3,4,5,6]);
 assert.equal(layer.start,0);assert.equal(layer.volume,1);
 const change=()=>player.dispatchEvent(new Event('volumechange'));
 player.volume=.62;change();player.muted=true;change();player.volume=.1;change();
 player.muted=false;change();aborter.abort();change();
 assert.deepEqual(levels,[[layer,.62],[layer,0],[layer,0],[layer,.1]]);
});
test('video | leaving during source decode never attaches a late voice to another screen',async()=>{
 const {sourceVoice}=sourcePlayer(),aborter=new AbortController();
 const pending=sourceVoice({id:'x'},{aborter,decode:async()=>({})});
 aborter.abort();
 assert.equal(await pending,undefined);
});
test('video | source shelves isolate the exact version and return visible works and open roles independently',async t=>{
 const {f,first,source,publish}=await reissueFixture(t);
 const post=async(parent,takes,who,consent)=>{
  const r=await f.call(parent+'/works','POST',{title:'참여 작품',takes,publish:consent!=='private',consent},who);
  assert.equal(r.status,201,JSON.stringify(r.body));return r.body.id;
 };
 const open=await post(source,[await upload(f,first,0)],'owner','reuse');
 const done=await post(video+'/'+open,[await upload(f,first,1,'other')],'other','public');
 await post(source,[await upload(f,first,0)],'owner','private');
 const alt=(await publish(first)).body.id;
 await post(video+'/'+alt,[await upload(f,alt,0)],'owner','reuse');
 const list=async(kind,ids,who='owner')=>{
  const r=await f.call(video+'?kind='+kind+'&stats=1&version='+first+'&offset=0','GET',null,who);
  assert.equal(r.status,200);assert.equal(r.body.total,ids.length);
  assert.deepEqual(r.body.items.map(x=>x.id),ids);
 };
 await list('open',[open]);await list('complete',[done]);
 f.sql.prepare('UPDATE video_posts SET blocked=1 WHERE id=?').run(done);
 await list('complete',[]);await list('open',[open]);
 f.sql.prepare("UPDATE video_posts SET blocked=0,visibility='private' WHERE id=?").run(done);
 await list('complete',[],'other');
 f.sql.prepare("UPDATE video_posts SET visibility='removed' WHERE id=?").run(open);
 await list('open',[]);
});
test('video | identical reupload after owner deletion reuses captions and movie without reopening any cast',async t=>{
 const {f,api,source,first,job,options,captions,register,movie,remove,publish}=await reissueFixture(t);
 const a=await upload(f,first,0);
 const part=(await f.call(source+'/works','POST',{takes:[a],title:'첫 합작',publish:true,consent:'reuse'})).body;
 assert.equal((await register()).body.draft,'registered');
 assert.deepEqual((await f.call(api)).body.info.captions,[]);
 assert.equal((await movie()).status,404);
 assert.equal((await publish()).status,409);
 assert.equal((await remove()).status,200);
 const reused=(await register()).body;
 assert.equal(reused.draft,'retired');assert.equal(reused.id,job);
 assert.deepEqual(reused.info.captions,captions);
 assert.equal((await f.call(api,'GET',null,'other')).status,404);
 assert.equal((await movie('other')).status,404);
 const preview=await movie();assert.equal(preview.status,206);
 assert.deepEqual([...new Uint8Array(await preview.arrayBuffer())],[2,3]);
 assert.equal((await movie('owner','HEAD')).status,206);
 assert.equal((await f.call('/api/video/jobs','POST',{...options,rights:false})).status,400);
 const results=await Promise.all([publish(),publish()]);
 assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
 const fresh=results.find(r=>r.status===201).body.id;
 assert.notEqual(first,fresh);
 assert.equal((await f.call(source)).status,404);
 const item=(await f.call(video+'/'+fresh)).body;
 assert.equal(item.family,fresh);assert.equal(item.jobId,job);assert.equal(item.tracks.length,0);
 const old=(await f.call(video+'/'+part.id)).body;
 assert.equal(old.sourceRemoved,1);assert.equal(old.tracks[0].take,a);assert.equal(old.enabled,0);
 assert.equal((await movie()).status,404);
 assert.equal((await register()).body.draft,'registered');
 assert.deepEqual((await register()).body.info.captions,[]);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM video_events WHERE action='rights'").get().n,2);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM video_jobs').get().n,1);
 assert.equal((await publish(fresh)).status,201);
});
test('video | private sources stay protected and existing sibling versions prevent duplicate reissues',async t=>{
 const {f,source,first,remove,register,movie,publish}=await reissueFixture(t);
 assert.equal((await publish(first)).status,201);
 assert.equal((await f.call(source+'/private','POST',{})).status,200);
 assert.equal((await register()).body.draft,'registered');
 assert.equal((await movie()).status,404);
 assert.equal((await remove('private')).status,200);
 assert.equal((await publish()).status,409);assert.equal((await movie()).status,404);
 assert.equal((await f.call(source)).status,404);
});
test('video | owner reissue never overrides restrictions or upload suspension',async t=>{
 const {f,api,first,source,remove,register,movie,publish,captions}=await reissueFixture(t);
 await f.call(source+'/private','POST',{});
 assert.equal((await remove('private')).status,200);
 assert.deepEqual((await register()).body.info.captions,captions);
 f.sql.prepare("INSERT INTO video_events VALUES('sus','owner','owner','suspend','{}',0)").run();
 assert.equal((await register()).status,403);assert.equal((await movie()).status,403);
 assert.equal((await publish()).status,403);
 f.sql.prepare("INSERT INTO video_events VALUES('ok','owner','owner','resume','{}',1)").run();
 f.sql.prepare('UPDATE video_posts SET blocked=1 WHERE id=?').run(first);
 assert.equal((await register()).body.draft,'restricted');
 assert.equal((await movie()).status,404);assert.equal((await publish()).status,409);
 f.sql.prepare('UPDATE video_posts SET blocked=0 WHERE id=?').run(first);
 f.sql.prepare("INSERT INTO support_reports(id,target_kind,target_id,owner_id,reporter_id,reason,title,body,snapshot,request_hash,status,created) VALUES('r','video',?,'owner','other','other','','','{}','h','upheld',0)").run(first);
 assert.equal((await register()).body.draft,'restricted');assert.deepEqual((await f.call(api)).body.info.captions,[]);
 assert.equal((await movie('owner','HEAD')).status,404);assert.equal((await publish()).status,409);
});


test('video room | voluntary multi-role casting, mix, review barrier and one vote per performer',async t=>{
 const f=await liveFixture(t),pid=await seed(f,3);
 f.siteEnv.BUCKET=memoryBucket();
 const r=await f.create({mode:'talk',videoMode:'blind'});
 const states={owner:r.state,other:await f.join(r),third:await f.join(r,'third')};
 const base='/api/video/rooms/'+r.state.room.id;
 let d=r.state.dub;
 async function act(op,more={},uid='owner',status=200){
  const res=await f.call(base+'/'+op,'POST',{session:d.session,generation:states[uid].generation,...more},uid);
  assert.equal(res.status,status,op+JSON.stringify(res.body).slice(0,180));
  if(res.body.dub)d=res.body.dub;
  return res.body;
 }
 await act('select',{version:pid});
 await act('assign',{target:'other',role:'r1'},'owner',403);
 await act('fill',{},'third',403);
 await act('volunteer',{join:true},'other');
 await act('fill');
 assert.equal(Object.keys(d.cast).length,3);
 assert.deepEqual(new Set(Object.values(d.cast)),new Set(['owner','other']));
 const before={...d.cast};
 const mine=uid=>Object.keys(d.cast).filter(key=>d.cast[key]===uid);
 const both=['owner','other'];
 for(const uid of both)await act('ready',{scope:'room',roles:mine(uid)},uid);
 await act('shuffle');
 assert.notDeepEqual(d.cast,before);
 assert.deepEqual(d.ready,[]);
 const multi=both.find(id=>mine(id).length===2);
 await act('ready',{scope:'public',roles:mine(multi).slice(0,1)},multi,409);
 await act('ready',{scope:'live',roles:mine(multi)},multi,403);
 await act('withdraw',{role:mine(multi)[0]},'third',409);
 await act('start',{},'owner',409);
 for(const uid of both)await act('ready',{scope:'public',roles:mine(uid)},uid);
 await act('start',{buffered:true});
 r.room.data.dub.start=Date.now()-100;
 await act('shuffle',{},'owner',409);
 await act('activity',{activity:'mic',completed:1,total:2},multi);
 assert.deepEqual(d.progress[multi],{completed:1,total:2});
 const params=uid=>'?room='+r.state.room.id+'&generation='+states[uid].generation+'&session='+d.session;
 const takes={owner:[],other:[]};
 for(let i=0;i<3;i++){
  const uid=d.cast['r'+i];
  await upload(f,pid,i,'third',params('third'),403);
  takes[uid].push(await upload(f,pid,i,uid,params(uid)+(i===1?'&countIn=2':i===2?'&minCue=1':''),201,i===0?850:1000));
 }
 await act('finish',{takes:takes[multi].slice(0,1)},multi,409);
 await act('finish',{takes:takes[multi],mix:Object.fromEntries(mine(multi).map(r=>[r,{volume:5}]))},multi,400);
 const mix={r1:{volume:1.25,offset:20}};
 await act('finish',{takes:takes.owner,mix});
 assert.equal(d.takes,undefined);
 await act('loaded',{},'other');
 assert.equal(d.takes,undefined);
 await act('finish',{takes:takes.other,mix},'other');
 assert.equal(d.phase,'review');assert.equal(d.takes.length,3);
 const second=d.takes.find(x=>x.role==='r1');
 assert.deepEqual([second.volume,second.offset,second.lead],[1.25,20,150]);
 const deadline=d.start;
 await act('loaded',{},'third');assert.deepEqual(d.loaded,{});
 await act('loaded');assert.equal(d.start,deadline);
 await act('loaded',{},'other');assert.ok(d.start<deadline);assert.equal(d.loaded,undefined);
 await act('poll');await act('vote',{target:multi},'third');
 assert.deepEqual(d.totals,{[multi]:1});
 const status=async()=>(await f.call(base+'?generation='+states.owner.generation+'&publication=1')).body.publication;
 const roomFile=(params,method='GET')=>worker.fetch(new Request('https://aifect.test'+base+'/media/mix'+params,{
  method,headers:{Cookie:'aifect_session=other',Range:'bytes=0-15'}
 }),f.siteEnv,{waitUntil(p){p.catch(()=>{});}});
 const access=params('other');
 assert.equal(await status(),undefined);
 assert.equal((await roomFile(access)).status,404);
 await act('publish',{},'other',403);
 await act('results');
 const saved=await act('publish',{},'owner',201);
 assert.equal(await status(),'pending');
 assert.deepEqual(f.sql.prepare('SELECT volume,offset FROM video_cast WHERE take=?').get(second.id).offset,-130);
 const {claimMix,mixInternal}=await import('../server/video-mix.js');
 const job=await claimMix(f.siteEnv);
 assert.equal(job.id,saved.id);assert.equal(job.parts.length,3);
 assert.equal(job.parts[2].ms,1000);assert.equal(job.parts[2].at,2000);
 assert.equal(job.parts[1].at,870);assert.equal(job.parts[1].volume,1.25);
 const path='/internal/video/mix/'+job.id+'/audio';
 const file=Buffer.concat([Buffer.from('0000ftyp'),Buffer.alloc(256)]);
 await mixInternal(new Request('https://aifect.test'+path,{method:'PUT',body:file,
  headers:{'content-type':'audio/mp4','content-length':String(file.length),'x-job-token':job.lease_token}}),f.siteEnv,path);
 assert.equal(await status(),'ready');
 await act('replay');
 const media=await roomFile(access);
 assert.equal(media.status,206);assert.equal(media.headers.get('content-type'),'audio/mp4');
 assert.deepEqual(Buffer.from(await media.arrayBuffer()),file.subarray(0,16));
 assert.equal([...f.siteEnv.BUCKET.objects.keys()].filter(k=>k.startsWith('vd/mixes/')).length,1);
 assert.equal((await f.call(video+'/'+saved.id+'/withdraw','POST',{},'other')).status,200);
 assert.equal(await status(),'unavailable');
 assert.equal((await roomFile(access,'HEAD')).status,404);
 await act('reset');
 assert.equal((await roomFile(access)).status,409);
});

test('video room | only saved replays load one combined voice without reapplying the actor gains',async()=>{
 const js=readFileSync(new URL('../dist/video-dubbing.js',import.meta.url),'utf8');
 const part=js.slice(js.indexOf(' function showPublication('),js.indexOf(' function roomPanel('));
 const button={disabled:false},el={mixSession:'round'},d={canPublish:true,session:'round',material:{id:'video'}};
 const calls=[],buffer={duration:9},clock={aborter:new AbortController(),async decode(url){calls.push(url);return buffer;}};
 const {savedRoomAudio,showPublication}=vm.runInNewContext(part+';({savedRoomAudio,showPublication})',{
  one:()=>button,note(){},audioRequest:(signal,fn)=>fn(signal),
  request:async()=>({dub:d,publication:'ready'})
 });
 const load=state=>savedRoomAudio(el,state,clock,'/room','?auth',9000);
 assert.equal(await load({...d,canPublish:false}),null);
 assert.equal(await load({...d,loaded:{}}),null);
 assert.equal(await load({...d,material:{script:true}}),null);
 assert.equal(calls.length,0);
 showPublication(el,'round','pending');
 assert.equal(button.disabled,true);assert.match(button.textContent,/합치는 중/);
 assert.equal(await load(d),buffer);assert.deepEqual(calls,['/room/media/mix?auth']);
 assert.equal(button.textContent,'저장 완료');
 showPublication(el,'previous','failed');assert.equal(button.textContent,'저장 완료');
 clock.decode=async()=>{throw Error('AAC unavailable');};
 assert.equal(await load(d),null);
});

test('video room | host solo, specific requests, reset and former live room never restore simultaneous acting',async t=>{
 const f=await liveFixture(t),pid=await seed(f,2),r=await f.create({mode:'talk',videoMode:'live'});
 const other=await f.join(r),states={owner:r.state,other};
 const base='/api/video/rooms/'+r.state.room.id;
 let d=r.state.dub;
 async function act(op,more={},uid='owner',status=200){
  const a=await f.call(base+'/'+op,'POST',{session:d.session,generation:states[uid].generation,...more},uid);
  assert.equal(a.status,status,op+JSON.stringify(a.body).slice(0,150));if(a.body.dub)d=a.body.dub;
 }
 await act('select',{version:pid});await act('fill');
 assert.deepEqual(d.cast,{r0:'owner',r1:'owner'});
 await act('ready',{roles:['r0','r1'],scope:'room'});
 await act('withdraw',{role:'r1'});assert.deepEqual(d.cast,{r0:'owner'});assert.deepEqual(d.ready,[]);
 await act('request',{role:'r1'},'other');await act('request',{role:'r1'},'other');
 await act('assign',{role:'r1',target:'other'},'owner',403);
 await act('request',{role:'r1'},'other');await act('assign',{role:'r1',target:'other'});
 await act('withdraw',{role:'r0'},'other',403);await act('shuffle');assert.equal(d.cast.r1,'other');
 const session=d.session;
 r.room.data.config.videoMode='live';r.room.data.dub.phase='playing';r.room.data.dub.ready.owner='live';
 const fresh=(await f.call(r.root+'state','GET')).body;
 assert.equal(fresh.room.videoMode,'blind');assert.equal(fresh.dub.phase,'waiting');
 assert.notEqual(fresh.dub.session,session);assert.deepEqual(fresh.dub.ready,[]);
 assert.ok(fresh.members.every(m=>m.seat==null));
});

test('video room | subtitle-free scenes reuse the full personal timeline per role without duplicating video',async t=>{
 const f=await liveFixture(t),previous=await seed(f,2);
 f.siteEnv.BUCKET=memoryBucket();
 const created=await f.call(video,'POST',{...data(2),previous,lines:[]});
 assert.equal(created.status,201);
 const pid=created.body.id,src=video+'/'+pid;
 const r=await f.create({mode:'talk',videoMode:'blind'});
 const base='/api/video/rooms/'+r.state.room.id,generation=r.state.generation;
 let d=r.state.dub;
 async function act(op,extra={}){
  const res=await f.call(base+'/'+op,'POST',{generation,session:d.session,...extra});
  assert.equal(res.status,op==='publish'?201:200,op+JSON.stringify(res.body).slice(0,160));
  if(res.body.dub)d=res.body.dub;
  return res.body;
 }
 await act('select',{version:pid});await act('fill');
 await act('ready',{scope:'public',roles:['r0','r1']});await act('start');
 r.room.data.dub.start=Date.now()-1;
 const takes=[],p=(await f.call(src)).body;
 assert.equal(p.recordingLines.length,2);
 for(const cue of p.recordingLines){
  const body=wav(cue.end-cue.start);
  const res=await worker.fetch(new Request('https://aifect.test'+src+'/takes/'+cue.id+'?'+new URLSearchParams({room:r.state.room.id,generation,session:d.session}),{
   method:'PUT',headers:{'Content-type':'audio/wav','Content-Length':body.length,Cookie:'aifect_session=owner',Origin:'https://aifect.test'},body
  }),f.siteEnv,{waitUntil(p){p.catch(()=>{});}});
  assert.equal(res.status,201);takes.push((await res.json()).id);
 }
 await act('finish',{takes});
 assert.equal(d.phase,'review');assert.equal(d.takes.length,2);
 const work=await act('publish'),result=(await f.call(video+'/'+work.id)).body;
 assert.equal(result.version,p.version);assert.equal(result.kind,'complete');
 assert.equal(result.tracks.length,2);assert.deepEqual(result.lines,[]);
});

// Signed web route + deployed room entry point, with a local media relay double.
function conversation(f,r,states){
 const closed=[],offer={type:'offer',sdp:'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=mid:0\r\na=sendonly\r\n'};
 r.room.sfu={
  async create(){return crypto.randomUUID();},
  async tracks(id,b){
   return {tracks:b.tracks.map((track,i)=>({...track,mid:String(i)})),sessionDescription:b.sessionDescription?{type:'answer',sdp:'ok'}:offer};
  },
  async answer(){},async close(id){closed.push(id);return {resolved:true};}
 };
 const call=async (uid,action,extra={},status=200)=>{
  const res=await f.call(r.root+action,'POST',{generation:states[uid].generation,...extra},uid);
  assert.equal(res.status,status,action+' '+JSON.stringify(res.body).slice(0,200));
  return res.body;
 };
 const speak=async uid=>{
  await call(uid,'publish',{mid:'0',sessionDescription:offer});
  await call(uid,'published',{muted:true});
  const s=await call(uid,'self-mute',{muted:false,sequence:1});
  assert.ok(s.members.some(m=>m.id===uid&&!m.muted&&m.publishing&&m.seat==null));
  return r.room.data.members[uid].pub.sessionId;
 };
 const listen=async(uid,speaker)=>{
  const sub=await call(uid,'subscribe');
  assert.ok(sub.tracks.some(t=>t.user_id===speaker));
  const sdp=sub.tracks.map(t=>offer.sdp.slice(5).replace('a=mid:0','a=mid:'+t.mid).replace('sendonly','recvonly')).join('');
  await call(uid,'answer',{negotiation:sub.negotiation,sessionDescription:{type:'answer',sdp:'v=0\r\n'+sdp}});
  return r.room.data.members[uid].sub.sessionId;
 };
 return {call,speak,listen,closed,offer};
}

test('video room | conversation follows room phase, not roles, replay or credits',async t=>{
 const f=await liveFixture(t),pid=await seed(f,1),r=await f.create({mode:'talk',videoMode:'blind'});
 f.siteEnv.BUCKET=memoryBucket();
 const states={owner:r.state,other:await f.join(r),third:await f.join(r,'third')};
 const {speak,listen,call,closed,offer}=conversation(f,r,states);
 const base='/api/video/rooms/'+r.state.room.id;
 const action=async(op,extra={})=>{
  const res=await f.call(base+'/'+op,'POST',{generation:r.state.generation,session:r.room.data.dub.session,...extra});
  assert.equal(res.status,200,JSON.stringify(res.body).slice(0,160));
  return res.body.dub;
 };
 assert.equal(r.state.dub.voiceChat,true);
 assert.ok(states.third.members.every(m=>m.muted&&!m.publishing));
 const pubs=[await speak('owner'),await speak('other')];
 const subs=[await listen('third','owner'),await listen('owner','other')];
 await action('select',{version:pid});await action('fill');await action('withdraw');
 assert.deepEqual(closed,[]);
 await action('fill');await action('ready',{scope:'room'});
 const rec=await action('start');
 assert.equal(rec.voiceChat,false);
 assert.deepEqual(closed.sort(),[...pubs,...subs].sort());
 for(const m of Object.values(r.room.data.members))assert.ok(m.muted&&!m.pub&&!m.sub);
 for(const uid of Object.keys(states)){
  for(const op of ['publish','published','self-mute','subscribe','answer'])await call(uid,op,{muted:false,mid:'0',sessionDescription:offer},403);
 }
 r.room.data.dub.start=Date.now()-100;
 const take=await upload(f,pid,0,'owner','?room='+r.state.room.id+'&generation='+r.state.generation+'&session='+rec.session);
 const review=await action('finish',{takes:[take]});
 assert.equal(review.voiceChat,true);assert.equal(review.takes.length,1);
 assert.ok(Object.values(r.room.data.members).every(m=>m.muted&&!m.pub));
 const pub=await speak('other'),sub=await listen('owner','other');
 for(const op of ['results','replay','reset']){
  assert.equal((await action(op)).voiceChat,true);
  assert.equal(r.room.data.members.other.pub.sessionId,pub);
  assert.equal(r.room.data.members.owner.sub.sessionId,sub);
 }
 await call('owner','moderate',{operation:'mute',target_id:'other'});
 assert.ok(closed.includes(pub));await call('other','publish',{mid:'0',sessionDescription:offer},403);
 await call('owner','moderate',{operation:'unlock',target_id:'other'});
 assert.ok(r.room.data.members.other.muted);
 r.room.data.config.mic_seats=1;
 await speak('owner');
 await call('other','publish',{mid:'0',sessionDescription:offer},409);
 await call('owner','mute');await speak('other');
});

test('video room | a pending microphone offer cannot resume after a take starts',async t=>{
 const f=await liveFixture(t),pid=await seed(f,1),r=await f.create({mode:'talk',videoMode:'blind'});
 const {call,offer,closed}=conversation(f,r,{owner:r.state});
 const action=async(op,extra={})=>{
  const res=await f.call('/api/video/rooms/'+r.state.room.id+'/'+op,'POST',{generation:r.state.generation,session:r.room.data.dub.session,...extra});
  assert.equal(res.status,200);return res.body.dub;
 };
 await action('select',{version:pid});await action('fill');await action('ready',{scope:'room'});
 const started=Promise.withResolvers(),resume=Promise.withResolvers();
 r.room.sfu.create=()=>{started.resolve();return resume.promise;};
 const pending=call('owner','publish',{mid:'0',sessionDescription:offer},409);
 await started.promise;
 await action('start');await action('reset');
 resume.resolve('late-test-session');await pending;
 assert.ok(closed.includes('late-test-session'));
 assert.equal(r.room.data.members.owner.pub,null);
 assert.equal(r.room.data.members.owner.muted,true);
});


test('video room | only the opted-in device can resume conversation after recording',async()=>{
 const source=readFileSync(new URL('../dist/voice-rooms.js',import.meta.url),'utf8');
 const controls=readFileSync(new URL('../dist/voice-room-controls.js',import.meta.url),'utf8');
 const micOn=controls.slice(controls.indexOf('function roomMicIsOn('),controls.indexOf('function setRoomAvatarMuted('));
 const page={hidden:false,addEventListener(){}};
 const Client=vm.runInNewContext(source+'\n'+micOn+'\nVoiceRoomClient',{clearTimeout,document:page});
 for(const scenario of ['review','waiting','off','interrupted','locked','cancel','rejoin','hidden','busy']){
  const closed=[],resumed=[];
  const user={id:'actor',muted:true},track={enabled:scenario!=='busy',readyState:'live'};
  const c=Object.assign(Object.create(Client.prototype),{
   joined:true,generation:'a',micIntentRevision:3,micDesired:scenario!=='off',micSender:{track},
   publisher:{connectionState:'connected',close(){closed.push('publisher');}},
   receiver:{close(){closed.push('receiver');}},meters:new Map(),audios:new Map(),
   stream:{getTracks(){return [{stop(){closed.push('capture');}}];}},
   state:{self:user.id,members:[user],dub:{phase:'recording',voiceChat:false}},
   roomAudio:{updateType(){}},safe(fn){return fn();},enableMic(manual){resumed.push(manual);}
  });
  c.syncDubbingChat(user);c.syncDubbingChat(user);
  assert.deepEqual(closed,['capture','publisher','receiver']);
  assert.equal(c.micDesired,false);assert.equal(c.micSender,null);assert.equal(c.receiver,null);
  await c.receive();c.toggleMic();assert.equal(c.micDesired,false);
  if(scenario==='locked')user.locked=true;
  if(scenario==='interrupted')c.roomAudio.micNeedsGesture=true;
  if(scenario==='rejoin')c.generation='b';
  if(scenario==='cancel')c.resumeDubMic=null;
  page.hidden=scenario==='hidden';
  c.state.dub={phase:scenario==='waiting'?'waiting':'review',voiceChat:true};
  c.syncDubbingChat(user);c.syncDubbingChat(user);
  assert.deepEqual(resumed,['review','waiting'].includes(scenario)?[false]:[],scenario);
  assert.equal(c.resumeDubMic,null);
 }
});
