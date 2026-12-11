import test from 'node:test';
import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {fixture} from './fixture.mjs';
import worker from '../server/index.js';
import {hash} from '../server/auth.js';
import {dispatchPush} from '../server/push.js';
import {exportPKCS8,generateKeyPair} from 'jose';

const memberAPI='/api/support/inquiries',adminAPI='/api/admin/support/inquiries';
const settings={ADMIN_USER_IDS:'owner,operator'};
const form=()=>({request_id:crypto.randomUUID(),category:'technical',title:'재생 문의',body:'음원이 중간에 멈춥니다.'});
const reply=(action,version)=>({request_id:crypto.randomUUID(),action,version,body:'확인 부탁드립니다.'});

function counts(f){
  return Object.values(f.sql.prepare(
    'SELECT (SELECT count(*) FROM support_inquiries) cases, (SELECT count(*) FROM support_inquiry_messages) messages, '+
    "(SELECT count(*) FROM activity_notifications WHERE target_kind='inquiry') notices, (SELECT count(*) FROM admin_audit WHERE action LIKE 'support:%') audits"
  ).get());
}

test('member receipt, operator response and follow-up share one private thread even after reading both notices',async t=>{
  const f=await fixture(t,settings),body=form();
  body.user_id='owner';
  body.context={page:'song',content_id:'one',error_code:'PLAY_FAILED',error_at:Math.floor(Date.now()/1000),password:'discard-me',url:'https://aifect.test/?token=unused'};
  assert.equal((await f.call(memberAPI,'POST',body,null)).status,401);
  const responses=await Promise.all([f.call(memberAPI,'POST',body,'other'),f.call(memberAPI,'POST',body,'other')]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,201]);
  const id=responses[0].body.id;
  assert.equal(responses[1].body.id,id);
  assert.equal((await f.call(memberAPI,'POST',{...body,body:'changed'},'other')).status,409);
  assert.deepEqual(counts(f),[1,1,2,0]);

  const own=memberAPI+'/'+id,admin=adminAPI+'/'+id;
  assert.equal((await f.call(own,'GET',null,'owner')).status,404);
  assert.equal((await f.call(adminAPI,'GET',null,'other')).status,403);
  assert.equal((await f.call(admin+'/messages','POST',reply('answer',1),'other')).status,403);
  assert.equal((await f.call(own+'/messages','POST',reply('followup',1),'owner')).status,404);
  const saved=(await f.call(admin)).body.inquiry;
  assert.equal(saved.user_id,'other');
  assert.deepEqual(saved.context,{page:'song',content_id:'one',error_code:'PLAY_FAILED',error_at:body.context.error_at});
  assert.equal((await f.call(adminAPI)).body.items[0].source,'pc_web');

  const answer=reply('request',1);
  assert.equal((await f.call(admin+'/messages','POST',answer)).status,201);
  assert.equal((await f.call(admin+'/messages','POST',answer)).status,200);
  assert.equal((await f.call(own+'/messages','POST',reply('followup',2),'other')).status,201);
  const notices=(await f.call('/api/notifications','GET',null,'other')).body.items;
  assert.deepEqual(notices.map(n=>[n.kind,n.source_title,n.detail]).sort(),[
    ['inquiry_answered','1:1 문의 답변이 등록되었습니다.','문의하신 내용에 대한 답변이 등록되었습니다. 내 문의 내역에서 확인해 주세요.'],
    ['inquiry_received','문의가 접수되었습니다.','문의하신 내용을 확인한 후 답변을 안내해 드리겠습니다.']
  ]);
  assert.ok(notices.every(n=>n.available===1&&n.href===(n.kind==='inquiry_answered'?'#support/inquiries/':'#notifications?inquiry=')+id));
  const adminNotices=(await f.call('/api/notifications')).body.items;
  assert.deepEqual(adminNotices.map(n=>n.kind).sort(),['inquiry_followup','inquiry_submitted']);
  assert.ok(adminNotices.every(n=>n.available===1&&n.href==='#notifications?inquiry_admin='+id));
  await f.call('/api/notifications/read','POST',{ids:notices.map(n=>n.id)},'other');
  const detail=(await f.call(own,'GET',null,'other')).body;
  assert.equal(detail.inquiry.status,'followup');
  assert.deepEqual(detail.messages.map(m=>[m.sequence,m.author_role]),[[1,'member'],[2,'operator'],[3,'member']]);
  assert.equal(detail.inquiry.context,undefined);
  assert.deepEqual(counts(f),[1,3,4,1]);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM direct_messages').get().n,0);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM push_outbox').get().n,3);
});

