import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './fixture.mjs';
import {rememberAppleToken,revokeAppleLogin,drainDeletedFiles} from '../server/account-safety.js';

test('deletion requires an authenticated session and an explicit confirmation',async t=>{
 const f=await fixture(t);
 assert.equal((await f.call('/api/account/delete','POST',{confirmation:'DELETE'},null)).status,401);
 assert.equal((await f.call('/api/account/delete','POST',{})).status,400);
 assert.equal(f.sql.prepare("SELECT name FROM users WHERE id='owner'").get().name,'owner');
});
test('deletion removes personal content and sessions, retaining anonymous transaction keys',async t=>{
 const f=await fixture(t);
 f.sql.exec("INSERT INTO comments(id,track_id,user_id,body,created) VALUES('comment','one','owner','private content',0); INSERT INTO direct_messages(id,sender_id,recipient_id,body,request_id,created) VALUES('dm','owner','other','message','request',0); INSERT INTO gold_purchases(id,user_id,channel,gold,price_krw,created,status) VALUES('paid','owner','apple',100,1000,0,'paid')");
 f.sql.exec("UPDATE tracks SET lyrics_input='original lyric draft',recording_edit='{}',duet_open=1 WHERE id='one'; INSERT INTO follows VALUES('other','member','owner',1)");
 const r=await f.call('/api/account/delete','POST',{confirmation:'DELETE'});assert.equal(r.status,200,JSON.stringify(r.body));
 const draft=f.sql.prepare("SELECT lyrics_input,recording_edit,duet_open FROM tracks WHERE id='one'").get();
 assert.deepEqual({...draft},{lyrics_input:'',recording_edit:'',duet_open:0});
 for(const path of ['/api/member-preview/owner','/api/producers/producer/preview','/api/producers/producer','/api/artists/artist','/api/artists/artist/gallery']){
  assert.equal((await f.call(path,'GET',null,'other')).status,404,path);
 }
 const room=await f.call('/api/dm/producer','GET',null,'other');
 assert.equal(room.status,200);
 assert.equal(room.body.peer.withdrawn,true);
 assert.deepEqual(room.body.messages.map(m=>m.body),['삭제된 메시지입니다.']);
 assert.equal((await f.call('/api/dm/producer','POST',{body:'new',request_id:crypto.randomUUID()},'other')).status,404);
 assert.equal((await f.call('/api/producers/producer/follow','PUT',{},'other')).status,404);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM follows WHERE target_id IN ('owner','producer')").get().n,0);
 assert.equal((await f.call('/api/me')).body.user,null);
 const u=f.sql.prepare("SELECT * FROM users WHERE id='owner'").get();assert.equal(u.provider,'deleted');assert.equal(u.password,null);assert.equal(u.subject,null);assert.equal(u.name,'탈퇴한 회원');
 assert.equal(f.sql.prepare('SELECT count(*) n FROM comments').get().n,0);
 assert.equal(f.sql.prepare('SELECT body FROM direct_messages').get().body,'삭제된 메시지입니다.');
 assert.equal(f.sql.prepare('SELECT count(*) n FROM gold_purchases').get().n,1);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM tracks WHERE status!='deleted'").get().n,0);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM account_file_deletions').get().n,1);
 assert.equal((await f.call('/api/catalog','GET',null,'other')).body.tracks.length,0);
 assert.deepEqual(f.sql.prepare('PRAGMA foreign_key_check').all(),[]);
});
test('withdrawal removes search derivatives and schedules only the departing member’s playlist artwork',async t=>{
 const f=await fixture(t);
 f.sql.exec("INSERT INTO playlists(id,user_id,name,created) VALUES('mine','owner','My mix',0),('theirs','other','Other mix',0); INSERT INTO lyric_search_terms(track_id,term) VALUES('one','sample term'); UPDATE lyric_analysis_jobs SET result_json='sample analysis' WHERE track_id='one'; INSERT INTO lyric_search_tags(track_id,tag_id,confidence,role) VALUES('one','qa',1,'main'); INSERT INTO lyric_tag_overrides(track_id,tag_id,mode,operator_id,updated) VALUES('one','qa','include','other',1)");
 assert.equal((await f.call('/api/account/delete','POST',{confirmation:'DELETE'})).status,200);
 for(const table of ['lyric_analysis_jobs','lyric_search_terms','lyric_search_tags','lyric_tag_overrides'])assert.equal(f.sql.prepare(`SELECT count(*) n FROM ${table} WHERE track_id='one'`).get().n,0,table);
 const {targets}=f.sql.prepare('SELECT targets FROM account_file_deletions').get();
 const playlists=JSON.parse(targets).filter(t=>t.prefix?.startsWith('images/playlist/'));
 assert.deepEqual(playlists,[{prefix:'images/playlist/mine/'}]);
 assert.ok(f.sql.prepare("SELECT id FROM playlists WHERE id='theirs'").get());
});
test('deleting a crew owner transfers ownership and removes their chat history',async t=>{
 const f=await fixture(t);const p=await f.call('/api/me/profile','PUT',{name:'Second'},'other');assert.equal(p.status,200);
 const c=(await f.call('/api/crews','POST',{name:'Music room'})).body.crew.id;
 assert.equal((await f.call(`/api/crews/${c}/join`,'POST',{},'other')).status,200);
 assert.equal((await f.call('/api/account/delete','POST',{confirmation:'DELETE'})).status,200);
 assert.equal(f.sql.prepare('SELECT owner_id FROM crews WHERE id=?').get(c).owner_id,'other');
 assert.equal(f.sql.prepare("SELECT count(*) n FROM crew_messages WHERE user_id='owner'").get().n,0);
});
test('withdrawal refreshes earlier crew messages even after the author left the crew',async t=>{
 const f=await fixture(t);const c=(await f.call('/api/crews','POST',{name:'Old Crew'})).body.crew.id;
 const root='/api/crews/'+c;await f.call(root+'/join','POST',{},'other');
 const sent=await f.call(root+'/messages','POST',{body:'past crew chat',request_id:crypto.randomUUID()},'other');assert.ok(sent.status<300);
 f.sql.prepare("DELETE FROM crew_members WHERE crew_id=? AND user_id='other'").run(c);
 const before=(await f.call(root+'/messages')).body;
 assert.ok(before.messages.some(m=>m.body==='past crew chat'));
 await f.call('/api/account/delete','POST',{confirmation:'DELETE'},'other');
 const updated=(await f.call(root+'/messages')).body;
 assert.ok(updated.membership.crew_revision>before.membership.crew_revision);
 assert.deepEqual(updated.member_roles,before.member_roles);
 assert.ok(updated.messages.some(m=>m.withdrawn&&m.body==='삭제된 메시지입니다.'));
 assert.doesNotMatch(JSON.stringify(updated.messages),/past crew chat/);
});

