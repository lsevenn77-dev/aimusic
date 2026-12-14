import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fixture} from './fixture.mjs';
import {ORIGINAL_UPLOAD_TERMS_VERSION} from '../shared/site-info.js';

const popup='/api/me/promo-consent';
const studio=id=>'/api/studio/tracks/'+id+'/promo-consent';
const review='/api/admin/track-review';
const upload={title:'원곡',producer:'QA',artist_id:'none',genre:'Rock',is_ai:false,ai_tool:'AI 사용 안 함',
 rights:true,karaoke:true,upload_consent_version:ORIGINAL_UPLOAD_TERMS_VERSION,extension:'wav',bytes:128};
const migration=readFileSync(new URL('../drizzle/0129_track_promo_consent.sql',import.meta.url),'utf8');

async function beforeRollout(t){
 const f=await fixture(t,{TRACK_REVIEW_USER_IDS:'owner'});
 // The shared fixture seeds songs after migrating. Reapply this migration with the songs already present.
 f.sql.exec("UPDATE tracks SET kind='cover',original_id='one',cover_mode='duet',user_id='other' WHERE id='two'");
 f.sql.exec("UPDATE tracks SET performance_mode='duet' WHERE id='one'");
 f.sql.exec('DROP TABLE track_promo_events; DROP TABLE promo_popup_tracks; DROP TABLE promo_popup_accounts;');
 f.sql.exec(migration);
 return f;
}
const history=(sql,id)=>sql.prepare('SELECT * FROM track_promo_events WHERE track_id=? ORDER BY id').all(id);

test('rollout enrolls registered originals and never imports prior rights or new uploads as permission',async t=>{
 const {sql,call}=await beforeRollout(t);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM promo_popup_accounts').get().n,1);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM track_promo_events').get().n,0);
 assert.equal((await call(popup,'GET',undefined,null)).status,401);
 assert.equal((await call(popup,'GET',undefined,'other')).body.eligible,false);
 assert.equal((await call(popup)).body.eligible,true);
 const shown=(await call(popup+'/shown','POST',{})).body;
 assert(shown.popup_shown_at);assert.equal(shown.popup_decision,null);
 assert.equal((await call(popup+'/shown','POST',{})).body.popup_shown_at,shown.popup_shown_at);
 assert.equal((await call(popup,'POST',{decision:'yes'})).status,400);
 assert.equal((await call(popup,'POST',{decision:'agree',user_id:'other'})).status,409);
 const uploads=[];
 for(const choice of [undefined,false,true]){
  const body={...upload,...(choice===undefined?{}:{promo_consent:choice})};
  const result=await call('/api/uploads','POST',body);assert.equal(result.status,201,JSON.stringify(result.body));
  uploads.push([result.body.id,choice]);sql.prepare("UPDATE tracks SET status='published' WHERE id=?").run(result.body.id);
 }
 sql.exec("UPDATE tracks SET status='deleted' WHERE id='three'");
 const first=(await call(popup,'POST',{decision:'agree'})).body;
 assert.equal(first.popup_decision,'agree');assert.equal(first.eligible,false);
 for(const id of ['one','hidden']){
  const [row]=history(sql,id);assert.equal(row.promo_consent,1);assert(row.promo_consent_at);
  assert.equal(row.promo_consent_source,'existing_popup');assert(row.promo_consent_version);
 }
 for(const id of ['two','three'])assert.equal(history(sql,id).length,0);
 for(const [id,choice] of uploads){
  const rows=history(sql,id);assert.equal(rows.length,Number(choice!==undefined));
  if(rows.length){assert.equal(rows[0].promo_consent,Number(choice));assert.equal(rows[0].promo_consent_source,'upload_form');}
 }
 assert.equal((await call(popup,'POST',{decision:'later'})).body.popup_decision,'agree');
 assert.equal((await call(popup)).body.eligible,false);
 assert.equal(history(sql,'one').length,1);
});

