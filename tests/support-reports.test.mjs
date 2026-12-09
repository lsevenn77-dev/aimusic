import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './fixture.mjs';
import {hash} from '../server/auth.js';
import {options,sampleScript,memoryBucket} from './dubbing-fixtures.mjs';
import worker from '../server/index.js';
import {VoiceRoom} from '../realtime/room.js';

const memberAPI='/api/support/reports';
const adminAPI='/api/admin/support/reports';
const settings={ADMIN_USER_IDS:'operator,second-operator'};
const request=(reason,extra={})=>({request_id:crypto.randomUUID(),type:'track',target_id:'one',reason,...extra});
const selected=(id,version=1)=>({id,version});
const decision=(reports,action,extra={})=>({request_id:crypto.randomUUID(),reports,action,note:'내용을 직접 확인한 검토 결과입니다.',...extra});

async function setup(t,...members){
  const f=await fixture(t,settings);
  for(const id of ['operator',...members]){
    f.sql.prepare('INSERT INTO users(id,email,name,created) VALUES(?,?,?,0)').run(id,id+'@example.test',id.slice(0,12));
    f.sql.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,unixepoch()+3600)').run(await hash(id),id);
  }
  return f;
}
async function submit(f,body,user='other'){
  const result=await f.call(memberAPI,'POST',body,user);
  assert.equal(result.status,201,JSON.stringify(result.body));
  return result.body.id;
}
const decide=(f,body,user='operator')=>f.call(adminAPI+'/decision','POST',body,user);
const read=(f,path,user='operator')=>f.call(path,'GET',null,user);
const current=(f,id)=>f.sql.prepare('SELECT status FROM tracks WHERE id=?').get(id).status;
const receipts=(f,user)=>f.sql.prepare("SELECT kind,target FROM activity_notifications WHERE target_kind='report' AND recipient=? ORDER BY kind,target").all(user).map(n=>[n.kind,n.target]);

test('older apps may leave other comment reports blank while the integrated form still requires details',async t=>{
 const f=await setup(t);
 for(const [cid,body] of [['ios-comment',{reason:'other'}],['android-comment',{reason:'other',details:'',request_id:crypto.randomUUID()}]]){
  f.sql.prepare('INSERT INTO comments(id,track_id,user_id,body,created) VALUES(?,?,?,?,1)').run(cid,'one','owner','검수 댓글');
  assert.equal((await f.call('/api/comments/'+cid+'/report','POST',body,'other')).status,201);
  const count=await read(f,adminAPI+'/group?kind=comment&target='+cid);
  assert.equal(count.body.reports.length,1);assert.equal(count.body.reports[0].reason,'other');
 }
 assert.equal((await f.call(memberAPI,'POST',request('other',{type:'comment',target_id:'ios-comment'}),'other')).status,400);
});
test('one open report per target, reporter and reason; filters and selected closure retain the other pending cases',async t=>{
  const f=await setup(t,'third');
  const quality=request('low_quality');
  const [first,replay]=await Promise.all([f.call(memberAPI,'POST',quality,'other'),f.call(memberAPI,'POST',quality,'other')]);
  assert.deepEqual([first.status,replay.status].sort(),[200,201]);
  const qualityId=first.body.id;
  assert.equal(replay.body.id,qualityId);
  assert.equal((await f.call(memberAPI,'POST',{...quality,reason:'metadata'},'other')).status,409);
  const duplicate=await f.call(memberAPI,'POST',request('low_quality'),'other');
  assert.deepEqual(duplicate.body,{id:qualityId,duplicate:true});
  const playbackId=await submit(f,request('playback'));
  const thirdQuality=await submit(f,request('low_quality'),'third');
  const group=async(query='')=>(await read(f,adminAPI+'?kind=original&q=one'+query)).body.items[0];
  const counters=g=>[g.total,g.reporters,g.pending,g.pending_reporters,g.completed];
  assert.deepEqual(counters(await group()),[3,2,3,2,0]);
  assert.deepEqual(counters(await group('&reason=low_quality')),[2,2,2,2,0]);
  assert.deepEqual((await group('&reason=playback')).reasons.map(r=>[r.reason,r.pending,r.total]),[['playback',1,1]]);
  assert.equal(current(f,'one'),'published');
  assert.deepEqual(receipts(f,'owner'),[]);
  assert.equal((await decide(f,decision([selected(qualityId),selected(playbackId)],'dismissed'))).status,400);
  const close=decision([selected(qualityId),selected(thirdQuality)],'dismissed');
  assert.equal((await decide(f,close)).status,200);
  assert.equal((await decide(f,close)).body.replayed,true);
  assert.deepEqual(counters(await group()),[3,2,1,1,2]);
  assert.deepEqual(counters(await group('&reason=low_quality')),[2,2,0,0,2]);
  assert.equal((await read(f,memberAPI+'/'+playbackId,'other')).body.report.status,'pending');
  const next=await submit(f,request('low_quality'));
  assert.notEqual(next,qualityId);
  assert.deepEqual(counters(await group()),[4,2,2,1,2]);
  assert.deepEqual(receipts(f,'owner'),[]);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM activity_notifications WHERE kind='report_received'").get().n,4);
  assert.deepEqual(receipts(f,'other').filter(([kind])=>kind==='report_resolved'),[['report_resolved',qualityId]]);
  assert.deepEqual(receipts(f,'third').filter(([kind])=>kind==='report_resolved'),[['report_resolved',thirdQuality]]);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM push_outbox').get().n,0);
});

