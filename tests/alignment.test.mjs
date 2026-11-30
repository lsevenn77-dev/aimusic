import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './fixture.mjs';
import {plainLyrics,alignedLrc,cleanLyricSections} from '../shared/alignment.js';
import worker from '../server/index.js';

test('alignment preserves supplied words, detects invalid timing and inserts instrumental gaps',()=>{
 assert.equal(plainLyrics('[Verse 1]\n안녕\n[Pre-Chorus]\n다시 만나\n[Chorus] Hello\n[Chorus]\nHello\n(Bridge)\n끝'),'안녕\n다시 만나\nHello\nHello\n끝');
 assert.equal(plainLyrics('\ufeff 안녕 \r\n\r\nhello'),'안녕\nhello');
 assert.equal(plainLyrics('[Unrecognised]\nHello [softly] world\n[마지막 후렴] 다시'), 'Hello  world\n다시');
 for(const s of ['', '[00:00]hello','x'.repeat(6001),Array(201).fill('가사').join('\n')])assert.throws(()=>plainLyrics(s));
 const lrc=alignedLrc('처음 가사\n다음 가사',[{start:2,end:5},{start:10,end:14}],20);assert.equal(lrc,'[00:02.000]처음 가사\n[00:05.000]\n[00:10.000]다음 가사\n[00:14.000]');
 for(const result of [[],[{start:0,end:1}],[{start:2,end:1},{start:2,end:3}],[{start:2,end:3},{start:1,end:4}],[{start:0,end:1},{start:NaN,end:4}],[{start:0,end:1},{start:10,end:30}]])assert.throws(()=>alignedLrc('one\ntwo',result,20));
});

test('automatic limits and error positions use the visible source, including CRLF and multiline notes',()=>{
 const prefix=['[Verse]','','(Chorus)','가[긴','설명]사',''].join('\r\n')+'\r\n';
 assert.equal(plainLyrics(prefix+'끝'),'가사\n끝');
 assert.deepEqual(cleanLyricSections(prefix+'끝').lines.map(l=>l.number),[4,7]);
 for(const [source,line,tip] of [
  [prefix+'가'.repeat(301),7,'lines'],[prefix+'[00:12.500] 끝',7,'lrc'],
  ['[Verse]\n\n'+Array(201).fill('가').join('\n'),203,'lines'],
  ['[Intro]\n'+'꿈'.repeat(5993),2,'lines']
 ])assert.throws(()=>plainLyrics(source),err=>err.line===line&&err.tip===tip&&err.message.includes(line+'번째 줄'));
 assert.equal(plainLyrics(Array(200).fill('가').join('\n')).split('\n').length,200);
 assert.equal(plainLyrics('가'.repeat(300)).length,300);
});

