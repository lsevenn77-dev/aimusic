import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './fixture.mjs';
import worker from '../server/index.js';
import {karaokeLyrics,karaokeWords} from '../shared/karaoke.js';
import {cleanKaraokeFiles} from '../server/karaoke-media.js';
import {retryFailedKaraoke} from '../server/karaoke.js';
import {ORIGINAL_UPLOAD_TERMS_VERSION} from '../shared/site-info.js';

// Workers-only stream used by storage.put; a pass-through is enough for the in-memory bucket.
globalThis.FixedLengthStream??=class{constructor(){const t=new TransformStream();this.readable=t.readable;this.writable=t.writable;}};

function memoryBucket(){
 const files=new Map();
 return {files,
  async head(key){return files.has(key)?{size:files.get(key).length}:null;},
  async get(key,{range}={}){const b=files.get(key);return b?{body:range?b.slice(range.offset,range.offset+range.length):b,size:b.length}:null;},
  async delete(key){files.delete(key);},
  async put(key,body){files.set(key,typeof body==='string'?new TextEncoder().encode(body):new Uint8Array(await new Response(body).arrayBuffer()));},
 };
}
async function karaokeFixture(t){
 const BUCKET=memoryBucket(),f=await fixture(t,{BUCKET,TRACK_REVIEW_USER_IDS:'other'});
 f.sql.exec("UPDATE tracks SET duration=20,karaoke_terms='2026-09-24',karaoke_at=1,lyrics='[00:01]처음 가사\n[00:05]다음 가사',lyrics_mode='synced' WHERE id='one'");
 BUCKET.files.set('stream/one.m4a',new Uint8Array([1,2,3]));
 const env={DB:f.DB,BUCKET,TRANSCODER_TOKEN:'internal-test'};
 const internal=async(path,{method='POST',body={},token='',raw}={})=>{const r=await worker.fetch(new Request('https://aifect.test'+path,{method,headers:{Authorization:'Bearer internal-test','x-job-token':token,...(raw?{'content-length':String(raw.length)}:{'Content-Type':'application/json'})},body:method==='GET'?undefined:raw||JSON.stringify(body)}),env,{waitUntil(){}});return {status:r.status,body:r.headers.get('content-type')?.includes('json')?await r.json():null};};
 const owner=async(path,{method='GET',raw,user='owner'}={})=>worker.fetch(new Request('https://aifect.test'+path,{method,headers:{Origin:'https://aifect.test',Cookie:'aifect_session='+user,...(raw?{'content-length':String(raw.length)}:{})},body:raw}),env,{waitUntil(){}});
 return {...f,BUCKET,env,internal,owner};
}
const words=[{words:[{t:'처음',s:1,e:1.5},{t:'가사',s:1.5,e:2}]},{words:[{t:'다음',s:5,e:5.4},{t:'가사',s:5.4,e:6}]}];

test('a lyric edit during separation keeps the lease and finishes with the current LRC and one MR',async t=>{
 const {sql,call,internal,BUCKET}=await karaokeFixture(t);
 await call('/api/studio/tracks/one/karaoke','POST',{});
 const job=(await internal('/internal/karaoke/claim')).body.job;
 const profile=(await call('/api/studio/tracks/one')).body.profile;
 await call('/api/studio/tracks/one','PUT',{...profile,lyrics:'[00:02]새 가사\n[00:06]\n[00:08]마지막'});
 assert.equal(sql.prepare('SELECT id FROM karaoke_jobs').get().id,job.id);
 assert.equal((await internal('/internal/karaoke/'+job.id+'/mr',{method:'PUT',token:job.lease_token,raw:mediaBytes(9)})).status,200);
 assert.equal((await internal('/internal/karaoke/'+job.id+'/finish',{body:{words},token:job.lease_token})).status,200);
 const singer=await call('/api/karaoke/one');
 assert.deepEqual(singer.body.words.map(line=>[line.s,line.e,line.w[0].t]),[[2,6,'새 가사'],[8,20,'마지막']]);
 const timings=(await internal('/internal/karaoke/claim')).body.job;
 assert.equal(timings.mr_ready,1);
 assert.equal(timings.lyrics_text,'새 가사\n마지막');
 assert.equal((await internal('/internal/karaoke/'+timings.id+'/finish',{token:timings.lease_token})).status,200);
 assert.equal((await internal('/internal/karaoke/claim')).body.job,null);
 assert.equal([...BUCKET.files.keys()].filter(key=>key.endsWith('/mr.m4a')).length,1);
});

test('catalogue recovery links the original object exactly once and preserves creator and engagement records',async t=>{
 const {sql,call,internal,BUCKET}=await karaokeFixture(t);
 const path='/internal/karaoke/catalog-audit?track_id=one',fix='/internal/karaoke/catalog-repair?track_id=one';
 const original=sql.prepare("SELECT * FROM tracks WHERE id='one'").get(),mr=new Uint8Array([7,8,9]);
 BUCKET.files.set('karaoke/one/mr.m4a',mr);
 assert.equal((await call(path)).status,401);
 const before=(await internal(path,{method:'GET'})).body.tracks[0];
 assert.equal(before.action,'link_existing_mr');assert.equal(before.mr_bytes,3);
 BUCKET.list=async({prefix,cursor})=>{
  assert.equal(prefix,'karaoke/one/');
  return cursor?{objects:[{uploaded:new Date('2026-10-02T01:02:03Z')}],truncated:false}:
   {objects:[{uploaded:new Date('2026-10-01T01:02:03Z')}],truncated:true,cursor:'page-2'};
 };
 const inventory=await internal(path+'&objects=1',{method:'GET'});
 assert.deepEqual(inventory.body.objects,{count:2,last_upload:'2026-10-02T01:02:03.000Z'});
 const results=await Promise.all([internal(fix,{body:{action:before.action}}),internal(fix,{body:{action:before.action}})]);
 assert.ok(results.every(r=>r.status===200));
 assert.equal(sql.prepare("SELECT count(*) n FROM admin_audit WHERE action='karaoke_catalog_repair'").get().n,1);
 assert.equal(sql.prepare('SELECT count(*) n FROM karaoke_jobs').get().n,1);
 assert.equal((await internal(path,{method:'GET'})).body.tracks[0].action,'ready');
 assert.deepEqual(sql.prepare("SELECT * FROM tracks WHERE id='one'").get(),original);
 assert.equal(BUCKET.files.get('karaoke/one/mr.m4a'),mr);
 assert.equal((await call('/api/play/songs?tab=latest&q=one')).body.tracks[0].id,'one');
 assert.equal((await call('/api/karaoke/one')).body.mr,'/media/one/mr?version=legacy');
 for(const tid of ['two','hidden'])assert.equal((await internal('/internal/karaoke/catalog-repair?track_id='+tid,{body:{action:'link_existing_mr'}})).body.action,'not_offered');
});