test('two operators replying to the same version produce one answer, audit and notification',async t=>{
  const f=await fixture(t,settings);
  f.sql.prepare('INSERT INTO users(id,email,name,created) VALUES(?,?,?,0)').run('operator','operator@example.test','담당자');
  f.sql.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)').run(await hash('operator'),'operator',Math.floor(Date.now()/1000)+600);
  const id=(await f.call(memberAPI,'POST',form(),'other')).body.id;
  const thread=adminAPI+'/'+id+'/messages';
  const actions=await Promise.all([f.call(thread,'POST',reply('answer',1),'owner'),f.call(thread,'POST',reply('answer',1),'operator')]);
  assert.deepEqual(actions.map(r=>r.status).sort(),[201,409]);
  assert.deepEqual(counts(f),[1,2,4,1]);
  const closed=await f.call(thread,'POST',reply('close',2));
  assert.equal(closed.status,201);
  const own=memberAPI+'/'+id,followup=reply('followup',3);
  assert.equal((await f.call(own,'GET',null,'other')).body.inquiry.status,'closed');
  assert.equal((await f.call(own+'/messages','POST',followup,'owner')).status,404);
  assert.equal((await f.call(thread,'POST',reply('answer',3),'operator')).status,409);
  assert.equal((await f.call(own+'/messages','POST',followup,'other')).status,201);
  assert.equal((await f.call(own+'/messages','POST',followup,'other')).status,200);
  const reopened=(await f.call(own,'GET',null,'other')).body;
  assert.equal(reopened.inquiry.status,'followup');
  assert.deepEqual(reopened.messages.map(m=>m.author_role),['member','operator','operator','member']);
  assert.equal((await f.call(adminAPI+'?summary=1')).body.summary.open,1);
  assert.equal((await f.call(thread,'POST',reply('answer',4),'operator')).status,201);
  assert.equal((await f.call(adminAPI+'?summary=1')).body.summary.open,0);
});

test('evidence is a regenerated private PNG accessible only in the associated inquiry',async t=>{
  const f=await fixture(t,settings),evidence={width:1,height:1,pixels:Buffer.from([1,2,3,255]).toString('base64')};
  for(const invalid of [{...evidence,width:0},{...evidence,width:2049},{...evidence,pixels:'not an image'},{...evidence,pixels:'!!!!!!!!'}]){
    assert.equal((await f.call(memberAPI,'POST',{...form(),evidence:invalid},'other')).status,400);
  }
  assert.deepEqual(counts(f),[0,0,0,0]);
  const created=await f.call(memberAPI,'POST',{...form(),evidence},'other');
  assert.equal(created.status,201);
  const id=created.body.id;
  const {messages}=(await f.call(memberAPI+'/'+id,'GET',null,'other')).body;
  assert.equal(messages[0].has_image,1);
  assert.equal(messages[0].image,undefined);
  const suffix='/'+id+'/image/'+messages[0].id;
  assert.equal((await f.call(memberAPI+suffix,'GET',null,null)).status,401);
  assert.equal((await f.call(memberAPI+suffix,'GET',null,'owner')).status,404);
  assert.equal((await f.call(adminAPI+suffix,'GET',null,'other')).status,403);
  const second=(await f.call(memberAPI,'POST',form(),'other')).body.id;
  assert.equal((await f.call(memberAPI+'/'+second+'/image/'+messages[0].id,'GET',null,'other')).status,404);
  for(const [base,user] of [[memberAPI,'other'],[adminAPI,'owner']]){
    const response=await worker.fetch(new Request('https://aifect.test'+base+suffix,{headers:{Cookie:'aifect_session='+user}}),{...settings,DB:f.DB},{});
    assert.equal(response.status,200);
    assert.equal(response.headers.get('content-type'),'image/png');
    assert.equal(response.headers.get('cache-control'),'private, no-store');
    assert.equal(response.headers.get('x-content-type-options'),'nosniff');
    const png=Buffer.from(await response.arrayBuffer());
    assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[1,1]);
    const idat=png.indexOf('IDAT');
    assert.deepEqual([...inflateSync(png.subarray(idat+4,idat+4+png.readUInt32BE(idat-4)))],[0,1,2,3,255]);
  }
});