test('withdrawal preserves replies, the peer’s text and image, and unpaid streaming earnings',async t=>{
 const f=await fixture(t);
 await f.call('/api/me/profile','PUT',{name:'Second'},'other');
 f.sql.exec(`INSERT INTO comments(id,track_id,user_id,parent_id,body,created) VALUES
  ('root','one','other',NULL,'personal original',1),('reply','one','owner','root','surviving reply',2);
  INSERT INTO chat_images(id,sender_id,recipient_id,object_key,created,expires) VALUES
  ('outgoing','other','owner','former.webp',1,9999999999),('incoming','owner','other','preserved.webp',1,9999999999);
  INSERT INTO direct_messages(id,sender_id,recipient_id,body,request_id,created,image_id) VALUES
  ('sent','other','owner','personal caption','out',1,'outgoing'),('received','owner','other','my reply','in',2,'incoming');
  INSERT INTO payout_accounts VALUES('other','holder','bank','1234','sealed-account','hint','sealed-tax',1,1);
  INSERT INTO diamond_ledger(id,user_id,kind,source_key,amount_mw,eligible_mw,period,created) VALUES('earn','other','stream','stream:qa',3000,3000,'2026-09',1)`);
 const pid=f.sql.prepare("SELECT id FROM producers WHERE user_id='other'").get().id;
 assert.equal((await f.call('/api/account/delete','POST',{confirmation:'DELETE'},'other')).status,200);
 const comments=(await f.call('/api/tracks/one/comments')).body.comments;
 assert.equal(comments.find(x=>x.id==='root').name,'탈퇴한 회원');
 assert.equal(comments.find(x=>x.id==='root').profile_id,null);
 assert.equal(comments.find(x=>x.id==='reply').parent_id,'root');
 assert.doesNotMatch(JSON.stringify(comments),/personal original/);
 const path='/api/dm/'+pid;
 const room=await f.call(path);assert.equal(room.status,200);assert.equal(room.body.peer.withdrawn,true);
 assert.equal(room.body.messages[0].body,'삭제된 메시지입니다.');assert.ok(!room.body.messages[0].image_id);
 assert.equal(room.body.messages[1].body,'my reply');assert.equal(room.body.messages[1].image_id,'incoming');
 assert.equal((await f.call('/api/dm')).body.conversations.find(c=>c.id===pid).withdrawn,true);
 assert.equal((await f.call(path,'POST',{body:'new',request_id:crypto.randomUUID()})).status,404);
 assert.equal((await f.call(path+'/images','PUT',{})).status,404);
 assert.equal((await f.call('/api/producers/'+pid)).status,404);
 assert.equal((await f.call('/api/producers/'+pid+'/preview')).status,404);
 assert.equal((await f.call(path,'DELETE')).status,200);
 assert.ok(!(await f.call('/api/dm')).body.conversations.some(c=>c.id===pid));
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM payout_accounts').get().n,1);
 assert.equal(f.sql.prepare('SELECT SUM(amount_mw) amount FROM diamond_ledger').get().amount,3000);
 assert.doesNotMatch(f.sql.prepare('SELECT targets FROM account_file_deletions').get().targets,/preserved.webp/);
 assert.deepEqual(f.sql.prepare('PRAGMA foreign_key_check').all(),[]);
});