for(const mode of ['none','later','no_lyrics'])test('an explicitly submitted failed source in '+mode+' can be repaired once',async t=>{
 const {sql,internal,BUCKET}=await karaokeFixture(t);
 sql.prepare("UPDATE tracks SET lyrics_mode=?,lyrics='' WHERE id='one'").run(mode);
 sql.exec("INSERT INTO lyric_jobs(track_id,id,source_text,language,state,attempts,created,updated) VALUES('one','failed-lyrics','보관된 원문','ko','failed',1,1,1)");
 BUCKET.files.set('karaoke/one/mr.m4a',new Uint8Array([1]));
 const fix='/internal/karaoke/catalog-repair?track_id=one';
 assert.equal((await internal(fix,{body:{action:'retry_alignment'}})).body.outcome,'retry_alignment');
 sql.exec("UPDATE lyric_jobs SET state='failed'");
 assert.equal((await internal(fix,{body:{action:'retry_alignment'}})).body.action,'alignment_review');
 assert.equal(sql.prepare('SELECT source_text FROM lyric_jobs').get().source_text,'보관된 원문');
 assert.equal(sql.prepare('SELECT count(*) n FROM karaoke_jobs').get().n,0);
});

test('karaoke lyrics come only from the creator synced lyrics and word output must spell them exactly',()=>{
 assert.equal(karaokeLyrics({lyrics_mode:'synced',lyrics:'[00:01]처음 가사\n[00:03]\n[00:05]다음 가사',duration:20}),'처음 가사\n다음 가사');
 assert.equal(karaokeLyrics({lyrics_mode:'none',lyrics:''}),'');
 assert.equal(JSON.parse(karaokeWords('처음 가사\n다음 가사',words,20))[1].s,5);
 for(const bad of [[],[words[0]],[words[0],{words:[{t:'다른',s:5,e:6}]}],[words[1],words[0]],[words[0],{words:[{t:'다음',s:5,e:5.4},{t:'가사',s:25,e:26}]}],[words[0],{words:[{t:'다음',s:5,e:4}]}]])
  assert.throws(()=>karaokeWords('처음 가사\n다음 가사',bad,20));
});

test('consent queues a separation; the worker builds MR and word timings that only the owner can hear',async t=>{
 const {sql,call,internal,owner,BUCKET}=await karaokeFixture(t);
 sql.exec("UPDATE tracks SET karaoke_at=0,lyrics='[00:00][Intro]\n[00:01]처음 가사\n[00:03]\n[00:04][Chorus]\n[00:05]다음 가사' WHERE id='one'");
 assert.equal((await call('/api/studio/tracks/one/karaoke','POST',{})).status,409,'no build without consent');
 assert.equal((await call('/api/uploads/one/karaoke','POST',{accept:true})).status,200);
 const job=(await internal('/internal/karaoke/claim')).body.job;
 assert.equal(job.track_id,'one');assert.equal(job.mr_source,'auto');assert.equal(job.mr_ready,0);assert.equal(job.lyrics_text,'처음 가사\n다음 가사');
 assert.equal((await internal('/internal/karaoke/claim')).body.job,null,'one song at a time');
 assert.equal((await internal(`/internal/karaoke/${job.id}/audio`,{method:'GET',token:job.lease_token})).status,200);
 assert.equal((await internal(`/internal/karaoke/${job.id}/finish`,{body:{words},token:job.lease_token})).status,409,'MR must exist before finishing');
 for(const kind of ['vocals','mr'])assert.equal((await internal(`/internal/karaoke/${job.id}/${kind}`,{method:'PUT',token:job.lease_token,raw:mediaBytes(9)})).status,200);
 assert.equal((await internal(`/internal/karaoke/${job.id}/finish`,{body:{words:[words[0],words[0]]},token:job.lease_token})).status,400);
 assert.equal((await internal(`/internal/karaoke/${job.id}/finish`,{body:{words},token:'wrong'})).status,409);
 assert.equal((await internal(`/internal/karaoke/${job.id}/finish`,{body:{words,needs_attention:true},token:job.lease_token})).status,200);
 const status=(await call('/api/studio/tracks/one/karaoke')).body.karaoke;
 assert.deepEqual({state:status.state,mr_ready:status.mr_ready,vocals_ready:status.vocals_ready,words_state:status.words_state},{state:'ready',mr_ready:1,vocals_ready:1,words_state:'attention'});
 assert.ok(BUCKET.files.has(`karaoke/one/media/${status.active_version}/mr.m4a`));
 assert.equal((await owner('/api/studio/tracks/one/karaoke/mr')).status,200);
 assert.equal((await owner('/api/studio/tracks/one/karaoke/mr',{user:'other'})).status,404);
 assert.equal((await call('/api/studio/tracks/one')).body.karaoke.state,'ready');
});