test('notification write failure rolls back each complete transaction and the same request can be retried',async t=>{
  const f=await fixture(t,settings),body=form();
  const interrupt=()=>f.sql.exec("CREATE TEMP TRIGGER fail_inquiry_notice BEFORE INSERT ON activity_notifications WHEN NEW.target_kind='inquiry' BEGIN SELECT RAISE(ABORT,'simulated notification failure'); END");
  const resume=()=>f.sql.exec('DROP TRIGGER fail_inquiry_notice');
  interrupt();
  assert.equal((await f.call(memberAPI,'POST',body,'other')).status,500);
  assert.deepEqual(counts(f),[0,0,0,0]);
  resume();
  const id=(await f.call(memberAPI,'POST',body,'other')).body.id;
  const path=adminAPI+'/'+id+'/messages',answer=reply('answer',1);
  interrupt();
  assert.equal((await f.call(path,'POST',answer)).status,500);
  assert.deepEqual(counts(f),[1,1,2,0]);
  const prior=(await f.call(adminAPI+'/'+id)).body.inquiry;
  assert.deepEqual([prior.status,prior.version],['open',1]);
  resume();
  assert.equal((await f.call(path,'POST',answer)).status,201);
  assert.equal((await f.call(path,'POST',answer)).status,200);
  assert.deepEqual(counts(f),[1,2,3,1]);
});

test('inquiry notifications send each committed message once and link to the permitted detail',async t=>{
  const f=await fixture(t,settings),appTokens={owner:'o'.repeat(40),other:'m'.repeat(40)};
  for(const [user,token] of Object.entries(appTokens)){
    assert.equal((await f.call('/api/push/device','PUT',{token,platform:user==='owner'?'android':'ios',account_id:user},user)).status,200);
  }
  const id=(await f.call(memberAPI,'POST',form(),'other')).body.id;
  const admin=adminAPI+'/'+id,own=memberAPI+'/'+id;
  const answer=reply('answer',1);
  assert.equal((await f.call(admin+'/messages','POST',answer)).status,201);
  assert.equal((await f.call(admin+'/messages','POST',answer)).status,200);
  const first=(await f.call(admin)).body.messages.at(-1);
  assert.equal((await f.call(admin+'/manage','POST',{...reply('edit',2),message_id:first.id})).status,200);
  assert.equal((await f.call(own+'/messages','POST',reply('followup',3),'other')).status,201);
  assert.deepEqual((await f.call(adminAPI+'?status=followup&sort=recent')).body.items.map(x=>x.id),[id]);
  assert.equal((await f.call(admin+'/messages','POST',reply('answer',4))).status,201);
  assert.equal((await f.call(adminAPI+'?status=followup')).body.items.length,0);
  assert.equal((await f.call(own,'GET',null,'other')).body.inquiry.status,'answered');
  assert.equal((await f.call('/api/notifications/summary','GET',null,'other')).body.unread,3);

  const {privateKey}=await generateKeyPair('RS256',{extractable:true});
  const env={DB:f.DB,...settings,FCM_SERVICE_ACCOUNT:JSON.stringify({project_id:'aifect-test',client_email:'test@example.test',private_key:await exportPKCS8(privateKey)})};
  const original=globalThis.fetch,delivered=[];
  t.after(()=>{globalThis.fetch=original;});
  globalThis.fetch=async(url,options)=>{
    if(url.includes('oauth2'))return Response.json({access_token:'isolated-test',expires_in:3600});
    delivered.push(JSON.parse(options.body).message);
    return Response.json({});
  };
  await dispatchPush(env);
  await dispatchPush(env);
  assert.equal(delivered.length,4);
  const member=delivered.filter(message=>message.token===appTokens.other);
  const operator=delivered.filter(message=>message.token===appTokens.owner);
  assert.equal(member.length,2);
  assert.ok(member.every(({data,apns})=>data.route==='#support/inquiries/'+id&&data.title==='1:1 문의 답변이 등록되었습니다.'&&data.body===apns.payload.aps.alert.body));
  assert.deepEqual(operator.map(({data})=>data.activity).sort(),['inquiry_followup','inquiry_submitted']);
  assert.ok(operator.every(({data})=>data.route==='#notifications?inquiry_admin='+id));
  const notification='/api/notifications/'+encodeURIComponent(member[0].data.notification_id)+'/open';
  assert.equal((await f.call(notification,'POST',{},'owner')).status,404);
  assert.equal((await f.call(notification,'POST',{},'other')).body.href,'#support/inquiries/'+id);
  assert.equal((await f.call('/api/notifications/summary','GET',null,'other')).body.unread,2);
});
