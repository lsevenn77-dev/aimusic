import {now,query,rows} from './db.js';

// Scrub copies of the source content while retaining the case and its independent evidence.
function redactReports(env,kind,targets,args){
 const postId=kind==='lounge_post'?'target_id':'(SELECT c.post_id FROM lounge_comments c WHERE c.id=support_reports.target_id)';
 const title=kind==='lounge_post'?'라운지 게시글':'라운지 댓글';
 return query(env,`UPDATE support_reports SET title=?,snapshot=json_object('post_id',${postId})
  WHERE target_kind=? AND target_id IN (${targets})`,title,kind,...args);
}

// Both callers run these in the same transaction. The last statement retires the source row.
export function eraseLoungePosts(env,scope,args,at){
 const targets=`SELECT p.id FROM lounge_posts p WHERE ${scope}`;
 return [
  query(env,`DELETE FROM lounge_images WHERE post_id IN (${targets})`,...args),
  query(env,`UPDATE support_inquiries SET title='신고 추가 자료 요청 · 라운지 게시글' WHERE source='report'
   AND json_extract(context_json,'$.report') IN (SELECT id FROM support_reports WHERE target_kind='lounge_post' AND target_id IN (${targets}))`,...args),
  redactReports(env,'lounge_post',targets,args),
  query(env,`UPDATE activity_notifications SET source_title='',detail=''
   WHERE target_kind='lounge' AND target IN (${targets})`,...args),
  query(env,`UPDATE lounge_posts AS p SET title='',body='',track_id=NULL,pinned=0,
   request_hash='',last_edit_id=NULL,last_edit_hash=NULL,admin_deleted=0,deleted=CASE WHEN p.deleted=0 THEN ? ELSE p.deleted END,
   version=version+1 WHERE ${scope}`,at,...args)
 ];
}

export function eraseLoungeComments(env,scope,args,at){
 const targets=`SELECT c.id FROM lounge_comments c WHERE ${scope}`;
 return [
  redactReports(env,'lounge_comment',targets,args),
  query(env,`UPDATE lounge_comments AS c SET body='',request_hash='',admin_deleted=0,deleted=CASE WHEN c.deleted=0 THEN ? ELSE c.deleted END,
   version=version+1 WHERE ${scope}`,at,...args)
 ];
}

export async function expireLoungeOriginals(env){
 const policy=String(env.LOUNGE_SOFT_DELETE_RETENTION_DAYS||'');
 if(!/^[1-9]\d{0,3}$/.test(policy))return;
 const at=now(),cutoff=at-Number(policy)*86400;
 for(const [kind,table,a,erase] of [
  ['lounge_post','lounge_posts','p',eraseLoungePosts],
  ['lounge_comment','lounge_comments','c',eraseLoungeComments]
 ]){
  const eligible=`${a}.admin_deleted=1 AND ${a}.deleted<=?
   AND NOT EXISTS(SELECT 1 FROM support_reports r WHERE r.target_kind='${kind}' AND r.target_id=${a}.id
    AND r.status IN ('pending','appealed'))
   AND NOT EXISTS(SELECT 1 FROM support_inquiries i
    LEFT JOIN lounge_moderation m ON m.id=json_extract(i.context_json,'$.sanction_id')
    LEFT JOIN support_reports r ON r.id=json_extract(i.context_json,'$.report')
    WHERE i.status!='closed' AND (m.target_kind='${kind}' AND m.target_id=${a}.id OR r.target_kind='${kind}' AND r.target_id=${a}.id))`;
  const candidates=await rows(env,`SELECT id,version,user_id FROM ${table} ${a} WHERE ${eligible} ORDER BY deleted,id LIMIT 20`,cutoff);
  for(const item of candidates){
   const key='lounge-retention:'+kind+':'+item.id+':'+item.version;
   const scope=`${a}.id=? AND ${a}.version=? AND ${eligible}`,args=[item.id,item.version,cutoff];
   await env.DB.batch([
    query(env,`INSERT INTO lounge_moderation(id,actor_id,member_id,target_kind,target_id,action,note,request_hash,created)
     SELECT ?,'system',?,?,?,'retention','','',? WHERE EXISTS(SELECT 1 FROM ${table} ${a} WHERE ${scope})`,
     key,item.user_id,kind,item.id,at,...args),
    ...erase(env,scope,args,at)
   ]);
  }
 }
}