test('lyric edits re-align words on the kept MR; repeated creation preserves the active lease',async t=>{
 const {sql,call,internal}=await karaokeFixture(t);
 await call('/api/studio/tracks/one/karaoke','POST',{});
 sql.exec("UPDATE karaoke_jobs SET state='ready',mr_ready=1,vocals_ready=1,words='[]',words_state='ready'");
 const profile=(await call('/api/studio/tracks/one')).body.profile;
 assert.equal((await call('/api/studio/tracks/one','PUT',{...profile,title:'제목만 변경'})).status,200);
 assert.equal(sql.prepare('SELECT state FROM karaoke_jobs').get().state,'ready','unchanged lyrics keep the build');
 assert.equal((await call('/api/studio/tracks/one','PUT',{...profile,lyrics:'[00:01]바뀐 가사'})).status,200);
 let job=(await internal('/internal/karaoke/claim')).body.job;
 assert.equal(job.mr_ready,1);assert.equal(job.vocals_ready,1);assert.equal(job.lyrics_text,'바뀐 가사');
 assert.equal((await internal(`/internal/karaoke/${job.id}/vocals`,{method:'GET',token:job.lease_token})).status,404,'vocals are only served once they exist');
 assert.equal((await call('/api/studio/tracks/one/karaoke','POST',{})).status,202);
 assert.equal((await internal('/internal/karaoke/claim')).body.job,null);
 assert.equal(sql.prepare('SELECT id FROM karaoke_jobs').get().id,job.id);
});

test('creator MR upload replaces separation and a wrong-length file is reported to the creator',async t=>{
 const {sql,internal,owner,BUCKET}=await karaokeFixture(t);
 assert.equal((await owner('/api/studio/tracks/one/karaoke/mr?ext=ogg',{method:'PUT',raw:new Uint8Array(10)})).status,400);
 assert.equal((await owner('/api/studio/tracks/one/karaoke/mr?ext=wav',{method:'PUT',raw:new Uint8Array(10),user:'other'})).status,404);
 assert.equal((await owner('/api/studio/tracks/one/karaoke/mr?ext=wav',{method:'PUT',raw:new Uint8Array(10)})).status,202);
 assert.equal([...BUCKET.files.entries()].find(([k])=>k.startsWith('karaoke/one/incoming/'))[1].length,10);
 const job=(await internal('/internal/karaoke/claim')).body.job;
 assert.equal(job.mr_source,'upload');assert.equal(job.mr_ext,'wav');
 assert.equal((await internal(`/internal/karaoke/${job.id}/mr-source`,{method:'GET',token:job.lease_token})).status,200);
 assert.equal((await internal(`/internal/karaoke/${job.id}/fail`,{body:{reason:'duration_mismatch'},token:job.lease_token})).status,200);
 const row=sql.prepare('SELECT state,mr_source,upload_failure FROM karaoke_jobs').get();
 assert.equal(row.state,'queued');assert.equal(row.mr_source,'auto');assert.match(JSON.parse(row.upload_failure).error,/재생시간이 원곡과 다릅니다/);
});

test('fresh transcodes rebuild the MR, long songs are refused, unconsented songs never queue',async t=>{
 const {sql,internal,env,BUCKET}=await karaokeFixture(t);
 sql.exec("UPDATE tracks SET status='processing',lease_token='tx',lease_until=9999999999 WHERE id IN ('one','two','three')");
 sql.exec("UPDATE tracks SET karaoke_at=1,lyrics='함께 부르는 가사' WHERE id='three'");
 for(const tid of ['one','two','three'])for(const kind of ['stream','preview'])BUCKET.files.set(`${kind}/${tid}.m4a`,new Uint8Array([1]));
 const finish=async(tid,duration)=>(await worker.fetch(new Request(`https://aifect.test/internal/jobs/${tid}/finish`,{method:'POST',headers:{Authorization:'Bearer internal-test','x-job-token':'tx','Content-Type':'application/json'},body:JSON.stringify({duration})}),env,{waitUntil(){}})).status;
 assert.equal(await finish('one',20),200);
 assert.equal(await finish('two',20),200);
 assert.equal(await finish('three',700),200);
 const rows=Object.fromEntries(sql.prepare('SELECT track_id,state,error FROM karaoke_jobs').all().map(r=>[r.track_id,r]));
 assert.equal(rows.one.state,'queued');
 assert.equal(rows.two,undefined,'no consent, no MR');
 assert.equal(rows.three.state,'failed');assert.match(rows.three.error,/10분 이하/);
 const job=(await internal('/internal/karaoke/claim')).body.job;assert.equal(job.track_id,'one');
 assert.equal((await internal('/internal/karaoke/claim')).body.job,null);
});