test('source identity, evidence and snapshot stay private through a confirmed action, an appeal and restoration',async t=>{
  const f=await setup(t,'outsider');
  const body=request('privacy',{details:'신고자만 아는 정보',reporter_id:'outsider',owner_id:'outsider',evidence:{width:1,height:1,pixels:'AAAB/w=='}});
  assert.equal((await f.call(memberAPI,'POST',body,null)).status,401);
  assert.equal((await f.call(memberAPI,'POST',body,'owner')).status,400);
  const id=await submit(f,body);
  const detail=memberAPI+'/'+id,group=adminAPI+'/group?kind=original&target=one';
  for(const uid of ['owner','outsider']){
    assert.equal((await read(f,detail,uid)).status,404);
    assert.equal((await read(f,detail+'/image',uid)).status,404);
    assert.equal((await read(f,group,uid)).status,403);
  }
  assert.equal((await read(f,detail,'other')).body.role,'reporter');
  const groupData=(await read(f,group)).body.reports[0];
  assert.deepEqual([groupData.reporter_id,groupData.owner_id,groupData.has_image],['other','owner',true]);
  assert.equal(JSON.parse(groupData.snapshot).title,'one');
  assert.equal((await decide(f,decision([selected(id)],'removed'))).status,400);
  assert.equal((await decide(f,decision([selected(id)],'removed',{confirm:true,note:' '}))).status,400);
  const removal=decision([selected(id)],'removed',{confirm:true});
  assert.equal((await decide(f,removal)).status,200);
  assert.equal(current(f,'one'),'removed');
  const owner=(await read(f,detail,'owner')).body;
  assert.equal(owner.role,'owner');
  assert.deepEqual([owner.report.status,owner.report.decision],['removed',removal.note]);
  assert.ok(!['reporter_id','reporter_name','evidence','body','snapshot','reason','contact'].some(key=>Object.hasOwn(owner.report,key)));
  assert.equal((await read(f,detail+'/image','owner')).status,404);
  assert.equal((await read(f,detail,'outsider')).status,404);
  const appeal={request_id:crypto.randomUUID(),version:owner.report.version,note:'공개 제한을 재검토해 주세요.'};
  assert.equal((await f.call(detail+'/appeal','POST',appeal,'outsider')).status,404);
  assert.equal((await f.call(detail+'/appeal','POST',appeal,'owner')).status,201);
  assert.equal((await f.call(detail+'/appeal','POST',appeal,'owner')).status,200);
  assert.equal(current(f,'one'),'removed');
  assert.equal((await decide(f,decision([selected(id,3)],'restored'))).status,200);
  assert.equal(current(f,'one'),'published');
  const notices=(await read(f,'/api/notifications','owner')).body.items.filter(n=>n.target===id);
  assert.deepEqual(notices.map(n=>n.kind),['report_action','report_action']);
  assert.deepEqual(receipts(f,'other'),[['report_received',id],['report_resolved',id]]);
  assert.ok(notices.every(n=>n.href==='#notifications?report='+id&&n.available===1&&!n.actor_id));
  assert.equal((await read(f,group)).body.history.length,3);
});

