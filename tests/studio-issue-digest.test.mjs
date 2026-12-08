import test from 'node:test';
import assert from 'node:assert/strict';
import {exportPKCS8,generateKeyPair} from 'jose';
import {fixture} from './fixture.mjs';
import {queueStudioIssueDigests,refreshStudioIssueDigest} from '../server/studio-issue-digest.js';
import {dispatchPush,dispatchScheduledPush} from '../server/push.js';

async function setup(t){
 const f=await fixture(t);
 f.sql.exec("UPDATE tracks SET karaoke_at=1 WHERE kind='original'");
 const env={DB:f.DB};
 const mr=(track,state='failed',ready=0)=>{
  f.sql.prepare("UPDATE tracks SET lyrics='등록한 가사' WHERE id=?").run(track);
  return f.sql.prepare("INSERT INTO karaoke_jobs(track_id,id,state,mr_ready,created,updated) VALUES(?,?,?,?,1,1)").run(track,'mr-'+track,state,ready);
 };
 const lyric=(track,state='failed',attempts=2)=>f.sql.prepare("INSERT INTO lyric_jobs(track_id,id,state,source_text,language,attempts,created,updated) VALUES(?,?,?,'테스트 가사','ko',?,1,1)").run(track,'lyrics-'+track,state,attempts);
 const activity=()=>f.sql.prepare("SELECT * FROM activity_notifications WHERE target_kind='studio' ORDER BY rowid").all();
 const pushes=()=>f.sql.prepare("SELECT * FROM push_outbox WHERE kind='work_status'").all();
 const due=()=>f.sql.prepare("SELECT min(cutoff) at FROM notification_digests WHERE day GLOB 'studio/*' AND cutoff>0").get().at;
 return {...f,env,mr,lyric,activity,pushes,due};
}

test('five-minute window counts distinct songs and kinds; simultaneous flushes and a new worker produce one receipt and one push',async t=>{
 const f=await setup(t);f.mr('one');f.lyric('one');f.lyric('two');f.mr('three');
 const deadline=f.due();
 await queueStudioIssueDigests(f.env,deadline-1);assert.equal(f.activity().length,0);assert.equal(f.pushes().length,0);
 await Promise.all([queueStudioIssueDigests(f.env,deadline),queueStudioIssueDigests({DB:f.DB},deadline)]);
 const [n]=f.activity();assert.equal(n.source_title,'등록한 음원 3곡을 확인해 주세요.');assert.equal(n.detail,'MR 생성 실패 2곡 · 가사 싱크 실패 2곡');
 assert.equal(f.activity().length,1);assert.deepEqual(f.pushes().map(p=>p.id),[n.id]);
 const opened=await f.call('/api/notifications/'+encodeURIComponent(n.id)+'/open','POST',{});
 assert.equal(opened.body.href,'#studio');assert.equal((await f.call('/api/notifications/'+encodeURIComponent(n.id)+'/open','POST',{},'other')).status,404);
 f.sql.exec("DELETE FROM push_outbox; UPDATE karaoke_jobs SET playback_error='missing' WHERE track_id='one'");
 await queueStudioIssueDigests({DB:f.DB},deadline+600);
 assert.equal(f.activity().length,1);assert.ok(f.activity()[0].read_at>0);assert.equal(f.activity()[0].detail,'MR 생성 실패 2곡 · MR 재생 오류 1곡 · 가사 싱크 실패 2곡');
 assert.equal(f.pushes().length,0);
});

test('a registration failure absorbs derivative errors; an automatically recovered song contributes no alerts',async t=>{
 const f=await setup(t);f.mr('one');f.lyric('one');f.mr('two','processing');f.lyric('two','queued');
 f.sql.exec("UPDATE tracks SET status='failed' WHERE id='one'; UPDATE karaoke_jobs SET state='failed' WHERE track_id='two'; UPDATE karaoke_jobs SET state='ready',mr_ready=1 WHERE track_id='two'");
 assert.equal(f.sql.prepare('SELECT count(*) n FROM activity_notifications').get().n,0);assert.equal(f.pushes().length,0);
 await queueStudioIssueDigests(f.env,f.due()+1);
 assert.equal(f.activity()[0].detail,'one · 음원 등록 실패');assert.equal(f.activity()[0].quantity,1);
 f.sql.exec("UPDATE tracks SET status='queued' WHERE id='one'");
 await queueStudioIssueDigests(f.env,Math.floor(Date.now()/1000)+1000);
 assert.equal(f.activity()[0].entity_id,'closed');
 f.sql.exec("UPDATE tracks SET status='failed' WHERE id='one'");
 await queueStudioIssueDigests(f.env,f.due());
 assert.equal(f.activity().length,2);assert.notEqual(f.activity()[0].id,f.activity()[1].id);
});

