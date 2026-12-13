import {query,rows,run} from './db.js';
import {VISIBLE} from './catalog.js';
import {COMMENT_REFRESH_ID,COMMENT_REFRESH_PREFIX} from './bot-comment-refresh.js';

const pageSize=24;
const scanInterval=300;
const supportedTrack=(alias)=>`${VISIBLE(alias)} AND (${alias}.kind='original' OR ${alias}.duet_open=0)
 AND NOT EXISTS(SELECT 1 FROM track_reports r WHERE r.track_id=${alias}.id AND r.status IN ('removed','appealed','upheld'))`;
export {supportedTrack};

export const commentJobID=(job)=>'ai-comment-'+(job.id.startsWith(COMMENT_REFRESH_PREFIX)||job.id.startsWith('coverage:')
 ?job.id:job.target_type+'-'+job.target_id+'-'+job.slot);

export function commentCredits(type,target){
 const column=type==='track'?'track_id':'dubbing_id';
 // Retain intentionally deleted slots. The separately authorized 20261104
 // replacements retire those specific old rows; their successors count once.
 return `((SELECT count(*) FROM comments cm JOIN users au ON au.id=cm.user_id
  WHERE cm.${column}=${target} AND cm.parent_id IS NULL AND au.account_type='ai_bot'
  AND COALESCE(cm.deleted_by,'')!='${COMMENT_REFRESH_ID}')
  +(SELECT count(*) FROM ai_bot_activities a JOIN ai_bot_jobs old ON old.id=a.job_id
  WHERE a.target_type='${type}' AND a.target_id=${target} AND a.action='comment'
  AND NOT EXISTS(SELECT 1 FROM comments cm WHERE cm.id IN ('ai-comment-'||old.id,
   CASE WHEN old.id NOT GLOB '${COMMENT_REFRESH_PREFIX}*' AND old.id NOT GLOB 'coverage:*'
    THEN 'ai-comment-'||old.target_type||'-'||old.target_id||'-'||old.slot END)
   OR (old.action='comment_before_20261104' AND cm.user_id=a.bot_id
    AND cm.${column}=a.target_id AND cm.parent_id IS NULL))))`;
}

export const supportPolicy={
 creatorLimit:'창작자 일일 지원 한도입니다.',
 expired:'댓글 게시 가능 시간이 지났습니다.',
 complete:'설정된 댓글 수가 이미 처리되었습니다.',
 noGenre:'아직 확인된 장르 정보가 없습니다.'
};

export function reopenLegacyCommentJobs(env,at){
 // The old comment cap left pending jobs with no error and a KST midnight due.
 // Retry recorded skips and advance only that distinctive legacy deferral.
 return run(env,`UPDATE ai_bot_jobs SET state='pending',due=?,updated=?,error=''
  WHERE id IN (SELECT id FROM ai_bot_jobs WHERE action='comment' AND
   (state IN ('skipped','failed','pending') AND error IN (?,?) OR
    state='pending' AND error='' AND due>? AND updated>created
    AND due=CAST(strftime('%s',updated,'unixepoch','+9 hours','start of day','+15 hours') AS INTEGER))
   ORDER BY due,id LIMIT 48)`,at,at,supportPolicy.creatorLimit,supportPolicy.expired,at);
}

export async function reconcileTrackComments(env,settings,token,at){
 const c=settings.config;
 if(!c.comments||!c.kinds.some(kind=>kind!=='dubbing'))return;
 const cursor=JSON.parse(settings.json)._commentCoverage;
 if(cursor?.next>at)return;
 const page=await rows(env,`SELECT t.id FROM tracks t JOIN users u ON u.id=t.user_id
  WHERE t.id>? AND u.account_type='human' AND u.provider!='deleted' AND ${supportedTrack('t')}
  ORDER BY t.id LIMIT ?`,cursor?.after||'',pageSize);
 const next={after:page.length===pageSize?page.at(-1).id:'',next:page.length===pageSize?0:at+scanInterval};
 const ownsLease="EXISTS(SELECT 1 FROM ai_bot_settings WHERE id=1 AND revision=? AND lease_token=?)";
 const writeCursor=query(env,`UPDATE ai_bot_settings SET json=json_set(json,'$._commentCoverage',json(?))
  WHERE id=1 AND revision=? AND lease_token=?`,JSON.stringify(next),settings.revision,token);
 if(!page.length){await writeCursor.run();return;}
 // One candidate per unclaimed slot, bounded by the number of comments that
 // have not already been posted, intentionally removed, or assigned a job.
 await env.DB.batch([query(env,`WITH candidates AS MATERIALIZED (
   SELECT t.id,t.user_id,COALESCE(NULLIF(t.first_published_at,0),NULLIF(t.created,0),?1) published_at,
    CASE WHEN t.kind='original' THEN 'original' WHEN t.cover_mode='duet' THEN 'duet' ELSE 'solo' END kind,
    EXISTS(SELECT 1 FROM ai_bot_jobs j WHERE j.target_type='track' AND j.target_id=t.id AND j.category LIKE 'first:%')
    OR (SELECT count(*) FROM tracks WHERE user_id=t.user_id AND (status='published' OR first_published_at>0))
      +(SELECT count(*) FROM dubbing_projects WHERE owner_id=t.user_id AND state='complete' AND visibility='public')<=1 first_work,
    ?2-${commentCredits('track','t.id')}-(SELECT count(*) FROM ai_bot_jobs j
     WHERE j.target_type='track' AND j.target_id=t.id AND j.action='comment' AND j.slot<?2 AND j.state!='done') needed
   FROM tracks t JOIN users u ON u.id=t.user_id WHERE t.id IN (SELECT value FROM json_each(?3))
    AND u.account_type='human' AND u.provider!='deleted' AND ${supportedTrack('t')}),
  missing AS (
   SELECT t.*,s.value slot,row_number() OVER (PARTITION BY t.id ORDER BY s.value) n
   FROM candidates t CROSS JOIN json_each('[0,1,2,3]') s
   WHERE t.needed>0 AND s.value<?2 AND (?4=0 OR t.first_work) AND t.kind IN (SELECT value FROM json_each(?5))
    AND NOT EXISTS(SELECT 1 FROM ai_bot_jobs j WHERE j.target_type='track' AND j.target_id=t.id AND j.action='comment' AND j.slot=s.value))
  INSERT OR IGNORE INTO ai_bot_jobs(id,target_type,target_id,owner_id,category,action,slot,due,state,created,updated)
  SELECT 'coverage:track:'||m.id||':'||m.slot,'track',m.id,m.user_id,
   CASE WHEN m.first_work THEN 'first:'||m.kind ELSE m.kind END,'comment',m.slot,
   max(?1,m.published_at+CASE m.slot WHEN 0 THEN abs(random()%3541) WHEN 1 THEN 3600+abs(random()%7141)
    WHEN 2 THEN 10800+abs(random()%75541) WHEN 3 THEN 86400+abs(random()%86341) END),'pending',?1,?1
  FROM missing m WHERE m.n<=m.needed AND ${ownsLease}`,
  at,c.comments,JSON.stringify(page.map(track=>track.id)),c.newOnly?1:0,JSON.stringify(c.kinds),settings.revision,token),writeCursor]);
}