test('concurrent decisions notify the reporter once and send a warning only to the owner',async t=>{
  const f=await setup(t,'second-operator');
  const id=await submit(f,request('playback'));
  const attempts=await Promise.all([decide(f,decision([selected(id)],'warning')),decide(f,decision([selected(id)],'dismissed'),'second-operator')]);
  assert.deepEqual(attempts.map(r=>r.status).sort(),[200,409]);
  assert.equal(f.sql.prepare('SELECT version FROM support_reports WHERE id=?').get(id).version,2);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM support_report_events WHERE report_id=?').get(id).n,1);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM admin_audit WHERE action='support:decision'").get().n,1);
  assert.deepEqual(receipts(f,'other'),[['report_received',id],['report_resolved',id]]);
  assert.deepEqual(receipts(f,'owner'),attempts[0].status===200?[['report_action',id]]:[]);
  assert.equal(current(f,'one'),'published');
});

test('comment moderation preserves its text, replies and likes; two independent decisions require two releases',async t=>{
  const f=await setup(t);
  f.sql.exec(`INSERT INTO comments(id,track_id,user_id,body,created) VALUES('c1','one','owner','보존할 원문',1);
    INSERT INTO comments(id,track_id,user_id,parent_id,body,created) VALUES('reply','one','other','c1','답글',2);
    INSERT INTO comment_likes(user_id,comment_id) VALUES('other','c1')`);
  const subject={type:'comment',target_id:'c1'};
  const a=await submit(f,request('abuse',subject)),b=await submit(f,request('spam',subject));
  for(const id of [a,b])assert.equal((await decide(f,decision([selected(id)],'removed',{confirm:true}))).status,200);
  const comment=()=>f.sql.prepare("SELECT body,deleted_at FROM comments WHERE id='c1'").get();
  assert.equal(comment().body,'보존할 원문');
  assert.equal((await decide(f,decision([selected(a,2)],'restored'))).status,200);
  assert.ok(comment().deleted_at>0);
  assert.equal((await decide(f,decision([selected(b,2)],'restored'))).status,200);
  assert.equal(comment().deleted_at,0);
  assert.equal(f.sql.prepare("SELECT parent_id FROM comments WHERE id='reply'").get().parent_id,'c1');
  assert.equal(f.sql.prepare("SELECT count(*) n FROM comment_likes WHERE comment_id='c1'").get().n,1);
});

test('private messages and independent targets require existing access and support only authorized actions',async t=>{
  const f=await setup(t,'outsider');
  f.sql.exec("INSERT INTO direct_messages(id,sender_id,recipient_id,body,request_id,created) VALUES('message','owner','other','해당 메시지의 원문','dm-test-01',1)");
  const report=request('abuse',{type:'dm',target_id:'message'});
  assert.equal((await f.call(memberAPI,'POST',report,'outsider')).status,404);
  assert.equal((await f.call(memberAPI,'POST',{...report,reason:'low_quality'},'other')).status,400);
  const id=await submit(f,report);
  const group=(await read(f,adminAPI+'/group?kind=dm&target=message')).body;
  assert.equal(group.can_restrict,true);
  assert.equal(JSON.parse(group.reports[0].snapshot).excerpt,'해당 메시지의 원문');
  const history=async()=>{const r=await read(f,'/api/dm/producer','other');assert.equal(r.status,200,JSON.stringify(r.body));return r.body.messages.map(m=>m.body);};
  assert.deepEqual(await history(),['해당 메시지의 원문']);
  assert.equal((await decide(f,decision([selected(id)],'removed',{confirm:true}))).status,200);
  assert.deepEqual(await history(),[]);
  assert.equal(f.sql.prepare("SELECT body FROM direct_messages WHERE id='message'").get().body,'해당 메시지의 원문');
  assert.equal((await decide(f,decision([selected(id,2)],'restored'))).status,200);
  assert.deepEqual(await history(),['해당 메시지의 원문']);
  f.sql.exec("INSERT INTO dm_settings(user_id,peer_id,cleared_sequence) SELECT 'other','owner',rowid FROM direct_messages WHERE id='message'");
  assert.equal((await f.call(memberAPI,'POST',request('abuse',{type:'dm',target_id:'message'}),'other')).status,404);
});