function mediaBytes(marker,duration=20){
 const field=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;};
 const box=(type,...parts)=>{const data=Buffer.concat(parts);return Buffer.concat([field(8+data.length),Buffer.from(type),data]);};
 const sample=Buffer.alloc(8,marker),clock=box('mvhd',Buffer.alloc(12),field(1000),field(Math.round(duration*1000)));
 const table=box('stbl',box('stsd',field(0),field(1),box('mp4a',Buffer.alloc(28))),box('stsz',field(0),field(0),field(1),field(sample.length)));
 const track=box('trak',box('mdia',box('hdlr',Buffer.alloc(8),Buffer.from('soun')),box('minf',table)));
 return Buffer.concat([box('ftyp',Buffer.from('M4A '),field(0)),box('moov',clock,track),box('mdat',sample)]);
}
async function finishBacking(f,j,bytes,body={}){
 const base='/internal/karaoke/'+j.id,token=j.lease_token;
 assert.equal((await f.internal(base+'/mr',{method:'PUT',token,raw:bytes})).status,200);
 assert.equal((await f.internal(base+'/finish',{token,body})).status,200);
 return (await f.call('/api/studio/tracks/one/karaoke')).body.karaoke;
}
async function uploadBacking(f,expected,bytes=mediaBytes(3),ext='wav'){
 return f.owner('/api/studio/tracks/one/karaoke/mr?ext='+ext+'&name=band.'+ext+'&version='+encodeURIComponent(expected),{method:'PUT',raw:bytes});
}
const claim=f=>f.internal('/internal/karaoke/claim').then(r=>r.body.job);
const current=f=>f.call('/api/studio/tracks/one/karaoke').then(r=>r.body.karaoke);
const content=async response=>[...new Uint8Array(await response.arrayBuffer())];

test('a replacement is inaudible until validated, inherits word timings, and cannot be overwritten by an older worker',async t=>{
 const f=await karaokeFixture(t);
 await f.call('/api/studio/tracks/one/karaoke','POST',{});
 const first=await claim(f),auto=await finishBacking(f,first,mediaBytes(1),{words});
 const pin=(await f.call('/api/karaoke/one')).body;
 assert.equal(pin.mr_version,auto.active_version);assert.equal(auto.active_source,'auto');
 assert.equal((await uploadBacking(f,auto.job_id)).status,202);
 assert.equal((await uploadBacking(f,auto.job_id)).status,409);
 assert.deepEqual(await content(await f.owner(pin.mr)),[...mediaBytes(1)]);
 const direct=await claim(f);
 assert.equal(direct.mr_source,'upload');assert.equal(direct.lyrics_text,'','replacement skips word inference on an unchanged timeline');
 const before=(await f.call('/api/karaoke/one')).body;
 assert.deepEqual(before.words,pin.words);assert.equal(before.mr,pin.mr);
 assert.equal((await f.internal(`/internal/karaoke/${direct.id}/mr`,{method:'PUT',token:direct.lease_token,raw:mediaBytes(2)})).status,200);
 assert.deepEqual(await content(await f.owner('/api/studio/tracks/one/karaoke/mr')),[...mediaBytes(1)]);
 assert.equal((await f.internal(`/internal/karaoke/${direct.id}/finish`,{token:direct.lease_token})).status,200);
 const active=await current(f),after=(await f.call('/api/karaoke/one')).body;
 assert.equal(active.active_source,'upload');assert.equal(active.active_filename,'band.wav');
 assert.deepEqual(after.words,pin.words);assert.notEqual(after.mr,pin.mr);
 assert.deepEqual(await content(await f.owner(pin.mr)),[...mediaBytes(1)]);
 assert.deepEqual(await content(await f.owner(after.mr)),[...mediaBytes(2)]);
 assert.equal((await f.internal(`/internal/karaoke/${first.id}/mr`,{method:'PUT',token:first.lease_token,raw:mediaBytes(8)})).status,409);
 assert.equal((await f.call('/api/studio/tracks/one/karaoke','POST',{})).body.karaoke.job_id,active.job_id);
 assert.equal(await claim(f),null);
 assert.equal(await retryFailedKaraoke(f.env,'one',active.job_id),false);
 const currentFile=`karaoke/one/media/${active.active_version}/mr.m4a`,oldFile=`karaoke/one/media/${auto.active_version}/mr.m4a`;
 f.sql.prepare("INSERT OR REPLACE INTO karaoke_file_cleanup(object_key,track_id,expire_at) VALUES(?,'one',0)").run(currentFile);
 await cleanKaraokeFiles(f.env);assert.ok(f.BUCKET.files.has(currentFile));assert.ok(f.BUCKET.files.has(oldFile));
 f.sql.prepare('UPDATE karaoke_file_cleanup SET expire_at=0 WHERE object_key=?').run(oldFile);
 await cleanKaraokeFiles(f.env);assert.ok(f.BUCKET.files.has(currentFile));assert.equal(f.BUCKET.files.has(oldFile),false);
 assert.equal((await f.owner(pin.mr)).status,404);
});

test('failed direct replacement preserves an authoritative legacy MR, exact published words and the existing recording route',async t=>{
 const f=await karaokeFixture(t);
 const legacy=JSON.stringify([{s:1,e:2,w:[{t:'처음',s:1,e:2}]}]);
 f.sql.prepare("INSERT INTO karaoke_jobs(track_id,id,state,mr_ready,words_state,words,lyrics_text,created,updated) VALUES('one','old','ready',1,'ready',?,'처음 가사'||char(10)||'다음 가사',1,1)").run(legacy);
 f.BUCKET.files.set('karaoke/one/mr.m4a',mediaBytes(1));
 assert.equal((await uploadBacking(f,'old')).status,202);
 const job=await claim(f);assert.equal((await f.internal(`/internal/karaoke/${job.id}/fail`,{body:{reason:'silent'},token:job.lease_token})).status,200);
 const info=await current(f);assert.equal(info.mr_ready,1);assert.equal(info.active_source,'auto');assert.equal(info.state,'failed');assert.match(info.upload_failure.error,/무음/);
 assert.equal(await retryFailedKaraoke(f.env,'one',job.id),false);
 const sing=(await f.call('/api/karaoke/one')).body;assert.deepEqual(sing.words,JSON.parse(legacy));assert.deepEqual(await content(await f.owner(sing.mr)),[...mediaBytes(1)]);
 assert.equal((await f.call('/api/play/songs?tab=latest')).body.tracks.some(x=>x.id==='one'),true);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM admin_audit WHERE action='karaoke:error'").get().n,1);
 assert.equal((await uploadBacking(f,info.job_id)).status,202);
 const j2=await claim(f);const changed=await finishBacking(f,j2,mediaBytes(4));assert.equal(changed.upload_failure,null);
 assert.deepEqual(await content(await f.owner(sing.mr)),[...mediaBytes(1)],'the fixed file still serves offline pre-upgrade drafts');
});

