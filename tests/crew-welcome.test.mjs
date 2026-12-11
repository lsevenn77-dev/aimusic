import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './fixture.mjs';

async function setup(t){
 const f=await fixture(t);
 assert.equal((await f.call('/api/me/profile','PUT',{name:'Moon'},'other')).status,200);
 const crew=(await f.call('/api/crews','POST',{name:'Welcome room'})).body.crew.id;
 const room='/api/crews/'+crew,chat=room+'/messages';
 const history=async(user='owner',suffix='')=>(await f.call(chat+suffix,'GET',null,user)).body;
 const join=async()=>{
  assert.equal((await f.call(room+'/join','POST',{},'other')).status,200);
  return (await history('other')).messages.find(m=>m.kind==='system');
 };
 const send=(notice,user='owner')=>f.call(chat,'POST',{welcome_join_id:notice,body:'client supplied',request_id:crypto.randomUUID()},user);
 return {...f,crew,room,chat,history,join,send};
}

test('crew welcomes are normal messages and only one session can send per account and join',async t=>{
 const f=await setup(t);
 const before=(await f.call(f.chat,'POST',{body:'Earlier chat',request_id:crypto.randomUUID()})).body.message;
 const join=await f.join();
 assert.equal(join.body,'Moon님이 크루에 참여하였습니다.');
 const newcomer=await f.history('other');
 assert.deepEqual(newcomer.welcome_actions,[]);
 assert.deepEqual(newcomer.messages.map(m=>m.id),[join.id]);
 assert.equal((await f.send(join.id,'other')).status,409);
 assert.equal((await f.send(before.id)).status,409);
 const start=await f.history();
 assert.deepEqual(start.welcome_actions,[{join_id:join.id,expires_at:newcomer.membership.joined+86400}]);

 const responses=await Promise.all([f.send(join.id),f.send(join.id),f.send(join.id)]);
 assert.deepEqual(responses.map(r=>r.status).sort(),[201,409,409]);
 const {message}=responses.find(r=>r.status===201).body;
 assert.equal(message.body,'Moon님, 크루 가입을 환영합니다! 🎉');
 assert.equal(message.kind,'message');
 assert.equal(message.role,'owner');
 assert.equal(message.image_id,null);
 assert.deepEqual((await f.history()).welcome_actions,[]);
 const incremental=await f.history('owner','?after='+join.sequence);
 assert.deepEqual(incremental.welcome_actions,[]);
 assert.deepEqual(incremental.messages.map(m=>m.id),[message.id]);
 assert.equal((await f.send(join.id)).status,409);
 assert.deepEqual((await f.history('other')).messages.map(m=>m.id),[join.id,message.id]);
 const push=f.sql.prepare('SELECT recipient,kind,target FROM push_outbox WHERE id=?').all('crew:'+message.id+':other');
 assert.deepEqual(push.map(p=>[p.recipient,p.kind,p.target]),[['other','crew',f.crew]]);
});

test('older join notices work within 24 hours, and current membership and visibility are enforced on every send',async t=>{
 const f=await setup(t);
 const first=await f.join();
 f.sql.prepare("UPDATE crew_messages SET body='문 (Moon)님이 크루에 참여했습니다. 인사를 나눠 보세요.' WHERE id=?").run(first.id);
 const chat=await f.history('owner','?after='+first.sequence);
 assert.equal(chat.messages.length,0);
 assert.deepEqual(chat.welcome_actions.map(a=>a.join_id),[first.id]);
 assert.equal((await f.history()).messages.find(m=>m.id===first.id).display_body,'문 (Moon)님이 크루에 참여하였습니다.');
 f.sql.prepare("INSERT INTO user_blocks(user_id,blocked_id,created) VALUES('other','owner',0)").run();
 assert.deepEqual((await f.history()).welcome_actions,[]);
 assert.equal((await f.send(first.id)).status,409);
 f.sql.exec('DELETE FROM user_blocks');
 assert.equal((await f.send(first.id)).status,201);

 assert.equal((await f.call(f.room+'/leave','POST',{},'other')).status,200);
 assert.deepEqual((await f.history()).welcome_actions,[]);
 const second=await f.join();
 assert.notEqual(first.id,second.id);
 assert.deepEqual((await f.history()).welcome_actions.map(a=>a.join_id),[second.id]);
 assert.equal((await f.send(first.id)).status,409);

 assert.equal((await f.call(f.room+'/leave','POST',{},'other')).status,200);
 assert.equal((await f.send(second.id)).status,409);
 const third=await f.join();
 f.sql.prepare("UPDATE crew_members SET joined=unixepoch()-86400 WHERE user_id='other'").run();
 assert.deepEqual((await f.history()).welcome_actions,[]);
 assert.equal((await f.send(third.id)).status,409);
});
