import {fail,query,now} from './db.js';

export const voiceConsentVersion='collaboration-voice-v1';
export function requireVoiceConsent(body){
 if(body.collaboration_voice_consent!==voiceConsentVersion)fail(400,'완성 공동작품의 탈퇴 후 음성 이용에 별도로 동의해 주세요. 이전 앱에서는 웹에서 참여하거나 앱을 업데이트해 주세요.');
}
export const retainedVoiceSQL=(kind,work)=>`EXISTS(SELECT 1 FROM collaboration_voice_consents kept
 WHERE kept.kind='${kind}' AND kept.work_id=${work} AND kept.version='${voiceConsentVersion}' AND kept.retained_at>0)`;
export const hasVoiceConsentSQL=(kind,work,record,who)=>`EXISTS(SELECT 1 FROM collaboration_voice_consents vc
 WHERE vc.kind='${kind}' AND vc.work_id=${work} AND vc.recording_id=${record} AND vc.user_id=${who} AND vc.version='${voiceConsentVersion}')`;

const receiptColumns='kind,work_id,recording_id,user_id,source_work_id,source_recording_id,scope,version,accepted_at';
export function duetConsentWrites(env,tid,user,mode,parent){
 const exists="EXISTS(SELECT 1 FROM tracks WHERE id=?1 AND user_id=?2 AND status='uploading' AND cover_mode=?3 AND duet_parent_id IS ?4)";
 const values=[tid,user.id,mode,parent?.id||null];
 const writes=[query(env,`DELETE FROM collaboration_voice_consents WHERE kind='duet' AND work_id=?1 AND ${exists}`,...values)];
 if(mode==='duet')writes.push(query(env,`INSERT INTO collaboration_voice_consents(${receiptColumns})
  SELECT 'duet',?1,?1,?2,?1,?1,'submitted',?5,?6 WHERE ${exists}`,...values,voiceConsentVersion,now()));
 if(parent)writes.push(query(env,`INSERT OR IGNORE INTO collaboration_voice_consents(${receiptColumns})
  SELECT 'duet',?1,recording_id,user_id,source_work_id,source_recording_id,scope,version,accepted_at FROM collaboration_voice_consents
  WHERE kind='duet' AND work_id=?4 AND recording_id=?4 AND user_id=?5 AND scope='submitted' AND version=?6 AND ${exists}`,...values,parent.user_id,voiceConsentVersion));
 return writes;
}

export function dubbingConsentWrite(env,record,uid,guard='',...args){
 return query(env,`INSERT OR IGNORE INTO collaboration_voice_consents(${receiptColumns})
 SELECT 'dubbing',r.project_id,r.id,r.user_id,r.project_id,r.id,'submitted',?,? FROM dubbing_recordings r
 WHERE r.id=? AND r.user_id=? AND r.state='submitted' ${guard}`,voiceConsentVersion,now(),record,uid,...args);
}
export function copiedDubbingConsent(env,pid,source,destination){
 return query(env,`INSERT OR IGNORE INTO collaboration_voice_consents(${receiptColumns})
 SELECT 'dubbing',?,r.id,r.user_id,c.source_work_id,c.source_recording_id,c.scope,c.version,c.accepted_at
 FROM dubbing_recordings r JOIN collaboration_voice_consents c ON c.kind='dubbing' AND c.recording_id=? AND c.user_id=r.user_id
 WHERE r.id=? AND r.project_id=? AND c.scope='submitted' AND c.version=?`,pid,source,destination,pid,voiceConsentVersion);
}