test('an owner upload before publication takes priority and a late auto result cannot commit after replacement, revocation, deletion, or a source change',async t=>{
 const f=await karaokeFixture(t);
 f.sql.exec("UPDATE tracks SET status='uploading',duration=0 WHERE id='one'");
 assert.equal((await uploadBacking(f,'')).status,202);assert.equal(await claim(f),null);
 f.sql.exec("UPDATE tracks SET status='published',duration=20 WHERE id='one'");
 const first=await claim(f);assert.equal(first.mr_source,'upload');
 assert.equal((await f.internal(`/internal/karaoke/${first.id}/fail`,{token:first.lease_token,body:{reason:'unreadable'}})).status,200);
 const auto=await claim(f);assert.equal(auto.mr_source,'auto');
 const middle=await current(f);assert.ok(middle.upload_failure);assert.equal((await uploadBacking(f,middle.job_id)).status,202);
 assert.equal((await f.internal(`/internal/karaoke/${auto.id}/mr`,{method:'PUT',token:auto.lease_token,raw:mediaBytes(9)})).status,409);
 const direct=await claim(f);
 const base=`/internal/karaoke/${direct.id}`,token=direct.lease_token;
 assert.equal((await f.internal(base+'/mr',{method:'PUT',token,raw:mediaBytes(5)})).status,200);
 for(const [change,undo] of [["original_bytes=256","original_bytes=128"],["user_id='other'","user_id='owner'"],["karaoke_at=0","karaoke_at=1"],["status='deleted'","status='published'"]]){
  f.sql.exec("UPDATE tracks SET "+change+" WHERE id='one'");
  assert.equal((await f.internal(base+'/finish',{token})).status,409,change);
  assert.equal(f.sql.prepare("SELECT mr_ready FROM karaoke_jobs WHERE track_id='one'").get().mr_ready,0);
  f.sql.exec("UPDATE tracks SET "+undo+" WHERE id='one'");
 }
 assert.equal((await f.internal(base+'/finish',{token})).status,200);
});

test('a stored file failure is confirmed once, with a range-safe retry and no automatic regeneration',async t=>{
 const f=await karaokeFixture(t);
 await f.call('/api/studio/tracks/one/karaoke','POST',{});const j=await claim(f),a=await finishBacking(f,j,mediaBytes(1));
 const probe='/api/studio/tracks/one/karaoke/mr/check',key=`karaoke/one/media/${a.active_version}/mr.m4a`;
 assert.equal((await f.call(probe,'POST',{version:a.active_version})).body.karaoke.playback_error,'');
 f.BUCKET.files.set(key,new Uint8Array(16));
 for(let i=0;i<2;i++)assert.match((await f.call(probe,'POST',{version:a.active_version})).body.karaoke.playback_error,/반주 파일/);
 assert.equal((await f.call('/api/karaoke/one')).status,404);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM admin_audit WHERE action='karaoke:error'").get().n,1);
 assert.equal(await claim(f),null);
 f.BUCKET.files.set(key,mediaBytes(1));
 assert.equal((await f.call(probe,'POST',{version:a.active_version})).body.karaoke.playback_error,'');
 const req=new Request('https://aifect.test/api/studio/tracks/one/karaoke/mr',{headers:{Cookie:'aifect_session=owner',Range:'bytes=4-7'}});
 const response=await worker.fetch(req,f.env,{waitUntil(){}});
 assert.equal(response.status,206);assert.equal(response.headers.get('content-type'),'audio/mp4');assert.equal(response.headers.get('content-range'),'bytes 4-7/'+mediaBytes(1).length);assert.equal(await response.text(),'ftyp');
 const wrong=await f.call(probe,'POST',{version:'stale'});assert.equal(wrong.status,409);
 const forbidden=await f.call(probe,'POST',{version:a.active_version},'other');assert.equal(forbidden.status,404);
});

test('concurrent claims stay serial and transient retries stop after three attempts',async t=>{
 const f=await karaokeFixture(t);
 f.sql.exec("UPDATE tracks SET karaoke_at=1,duration=20 WHERE id='two'");
 await Promise.all([f.call('/api/studio/tracks/one/karaoke','POST',{}),f.call('/api/studio/tracks/two/karaoke','POST',{})]);
 let picks=await Promise.all([claim(f),claim(f)]);assert.equal(picks.filter(Boolean).length,1);
 let job=picks.find(Boolean),failedId=job.track_id;
 for(let turn=0;turn<3;turn++){
  assert.equal((await f.internal(`/internal/karaoke/${job.id}/fail`,{token:job.lease_token})).status,200);
  if(turn<2){f.sql.prepare('UPDATE karaoke_jobs SET updated=0 WHERE track_id=?').run(failedId);job=await claim(f);assert.equal(job.track_id,failedId);}
 }
 const row=f.sql.prepare('SELECT * FROM karaoke_jobs WHERE track_id=?').get(failedId);
 assert.equal(row.state,'failed');assert.equal(row.attempts,3);
 const requests=await Promise.all([retryFailedKaraoke(f.env,failedId,row.id),retryFailedKaraoke(f.env,failedId,row.id)]);
 assert.equal(requests.filter(Boolean).length,1);
});

