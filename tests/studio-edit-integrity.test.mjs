import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './fixture.mjs';
import {ORIGINAL_UPLOAD_TERMS_VERSION} from '../shared/site-info.js';

const trackPath='/api/studio/tracks/one';
const profile={title:'곡 정보',genre:'Rock',ai_tool:'QA',artist_id:'artist'};
test('only one concurrent edit commits, and its lyric job and user source commit with it',async t=>{
 const f=await fixture(t);
 const save=(title,language)=>f.call(trackPath,'PUT',{...profile,title,expected_revision:0,lyrics_mode:'auto',lyrics_language:language,lyrics_source:'[Intro]\n첫 줄'});
 const pair=await Promise.all([save('편집 A','ko'),save('편집 B','en')]);
 assert.deepEqual(pair.map(r=>r.status).sort(),[200,409]);
 const read=await f.call(trackPath),first=read.body.profile,alignment=read.body.alignment;
 assert.equal(first.classification_revision,1);assert.equal(alignment.source_raw,'[Intro]\n첫 줄');assert.equal(alignment.source_text,'첫 줄');
 assert.equal(alignment.language,first.title==='편집 A'?'ko':'en');
 const change=await f.call(trackPath,'PUT',{...profile,expected_revision:1,description:'소개만 변경'});
 assert.equal(change.status,200);assert.equal((await f.call(trackPath)).body.alignment.id,alignment.id);
 const switched=await f.call(trackPath+'/lyrics/align','POST',{expected_revision:2,lyrics_source:alignment.source_raw,lyrics_language:'ja'});
 assert.equal(switched.status,202);assert.notEqual(switched.body.alignment.id,alignment.id);assert.equal(switched.body.alignment.language,'ja');
 assert.equal((await f.call(trackPath,'PUT',{...profile,expected_revision:1,lyrics_mode:'no_lyrics'})).status,409);
 assert.equal((await f.call(trackPath)).body.alignment.id,switched.body.alignment.id);
 assert.equal((await f.call(trackPath+'/lyrics/align','POST',{lyrics_source:'다른 가사'},'other')).status,404);
});
test('retrying amended draft metadata reuses its ID and verified files and rejects an older revision',async t=>{
 const objects=new Map();
 const f=await fixture(t,{BUCKET:{head:async key=>objects.get(key)||null}});
 const body={...profile,artist_id:'none',producer:'QA',genres:['Rock'],moods:[],classification_mode:'manual',is_ai:true,rights:true,karaoke:true,upload_consent_version:ORIGINAL_UPLOAD_TERMS_VERSION,extension:'wav',bytes:128,lyrics_mode:'later',request_id:crypto.randomUUID()};
 const create=await f.call('/api/uploads','POST',body);assert.equal(create.status,201);
 const id=create.body.id;objects.set('original/'+id+'.wav',{size:128});
 const retry={...body,resume:true,expected_revision:0,title:'수정한 임시 곡명'};
 assert.equal((await f.call('/api/uploads','POST',retry)).body.id,id);
 assert.equal((await f.call('/api/uploads','POST',retry)).status,409);
 const read=await f.call('/api/studio/tracks/'+id+'?uploaded=1');
 assert.equal(read.body.profile.title,retry.title);assert.deepEqual(read.body.uploaded,{audio:true,cover:false});
 objects.clear();assert.equal((await f.call('/api/studio/tracks/'+id+'?uploaded=1')).body.uploaded.audio,false);
});

test('a lyric generation limit preserves the private draft and still saves the track title and published cues',async t=>{
 const f=await fixture(t),bucket='lyrics-align:owner:'+Math.floor(Date.now()/86400000);
 f.sql.prepare('INSERT INTO rate_limits(key,count,expires) VALUES(?,10,?)').run(bucket,Math.floor(Date.now()/1000)+86400);
 f.sql.exec("UPDATE tracks SET lyrics='[00:01.000]기존',lyrics_mode='synced' WHERE id='one'");
 const save=await f.call(trackPath,'PUT',{...profile,title:'다른 정보 저장',expected_revision:0,lyrics_mode:'auto',lyrics_source:'[후렴]\n새 가사'});
 assert.equal(save.status,200);
 const {profile:song,alignment}= (await f.call(trackPath)).body;
 assert.equal(song.title,'다른 정보 저장');assert.equal(song.lyrics,'[00:01.000]기존');
 assert.equal(alignment.state,'failed');assert.equal(alignment.source_raw,'[후렴]\n새 가사');
});

test('status refresh reports only the owner’s selected songs and removes a resolved error',async t=>{
 const f=await fixture(t);
 f.sql.exec("UPDATE tracks SET karaoke_at=1 WHERE id='one'; INSERT INTO karaoke_jobs(track_id,id,state,created,updated) VALUES('one','job','failed',1,1)");
 const path='/api/studio/processing?ids=one,two';
 assert.equal((await f.call(path)).body.tracks.find(t=>t.id==='one').processing_issues,'mr');
 assert.deepEqual((await f.call(path,'GET',undefined,'other')).body.tracks,[]);
 f.sql.exec("UPDATE karaoke_jobs SET state='ready',mr_ready=1 WHERE track_id='one'");
 assert.equal((await f.call(path)).body.tracks.find(t=>t.id==='one').processing_issues,'');
});
test('administrator retry and audit roll back together and old requests create no second audit',async t=>{
 const {retryFailedKaraoke}=await import('../server/karaoke.js');
 const f=await fixture(t),env={DB:f.DB};
 f.sql.exec("UPDATE tracks SET duration=120,karaoke_at=1 WHERE id='one'; INSERT INTO karaoke_jobs(track_id,id,state,created,updated) VALUES('one','failed-job','failed',1,1)");
 f.sql.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON admin_audit WHEN NEW.action='karaoke:retry' BEGIN SELECT RAISE(ABORT,'audit unavailable'); END");
 await assert.rejects(retryFailedKaraoke(env,'one','failed-job','operator'),/audit unavailable/);
 assert.equal(f.sql.prepare("SELECT state FROM karaoke_jobs WHERE track_id='one'").get().state,'failed');
 f.sql.exec('DROP TRIGGER fail_audit');
 assert.equal(await retryFailedKaraoke(env,'one','failed-job','operator'),true);
 assert.equal(await retryFailedKaraoke(env,'one','failed-job','operator'),false);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM admin_audit WHERE action='karaoke:retry'").get().n,1);
});

test('manual timestamp edits preserve the creator’s raw section notes until they explicitly replace the source',async t=>{
 const f=await fixture(t),text='[Intro]\n첫 소절';
 f.sql.prepare("UPDATE tracks SET lyrics_mode='synced',lyrics='[00:01.000]첫 소절',lyrics_input=? WHERE id='one'").run(text);
 const body={...profile,lyrics_mode:'synced',lyrics:'[00:03.000]첫 소절',expected_revision:0};
 assert.equal((await f.call(trackPath,'PUT',body)).status,200);
 const saved=(await f.call(trackPath)).body.profile;
 assert.equal(saved.lyrics_input,text);assert.match(saved.lyrics,/00:03/);
 assert.equal((await f.call(trackPath,'PUT',{...body,lyrics_input:'새로 불러온 원문',expected_revision:1})).status,200);
 assert.equal((await f.call(trackPath)).body.profile.lyrics_input,'새로 불러온 원문');
});
