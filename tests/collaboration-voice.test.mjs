import test from 'node:test';
import assert from 'node:assert/strict';
import {castingFixture} from './dubbing-casting-fixtures.mjs';
import {drainDeletedFiles} from '../server/account-safety.js';
import {voiceConsentVersion as version} from '../server/voice-consent.js';
import worker from '../server/index.js';

const optIn={collaboration_voice_consent:version};
const withdraw=(f,user)=>f.call('/api/account/delete','POST',{confirmation:'DELETE'},user);
const grant=(f,kind,id,user,v=version)=>f.call('/api/collaborations/'+kind+'/'+id+'/voice-consent','PUT',{version:v},user);
const history=async(f,id,user)=>(await f.call('/api/me/works','GET',null,user)).body.items.find(w=>w.id===id);
const media=(f,path,user)=>worker.fetch(new Request('https://aifect.test'+path,{headers:{cookie:'aifect_session='+user}}),f.env,{waitUntil(p){p.catch(()=>{});}});
function blind(person){
 assert.deepEqual([person.name,person.user_id,person.profile_id,person.public_id,person.image_version,person.withdrawn],['탈퇴한 회원',null,null,null,'',true]);
}

for(const allowed of [false,true])test('exact legacy duet permission after a singer leaves '+allowed,async t=>{
 const f=await castingFixture(t,2);
 f.sql.exec("UPDATE tracks SET karaoke_at=1,duration=20,lyrics='공동 공연' WHERE id='one'; INSERT INTO karaoke_jobs(track_id,id,state,mr_ready,words,words_state,created,updated) VALUES('one','job','ready',1,'[]','ready',0,0)");
 const body={original_id:'one',extension:'wav',bytes:128,own_voice:true,rights:true,cover_mode:'duet',duet_slot:'first',duet_consent:true};
 assert.equal((await f.call('/api/covers','POST',body,'actor2')).status,400);
 async function publish(user,extra={}){
  const r=await f.call('/api/covers','POST',{...body,...optIn,...extra},user);assert.equal(r.status,201,JSON.stringify(r.body));
  f.sql.prepare("UPDATE tracks SET status='published' WHERE id=?").run(r.body.id);
  await f.env.BUCKET.put('stream/'+r.body.id+'.m4a',new Uint8Array(128));return r.body.id;
 }
 const first=await publish('actor2'),join={duet_slot:'second',duet_parent_id:first};
 const id=await publish('actor3',join),other=await publish('actor4',join);
 const legacy=(await f.call('/api/covers','POST',{...body,...optIn},'actor2')).body.id;
 await f.env.BUCKET.put('original/'+legacy+'.wav',new Uint8Array(128));
 f.sql.exec("DELETE FROM collaboration_voice_consents WHERE user_id='actor2'");
 assert.equal((await f.call('/api/uploads/'+legacy+'/complete','POST',{},'actor2')).status,400);
 const detail=(await f.call('/api/tracks/'+id,'GET',null,'actor2')).body.track;
 assert.deepEqual(detail.collaboration.participants.map(p=>p.roles),[['파트 A'],['파트 B']]);
 assert.equal(detail.collaboration.can_consent,true);
 assert.equal((await grant(f,'duet',id,'actor6')).status,403);assert.equal((await grant(f,'duet',id,'actor2','stale')).status,400);
 if(allowed){for(let i=0;i<2;i++)assert.equal((await grant(f,'duet',id,'actor2')).status,200);}
 f.sql.prepare("INSERT INTO likes(user_id,track_id,created) VALUES('actor5',?,0)").run(id);
 const d=await withdraw(f,'actor2');assert.equal(d.status,200,JSON.stringify(d.body));
 assert.equal((await f.call('/api/duets/'+first,'GET',null,'actor3')).status,404);
 assert.equal((await media(f,'/media/'+id+'/stream','actor3')).status,allowed?200:404);
 assert.equal((await media(f,'/media/'+other+'/stream','actor3')).status,404);
 const entry=await history(f,id,'actor3');assert.ok(entry);assert.equal(!!entry.collaboration_unavailable,!allowed);assert.equal(entry.likes,1);
 blind(entry.collaboration.recruiter);assert.equal(entry.collaboration.participants.length,2);
 await drainDeletedFiles(f.env);
 assert.equal(f.env.BUCKET.objects.has('stream/'+id+'.m4a'),allowed);assert.equal(f.env.BUCKET.objects.has('stream/'+other+'.m4a'),false);
});

