import {id,now,query,rows} from './db.js';
import {hasKaraokeLyricsSQL} from './karaoke-eligibility.js';

// Only compiler-owned issue labels can appear in a push. Worker diagnostics stay in Studio.
const labels = [
 ['registration','음원 등록 실패'], ['mr','MR 생성 실패'], ['direct','직접 MR 등록 실패'],
 ['playback','MR 재생 오류'], ['lyrics','가사 싱크 실패'],
];
// Start with the recipient's outstanding receipts, including for large music catalogs.
const active=`SELECT v.track_id,v.title,v.issue,v.waiting,d.day,d.created,d.cutoff
 FROM notification_digests d CROSS JOIN studio_processing_issues v
 WHERE d.recipient=?1 AND d.day GLOB 'studio/*' AND d.cutoff>=0 AND v.recipient=d.recipient
 AND v.track_id=substr(d.day,8,instr(substr(d.day,8),'/')-1) AND d.day='studio/'||v.track_id||'/'||v.issue
 AND (v.issue IN ('registration','lyrics') OR EXISTS(SELECT 1 FROM tracks t WHERE t.id=v.track_id AND ${hasKaraokeLyricsSQL('t')}))`;
const open="kind='work_status' AND target_kind='studio' AND entity_id='open' AND recipient=?1";
const labelsSQL=labels.map(([code,label],index)=>`('${code}',${index},'${label}')`).join(',');

export async function refreshStudioIssueDigest(env,recipient,at=now()){
 // All decisions use one DB transaction, including the existing INSERT-triggered push.
 // cutoff=-1 means resolved, zero is already in the open alert, positive is next due.
 await env.DB.batch([
  query(env,`WITH live AS (${active}) DELETE FROM notification_digests WHERE recipient=?1
   AND day GLOB 'studio/*' AND (cutoff<0 OR day NOT IN (SELECT day FROM live))`,recipient),
  query(env,`WITH live AS (${active}) UPDATE activity_notifications SET entity_id='closed' WHERE ${open}
   AND NOT EXISTS(SELECT 1 FROM live WHERE cutoff=0 AND waiting=0)`,recipient),
  query(env,`WITH live AS (${active}) INSERT INTO activity_notifications(id,recipient,kind,target,target_kind,entity_id,created)
   SELECT ?2,?1,'work_status','studio','studio','open',?3
   WHERE NOT EXISTS(SELECT 1 FROM activity_notifications WHERE ${open})
   AND EXISTS(SELECT 1 FROM live WHERE waiting=0 AND created<=?3-300)`,recipient,'studio-issues:'+id(),at),
  query(env,`WITH live AS (${active}), labels(code,ordinal,label) AS (VALUES ${labelsSQL}),
   counts AS (SELECT ordinal,label,count(*) n FROM live JOIN labels ON labels.code=live.issue WHERE waiting=0 GROUP BY ordinal,label),
   total AS (SELECT count(DISTINCT track_id) songs,min(title) title FROM live WHERE waiting=0)
   UPDATE activity_notifications SET (source_title,detail,quantity)=(SELECT
    CASE WHEN songs=1 THEN '등록한 음원을 확인해 주세요.' ELSE '등록한 음원 '||songs||'곡을 확인해 주세요.' END,
    CASE WHEN songs=1 THEN title||' · ' ELSE '' END ||(SELECT group_concat(line,' · ') FROM
    (SELECT label||CASE WHEN songs>1 THEN ' '||n||'곡' ELSE '' END line FROM counts ORDER BY ordinal)),songs FROM total)
   WHERE ${open} AND EXISTS(SELECT 1 FROM total WHERE songs>0)`,recipient),
  query(env,`WITH live AS (${active}) UPDATE notification_digests SET cutoff=0
   WHERE recipient=?1 AND cutoff>0 AND day IN (SELECT day FROM live WHERE waiting=0)
   AND EXISTS(SELECT 1 FROM activity_notifications WHERE ${open})`,recipient),
  query(env,`WITH live AS (${active}) UPDATE notification_digests SET cutoff=?2+300
   WHERE recipient=?1 AND cutoff>=0 AND cutoff<=?2 AND day IN (SELECT day FROM live WHERE waiting=1)`,recipient,at),
 ]);
}

export async function queueStudioIssueDigests(env,at=now()){
 // The partial index contains only members with new or resolved errors.
 const due=await rows(env,`SELECT recipient FROM notification_digests
  WHERE day GLOB 'studio/*' AND cutoff<>0 AND cutoff<=? GROUP BY recipient ORDER BY min(cutoff),recipient LIMIT 20`,at);
 for(const {recipient} of due) await refreshStudioIssueDigest(env,recipient,at);
}
