import {query} from './db.js';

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
   request_hash='',last_edit_id=NULL,last_edit_hash=NULL,deleted=CASE WHEN p.deleted=0 THEN ? ELSE p.deleted END,
   version=version+1 WHERE ${scope}`,at,...args)
 ];
}

export function eraseLoungeComments(env,scope,args,at){
 const targets=`SELECT c.id FROM lounge_comments c WHERE ${scope}`;
 return [
  redactReports(env,'lounge_comment',targets,args),
  query(env,`UPDATE lounge_comments AS c SET body='',request_hash='',deleted=CASE WHEN c.deleted=0 THEN ? ELSE c.deleted END,
   version=version+1 WHERE ${scope}`,at,...args)
 ];
}