test('failed direct upload and playback use server evidence; a healthy active MR and the independent automatic fallback keep working',async t=>{
 const f=await setup(t);f.mr('one','ready',1);f.mr('two','queued');
 f.sql.exec(`UPDATE karaoke_jobs SET state='failed',mr_source='upload' WHERE track_id='one';`);
 await refreshStudioIssueDigest(f.env,'owner',Math.floor(Date.now()/1000)+450);assert.equal(f.activity().length,0);
 f.sql.exec(`UPDATE karaoke_jobs SET upload_failure='{"id":"bad","error":"unreadable"}',playback_error='missing' WHERE track_id='one';
 UPDATE karaoke_jobs SET upload_failure='{"id":"first","error":"duration"}' WHERE track_id='two';`);
 await queueStudioIssueDigests(f.env,f.due());
 assert.equal(f.activity()[0].detail,'직접 MR 등록 실패 2곡 · MR 재생 오류 1곡');
 assert.equal(f.sql.prepare("SELECT mr_ready FROM karaoke_jobs WHERE track_id='one'").get().mr_ready,1);
 f.sql.exec("UPDATE karaoke_jobs SET playback_error='',upload_failure='',state='ready' WHERE track_id='one'; UPDATE karaoke_jobs SET state='ready',mr_ready=1 WHERE track_id='two'");
 await queueStudioIssueDigests(f.env,Math.floor(Date.now()/1000)+500);
 assert.equal(f.activity()[0].detail,'two · 직접 MR 등록 실패');assert.equal(f.pushes().length,1);
});

test('a pending automatic lyric retry does not delay another song; success before push is excluded',async t=>{
 const f=await setup(t);f.mr('one','processing');f.sql.exec("UPDATE tracks SET lyrics='' WHERE id='one'");f.lyric('one','failed',1);f.mr('two');const when=f.due();
 await queueStudioIssueDigests(f.env,when);assert.equal(f.activity()[0].detail,'two · MR 생성 실패');assert.ok(f.due()>when);
 f.sql.exec("UPDATE lyric_jobs SET state='queued' WHERE track_id='one'; UPDATE lyric_jobs SET state='applied' WHERE track_id='one'");
 await queueStudioIssueDigests(f.env,when+360);assert.equal(f.activity()[0].detail,'two · MR 생성 실패');assert.equal(f.pushes().length,1);
});

test('work-status opt-out and pre-delivery recovery leave the existing inbox and push preference intact',async t=>{
 const f=await setup(t);const token='s'.repeat(42);
 await f.call('/api/push/device','PUT',{token,platform:'android',account_id:'owner'});
 const {privateKey}=await generateKeyPair('RS256',{extractable:true});
 const env={DB:f.DB,FCM_SERVICE_ACCOUNT:JSON.stringify({project_id:'aifect-studio-testing',client_email:'test@example.test',private_key:await exportPKCS8(privateKey)})};
 const fetchBefore=globalThis.fetch,messages=[];t.after(()=>globalThis.fetch=fetchBefore);
 globalThis.fetch=async(url,options)=>String(url).includes('oauth2')?Response.json({access_token:'test',expires_in:3600}):(messages.push(JSON.parse(options.body).message),Response.json({}));
 f.mr('one');let when=f.due();t.mock.timers.enable({apis:['Date'],now:(when+1)*1000});
 await dispatchScheduledPush({DB:f.DB});assert.equal(f.activity().length,1);
 await f.call('/api/push/preferences','PUT',{work_status:false});await dispatchPush(env);assert.equal(messages.length,0);assert.equal(f.pushes()[0].delivered,1);
 f.sql.exec("UPDATE karaoke_jobs SET state='ready',mr_ready=1 WHERE track_id='one'");await queueStudioIssueDigests(env,when+2);
 await f.call('/api/push/preferences','PUT',{work_status:true});f.mr('two');await queueStudioIssueDigests(env,when+5);
 f.sql.exec("UPDATE karaoke_jobs SET state='ready',mr_ready=1 WHERE track_id='two'");await dispatchPush(env);assert.equal(messages.length,0);
 f.mr('three');await queueStudioIssueDigests(env,when+6);await dispatchPush(env);
 assert.equal(messages.length,1);const data=messages[0].data;
 assert.equal(data.kind,'notifications');assert.equal(data.route,'#studio');assert.equal(data.activity,'work_status');assert.equal(data.notification_id,f.activity().at(-1).id);
 assert.equal(data.title,'등록한 음원을 확인해 주세요.');assert.equal(data.body,'three · MR 생성 실패');
 assert.ok(Object.values(data).every(v=>typeof v==='string'));assert.equal(messages[0].apns.headers['apns-collapse-id'],data.notification_id);
 await dispatchPush(env);assert.equal(messages.length,1);
});

test('reports keep the five MR issues as existing free-text details, once per reporter, without any MR or push job',async t=>{
 const f=await setup(t);
 const reasons=['원곡 보컬 잔류','반주 잡음','MR 재생 불가','가사 싱크 불일치','반주 악기 손상'];
 for(const [i,reason] of reasons.entries()){
  const user='reporter'+i;
  f.sql.prepare("INSERT INTO users(id,email,name,created) VALUES(?,?,?,1)").run(user,user+'@example.test',user);
  const {hash}=await import('../server/auth.js');
  f.sql.prepare("INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)").run(await hash(user),user,Math.floor(Date.now()/1000)+3600);
  const body={reason:'low_quality',details:reason};
  assert.equal((await f.call('/api/tracks/one/report','POST',body,user)).status,201);
  assert.equal((await f.call('/api/tracks/one/report','POST',body,user)).status,200);
 }
 assert.equal(f.sql.prepare('SELECT count(*) n FROM track_reports').get().n,5);assert.equal(f.pushes().length,0);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM karaoke_jobs').get().n,0);assert.equal(f.activity().length,0);assert.equal(f.due(),null);
});