test('receipt and owner notice failures roll back the transaction and allow a retry',async t=>{
  const f=await setup(t);
  const interrupt=()=>f.sql.exec("CREATE TEMP TRIGGER fail_report_notice BEFORE INSERT ON activity_notifications WHEN NEW.target_kind='report' BEGIN SELECT RAISE(ABORT,'simulated notification failure'); END");
  const resume=()=>f.sql.exec('DROP TRIGGER fail_report_notice');
  const body=request('copyright');
  interrupt();
  assert.equal((await f.call(memberAPI,'POST',body,'other')).status,500);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM support_reports').get().n,0);
  assert.deepEqual(receipts(f,'other'),[]);
  resume();
  const id=await submit(f,body);
  const remove=decision([selected(id)],'removed',{confirm:true});
  interrupt();
  assert.equal((await decide(f,remove)).status,500);
  assert.equal(current(f,'one'),'published');
  assert.deepEqual(Object.values(f.sql.prepare('SELECT status,version FROM support_reports WHERE id=?').get(id)),['pending',1]);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM support_report_events').get().n,0);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM admin_audit WHERE action='support:decision'").get().n,0);
  assert.deepEqual(receipts(f,'other'),[['report_received',id]]);
  resume();
  assert.equal((await decide(f,remove)).status,200);
  assert.equal((await decide(f,remove)).body.replayed,true);
  assert.deepEqual(receipts(f,'owner'),[['report_action',id]]);
  assert.deepEqual(receipts(f,'other'),[['report_received',id],['report_resolved',id]]);
});

test('current and historic reporter notices acknowledge completion without disclosing the decision',async t=>{
  const f=await setup(t);
  for(const platform of ['android','ios']){
    const device={platform,account_id:'other',token:platform+'-'+crypto.randomUUID()};
    assert.equal((await f.call('/api/push/device','PUT',device,'other')).status,200);
  }
  const past=await submit(f,request('abuse'));
  assert.equal((await decide(f,decision([selected(past)],'dismissed'))).status,200);
  f.sql.prepare(`UPDATE activity_notifications SET id='historic-result',source_title='신고 검토가 완료되었습니다.',detail='기존 안내 본문',created=1,read_at=2
    WHERE target=? AND kind='report_resolved'`).run(past);
  const inbox=async()=>(await read(f,'/api/notifications','other')).body;
  for(const action of ['advice','revision','warning','removed']){
    const id=await submit(f,request('privacy'));
    const before=await inbox();
    const receipt=before.items.find(n=>n.target===id);
    assert.deepEqual([receipt.kind,receipt.source_title,receipt.detail],['report_received','신고가 접수되었습니다.','운영자가 신고 내용을 검토합니다.']);
    const apply=async(kind,version)=>{
      const priorOwnerNotices=receipts(f,'owner').length;
      const result=await decide(f,decision([selected(id,version)],kind,{confirm:true}));
      assert.equal(result.status,200,JSON.stringify(result.body));
      const completions=(await inbox()).items.filter(n=>n.kind==='report_resolved'&&n.target===id);
      assert.equal(completions.length,1);
      const [notice]=completions;
      assert.deepEqual([notice.source_title,notice.detail,notice.href,notice.clickable],['신고 처리가 완료되었습니다.','','',false]);
      const {report}=(await read(f,memberAPI+'/'+id,'other')).body;
      assert.equal(report.status,'processed');
      assert.ok(!Object.hasOwn(report,'decision'));
      assert.equal(receipts(f,'owner').length,priorOwnerNotices+1);
      assert.ok(receipts(f,'owner').some(([notice,target])=>notice==='report_action'&&target===id));
    };
    await apply(action,1);
    if(action==='removed'){
      assert.equal((await f.call(memberAPI+'/'+id+'/appeal','POST',{request_id:crypto.randomUUID(),version:2,note:'이의제기합니다.'},'owner')).status,201);
      await apply('upheld',3);
      await apply('restored',4);
    }
  }
  const old=(await inbox()).items.find(n=>n.id==='historic-result');
  assert.deepEqual([old.source_title,old.detail,old.href,old.clickable,old.read_at],['신고 처리가 완료되었습니다.','','',false,2]);
  assert.equal(f.sql.prepare("SELECT detail FROM activity_notifications WHERE id='historic-result'").get().detail,'기존 안내 본문');
  const opened=(await f.call('/api/notifications/historic-result/open','POST',{},'other')).body;
  assert.equal(opened.href,'');assert.equal(opened.clickable,false);
  await f.drain();
  assert.equal(f.sql.prepare("SELECT count(*) n FROM push_outbox WHERE recipient='other'").get().n,0);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM direct_messages').get().n,0);
  assert.equal(f.sql.prepare('SELECT count(*) n FROM support_inquiry_messages').get().n,0);
});