test('a nonempty invalid AAC candidate cannot replace the active object even when worker completion is reported',async t=>{
 const f=await karaokeFixture(t);
 await f.call('/api/studio/tracks/one/karaoke','POST',{});const original=await finishBacking(f,await claim(f),mediaBytes(2),{words});
 let version=original.job_id;
 for(const bad of [new Uint8Array(128),mediaBytes(8).subarray(0,-1),mediaBytes(8,24),Buffer.from(mediaBytes(8).toString('latin1').replace('mp4a','jpeg'),'latin1')]){
  assert.equal((await uploadBacking(f,version)).status,202);
  const j=await claim(f),base='/internal/karaoke/'+j.id,token=j.lease_token;
  assert.equal((await f.internal(base+'/mr',{method:'PUT',token,raw:bad})).status,200);
  assert.equal((await f.internal(base+'/finish',{token})).status,422);
  const active=await current(f);version=active.job_id;
  assert.equal(active.active_version,original.active_version);assert.equal(active.active_source,'auto');
  assert.equal(active.mr_ready,1);assert.equal(active.state,'failed');assert.equal(active.upload_failure.id,j.id);
  assert.deepEqual(await content(await f.owner('/api/studio/tracks/one/karaoke/mr')),[...mediaBytes(2)]);
 }
});

test('creator files retain the three-second timing policy while separations follow the original sample timeline',async t=>{
 const f=await karaokeFixture(t);
 await f.call('/api/studio/tracks/one/karaoke','POST',{});const auto=await claim(f),base='/internal/karaoke/'+auto.id;
 assert.equal((await f.internal(base+'/mr',{method:'PUT',token:auto.lease_token,raw:mediaBytes(7,20.8)})).status,200);
 assert.equal((await f.internal(base+'/finish',{token:auto.lease_token})).status,422);
 assert.equal((await current(f)).mr_ready,0);
 assert.equal((await uploadBacking(f,auto.id)).status,202);const direct=await claim(f);
 assert.equal((await finishBacking(f,direct,mediaBytes(4,20.8))).active_source,'upload');
});

test('reclaim after an ownership/source change drops the previous upload, including before its first worker lease',async t=>{
 for(const moment of ['queued','leased','retry']){
  const f=await karaokeFixture(t);
  assert.equal((await uploadBacking(f,'')).status,202);const old=await current(f);
  if(moment!=='queued'){
   const leased=await claim(f);assert.equal(leased.id,old.job_id);
   if(moment==='retry')assert.equal((await f.internal('/internal/karaoke/'+leased.id+'/fail',{token:leased.lease_token})).status,200);
   else f.sql.prepare('UPDATE karaoke_jobs SET lease_until=0 WHERE id=?').run(leased.id);
  }
  f.sql.exec("UPDATE tracks SET user_id='other',original_bytes=256 WHERE id='one'");
  const next=await claim(f);assert.equal(next.mr_source,'auto',moment);assert.notEqual(next.id,old.job_id);
  assert.equal((await f.internal('/internal/karaoke/'+next.id+'/mr-source',{method:'GET',token:next.lease_token})).status,404);
  const pending=f.sql.prepare('SELECT active_media,pending_media FROM karaoke_jobs').get();
  assert.equal(pending.active_media,'');assert.equal(JSON.parse(pending.pending_media).input,undefined);
 }
});

test('verified lossless archival and an initial publication do not invalidate the same creator upload',async t=>{
 const f=await karaokeFixture(t);
 f.sql.exec("UPDATE tracks SET status='uploading',duration=0 WHERE id='one'");
 assert.equal((await uploadBacking(f,'')).status,202);const first=await current(f);
 f.sql.exec("UPDATE tracks SET status='published',duration=20,uploaded_at=7 WHERE id='one'");
 f.sql.prepare("INSERT INTO original_archives(track_id,source_key,source_bytes,state,output_key,output_bytes,pcm_sha,updated) VALUES('one','original/one.wav',128,'done','archive/one/test.flac',100,?,1)").run('a'.repeat(64));
 f.sql.exec("UPDATE tracks SET original_ext='flac',original_key='archive/one/test.flac',original_bytes=100 WHERE id='one'");
 const job=await claim(f);assert.equal(job.id,first.job_id);assert.equal(job.mr_source,'upload');
 assert.equal((await finishBacking(f,job,mediaBytes(1))).active_source,'upload');
});

test('original publication survives a queue write failure and only that new song is admitted on the next idle poll',async t=>{
 const {sql,internal,BUCKET}=await karaokeFixture(t);
 sql.exec("UPDATE tracks SET status='processing',classification_source='manual',lease_until=unixepoch()+600,lease_token='publisher' WHERE id='one'");
 BUCKET.files.set('preview/one.m4a',new Uint8Array([1,2]));
 sql.exec("CREATE TRIGGER miss_queue BEFORE INSERT ON karaoke_jobs BEGIN SELECT RAISE(ABORT,'admission unavailable'); END");
 assert.equal((await internal('/internal/jobs/one/finish',{token:'publisher',body:{duration:20}})).status,200);
 assert.equal(sql.prepare("SELECT status FROM tracks WHERE id='one'").get().status,'published');
 assert.equal(sql.prepare("SELECT target FROM admin_audit WHERE action='karaoke:enqueue-pending'").get().target,'one');
 sql.exec('DROP TRIGGER miss_queue');
 assert.equal((await internal('/internal/karaoke/claim')).body.job,null);
 assert.equal((await internal('/internal/karaoke/claim')).body.job.track_id,'one');
 assert.equal(sql.prepare("SELECT count(*) n FROM karaoke_jobs").get().n,1);
 assert.equal(sql.prepare("SELECT count(*) n FROM admin_audit WHERE action='karaoke:enqueue-pending'").get().n,0);
});