test('agree covers current legacy originals even after an earlier per-song refusal',async t=>{
 const {sql,call}=await beforeRollout(t);
 const optedOut=await call(studio('one'),'PUT',{promo_consent:false,expected_revision:0});
 assert.equal(optedOut.status,200);
 const afterRollout=await call('/api/uploads','POST',{...upload,promo_consent:false});
 assert.equal(afterRollout.status,201);
 sql.prepare("UPDATE tracks SET status='published' WHERE id=?").run(afterRollout.body.id);
 assert.equal((await call(popup,'POST',{decision:'agree'})).body.popup_decision,'agree');
 assert.deepEqual(history(sql,'one').map(e=>e.promo_consent),[0,1]);
 assert.deepEqual(history(sql,afterRollout.body.id).map(e=>e.promo_consent),[0]);
});

test('popup is atomic on failure and concurrent decisions grant at most once',async t=>{
 const {sql,call}=await beforeRollout(t);
 sql.exec("CREATE TRIGGER fail_consent BEFORE INSERT ON track_promo_events WHEN NEW.track_id='one' BEGIN SELECT RAISE(ABORT,'test interrupted batch'); END;");
 assert.equal((await call(popup,'POST',{decision:'agree'})).status,500);
 assert.equal(sql.prepare('SELECT count(*) n FROM track_promo_events').get().n,0);
 assert.equal((await call(popup)).body.popup_decision,null);
 sql.exec('DROP TRIGGER fail_consent');
 const results=await Promise.all(['later','agree','later'].map(decision=>call(popup,'POST',{decision})));
 const decision=results[0].body.popup_decision;assert(['later','agree'].includes(decision));
 for(const r of results){assert.equal(r.status,200);assert.equal(r.body.popup_decision,decision);}
 assert.equal(sql.prepare('SELECT count(*) n FROM track_promo_events').get().n,3);
 assert.equal(history(sql,'one')[0].promo_consent,Number(decision==='agree'));
});

test('studio can grant after later and revoke after grant, with ownership, retries, version and candidate checks',async t=>{
 const {sql,call}=await beforeRollout(t);
 await call(popup,'POST',{decision:'later'});
 assert.equal((await call(popup)).body.eligible,false);
 const prior=history(sql,'one')[0];assert.equal(prior.promo_consent,0);assert.equal(prior.promo_consent_at,null);
 const choice={promo_consent:true,expected_revision:prior.id};
 assert.equal((await call(studio('one'),'PUT',choice,'other')).status,404);
 assert.equal((await call(studio('two'),'PUT',choice,'other')).status,404);
 assert.equal((await call(studio('missing-dub'),'PUT',choice)).status,404);
 assert.equal((await call(studio('one'),'PUT',{...choice,promo_consent:'true'})).status,400);
 const agreed=await call(studio('one'),'PUT',choice);assert.equal(agreed.status,200);
 assert.equal((await call(studio('one'),'PUT',choice)).body.promo_revision,agreed.body.promo_revision);
 const profile=(await call('/api/studio/tracks/one')).body.profile;assert.equal(profile.promo_revision,agreed.body.promo_revision);
 const ids=async qs=>(await call(review+'?'+qs)).body.tracks.map(x=>x.id);
 assert.deepEqual(await ids('view=promo_candidates'),['one']);
 assert.deepEqual(await ids('view=promo&promo_status=agreed'),['one']);
 assert.deepEqual((await ids('view=promo&promo_status=declined')).sort(),['hidden','three']);
 sql.exec("UPDATE tracks SET status='hidden' WHERE id='one'");assert.deepEqual(await ids('view=promo_candidates'),[]);
 sql.exec("UPDATE tracks SET status='removed' WHERE id='one'");assert.deepEqual(await ids('view=promo_candidates'),[]);
 sql.exec("UPDATE tracks SET status='published' WHERE id='one'; INSERT INTO support_reports(id,target_kind,target_id,owner_id,reporter_id,reason,title,body,snapshot,request_hash,status,created) VALUES('r','original','one','owner','other','other','','','{}','h','appealed',0)");
 assert.deepEqual(await ids('view=promo_candidates'),[]);
 sql.exec("DELETE FROM support_reports WHERE id='r'");
 assert.equal((await call(studio('one'),'PUT',{promo_consent:false,expected_revision:0})).status,409);
 const revoked=await call(studio('one'),'PUT',{promo_consent:false,expected_revision:profile.promo_revision});
 assert.equal(revoked.body.promo_consent,0);
 const detail=(await call(review+'/one')).body;
 assert.equal(detail.track.promo_status,'revoked');assert.equal(detail.track.promo_candidate,0);
 assert(detail.track.promo_consent_at);assert(detail.track.promo_consent_revoked_at);assert.equal(detail.track.promo_consent_source,'studio_edit');
 assert.equal(detail.promo_history.length,3);assert.deepEqual(await ids('view=promo&promo_status=revoked'),['one']);
 assert.equal((await call(review+'/one','PUT',choice)).status,405);
 assert.equal((await call(review+'?view=promo','GET',undefined,'other')).status,403);
 assert.equal((await call(review+'?view=promo&promo_status=other')).status,400);
});