test('three distinct quality reporters across old and new records enter the existing track review queue without hiding the work',async t=>{
  const f=await setup(t,'third','fourth');
  f.sql.exec("UPDATE tracks SET created=unixepoch(); INSERT INTO track_reports(id,track_id,user_id,reason,created) VALUES('historical-quality','one','other','low_quality',unixepoch())");
  const prior=await f.call(memberAPI,'POST',request('low_quality'),'other');
  assert.equal(prior.body.id,'track:historical-quality');
  await submit(f,request('low_quality'),'third');
  await submit(f,request('metadata'),'third');
  const queue=async()=>(await read(f,'/api/admin/track-review')).body.tracks;
  assert.deepEqual(await queue(),[]);
  const fourth=await submit(f,request('low_quality'),'fourth');
  const candidates=await queue();
  assert.deepEqual(candidates.map(r=>[r.id,r.pending_report_count,r.reasons]),[['one',3,['low_quality']]]);
  assert.equal(current(f,'one'),'published');
  assert.equal((await decide(f,decision([selected(fourth)],'dismissed'))).status,200);
  assert.deepEqual(await queue(),[]);
  const summary=(await read(f,adminAPI+'?reason=low_quality')).body.items[0];
  assert.deepEqual([summary.total,summary.reporters,summary.pending,summary.pending_reporters],[3,3,2,2]);
});

test('restoring a report cannot release a track already restricted independently by music management',async t=>{
  const f=await setup(t);
  const id=await submit(f,request('copyright'));
  assert.equal((await f.call('/api/admin/track-review/one/visibility','POST',{action:'remove',note:'기존 별도 운영 제한'},'operator')).status,200);
  assert.equal(current(f,'one'),'removed');
  const result=await decide(f,decision([selected(id)],'removed',{confirm:true}));
  if(result.status===200){
    assert.equal((await decide(f,decision([selected(id,2)],'restored'))).status,200);
  }else{
    assert.equal(result.status,409);
  }
  assert.equal(current(f,'one'),'removed','신고 해제로 음원관리의 독립 공개 제한까지 해제되었습니다.');
});

test('replaying an acknowledged duplicate request after closure never creates another case or receipt',async t=>{
  const f=await setup(t);
  const id=await submit(f,request('low_quality'));
  const duplicate=request('low_quality');
  const response=await f.call(memberAPI,'POST',duplicate,'other');
  assert.equal(response.status,200);
  assert.equal(response.body.id,id);
  assert.equal((await decide(f,decision([selected(id)],'dismissed'))).status,200);
  const retry=await f.call(memberAPI,'POST',duplicate,'other');
  assert.equal(retry.status,200);
  assert.equal(retry.body.id,id);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM activity_notifications WHERE kind='report_received'").get().n,1);
  const fresh=await submit(f,request('low_quality'));
  assert.notEqual(fresh,id);
});

