import {one,query,now,fail,json,str} from './db.js';
import {hash} from './auth.js';
import {requestKey} from './support-inquiries.js';
import {reportRows,findReport} from './support-report-queue.js';

export const evidenceThread=async report=>'evidence_'+await hash(report);
export async function requestReportEvidence(req,env,admin,id){
 const b=await req.json(),message=str(b.note,1200),key=await requestKey(admin,b.request_id,'evidence');
 const report=await findReport(env,id);
 if(!report)fail(404,'신고를 찾을 수 없습니다.');
 const thread=await evidenceThread(id),signature=await hash(JSON.stringify([id,message,b.version]));
 const replay=async()=>{
  const old=await one(env,'SELECT inquiry_id,request_hash FROM support_inquiry_messages WHERE id=?',key);
  if(old&&old.request_hash!==signature)fail(409,'이미 사용한 요청입니다.');
  return old?json({id:old.inquiry_id,replayed:true}):null;
 };
 const prior=await replay();if(prior)return prior;
 if(await one(env,'SELECT id FROM support_inquiries WHERE id=?',thread))return json({id:thread,existing:true});
 if(report.status!=='pending'||b.version!==report.version)fail(409,'미처리 신고 상태를 다시 확인해 주세요.');
 const at=now(),title='신고 추가 자료 요청 · '+(report.target_kind==='lounge_post'?'라운지 게시글':report.title.slice(0,120));
 const guard='EXISTS(SELECT 1 FROM support_inquiry_messages WHERE id=?)';
 try{
  const result=await env.DB.batch([
   query(env,`INSERT INTO support_inquiries(id,user_id,category,title,source,context_json,status,created,updated,answered_at)
    SELECT ?,?,'rights',?,'report',?,'waiting',?,?,? FROM (${reportRows}) r WHERE r.id=? AND r.status='pending' AND r.version=?
    AND EXISTS(SELECT 1 FROM users WHERE id=r.reporter_id AND provider!='deleted') ON CONFLICT(id) DO NOTHING RETURNING id`,
    thread,report.reporter_id,title,JSON.stringify({report:id,operation:key}),at,at,at,id,b.version),
   query(env,`INSERT INTO support_inquiry_messages(id,inquiry_id,actor_id,author_role,body,request_hash,sequence,created)
    SELECT ?,?,?,'operator',?,?,1,? WHERE EXISTS(SELECT 1 FROM support_inquiries WHERE id=? AND json_extract(context_json,'$.operation')=?)`,key,thread,admin.id,message,signature,at,thread,key),
   query(env,`INSERT INTO support_report_events(id,report_id,actor_id,action,note,created) SELECT ?,?,?,'request_evidence',?,? WHERE ${guard}`,key,id,admin.id,message,at,key),
   query(env,`INSERT INTO admin_audit(id,admin_id,action,target,created) SELECT ?,?,'support:request_evidence',?,? WHERE ${guard}`,key,admin.id,JSON.stringify({report:id,inquiry:thread}),at,key),
   query(env,`INSERT INTO activity_notifications(id,recipient,kind,target_kind,target,source_title,detail,created) SELECT ?,?,'inquiry_answered','inquiry',?,'신고에 대한 추가 자료를 요청드립니다.','요청 내용을 확인하고 같은 문의에서 답변해 주세요.',? WHERE ${guard}`,key,report.reporter_id,thread,at,key)
  ]);
  if(!result[0].results.length){
   if(await one(env,'SELECT id FROM support_inquiries WHERE id=?',thread))return json({id:thread,existing:true});
   fail(409,'신고 상태가 변경되었습니다.');
  }
 }catch(error){const old=await replay();if(old)return old;throw error;}
 return json({id:thread},201);
}