test('upload omission, unchecked state, retries and changes on a resumed draft stay independent of registration rights',async t=>{
 const {sql,call}=await beforeRollout(t);
 const request_id=crypto.randomUUID(),body={...upload,request_id,promo_consent:true};
 assert.equal((await call('/api/uploads','POST',{...body,promo_consent:'true'})).status,400);
 assert.equal((await call('/api/uploads','POST',{...body,rights:false})).status,400);
 const created=await call('/api/uploads','POST',body);assert.equal(created.status,201,JSON.stringify(created.body));
 const id=created.body.id;
 assert.equal((await call('/api/uploads','POST',body)).body.id,id);assert.equal(history(sql,id).length,1);
 const {promo_consent,...oldClient}=body;
 assert.equal((await call('/api/uploads','POST',{...oldClient,resume:true,expected_revision:0})).status,200);
 assert.equal(history(sql,id).length,1);
 assert.equal((await call('/api/uploads','POST',{...body,promo_consent:false,resume:true,expected_revision:1})).status,200);
 assert.equal(history(sql,id).at(-1).promo_consent,0);
 assert.equal((await call('/api/uploads','POST',{...body,resume:true,expected_revision:1})).status,409);
 assert.equal(history(sql,id).length,2);
 assert.equal((await call(popup,'POST',{decision:'agree'})).body.popup_decision,'agree');
 const newSong=await call('/api/uploads','POST',upload);assert.equal(newSong.status,201);
 sql.prepare("UPDATE tracks SET status='published' WHERE id=?").run(newSong.body.id);
 assert.equal(history(sql,newSong.body.id).length,0);
 assert.deepEqual((await call(review+'?view=promo&promo_status=unanswered')).body.tracks.map(t=>t.id),[newSong.body.id]);
});

test('public song detail uses only the latest promotion choice for this song and creator',async t=>{
 const {call,sql}=await fixture(t);
 const detail=async id=>(await call('/api/tracks/'+id,'GET',undefined,null)).body.track;
 assert.equal((await detail('one')).promo_consent,false);
 assert.equal(history(sql,'one').length,0);
 let revision=0;
 for(const choice of [true,false,true]){
  const saved=await call(studio('one'),'PUT',{promo_consent:choice,expected_revision:revision});
  assert.equal(saved.status,200);
  revision=saved.body.promo_revision;
  const track=await detail('one');
  assert.equal(track.promo_consent,choice);
  assert.equal(track.allow_commercial_use,false);
  assert.deepEqual(Object.keys(track).filter(k=>k.startsWith('promo_')),['promo_consent']);
  assert.equal((await detail('two')).promo_consent,false);
 }
});