test('four music surfaces resolve their own IDs; limiting and restoring a completed duet preserves its source, partner and sibling cover',async t=>{
  const f=await setup(t);
  f.sql.exec(`UPDATE tracks SET karaoke_at=1 WHERE id='one';
    UPDATE tracks SET kind='cover',original_id='one',cover_mode='solo' WHERE id='two';
    UPDATE tracks SET kind='cover',original_id='one',cover_mode='duet',duet_open=1 WHERE id='three';
    UPDATE tracks SET kind='cover',original_id='one',cover_mode='duet',duet_parent_id='three',status='published' WHERE id='hidden';
    INSERT INTO likes(user_id,track_id,created) VALUES('other','hidden',1)`);
  assert.equal((await f.call(memberAPI,'POST',request('low_quality',{type:'original',target_id:'hidden'}),'other')).status,400);
  const ids=new Map();
  for(const [target_id,kind] of [['one','original'],['two','solo_cover'],['three','duet_wait'],['hidden','duet_cover']]){
    const id=await submit(f,request('low_quality',{target_id}));
    ids.set(kind,id);
    const group=(await read(f,adminAPI+'/group?kind='+kind+'&target='+target_id)).body;
    assert.deepEqual(group.reports.map(r=>[r.id,r.target_kind,r.target_id]),[[id,kind,target_id]]);
  }
  const duet=ids.get('duet_cover');
  assert.equal((await decide(f,decision([selected(duet)],'removed',{confirm:true}))).status,200);
  for(const tid of ['one','two','three'])assert.equal((await read(f,'/api/tracks/'+tid,'other')).status,200);
  assert.equal((await read(f,'/api/tracks/hidden','other')).status,404);
  assert.equal((await f.call('/api/playback/hidden','POST',{},'other')).status,404);
  assert.equal((await decide(f,decision([selected(duet,2)],'restored'))).status,200);
  assert.equal((await read(f,'/api/tracks/hidden','other')).status,200);
  assert.equal(f.sql.prepare("SELECT count(*) n FROM likes WHERE track_id='hidden'").get().n,1);
});

test('reporting from a followers-only room uses the participant permissions that opened the room',async t=>{
  const f=await fixture(t,{VOICE_SERVICE_URL:'https://rooms.example.test',VOICE_BRIDGE_SECRET:'fixture-voice-bridge-only-1234567890'});
  f.sql.exec("INSERT INTO follows(user_id,kind,target_id,created) VALUES('other','producer','producer',1)");
  const config={id:'room-qa',title:'팔로워 방',host_id:'owner',visibility:'followers',mode:'talk'};
  const members={other:{id:'other',name:'신고자',expires:Date.now()+60000},owner:{id:'owner',name:'방장',expires:Date.now()+60000}};
  const room={data:{config,members,bans:{}}};
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    assert.equal(new URL(url).href,'https://rooms.example.test/rooms/room-qa/state');
    const {actor}=JSON.parse(init.body);
    try{
      VoiceRoom.prototype.access.call(room,actor,true);
      VoiceRoom.prototype.member.call(room,actor);
    }catch(error){return Response.json({error:error.message},{status:error.status});}
    return Response.json({self:actor.id,room:config,members:Object.values(members),chat:[
      {id:'visible',user_id:'owner',body:'선택된 채팅'},
      {id:'adjacent',user_id:'owner',body:'선택하지 않은 다른 채팅'}
    ]});
  });
  const id=await submit(f,request('abuse',{type:'room_chat',target_id:'visible',room_id:config.id}));
  const row=f.sql.prepare('SELECT target_id,snapshot FROM support_reports WHERE id=?').get(id);
  assert.equal(row.target_id,config.id+':visible');
  assert.equal(JSON.parse(row.snapshot).excerpt,'선택된 채팅');
  assert.ok(!row.snapshot.includes('선택하지 않은 다른 채팅'));
  assert.equal((await f.call(memberAPI,'POST',request('abuse',{type:'room_chat',target_id:'earlier-unseen',room_id:config.id}),'other')).status,404);
});

test('a reporter receives a private evidence request in one existing inquiry thread',async t=>{
 const f=await setup(t,'outsider'),id=await submit(f,request('copyright'));
 const path=adminAPI+'/'+id+'/request-evidence';
 const body={request_id:crypto.randomUUID(),note:'권리 확인 자료를 첨부해 주세요.',version:1};
 assert.equal((await f.call(path,'POST',body,'other')).status,403);
 const created=await f.call(path,'POST',body,'operator');
 assert.equal(created.status,201,JSON.stringify(created.body));const thread=created.body.id;
 assert.equal((await f.call(path,'POST',body,'operator')).body.replayed,true);
 assert.equal((await read(f,memberAPI+'/'+id,'other')).body.evidence_inquiry,thread);
 assert.equal((await read(f,'/api/support/inquiries/'+thread,'owner')).status,404);
 const response=await f.call('/api/support/inquiries/'+thread+'/messages','POST',{request_id:crypto.randomUUID(),body:'요청하신 자료입니다.',version:1},'other');
 assert.equal(response.status,201,JSON.stringify(response.body));
 assert.equal((await read(f,'/api/admin/support/inquiries/'+thread)).body.messages.length,2);
 assert.equal(f.sql.prepare('SELECT status FROM support_reports WHERE id=?').get(id).status,'pending');
 assert.equal(f.sql.prepare("SELECT count(*) n FROM activity_notifications WHERE target=? AND recipient='other'").get(thread).n,1);
 assert.equal(receipts(f,'owner').length,0);
});