test('legacy account deletion leaves orphan replies visible and actor snapshots blind',async t=>{
 const f=await fixture(t);await f.call('/api/me/profile','PUT',{name:'Old nickname'},'other');
 const fan='/api/artists/artist/fanpage/posts';const post=await f.call(fan,'POST',{kind:'lounge',body:'old private fan text',request_id:'legacy-fan'},'other');assert.equal(post.status,201);
 const thread=(await f.call(fan,'POST',{body:'active thread',request_id:'active-fan'})).body.id;
 await f.call(fan,'POST',{body:'old private reply',parent_id:thread,request_id:'legacy-reply'},'other');
 f.sql.exec(`UPDATE users SET provider='deleted' WHERE id='other';
  INSERT INTO comments(id,track_id,user_id,parent_id,body,created) VALUES('orphan','one','owner','missing-root','still here',1);
  INSERT INTO activity_notifications(id,recipient,actor_id,kind,target,source_title,detail,created) VALUES('legacy','owner',NULL,'comment','one','personal title','quoted private text',1)`);
 const c=(await f.call('/api/tracks/one/comments')).body.comments.find(x=>x.id==='orphan');
 assert.equal(c.parent_id,null);assert.equal(c.body,'still here');
 const n=(await f.call('/api/notifications')).body.items.find(x=>x.id==='legacy');
 assert.equal(n.actor_name,'탈퇴한 회원');assert.equal(n.actor_profile_id,null);
 assert.equal((await f.call(fan+'/'+post.body.id)).status,404);
 assert.deepEqual((await f.call(fan)).body.items.map(p=>[p.id,p.replies]),[[thread,0]]);
 assert.deepEqual((await f.call(fan+'/'+thread+'/replies')).body,{items:[],next:null,parent_replies:0});
 assert.doesNotMatch(JSON.stringify(n),/personal title|quoted private text/);
});