const studioTrack='/api/studio/tracks/one';
const studioMR=studioTrack+'/karaoke';
const readyLyrics='[00:01]노래를 불러요\n[00:05]다음 소절';
const lyricSource={lyrics_mode:'auto',lyrics_source:'노래를 불러요\n다음 소절'};
const lyricTimings={timings:[{start:1,end:3},{start:5,end:8}]};
async function saveLyrics(f,body){
 const revision=f.sql.prepare("SELECT classification_revision FROM tracks WHERE id='one'").get().classification_revision;
 const result=await f.call(studioTrack,'PATCH',{...body,expected_revision:revision});
 assert.equal(result.status,200,JSON.stringify(result.body));
 return result.body;
}
async function newUpload(f,lyrics_mode,extra={}){
 const uploaded=await f.call('/api/uploads','POST',{title:'새 음원',artist_id:'none',producer:'QA',genre:'Rock',ai_tool:'QA',
  is_ai:true,extension:'wav',bytes:128,rights:true,karaoke:true,upload_consent_version:ORIGINAL_UPLOAD_TERMS_VERSION,lyrics_mode,...extra});
 assert.equal(uploaded.status,201,JSON.stringify(uploaded.body));
 return uploaded.body.id;
}
async function publishUpload(f,id){
 f.BUCKET.files.set('original/'+id+'.wav',new Uint8Array(128));
 assert.equal((await f.call('/api/uploads/'+id+'/complete','POST',{})).status,200);
 const {job}=(await f.internal('/internal/jobs/claim')).body;
 assert.equal(job.id,id);
 for(const kind of ['stream','preview'])f.BUCKET.files.set(`${kind}/${id}.m4a`,mediaBytes(1));
 assert.equal((await f.internal('/internal/jobs/'+id+'/finish',{token:job.lease_token,body:{duration:20}})).status,200);
}

for(const mode of ['no_lyrics','later'])test(`new upload (${mode}) never admits MR at upload, transcode, or manual generation`,async t=>{
 const f=await karaokeFixture(t),id=await newUpload(f,mode);
 const endpoint='/api/studio/tracks/'+id+'/karaoke';
 assert.equal((await f.owner(endpoint+'/mr?ext=wav',{method:'PUT',raw:new Uint8Array(4)})).status,409);
 await publishUpload(f,id);
 assert.equal((await f.call(endpoint,'POST',{})).status,409);
 assert.equal(await claim(f),null);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM karaoke_jobs').get().n,0);
 assert.equal(f.sql.prepare(`SELECT count(*) n FROM admin_audit WHERE action='karaoke:enqueue-pending'`).get().n,0);
 assert.equal([...f.BUCKET.files.keys()].some(key=>key.startsWith('karaoke/')),false);
 assert.equal((await f.call('/api/karaoke/'+id)).status,404);
});

test('upload with submitted auto lyrics stays out of the MR queue until alignment is applied',async t=>{
 const f=await karaokeFixture(t),id=await newUpload(f,'auto',lyricSource);
 await publishUpload(f,id);
 const endpoint='/api/studio/tracks/'+id+'/karaoke';
 assert.equal((await f.call(endpoint)).body.lyrics_ready,false);
 assert.equal((await f.owner(endpoint+'/mr?ext=wav',{method:'PUT',raw:new Uint8Array(4)})).status,409);
 assert.equal((await f.call('/api/studio/processing?ids='+id)).body.tracks[0].alignment_state,'queued');
 assert.equal(await claim(f),null);
 const {job}=(await f.internal('/internal/lyrics/claim')).body;
 const align='/internal/lyrics/'+job.id;
 assert.equal((await f.internal(align+'/audio',{method:'GET',token:job.lease_token})).status,200);
 assert.equal((await f.internal(align+'/finish',{token:job.lease_token,body:lyricTimings})).status,200);
 assert.equal((await f.internal(align+'/finish',{token:job.lease_token,body:lyricTimings})).status,409);
 assert.equal((await f.call(endpoint)).body.lyrics_ready,true);
 assert.equal((await claim(f)).track_id,id);
 assert.equal(await claim(f),null);
 assert.equal([...f.BUCKET.files.keys()].some(key=>key.startsWith('karaoke/')),false);
});

for(const outcome of ['failed','cancelled'])test(`automatic alignment ${outcome} never starts separation or creates MR files`,async t=>{
 const f=await karaokeFixture(t);
 f.sql.exec("UPDATE tracks SET lyrics='',lyrics_mode='later' WHERE id='one'");
 await saveLyrics(f,lyricSource);
 const {job}=(await f.internal('/internal/lyrics/claim')).body;
 const align='/internal/lyrics/'+job.id;
 if(outcome==='failed')assert.equal((await f.internal(align+'/fail',{token:job.lease_token})).status,200);
 else await saveLyrics(f,{lyrics_mode:'no_lyrics'});
 assert.equal((await f.internal(align+'/finish',{token:job.lease_token,body:lyricTimings})).status,409);
 assert.equal(f.sql.prepare('SELECT state FROM lyric_jobs').get().state,outcome);
 assert.equal((await f.call(studioMR,'POST',{})).status,409);
 assert.equal(await claim(f),null);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM karaoke_jobs').get().n,0);
 assert.deepEqual([...f.BUCKET.files.keys()],['stream/one.m4a']);
});