test('public playlists, gallery images, fan posts and crew notices can be hidden and restored without altering their source rows',async t=>{
 const f=await setup(t);
 f.sql.exec(`INSERT INTO playlists(id,user_id,name,is_public,created,name_key) VALUES('selected','owner','선택한 목록',1,1,'selected');
 INSERT INTO artist_photos VALUES('ap','artist','v','image/webp',1);
 INSERT INTO profile_photos VALUES('pp','producer','v','image/webp',1);
 INSERT INTO artist_fan_posts(id,artist_id,user_id,kind,body,request_id,created) VALUES('fp','artist','owner','lounge','원래 본문','original-request',1);
 INSERT INTO crews(id,owner_id,name,created) VALUES('c','owner','검수 크루',1);
 INSERT INTO crew_members(crew_id,user_id,role,joined) VALUES('c','owner','owner',1),('c','other','member',1);
 INSERT INTO crew_messages(id,crew_id,user_id,body,request_id,created) VALUES('cm','c','owner','원래 채팅','old-crew-message',2);
 INSERT INTO crew_notices(id,crew_id,author_id,editor_id,title,body,created,updated) VALUES('cn','c','owner','owner','공지 제목','보존될 내용',1,1);`);
 const cases=[
  ['playlist','selected','/api/playlists/selected',v=>v.status===200],
  ['artist_photo','ap','/api/artists/artist/gallery',v=>v.body.photos.some(x=>x.id==='ap')],
  ['profile_photo','pp','/api/producers/producer/gallery',v=>v.body.photos.some(x=>x.id==='pp')],
  ['fan_post','fp','/api/artists/artist/fanpage/posts/fp',v=>v.body.post?.body==='원래 본문'],
  ['crew_message','cm','/api/crews/c/messages',v=>v.body.messages.some(x=>x.id==='cm')],
  ['crew_notice','cn','/api/crews/c/notices',v=>v.body.items.some(x=>x.id==='cn')]
 ];
 for(const [kind,target,url,visible] of cases){
  const id=await submit(f,request('privacy',{type:kind,target_id:target}));
  assert.ok(visible(await read(f,url,'other')),kind+' visible while pending');
  const hide=await decide(f,decision([selected(id)],'removed',{confirm:true}));assert.equal(hide.status,200,JSON.stringify(hide.body));
  assert.equal(!!visible(await read(f,url,'other')),false,kind+' restricted');
  assert.equal((await decide(f,decision([selected(id,2)],'restored'))).status,200);
  assert.ok(visible(await read(f,url,'other')),kind+' restored');
 }
});

test('old and shared forms honor one open reason and create exactly one inbox receipt for its reporter',async t=>{
 const f=await setup(t);
 const old='/api/tracks/one/report',body={reason:'low_quality'};
 const all=await Promise.all([f.call(old,'POST',body,'other'),f.call(memberAPI,'POST',request('low_quality'),'other')]);
 assert.deepEqual(all.map(r=>r.status).sort(),[200,201]);
 const group=await read(f,adminAPI+'/group?kind=original&target=one');
 assert.equal(group.body.reports.length,1);
 const id=group.body.reports[0].id;
 assert.equal((await decide(f,decision([selected(id)],'dismissed'))).status,200);
 assert.equal((await f.call(old,'POST',body,'other')).status,201);
 assert.equal(receipts(f,'other').filter(n=>n[0]==='report_received').length,2);
 const feed=await read(f,'/api/notifications','other');
 assert.ok(feed.body.items.filter(n=>n.target_kind==='report').every(n=>n.actor_name==='AIFECT'));
});

