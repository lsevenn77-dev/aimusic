import {hasVoiceConsentSQL,retainedVoiceSQL,voiceConsentVersion} from './voice-consent.js';
import {query,now} from './db.js';

// Unlicensed finals stay in their co-creators’ private history.
export const withdrawalReason='참여 회원 탈퇴로 공동작품의 공개가 중단되었습니다.';
export const duetHoldSQL=(t='t')=>`(${t}.status='hidden' AND ${t}.error='${withdrawalReason}' AND ${t}.duet_parent_id IS NOT NULL)`;
export const dubbingHoldSQL=(p='p')=>`(${p}.visibility='private' AND ${p}.state='complete' AND EXISTS(
 SELECT 1 FROM dubbing_final_jobs held WHERE held.project_id=${p}.id AND held.script_key=${p}.script_key AND held.state='invalidated' AND held.error='${withdrawalReason}'))`;

export const sharedDuetSQL=(t='t')=>`(${t}.kind='cover' AND ${t}.cover_mode='duet' AND ${t}.duet_parent_id IS NOT NULL
 AND ${t}.duet_open=0 AND ${t}.status IN ('published','hidden'))`;
export const sharedDubbingsSQL=`SELECT p.id FROM dubbing_projects p WHERE p.state='complete' AND EXISTS(
 SELECT 1 FROM dubbing_recordings r WHERE r.project_id=p.id AND r.script_key=p.script_key AND r.state='submitted'
 GROUP BY r.project_id HAVING COUNT(DISTINCT r.user_id)>1)`;

export function recordDuetWithdrawal(env,uid){
 return query(env,`UPDATE collaboration_voice_consents AS v SET retained_at=unixepoch() WHERE kind='duet' AND user_id=?1
  AND version=?2 AND EXISTS(SELECT 1 FROM tracks t JOIN tracks first ON first.id=t.duet_parent_id WHERE t.id=v.work_id
  AND ${sharedDuetSQL()} AND NOT ${duetHoldSQL()} AND (v.recording_id=t.id AND t.user_id=?1 OR v.recording_id=first.id AND first.user_id=?1))`,uid,voiceConsentVersion);
}
export function closeDubbingParticipation(env,uid){
 const q=(sql,...args)=>query(env,sql,...args);
 const ownedRoots='SELECT id FROM dubbing_projects WHERE owner_id=?1';
 const at=now(),kept=retainedVoiceSQL('dubbing','p.id');
 const recordingsOfMember=`SELECT r.id FROM dubbing_recordings r WHERE r.user_id=?1 AND r.project_id=p.id AND r.script_key=p.script_key AND r.state='submitted'`;
 const approved=`EXISTS(${recordingsOfMember}) AND NOT EXISTS(${recordingsOfMember} AND NOT ${hasVoiceConsentSQL('dubbing','p.id','r.id','r.user_id')})`;
 const shared=`p.id IN (${sharedDubbingsSQL})`,hasVoice=`EXISTS(${recordingsOfMember})`;
 const affectedUnlicensed=`${shared} AND ${hasVoice} AND (NOT (${approved}) OR ${dubbingHoldSQL()})`;
 const directorOnly=`${shared} AND p.visibility='public' AND p.root_id IN (${ownedRoots}) AND NOT ${hasVoice}`;
 return [
  q(`UPDATE collaboration_voice_consents AS v SET retained_at=?3 WHERE kind='dubbing' AND version=?2 AND user_id=?1 AND EXISTS(
   SELECT 1 FROM dubbing_projects p WHERE p.id=v.work_id AND p.id IN (${sharedDubbingsSQL}) AND (${approved}) AND NOT ${dubbingHoldSQL()})`,uid,voiceConsentVersion,at),
  q(`UPDATE collaboration_voice_consents SET retained_at=0 WHERE kind='dubbing' AND retained_at>0 AND work_id IN (
   SELECT p.id FROM dubbing_projects p WHERE ${affectedUnlicensed})`,uid),
  q(`UPDATE dubbing_combinations SET render_requested=CASE WHEN render_requested=0 THEN ?2 ELSE render_requested END WHERE project_id IN
   (SELECT p.id FROM dubbing_projects p WHERE p.state='complete' AND (${kept} OR (${directorOnly})))`,uid,at),
  // This same invalidated final guards audio, edits and private history even for casting combinations not mixed yet.
  q(`INSERT INTO dubbing_final_jobs(id,project_id,script_key,manifest_json,state,error,created,updated)
   SELECT lower(hex(randomblob(16))),p.id,p.script_key,'{}','invalidated',?2,?3,?3 FROM dubbing_projects p
   WHERE ${affectedUnlicensed}
   ON CONFLICT(project_id,script_key) DO UPDATE SET state='invalidated',error=excluded.error,manifest_json='{}',output_key=NULL,
   output_meta=NULL,lease_token=NULL,lease_until=0,updated=excluded.updated`,uid,withdrawalReason,at),
  q(`UPDATE dubbing_projects AS p SET visibility='private',revision=revision+1,updated=?2 WHERE
   NOT ${kept} AND ((${shared} AND ${hasVoice}) OR (NOT (${shared}) AND p.root_id IN (${ownedRoots})))`,uid,at),
  q(`UPDATE dubbing_final_jobs SET state='invalidated',manifest_json='{}',lease_token=NULL,lease_until=0,output_key=NULL,output_meta=NULL
   WHERE project_id IN (SELECT r.project_id FROM dubbing_recordings r JOIN dubbing_projects p ON p.id=r.project_id WHERE r.user_id=? AND NOT ${kept})`,uid),
  q(`DELETE FROM dubbing_recording_lines WHERE recording_id IN (SELECT r.id FROM dubbing_recordings r JOIN dubbing_projects p ON p.id=r.project_id WHERE r.user_id=? AND NOT ${kept})`,uid),
  q(`DELETE FROM dubbing_recording_permissions WHERE recording_id IN (SELECT id FROM dubbing_recordings WHERE user_id=?)`,uid),
  q(`DELETE FROM dubbing_role_claims WHERE user_id=? AND project_id NOT IN (${sharedDubbingsSQL})`,uid),
  q(`DELETE FROM dubbing_recordings WHERE user_id=? AND project_id NOT IN (${sharedDubbingsSQL})`,uid),
  q('DELETE FROM dubbing_generations WHERE user_id=?',uid),
  q(`DELETE FROM dubbing_projects WHERE owner_id=? AND id NOT IN (${sharedDubbingsSQL})
   AND NOT EXISTS(SELECT 1 FROM dubbing_projects child WHERE child.root_id=dubbing_projects.id)`,uid),
  // Referenced scripts must no longer recruit or expose their former owner's uploaded text.
  q(`UPDATE dubbing_projects SET visibility='private',deleted_at=?2,revision=revision+1,title='삭제된 대본',options_json='{}',
   script_json='{"roles":[],"lines":[],"scenes":[],"soundCues":[]}',listening_description='',poster_version=''
   WHERE owner_id=?1 AND id NOT IN (${sharedDubbingsSQL})`,uid,at)
 ];
}
