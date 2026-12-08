import {loungeTarget} from '../shared/lounge.js';
import {loungeStoredText} from '../shared/lounge-document.js';
import {one,rows,query,now,fail,json,rate,str} from './db.js';
import {hash,isAdmin,requireUser} from './auth.js';
import {requestKey} from './support-inquiries.js';
import {evidencePNG,imageResponse} from './support-evidence.js';
import {VISIBLE} from './catalog.js';
import {resolveReportTarget} from './support-targets.js';
import {commentVisible,loungeCommentsOpenSQL,loungeMemberSQL,postVisible} from './lounge-read.js';
import {reportRows,findReport,reportQueue,reportGroup} from './support-report-queue.js';
import {reportCompletionNotices} from './report-notifications.js';
import {moderationOptions,musicKinds,reasonsFor,noticeText} from '../shared/support-cases.js';

import {evidenceThread,requestReportEvidence} from './support-report-evidence.js';
import {visibilityTables,reportVisibleSQL} from './support-visibility.js';

const restrictive=['removed','appealed','upheld'];
const canRestrict=kind=>musicKinds.includes(kind)||kind==='comment'||Object.hasOwn(visibilityTables,kind);
const pendingSame=`SELECT id FROM (${reportRows}) cases WHERE target_kind=? AND target_id=? AND reporter_id=? AND reason=? AND status='pending' LIMIT 1`;
function receiptIfSaved(env,table,row,report,user,at){
 const [title,detail]=noticeText.report_received;
 return query(env,`INSERT INTO activity_notifications(id,recipient,kind,target_kind,target,source_title,detail,created)
  SELECT ?,?,'report_received','report',?,?,?,? FROM ${table} WHERE id=? ON CONFLICT(id) DO NOTHING`,'receipt:'+report,user,report,title,detail,at,row);
}
export async function acceptLegacyReport(env,user,kind,id,payload,legacy){
 const args=[kind,id,user.id,payload.reason];
 if(!payload.request_id){
  const existing=await one(env,pendingSame,...args);
  if(existing)return json({ok:true,reported:true});
  await rate(env,'support-legacy:'+user.id,20,3600);
  const row=crypto.randomUUID(),at=now();
  const result=await env.DB.batch([
   legacy.insert(row,at,pendingSame,args),
   receiptIfSaved(env,legacy.table,row,legacy.prefix+':'+row,user.id,at)
  ]);
  if(result[0].results.length)return json({ok:true,reported:true},201);
 }
 const accepted=await createReport(env,user,{...payload,type:kind,target_id:id,request_id:payload.request_id||crypto.randomUUID()},kind==='comment');
 return json({ok:true,reported:true},accepted.status);
}
async function createReport(env,user,b,legacyComment=false){
 if(!b||typeof b!=='object')fail(400,'신고 내용을 확인해 주세요.');
 const key=await requestKey(user,b.request_id,'rp'),body=str(b.details||'',2000,b.reason==='other'&&!legacyComment);
 const signature=await hash(JSON.stringify([b.type,b.target_id,b.room_id||'',b.reason,body,b.evidence||null]));
 const retry=async()=>{
  const row=await one(env,'SELECT report_id id,request_hash FROM support_report_requests WHERE id=? UNION ALL SELECT id,request_hash FROM support_reports WHERE id=? LIMIT 1',key,key);
  if(row&&row.request_hash!==signature)fail(409,'이미 다른 내용에 사용한 요청입니다.');
  return row&&json({id:row.id,replayed:true});
 };
 const old=await retry();if(old)return old;
 const t=await resolveReportTarget(env,user,b.type,b.target_id,b.room_id);
 if(!reasonsFor(t.kind).includes(b.reason))fail(400,'대상에 맞는 신고 사유를 선택해 주세요.');
 const pendingArgs=[t.kind,t.id,user.id,b.reason];
 const lounge=loungeTarget(t.kind);
 const sameTarget=lounge?'SELECT id FROM support_reports WHERE target_kind=? AND target_id=? AND reporter_id=? LIMIT 1':pendingSame;
 const duplicates=lounge?pendingArgs.slice(0,3):pendingArgs;
 const match=()=>one(env,sameTarget,...duplicates);
 const acknowledge=async row=>{
  await query(env,'INSERT INTO support_report_requests(id,report_id,request_hash) VALUES(?,?,?) ON CONFLICT(id) DO NOTHING',key,row.id,signature).run();
  const saved=await one(env,'SELECT report_id,request_hash FROM support_report_requests WHERE id=?',key);
  if(saved.request_hash!==signature)fail(409,'이미 다른 내용에 사용한 요청입니다.');
  return json({id:saved.report_id,duplicate:true});
 };
 const prior=await match();if(prior){await rate(env,'support-duplicate:'+user.id,30,3600);return acknowledge(prior);}
 await rate(env,'support-report:'+user.id,20,3600);
 const image=await evidencePNG(b.evidence),at=now();
 const targetSQL=musicKinds.includes(t.kind)?`EXISTS(SELECT 1 FROM tracks t WHERE t.id=? AND ${VISIBLE()})`
  :t.kind==='comment'?'EXISTS(SELECT 1 FROM comments WHERE id=? AND deleted_at=0)'
  :t.kind==='lounge_post'?`EXISTS(SELECT 1 FROM lounge_posts p WHERE p.id=? AND ${postVisible()})`
  :t.kind==='lounge_comment'?`EXISTS(SELECT 1 FROM lounge_comments c JOIN lounge_posts p ON p.id=c.post_id
    WHERE c.id=? AND ${loungeCommentsOpenSQL} AND ${commentVisible()} AND ${postVisible()} AND ${loungeMemberSQL('c.user_id')})`:'';
 const actorSQL=lounge?' AND '+loungeMemberSQL('?'):'';

 try{
  const result=await env.DB.batch([
   query(env,`INSERT INTO support_reports(id,target_kind,target_id,owner_id,reporter_id,reason,title,body,snapshot,image,request_hash,created)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS(${sameTarget}) ${targetSQL?'AND '+targetSQL:''}${actorSQL} RETURNING id`,
    key,t.kind,t.id,t.owner,user.id,b.reason,t.title||'',body,JSON.stringify(t),image?new Uint8Array(image):null,signature,at,
    ...duplicates,...(targetSQL?[t.id]:[]),...(lounge?[user.id]:[])),
   receiptIfSaved(env,'support_reports',key,key,user.id,at)
  ]);
  if(!result[0].results.length){
   const same=await retry();if(same)return same;
   const dup=await match();if(dup)return acknowledge(dup);
   await resolveReportTarget(env,user,b.type,b.target_id,b.room_id);
   fail(409,'신고 상태가 변경되었습니다. 다시 접수해 주세요.');
  }
 }catch(error){const same=await retry();if(same)return same;const dup=await match();if(dup)return acknowledge(dup);throw error;}
 return json({id:key},201);
}
const reporterView=r=>({id:r.id,target_kind:r.target_kind,target_id:r.target_id,title:r.title,reason:r.reason,status:r.status==='pending'?'pending':'processed',created:r.created,resolved:r.resolved});
async function memberDetail(env,user,id){
 const r=await findReport(env,id);
 if(!r)fail(404,'신고를 찾을 수 없습니다.');
 if(r.reporter_id===user.id){
  const related=await one(env,'SELECT id FROM support_inquiries WHERE id=? AND user_id=?',await evidenceThread(id),user.id);
  return json({role:'reporter',report:reporterView(r),...(related?{evidence_inquiry:related.id}:{})});
 }
 if(!loungeTarget(r.target_kind)&&r.owner_id===user.id&&['advice','revision','warning','removed','restored','appealed','upheld'].includes(r.status)){
  return json({role:'owner',report:{id:r.id,target_kind:r.target_kind,target_id:r.target_id,title:r.title,status:r.status,decision:r.decision,resolved:r.resolved,version:r.version}});
 }
 fail(404,'신고를 찾을 수 없습니다.');
}
async function appeal(req,env,user,id){
 const r=await one(env,'SELECT owner_id,status,version,target_kind FROM support_reports WHERE id=?',id);
 if(!r||loungeTarget(r.target_kind)||r.owner_id!==user.id)fail(404,'신고를 찾을 수 없습니다.');
 const b=await req.json(),note=str(b.note,2000),key=await requestKey(user,b.request_id,'appeal');
 const existing=await one(env,'SELECT report_id,note FROM support_report_events WHERE id=?',key);
 if(existing){if(existing.report_id!==id||existing.note!==note)fail(409,'이미 사용한 요청입니다.');return json({ok:true});}
 if(r.status!=='removed'||r.version!==b.version)fail(409,'공개 제한 상태를 다시 확인해 주세요.');
 await rate(env,'support-appeal:'+user.id,10,86400);
 const result=await env.DB.batch([
  query(env,"INSERT INTO support_report_events(id,report_id,actor_id,action,note,created) SELECT ?,?,?,'appeal',?,? WHERE EXISTS(SELECT 1 FROM support_reports WHERE id=? AND status='removed' AND version=?) RETURNING id",key,id,user.id,note,now(),id,b.version),
  query(env,"UPDATE support_reports SET status='appealed',version=version+1 WHERE id=? AND status='removed' AND version=? AND EXISTS(SELECT 1 FROM support_report_events WHERE id=?)",id,b.version,key)
 ]);
 if(!result[0].results.length)fail(409,'이의제기 상태가 변경되었습니다.');
 return json({ok:true},201);
}
export async function reportRoute(req,env,path,user){
 const match=path.match(/^\/api\/(admin\/)?support\/reports(?:\/([\w:-]+)(?:\/(appeal|image|request-evidence))?)?$/);
 if(!match)return null;requireUser(user);
 const [,prefix,id,action]=match,admin=!!prefix;
 if(admin&&!isAdmin(env,user))fail(403,'관리자만 확인할 수 있습니다.');
 const params=new URL(req.url).searchParams;
 if(admin&&id&&action==='request-evidence'&&req.method==='POST')return requestReportEvidence(req,env,user,id);
 if(!admin&&!id&&req.method==='POST')return createReport(env,user,await req.json());
 if(!admin&&id&&action==='appeal'&&req.method==='POST')return appeal(req,env,user,id);
 if(admin&&id==='decision'&&!action&&req.method==='POST')return decideReport(env,user,await req.json());
 if(req.method!=='GET')fail(405,'지원하지 않는 요청입니다.');
 if(admin&&!id)return json(await reportQueue(env,params));
 if(admin&&id==='group'&&!action){
  const kind=params.get('kind'),target=params.get('target'),data=await reportGroup(env,kind,target,Number(params.get('offset')||0));
  const pageIds=JSON.stringify(data.reports.map(r=>r.id));
  const assets=await rows(env,'SELECT id FROM support_reports WHERE id IN (SELECT value FROM json_each(?)) AND image IS NOT NULL',pageIds);
  const inquiries=await rows(env,`SELECT id,json_extract(context_json,'$.report') report FROM support_inquiries WHERE source='report' AND json_extract(context_json,'$.report') IN (SELECT value FROM json_each(?))`,pageIds);
  const related=new Map(inquiries.map(i=>[i.report,i.id]));
  for(const r of data.reports)r.evidence_inquiry=related.get(r.id)||null;
  const ids=new Set(assets.map(x=>x.id));
  for(const r of data.reports)r.has_image=ids.has(r.id);
  const legacy=await rows(env,`SELECT 'track:'||r.id id,r.evidence_json,r.appeal,r.appeal_evidence_json,r.rightsholder,r.contact FROM track_reports r WHERE 'track:'||r.id IN (SELECT value FROM json_each(?))`,JSON.stringify(data.reports.filter(r=>r.id.startsWith('track:')).map(r=>r.id)));
  const legacyMap=new Map(legacy.map(v=>[v.id,v]));for(const r of data.reports)if(legacyMap.has(r.id))r.legacy=legacyMap.get(r.id);
  const original=loungeTarget(kind)?await one(env,`SELECT content.body,content.user_id,content.created,content.deleted,content.hidden,${reportVisibleSQL(kind,'content.id')} visible FROM ${visibilityTables[kind]} content WHERE content.id=?`,target):null;
  if(original&&kind==='lounge_post')original.body=loungeStoredText(original.body);
  const status=original?{state:original.deleted?'deleted':original.hidden||!original.visible?'hidden':'public'}:musicKinds.includes(kind)?await one(env,'SELECT status state FROM tracks WHERE id=?',target):kind==='comment'?await one(env,'SELECT CASE WHEN deleted_at>0 THEN ? ELSE ? END state FROM comments WHERE id=?','hidden','public',target):Object.hasOwn(visibilityTables,kind)?await one(env,`SELECT CASE WHEN ${reportVisibleSQL(kind,'content.id')} THEN 'public' ELSE 'hidden' END state FROM ${visibilityTables[kind]} content WHERE content.id=?`,target):null;
  return json({...data,current:status?.state||(canRestrict(kind)?'deleted':'unknown'),can_restrict:canRestrict(kind),...(original?{original}:{})});
 }
 if(id&&action==='image'){
  const r=await one(env,'SELECT image FROM support_reports WHERE id=? AND image IS NOT NULL AND (? OR reporter_id=?)',id,admin?1:0,user.id);
  if(!r)fail(404,'첨부 이미지를 찾을 수 없습니다.');return imageResponse(r.image);
 }
 if(!admin&&id&&!action)return memberDetail(env,user,id);
 fail(404,'신고를 찾을 수 없습니다.');
}
export async function decideReport(env,user,b){
 if(!isAdmin(env,user))fail(403,'관리자만 처리할 수 있습니다.');
 const action=b?.action;
 if(!Object.hasOwn(moderationOptions,action))fail(400,'처리 방식을 선택해 주세요.');
 const note=str(b.note,1200),op=await requestKey(user,b.request_id,'op');
 if(!Array.isArray(b.reports)||!b.reports.length||b.reports.length>15||
   b.reports.some(r=>!r||typeof r.id!=='string'||!Number.isSafeInteger(r.version))||
   new Set(b.reports.map(r=>r.id)).size!==b.reports.length)fail(400,'처리할 신고를 선택해 주세요.');
 if(action==='removed'&&b.confirm!==true)fail(400,'공개 제한 대상을 확인해 주세요.');
 const ids=b.reports.map(r=>r.id),fingerprint=await hash(JSON.stringify([action,note,b.reports]));
 const prior=await one(env,'SELECT target FROM admin_audit WHERE id=?',op);
 if(prior){if(JSON.parse(prior.target).fingerprint!==fingerprint)fail(409,'이미 사용한 요청입니다.');return json({ok:true,replayed:true,audit_id:op});}
 const selected=await rows(env,'WITH cases AS ('+reportRows+') SELECT * FROM cases WHERE id IN (SELECT value FROM json_each(?))',JSON.stringify(ids));
 if(selected.length!==ids.length)fail(404,'선택한 신고를 찾을 수 없습니다.');
 const first=selected[0];
 if(loungeTarget(first.target_kind))fail(409,'라운지 관리에서 이 콘텐츠를 검토하고 처리해 주세요.');
 if(selected.some(r=>r.target_kind!==first.target_kind||r.target_id!==first.target_id||r.reason!==first.reason))fail(400,'한 대상의 같은 사유만 함께 처리할 수 있습니다.');
 if(['removed','restored','upheld'].includes(action)&&!canRestrict(first.target_kind))fail(409,'이 유형의 공개 범위는 기존 관리 화면에서 검토해 주세요.');
 const allowed=action==='restored'?restrictive:action==='upheld'?['appealed']:['pending'];
 if(selected.some(r=>!allowed.includes(r.status)||r.version!==b.reports.find(x=>x.id===r.id).version))fail(409,'다른 운영자가 먼저 처리했습니다. 다시 확인해 주세요.');
 const attempt=crypto.randomUUID(),nowAt=now(),guard=`EXISTS(SELECT 1 FROM admin_audit WHERE id=? AND json_extract(target,'$.attempt')='${attempt}')`;
 const payload=JSON.stringify({fingerprint,ids,action,note,target:first.target_id,type:first.target_kind,attempt});
 const expected=JSON.stringify(b.reports);
 const exists=`(SELECT count(*) FROM (${reportRows}) c JOIN json_each(?) x ON c.id=json_extract(x.value,'$.id') AND c.version=json_extract(x.value,'$.version') WHERE c.status IN (SELECT value FROM json_each(?)))=?`;
 let eligibility='',eligibilityArgs=[];
 if(action==='removed'){
  if(first.target_kind==='comment'){
   eligibility=" AND EXISTS(SELECT 1 FROM comments WHERE id=? AND (deleted_at=0 OR deleted_by='support:moderation'))";
   eligibilityArgs=[first.target_id];
  }else if(Object.hasOwn(visibilityTables,first.target_kind)){
   eligibility=` AND EXISTS(SELECT 1 FROM ${visibilityTables[first.target_kind]} WHERE id=?)`;
   eligibilityArgs=[first.target_id];
  }else{
   eligibility=" AND EXISTS(SELECT 1 FROM tracks WHERE id=? AND (status='published' OR (status='removed' AND EXISTS(SELECT 1 FROM support_reports WHERE target_kind=? AND target_id=? AND status IN ('removed','appealed','upheld')))))";
   eligibilityArgs=[first.target_id,first.target_kind,first.target_id];
  }
 }
 const writes=[query(env,`INSERT INTO admin_audit(id,admin_id,action,target,created) SELECT ?,?,'support:decision',?,? WHERE ${exists}${eligibility} RETURNING id`,op,user.id,payload,nowAt,expected,JSON.stringify(allowed),selected.length,...eligibilityArgs)];
 const checked=(sql,...args)=>query(env,sql+' AND '+guard,...args,op);
 for(const r of selected){
  if(!r.id.startsWith('rp_')){
   writes.push(query(env,`INSERT INTO support_reports(id,target_kind,target_id,owner_id,reporter_id,reason,title,body,snapshot,request_hash,status,decision,version,created,resolved)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${guard} ON CONFLICT(id) DO NOTHING`,r.id,r.target_kind,r.target_id,r.owner_id,r.reporter_id,r.reason,r.title,r.body,r.snapshot,'legacy',r.status,r.decision,r.version,r.created,r.resolved,op));
   const [source,legacyId]=r.id.split(':');
   const legacyState=action==='restored'?'restored':['removed','upheld'].includes(action)?'removed':'dismissed';
   if(source==='track')writes.push(checked('UPDATE track_reports SET status=?,decision=?,resolved_by=?,resolved_at=?,version=version+1 WHERE id=?',legacyState,note,user.id,nowAt,legacyId));
   else if(source==='comment')writes.push(checked('UPDATE comment_reports SET status=?,resolved_by=?,resolved_at=? WHERE id=?',legacyState,user.id,nowAt,legacyId));
   else if(source==='fan')writes.push(checked('UPDATE artist_fan_reports SET status=? WHERE id=?',legacyState,legacyId));
  }
  writes.push(checked('UPDATE support_reports SET status=?,decision=?,version=version+1,resolved=? WHERE id=?',action,note,nowAt,r.id));
  writes.push(query(env,`INSERT INTO support_report_events(id,report_id,actor_id,action,note,created) SELECT ?,?,?,?,?,? WHERE ${guard}`,op+':'+r.id,r.id,user.id,action,note,nowAt,op));
 }
 const tid=first.target_id;
 if(action==='removed'||action==='restored'){
  const remaining=`NOT EXISTS(SELECT 1 FROM (${reportRows}) WHERE target_kind=? AND target_id=? AND status IN ('removed','appealed','upheld'))`;
  if(first.target_kind==='comment'){
   if(action==='removed')writes.push(checked("UPDATE comments SET deleted_at=?,deleted_by='support:moderation' WHERE id=? AND deleted_at=0",nowAt,tid));
   else writes.push(checked("UPDATE comments SET deleted_at=0,deleted_by=NULL WHERE id=? AND deleted_by='support:moderation' AND "+remaining,tid,first.target_kind,tid));
  }else if(musicKinds.includes(first.target_kind)){
   const prev=action==='removed'?'published':'removed',next=action==='removed'?'removed':'published';
   writes.push(checked('UPDATE tracks SET status=? WHERE id=? AND status=?'+(action==='restored'?' AND '+remaining:''),next,tid,prev,...(action==='restored'?[first.target_kind,tid]:[])));
  }
 }
 if(first.status==='pending'){
  writes.push(reportCompletionNotices(env,`SELECT id,reporter_id FROM support_reports WHERE id IN (SELECT value FROM json_each(?)) AND ${guard}`,nowAt,JSON.stringify(ids),op));
 }
 if(action!=='dismissed'&&first.owner_id){
  const [title,detail]=noticeText.report_action;
  writes.push(query(env,`INSERT INTO activity_notifications(id,recipient,kind,target_kind,target,source_title,detail,created)
   SELECT ?,?,'report_action','report',?,?,?,? WHERE ${guard} AND EXISTS(SELECT 1 FROM users WHERE id=? AND provider!='deleted')`,
   op+':report_action:'+first.id,first.owner_id,first.id,title,detail,nowAt,op,first.owner_id));
 }
 let result;
 try{result=await env.DB.batch(writes);}
 catch(error){const existing=await one(env,'SELECT target FROM admin_audit WHERE id=?',op);if(existing&&JSON.parse(existing.target).fingerprint===fingerprint)return json({ok:true,replayed:true,audit_id:op});throw error;}
 if(!result[0].results.length)fail(409,'신고 상태가 변경되었습니다. 다시 확인해 주세요.');
 return json({ok:true,audit_id:op});
}