test('consent, owner and admin retries, old receipts and expired leases cannot enqueue without real lyrics',async t=>{
 const f=await karaokeFixture(t);
 f.sql.exec("UPDATE tracks SET karaoke_at=0,lyrics_mode='synced',lyrics='[Intro] [00:01] (Chorus)' WHERE id='one'");
 assert.equal((await f.call('/api/uploads/one/karaoke','POST',{accept:true})).status,200);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM karaoke_jobs').get().n,0);
 f.sql.exec("INSERT INTO karaoke_jobs(track_id,id,state,attempts,created,updated) VALUES('one','old-fail','failed',3,1,1)");
 assert.equal((await f.call(studioMR,'POST',{version:'old-fail'})).status,409);
 const admin=await f.call('/api/admin/track-review/mr-retry','POST',{jobs:[{track_id:'one',job_id:'old-fail'}]},'other');
 assert.equal(admin.status,200);assert.deepEqual(admin.body.retried,[]);
 f.sql.exec("UPDATE karaoke_jobs SET state='processing',lease_token='expired',lease_until=1 WHERE track_id='one'; INSERT INTO admin_audit(id,admin_id,action,target,created) VALUES('karaoke:enqueue-pending:one','media-worker','karaoke:enqueue-pending','one',1)");
 assert.equal(await claim(f),null);
 assert.equal(f.sql.prepare('SELECT state FROM karaoke_jobs').get().state,'cancelled');
 assert.equal(f.sql.prepare("SELECT count(*) n FROM admin_audit WHERE action IN ('karaoke:retry','karaoke:enqueue-pending')").get().n,0);
 assert.equal((await f.call(studioMR)).body.karaoke,null);
 assert.equal((await f.call('/api/studio/processing?ids=one')).body.tracks[0].processing_issues,'');
 assert.deepEqual([...f.BUCKET.files.keys()],['stream/one.m4a']);
});

test('deleting lyrics revokes queued and running work and makes refreshed clients hide MR',async t=>{
 const f=await karaokeFixture(t);
 for(const leased of [false,true]){
  if(!leased)assert.equal((await f.call(studioMR,'POST',{})).status,202);
  else await saveLyrics(f,{lyrics_mode:'synced',lyrics:readyLyrics});
  const job=leased?await claim(f):null;
  if(job)assert.equal((await f.internal(`/internal/karaoke/${job.id}/lease`,{method:'GET',token:job.lease_token})).status,204);
  await saveLyrics(f,{lyrics_mode:'no_lyrics'});
  assert.equal(f.sql.prepare('SELECT state FROM karaoke_jobs').get().state,'cancelled');
  assert.equal(await claim(f),null);
  assert.deepEqual((await f.call(studioMR)).body,{karaoke:null,lyrics_ready:false});
  assert.equal((await f.call('/api/karaoke/one')).status,404);
  if(job){
   for(const action of ['lease','audio','vocals','mr','finish','fail']){
    const method=['lease','audio'].includes(action)?'GET':['vocals','mr'].includes(action)?'PUT':'POST';
    assert.equal((await f.internal(`/internal/karaoke/${job.id}/${action}`,{method,token:job.lease_token,raw:method==='PUT'?mediaBytes(4):undefined})).status,409,action);
   }
  }
 }
 assert.deepEqual([...f.BUCKET.files.keys()],['stream/one.m4a']);
});

test('an MR write already in flight on deletion is discarded and cannot be attached',async t=>{
 const f=await karaokeFixture(t);await f.call(studioMR,'POST',{});const job=await claim(f);
 const put=f.BUCKET.put;
 let started,done;
 const writing=new Promise(resolve=>{started=resolve;}),resume=new Promise(resolve=>{done=resolve;});
 f.BUCKET.put=async(...args)=>{started();await resume;return put(...args);};
 const base='/internal/karaoke/'+job.id;
 const upload=f.internal(base+'/mr',{method:'PUT',token:job.lease_token,raw:mediaBytes(7)});
 await writing;
 try{await saveLyrics(f,{lyrics_mode:'no_lyrics'});}finally{done();}
 assert.equal((await upload).status,409);
 assert.equal((await f.internal(base+'/finish',{token:job.lease_token})).status,409);
 assert.deepEqual([...f.BUCKET.files.keys()],['stream/one.m4a']);
});

test('same-source MR survives deleted lyrics and private visibility, but changed audio needs a new build',async t=>{
 const f=await karaokeFixture(t);
 const responses=await Promise.all([f.call(studioMR,'POST',{}),f.call(studioMR,'POST',{})]);
 assert.ok(responses.every(result=>result.status===202));
 const first=await claim(f);assert.equal(await claim(f),null);
 const ready=await finishBacking(f,first,mediaBytes(8));
 const key=`karaoke/one/media/${ready.active_version}/mr.m4a`,object=f.BUCKET.files.get(key);
 await saveLyrics(f,{lyrics_mode:'no_lyrics'});
 assert.equal(f.BUCKET.files.get(key),object);
 assert.equal(f.sql.prepare('SELECT state FROM karaoke_jobs').get().state,'ready');
 await saveLyrics(f,{lyrics_mode:'synced',lyrics:readyLyrics});
 const timing=await claim(f);assert.equal(timing.mr_ready,1);
 assert.equal((await f.internal(`/internal/karaoke/${timing.id}/finish`,{token:timing.lease_token})).status,200);
 assert.equal((await current(f)).active_version,ready.active_version);
 assert.equal((await f.call('/api/uploads/one/unpublish','POST',{})).status,200);
 assert.equal((await f.call('/api/karaoke/one')).status,404);
 assert.equal((await f.call('/api/uploads/one/retry','POST',{})).status,200);
 assert.equal((await f.call('/api/karaoke/one')).status,200);
 assert.equal(await claim(f),null);
 f.sql.exec("UPDATE tracks SET original_key='original/new.wav' WHERE id='one'");
 assert.equal((await f.call('/api/karaoke/one')).status,404);
 await saveLyrics(f,{lyrics_mode:'synced',lyrics:readyLyrics});
 const replacement=await claim(f);assert.equal(replacement.mr_ready,0);
 assert.equal(f.BUCKET.files.get(key),object);
});