async function jobsFixture(t){
 const f=await fixture(t);f.sql.exec("UPDATE tracks SET duration=20,lyrics='[00:01]기존 가사',lyrics_mode='synced' WHERE id='one'");
 const bytes=new Uint8Array([1,2,3]);
 const internal=async(path,body={},token='',secret='internal-test')=>{const r=await worker.fetch(new Request('https://aifect.test'+path,{method:'POST',headers:{Authorization:'Bearer '+secret,'x-job-token':token,'Content-Type':'application/json'},body:JSON.stringify(body)}),{DB:f.DB,TRANSCODER_TOKEN:'internal-test',BUCKET:{async get(){return {body:bytes,size:bytes.length};}}},{waitUntil(){}});return {status:r.status,body:await r.json()};};
 return {...f,internal};
}
const source={lyrics_source:'처음 가사\n다음 가사',lyrics_language:'ko'};
test('a lost retry response can be confirmed without another generation or replacing published lyrics and MR',async t=>{
 const {call,sql,internal}=await jobsFixture(t),path='/api/studio/tracks/one/lyrics/align';
 sql.exec("INSERT INTO karaoke_jobs(track_id,id,state,mr_ready,active_media,created,updated) VALUES('one','mr','ready',1,'{}',1,1)");
 await call(path,'POST',source);
 const old=(await internal('/internal/lyrics/claim')).body.job;
 await internal('/internal/lyrics/'+old.id+'/fail',{},old.lease_token);
 const before=(await call(path)).body;assert.equal(before.alignment.state,'failed');
 const input='[Chorus]\n고친 가사\n고친 가사',body={lyrics_source:input,lyrics_language:'ko',regenerate:true,request_id:crypto.randomUUID(),expected_revision:before.revision};
 const result=await call(path,'POST',body);assert.equal(result.status,202);
 assert.equal((await call(path,'POST',body)).status,409);
 const checked=(await call(path)).body;
 assert.equal(checked.revision,before.revision+1);assert.equal(checked.alignment.id,'one-'+body.request_id);assert.equal(checked.alignment.source_raw,input);
 assert.equal((await call(path,'POST',{...body,expected_revision:checked.revision})).body.alignment.id,checked.alignment.id);
 assert.equal(sql.prepare("SELECT lyrics FROM tracks WHERE id='one'").get().lyrics,'[00:01]기존 가사');
 assert.equal(sql.prepare("SELECT id FROM karaoke_jobs WHERE track_id='one' AND mr_ready=1 AND state='ready'").get().id,'mr');
 assert.equal(sql.prepare("SELECT count FROM rate_limits WHERE key LIKE 'lyrics-align:%'").get().count,2);
});
test('private alignment job lifecycle is idempotent and automatically publishes validated lyrics and allows later edits',async t=>{
 const {call,sql,internal}=await jobsFixture(t),path='/api/studio/tracks/one/lyrics/align';
 assert.equal((await call(path,'POST',source,null)).status,401);assert.equal((await call(path,'POST',source,'other')).status,404);
 let out=await call(path,'POST',source);assert.equal(out.status,202);const jid=out.body.alignment.id;
 assert.equal((await call(path,'POST',source)).body.alignment.id,jid);
 assert.equal((await call(path,'POST',{...source,lyrics_language:'not-supported'})).status,400);
 assert.equal((await internal('/internal/lyrics/claim',{},'','wrong')).status,401);
 const job=(await internal('/internal/lyrics/claim')).body.job;assert.equal(job.id,jid);assert.equal(job.duration,20);assert.equal((await internal('/internal/lyrics/claim')).body.job,null);
 const result={timings:[{start:2,end:5},{start:10,end:14}],needs_attention:true};
 assert.equal((await internal('/internal/lyrics/'+jid+'/finish',result,'wrong')).status,409);
 assert.equal((await internal('/internal/lyrics/'+jid+'/finish',{timings:[]},job.lease_token)).status,400);
 assert.equal((await internal('/internal/lyrics/'+jid+'/finish',result,job.lease_token)).status,200);
 assert.equal((await internal('/internal/lyrics/'+jid+'/finish',result,job.lease_token)).status,409);
 const ready=(await call(path)).body.alignment;assert.equal(ready.state,'applied');assert.equal(ready.needs_attention,1);
 assert.equal(sql.prepare("SELECT lyrics FROM tracks WHERE id='one'").get().lyrics,ready.result_lrc);
 const profile=(await call('/api/studio/tracks/one')).body.profile;
 assert.equal((await call('/api/studio/tracks/one','PUT',{...profile,lyrics_mode:'synced',lyrics:ready.result_lrc})).status,200);
 assert.equal((await call(path)).body.alignment,null,'manual edits supersede the automatic job');
 assert.equal(sql.prepare("SELECT lyrics FROM tracks WHERE id='one'").get().lyrics,ready.result_lrc);
 assert.equal((await call('/api/tracks/one/lyrics/line?at=10')).body.line.text,'다음 가사');
});
test('changing source or choosing manual lyrics invalidates old work; expired leases retry within bounds',async t=>{
 const {call,sql,internal}=await jobsFixture(t),path='/api/studio/tracks/one/lyrics/align';
 await call(path,'POST',source);const old=(await internal('/internal/lyrics/claim')).body.job;
 const changed=(await call(path,'POST',{...source,lyrics_source:'새로운 가사'})).body.alignment;
 assert.notEqual(changed.id,old.id);assert.equal((await internal('/internal/lyrics/'+old.id+'/finish',{timings:[{start:1,end:2},{start:3,end:4}]},old.lease_token)).status,409);
 const profile=(await call('/api/studio/tracks/one')).body.profile;
 assert.equal((await call('/api/studio/tracks/one','PUT',{...profile,lyrics_job_id:old.id})).status,409);
 let job=(await internal('/internal/lyrics/claim')).body.job;
 sql.exec("UPDATE lyric_jobs SET lease_until=0");
 assert.equal((await internal('/internal/lyrics/'+job.id+'/fail',{},job.lease_token)).status,409);
 job=(await internal('/internal/lyrics/claim')).body.job;assert.equal(job.id,changed.id);assert.equal(sql.prepare('SELECT attempts FROM lyric_jobs').get().attempts,2);
 assert.equal((await call('/api/studio/tracks/one','PUT',{...profile,lyrics_mode:'none'})).status,200);
 assert.equal((await internal('/internal/lyrics/'+job.id+'/finish',{timings:[{start:1,end:2}]},job.lease_token)).status,409);assert.equal((await call(path)).body.alignment,null);
 await call(path,'POST',source);await internal('/internal/lyrics/claim');sql.exec('UPDATE lyric_jobs SET attempts=3,lease_until=0');assert.equal((await internal('/internal/lyrics/claim')).body.job,null);assert.equal((await call(path)).body.alignment.state,'failed');
});
test('automatic lyrics submitted during upload wait for audio conversion',async t=>{
 const {call,sql,internal}=await jobsFixture(t);
 const body={title:'가사 자동 싱크',artist:'AI',producer:'Creator',genre:'Rock',ai_tool:'QA',extension:'wav',bytes:128,rights:true,is_ai:true,karaoke:true,lyrics_mode:'auto',...source};
 const out=await call('/api/uploads','POST',body);assert.equal(out.status,201);
 const track=sql.prepare('SELECT * FROM tracks WHERE id=?').get(out.body.id);assert.equal(track.lyrics,'');assert.equal(track.lyrics_mode,'none');
 assert.equal((await internal('/internal/lyrics/claim')).body.job,null);
 sql.prepare("UPDATE tracks SET status='published',duration=20 WHERE id=?").run(track.id);
 assert.equal((await internal('/internal/lyrics/claim')).body.job.track_id,track.id);
});