for(const who of ['unlicensed-voice','approved-voice','director-only'])test('dubbing withdrawal retains actual cast and protects the mix '+who,async t=>{
 const f=await castingFixture(t,3);
 const voice=who!=='director-only',allowed=who!=='unlicensed-voice';
 if(voice)await f.base();
 let id;
 for(const [role,user] of (voice?[]:[['role_1','actor4']]).concat([['role_2','actor2'],['role_3','actor3']])){
  const d=await f.draft(role,user,id);
  assert.equal(await history(f,d.pid,user),undefined);
  assert.equal((await f.submit(d.pid,role,user,d.rev,{collaboration_voice_consent:null})).status,400);
  const r=await f.submit(d.pid,role,user,d.rev);assert.equal(r.status,200,JSON.stringify(r.body));id=r.body.casting.combinationId;
 }
 const detail=(await f.call('/api/dubbing/projects/'+id,'GET',null,'actor3')).body.project;
 assert.deepEqual(detail.collaboration.participants.map(p=>p.roles),[['지훈'],['서연'],['의사']]);
 assert.equal(detail.collaboration.participants.some(p=>p.recruiter),voice);
 assert.equal((await history(f,id,'actor2')).id,id);assert.equal((await history(f,id,'actor3')).id,id);
 const code=f.sql.prepare("SELECT code FROM public_profile_ids WHERE user_id='actor3'").get().code;
 assert.ok((await f.call('/api/members/'+code,'GET',null,'actor6')).body.dubbings.some(w=>w.id===id));
 f.sql.prepare("DELETE FROM collaboration_voice_consents WHERE work_id=? AND user_id='owner'").run(id);
 const p=f.sql.prepare('SELECT owner_id,script_key FROM dubbing_projects WHERE id=?').get(id),key='dubbing/'+p.owner_id+'/'+id+'/final/testjob-aac.m4a';
 f.sql.prepare("INSERT INTO dubbing_final_jobs(id,project_id,script_key,manifest_json,state,output_key,created,updated) VALUES('testjob',?,?,'{}','ready',?,0,0)").run(id,p.script_key,key);
 await f.env.BUCKET.put(key,new Uint8Array(128));
 f.sql.prepare("INSERT INTO dubbing_plays(project_id,request_id,started) VALUES(?,'historic',0)").run(id);
 assert.equal((await grant(f,'dubbing',id,'actor6')).status,403);
 if(who==='approved-voice')assert.equal((await grant(f,'dubbing',id,'owner')).status,200);
 if(!voice)assert.equal((await grant(f,'dubbing',id,'owner')).status,403);
 const d=await withdraw(f,'owner');assert.equal(d.status,200,JSON.stringify(d.body));
 assert.equal((await f.call('/api/dubbing/casting/'+f.root,'GET',null,'actor3')).status,404);
 const entry=await history(f,id,'actor3');assert.ok(entry);assert.equal(!!entry.collaboration_unavailable,!allowed);assert.equal(entry.plays,1);
 const credits=entry.collaboration;blind(credits.recruiter);assert.equal(credits.participants.length,3);
 assert.deepEqual(credits.participants.filter(p=>p.withdrawn).map(p=>p.roles),voice?[['지훈']]:[]);
 assert.equal((await media(f,'/api/dubbing/projects/'+id+'/final','actor6')).status,allowed?200:404);
 assert.equal((await f.call('/api/dubbing/casting/'+id+'/lines','GET',null,'actor3')).status,404);
 await drainDeletedFiles(f.env);assert.equal(f.env.BUCKET.objects.has(key),allowed);
 assert.deepEqual(f.sql.prepare('PRAGMA foreign_key_check').all(),[]);
});