test('a block hides content and prevents messages in both directions, and can be undone',async t=>{
 const f=await fixture(t);const other=(await f.call('/api/me/profile','PUT',{name:'Second'},'other')).body.profile.id;
 assert.equal((await f.call('/api/blocks/owner','PUT',{},'other')).status,200);
 for(const [sender,target] of [['owner',other],['other','producer']]){
  assert.equal((await f.call(`/api/dm/${target}`,'POST',{body:'hello',request_id:'unique-request-123'},sender)).status,403);
  assert.equal((await f.call(`/api/dm/${target}`,'GET',null,sender)).status,403);
 }
 assert.equal((await f.call('/api/catalog','GET',null,'other')).body.tracks.length,0);
 assert.equal((await f.call('/api/tracks/one','GET',null,'other')).status,200);
 assert.equal((await f.call('/api/blocks','GET',null,'other')).body.blocks[0].id,'owner');
 assert.equal((await f.call('/api/blocks/owner','DELETE',{},'other')).status,200);
 assert.equal((await f.call('/api/catalog','GET',null,'other')).body.tracks.length,3);
});
test('blocked crew messages are excluded before pagination',async t=>{
 const f=await fixture(t);await f.call('/api/me/profile','PUT',{name:'Second'},'other');
 const cid=(await f.call('/api/crews','POST',{name:'Safe room'})).body.crew.id;
 await f.call(`/api/crews/${cid}/join`,'POST',{},'other');
 await f.call(`/api/crews/${cid}/messages`,'POST',{body:'hidden message',request_id:'crew-message-12345'});
 await f.call('/api/blocks/owner','PUT',{},'other');
 const r=await f.call(`/api/crews/${cid}/messages`,'GET',null,'other');assert.equal(r.status,200);assert.ok(r.body.messages.every(m=>m.user_id!=='owner'));
});
test('Apple revocation tokens are encrypted and bound to the account',async t=>{
 const f=await fixture(t),env={DB:f.DB,AUTH_PEPPER:'test-pepper',APPLE_CLIENT_ID:'client',APPLE_CLIENT_SECRET:'secret'};
 await rememberAppleToken(env,'owner','private-refresh-token');
 const saved=f.sql.prepare("SELECT cipher FROM apple_login_tokens WHERE user_id='owner'").get().cipher;assert.ok(!saved.includes('private-refresh-token'));
 t.mock.method(globalThis,'fetch',async (url,options)=>{assert.equal(url,'https://appleid.apple.com/auth/revoke');assert.equal(options.body.get('token'),'private-refresh-token');return new Response('',{status:200});});
 await revokeAppleLogin(env,'owner');
 f.sql.prepare('INSERT INTO apple_login_tokens VALUES(?,?)').run('other',saved);
 await assert.rejects(revokeAppleLogin(env,'other'));
});
test('missing Apple refresh authorization preserves the account and asks for login again',async t=>{
 const f=await fixture(t);f.sql.exec("UPDATE users SET provider='apple' WHERE id='owner'");
 const r=await f.call('/api/account/delete','POST',{confirmation:'DELETE'});assert.equal(r.status,409);
 assert.equal(f.sql.prepare("SELECT provider FROM users WHERE id='owner'").get().provider,'apple');
});
test('file cleanup retries failure and repeats after in-flight uploads can finish',async t=>{
 const f=await fixture(t),keys=new Set(['images/producer/producer/image','images/producer/producer-other/keep']);let unavailable=true;
 const env={DB:f.DB,BUCKET:{async list({prefix}){if(unavailable)throw Error('offline');return {objects:[...keys].filter(k=>k.startsWith(prefix)).map(key=>({key})),truncated:false};},async delete(items){for(const key of Array.isArray(items)?items:[items])keys.delete(key);}}};
 f.sql.prepare('INSERT INTO account_file_deletions VALUES(?,?,0,0)').run('job',JSON.stringify([{prefix:'images/producer/producer/'}]));
 await drainDeletedFiles(env);assert.equal(keys.size,2);assert.equal(f.sql.prepare('SELECT pass FROM account_file_deletions').get().pass,0);
 unavailable=false;f.sql.exec('UPDATE account_file_deletions SET ready_at=0');await drainDeletedFiles(env);assert.equal(keys.size,1);assert.equal(f.sql.prepare('SELECT pass FROM account_file_deletions').get().pass,1);
 keys.add('images/producer/producer/late');f.sql.exec('UPDATE account_file_deletions SET ready_at=0');await drainDeletedFiles(env);assert.equal(keys.size,1);assert.equal(f.sql.prepare('SELECT count(*) n FROM account_file_deletions').get().n,0);
});
