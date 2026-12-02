import {decideReport,acceptLegacyReport} from './support-reports.js';
import {reportCompletionNotices} from './report-notifications.js';
import * as AifectMessages from '../shared/system-messages.js';
import {assertDubbingPublic} from './dubbing-access.js';
import {rows,one,query,now,id,fail,str,json,rate} from './db.js';
import {requireUser,isAdmin} from './auth.js';
import {published} from './catalog.js';
import {commentReportFrom,pendingCommentReportSQL,REVIEW_PAGE_SIZE,reviewCursor,reviewPage} from './review-queues.js';

export const REPORT_REASONS=['abuse','spam','privacy','sexual','other'];
export function closeDeletedCommentReports(env,cid,actor,at){
 const pending=`comment_id=? AND status='pending'
  AND EXISTS(SELECT 1 FROM comments c WHERE c.id=comment_reports.comment_id AND c.deleted_at>0)`;
 return [
  query(env,`INSERT INTO admin_audit(id,admin_id,action,target,created)
   SELECT lower(hex(randomblob(16))),?,'comment-report:auto-close',
    json_object('report_id',id,'comment_id',comment_id,'decision','removed'),?
   FROM comment_reports WHERE ${pending}`,actor,at,cid),
  reportCompletionNotices(env,`SELECT 'comment:'||id,user_id FROM comment_reports WHERE ${pending}`,at,cid),
  query(env,`UPDATE comment_reports SET status='removed',resolved_by=?,resolved_at=? WHERE ${pending}`,actor,at,cid)
 ];
}

export function removeComment(env,cid,actor){
 const at=now();
 return env.DB.batch([
  query(env,'UPDATE comments SET parent_id=NULL WHERE parent_id=?',cid),
  query(env,"UPDATE comments SET body='',edited=?,deleted_at=?,deleted_by=? WHERE id=? AND deleted_at=0",at,at,actor,cid),
  query(env,'DELETE FROM comment_likes WHERE comment_id=?',cid),
  ...closeDeletedCommentReports(env,cid,actor,at)
 ]);
}
export async function commentModerationRoute(req,env,path,user){
 let m=path.match(/^\/api\/comments\/([\w:-]+)\/report$/);
 if(m){
  requireUser(user);if(req.method!=='POST')fail(405,AifectMessages.unsupportedRequest);
  const c=await one(env,'SELECT * FROM comments WHERE id=?',m[1]);if(!c)fail(404,'댓글을 찾을 수 없습니다.');
  if(c.dubbing_id)await assertDubbingPublic(env,c.dubbing_id,user.id);else await published(env,c.track_id);
  if(c.deleted_at)fail(409,'이미 삭제된 댓글입니다.');
  if(c.user_id===user.id)fail(400,'내 댓글은 신고할 수 없습니다.');
  const b=await req.json();if(!REPORT_REASONS.includes(b.reason))fail(400,'신고 사유를 선택해 주세요.');
  const details=str(b.details||'',500,b.reason==='other');
  return acceptLegacyReport(env,user,'comment',c.id,{reason:b.reason,details,request_id:b.request_id},{
   table:'comment_reports',prefix:'comment',
   insert:(row,at,pending,args)=>query(env,`INSERT INTO comment_reports(id,comment_id,user_id,reason,details,body_snapshot,created)
    SELECT ?,c.id,?,?,?,c.body,? FROM comments c WHERE c.id=? AND c.deleted_at=0 AND NOT EXISTS(${pending})
    ON CONFLICT(comment_id,user_id) DO NOTHING RETURNING id`,row,user.id,b.reason,details,at,c.id,...args)
  });
 }
 if(!path.startsWith('/api/admin/comment-reports'))return null;
 requireUser(user);if(!isAdmin(env,user))fail(403,'관리자만 확인할 수 있습니다.');
 if(path==='/api/admin/comment-reports'&&req.method==='GET'){
  const params=new URL(req.url).searchParams,status=params.get('status')||'pending';
  if(!['pending','dismissed','removed'].includes(status))fail(400,'처리 상태를 확인해 주세요.');
  const cursor=reviewCursor(params,'r');
  const {items,...page}=reviewPage(await rows(env,`SELECT r.*,c.track_id,c.dubbing_id,c.user_id author_id,c.deleted_at,COALESCE(t.title,p.title) title
   ${commentReportFrom} LEFT JOIN tracks t ON t.id=c.track_id LEFT JOIN dubbing_projects p ON p.id=c.dubbing_id
   WHERE r.status=? ${status==='pending'?`AND ${pendingCommentReportSQL}`:''} ${cursor.where}
   ORDER BY r.created,r.id LIMIT ?`,status,...cursor.args,REVIEW_PAGE_SIZE+1));
  return json({reports:items,...page});
 }
 m=path.match(/^\/api\/admin\/comment-reports\/([\w-]+)$/);
 if(m&&req.method==='PATCH'){
  const r=await one(env,'SELECT * FROM comment_reports WHERE id=?',m[1]);if(!r)fail(404,'신고 내역을 찾을 수 없습니다.');
  const b=await req.json();if(!['dismissed','removed'].includes(b.status))fail(400,'처리 결과를 확인해 주세요.');
  if(r.status!=='pending')return json({ok:true,status:r.status});
  await decideReport(env,user,{action:b.status,note:b.note||(b.status==='dismissed'?'운영자 기각':''),confirm:b.confirm===true,reports:[{id:'comment:'+r.id,version:1}],request_id:b.request_id||crypto.randomUUID()});
  return json({ok:true,status:b.status});
 }
 fail(404,AifectMessages.notFound);
}
