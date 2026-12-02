import {rows,query,now,fail,json} from './db.js';
import {requireUser} from './auth.js';
import {voiceConsentVersion,hasVoiceConsentSQL} from './voice-consent.js';
import {published} from './catalog.js';
import {publicNameSQL} from './identity.js';
import {dubbingPartSQL,assertDubbingPublic} from './dubbing-access.js';

// An invitation, claim or saved draft alone is never a performance credit.
const creditsSQL=(kind,marks)=>kind==='duet'?`WITH works AS (
 SELECT t.id,t.user_id,first.id invitation,first.user_id recruiter FROM tracks t JOIN tracks first ON first.id=t.duet_parent_id
 WHERE t.id IN (${marks}) AND t.cover_mode='duet' AND t.duet_open=0 AND t.status IN ('published','hidden')
), credits AS (
 SELECT id,invitation recording_id,recruiter user_id,1 recruiter,'파트 A' role,0 position FROM works
 UNION ALL SELECT id,id,user_id,0,'파트 B',1 FROM works
)`:`WITH works AS (
 SELECT p.id,p.script_key,p.script_json,${dubbingPartSQL('p','script')} show_roles,
 COALESCE(root.owner_id,p.owner_id) recruiter FROM dubbing_projects p LEFT JOIN dubbing_projects root ON root.id=p.root_id
 WHERE p.id IN (${marks}) AND p.state='complete'
), credits AS (
 SELECT id,NULL recording_id,recruiter user_id,1 recruiter,NULL role,-1 position FROM works
 UNION ALL
 SELECT w.id,r.id,r.user_id,0,CASE WHEN w.show_roles THEN COALESCE(json_extract(role.value,'$.name'),'배역') ELSE '배역' END,
 CAST(role.key AS INTEGER) FROM works w JOIN dubbing_recordings r ON r.project_id=w.id AND r.script_key=w.script_key AND r.state='submitted'
 LEFT JOIN json_each(w.script_json,'$.roles') role ON json_extract(role.value,'$.id')=r.role_id
)`;

export async function attachWorkCollaborations(env,tracks,dubbings,viewer){
 const duets=tracks.filter(t=>t.cover_mode==='duet'&&t.duet_parent_id&&!t.duet_open);
 const finished=dubbings.filter(p=>p.state==='complete');
 for(const [kind,works] of [['duet',duets],['dubbing',finished]]){
  for(let start=0;start<works.length;start+=80){
   const page=works.slice(start,start+80),ids=page.map(w=>w.id);
   const credits=await rows(env,`${creditsSQL(kind,ids.map(()=>'?').join(','))}
    SELECT c.*,${hasVoiceConsentSQL(kind,'c.id','c.recording_id','c.user_id')} consented,u.provider='deleted' withdrawn,${publicNameSQL('u')} name,p.id profile_id,p.image_version,pi.code public_id
    FROM credits c JOIN users u ON u.id=c.user_id LEFT JOIN producers p ON p.user_id=u.id
    LEFT JOIN public_profile_ids pi ON pi.user_id=u.id ORDER BY c.id,c.position,c.user_id`,...ids);
   const byWork=new Map();
   for(const credit of credits){
    let work=byWork.get(credit.id);
    if(!work){work={recruiter:null,participants:new Map()};byWork.set(credit.id,work);}
    const withdrawn=!!credit.withdrawn,blocked=env.AIFECT_BLOCKED?.includes(credit.user_id);
    const person=withdrawn||blocked?{user_id:null,profile_id:null,public_id:null,image_version:'',name:withdrawn?'탈퇴한 회원':'참여자',withdrawn}:
     {user_id:credit.user_id,profile_id:credit.profile_id,public_id:credit.public_id,name:credit.name,image_version:credit.image_version||'',withdrawn:false};
    if(credit.recruiter){work.recruiter=person;work.recruiterId=credit.user_id;}
    if(credit.role){
     if(viewer?.id===credit.user_id&&!withdrawn&&!credit.consented)work.canConsent=true;
     if(!work.participants.has(credit.user_id))work.participants.set(credit.user_id,{...person,recruiter:credit.user_id===work.recruiterId,roles:[]});
     work.participants.get(credit.user_id).roles.push(credit.role);
    }
   }
   for(const item of page){
    const work=byWork.get(item.id);
    if(work?.participants.size>1)item.collaboration={recruiter:work.recruiter,participants:[...work.participants.values()],can_consent:!!work.canConsent&&!item.collaboration_unavailable};
   }
  }
 }
}

export async function collaborationConsentRoute(req,env,path,user){
 const match=path.match(/^\/api\/collaborations\/(duet|dubbing)\/([\w-]+)\/voice-consent$/);
 if(!match)return null;
 requireUser(user);
 if(req.method!=='PUT')fail(405,'허용되지 않는 요청입니다.');
 if((await req.json()).version!==voiceConsentVersion)fail(400,'현재 공동작품 음성 이용허락을 확인해 주세요.');
 const [,kind,id]=match;
 if(kind==='duet')await published(env,id);else await assertDubbingPublic(env,id,user.id,'final');
 const credits=creditsSQL(kind,'?1');
 const eligible=`c.id=?1 AND c.user_id=?2 AND c.recording_id IS NOT NULL
  AND EXISTS(SELECT 1 FROM users WHERE id=?2 AND provider!='deleted')
  AND (SELECT COUNT(DISTINCT user_id) FROM credits WHERE recording_id IS NOT NULL)>1`;
 const results=await env.DB.batch([query(env,`${credits}
  INSERT OR IGNORE INTO collaboration_voice_consents(kind,work_id,recording_id,user_id,source_work_id,source_recording_id,scope,version,accepted_at)
  SELECT ?3,c.id,c.recording_id,c.user_id,c.id,c.recording_id,'work',?4,?5 FROM credits c WHERE ${eligible}`,id,user.id,kind,voiceConsentVersion,now()),
  query(env,`${credits} SELECT 1 FROM credits c WHERE ${eligible} LIMIT 1`,id,user.id)]);
 if(!results[1].results.length)fail(403,'완성된 공동작품에서 직접 녹음한 참여자만 동의할 수 있습니다.');
 return json({accepted:true});
}