test('dubbing script and final restrictions preserve the other work and its audio',async t=>{
 const bucket=memoryBucket(),env={DUBBING_ENABLED:'true',ADMIN_USER_IDS:'owner',BUCKET:bucket};
 const f=await fixture(t,env),script=sampleScript(),root=crypto.randomUUID(),final=crypto.randomUUID();
 for(const id of [root,final]){
  const created=await f.call('/api/dubbing/projects','POST',{id,options,script});
  assert.equal(created.status,201,JSON.stringify(created.body));
 }
 f.sql.prepare("UPDATE dubbing_projects SET visibility='public',state='recruiting' WHERE id=?").run(root);
 f.sql.prepare("UPDATE dubbing_projects SET root_id=?,visibility='public',state='complete' WHERE id=?").run(root,final);
 const key=f.sql.prepare('SELECT script_key FROM dubbing_projects WHERE id=?').get(final).script_key;
 for(const [role,user] of [['role_1','owner'],['role_2','other']])
  f.sql.prepare("INSERT INTO dubbing_recordings(id,project_id,role_id,user_id,script_key,state,write_token,created,updated) VALUES(?,?,?,?,?,'submitted','test',1,1)").run(crypto.randomUUID(),final,role,user,key);
 f.sql.prepare("INSERT INTO dubbing_final_jobs(id,project_id,script_key,state,manifest_json,output_key,created,updated) VALUES(?,?,?,'ready','{}','verified-final.aac',1,1)").run(crypto.randomUUID(),final,key);
 await bucket.put('verified-final.aac',new Uint8Array([1,2,3]));
 const path='/api/dubbing/projects/',post=type=>submit(f,request('copyright',{type,target_id:final}));
 const scriptCase=await post('dub_script'),finalCase=await post('dub_final');
 const decideAsOwner=(id,action,v)=>decide(f,decision([selected(id,v)],action,{confirm:true}),'owner');
 const audio=()=>worker.fetch(new Request('https://aifect.test'+path+final+'/final',{method:'HEAD'}),{...env,DB:f.DB});
 const open=async id=>read(f,path+id,'other');
 assert.equal((await read(f,memberAPI+'/'+scriptCase,'other')).body.report.target_id,root);
 assert.equal((await audio()).status,200);
 assert.equal((await decideAsOwner(scriptCase,'removed',1)).status,200);
 assert.equal((await open(root)).status,404);
 const published=(await open(final)).body.project;
 assert.equal(published.scriptAvailable,false);
 assert.deepEqual(published.script.lines,[]);
 assert.equal((await audio()).status,200);
 assert.ok((await read(f,'/api/dubbing/projects?tab=complete','other')).body.projects.some(p=>p.id===final));
 assert.equal((await read(f,'/api/dubbing/casting/'+final+'/lines','other')).status,404);
 assert.equal((await decideAsOwner(scriptCase,'restored',2)).status,200);
 assert.equal((await open(root)).body.project.script.lines[0].text,script.lines[0].text);
 assert.equal((await decideAsOwner(finalCase,'removed',1)).status,200);
 assert.equal((await audio()).status,404);
 assert.equal((await open(final)).status,404);
 assert.equal((await open(root)).status,200);
 assert.ok(!(await read(f,'/api/dubbing/projects?tab=complete','other')).body.projects.some(p=>p.id===final));
 assert.equal((await decideAsOwner(finalCase,'restored',2)).status,200);
 assert.equal((await audio()).status,200);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM dubbing_recordings WHERE project_id=?').get(final).n,2);
});

test('account removal keeps pre-integration comment reports when the original comment is deleted',async t=>{
 const f=await setup(t);
 f.sql.exec(`INSERT INTO comments(id,track_id,user_id,body,created) VALUES('archived-comment','one','owner','이전 댓글',1);
  INSERT INTO comment_reports(id,comment_id,user_id,reason,body_snapshot,created) VALUES('historical','archived-comment','other','abuse','접수 당시 댓글',2)`);
 const removed=await f.call('/api/account/delete','POST',{confirmation:'DELETE'},'owner');
 assert.equal(removed.status,200,JSON.stringify(removed.body));
 assert.equal(f.sql.prepare("SELECT count(*) n FROM comment_reports WHERE id='historical'").get().n,0);
 const g=await read(f,adminAPI+'/group?kind=comment&target=archived-comment');
 assert.equal(g.body.reports[0].id,'comment:historical');
 assert.equal(g.body.reports[0].status,'pending');
 assert.deepEqual(JSON.parse(g.body.reports[0].snapshot),{});
 assert.equal(g.body.reports[0].body,'');
 assert.equal((await decide(f,decision([selected('comment:historical')],'dismissed'))).status,200);
});
