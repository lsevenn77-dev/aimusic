import {hash} from './auth.js';
import {fail,json,now,one,query,str} from './db.js';
import {activeRestriction,canRestrictService,guidanceCancelled,loungeVersion,restrictionExists} from './lounge-policy.js';
import {commentVisible,loungeMemberSQL,loungeNoticeOriginSQL,officialLoungeNoticeSQL,postVisible} from './lounge-read.js';
import {requestKey} from './support-inquiries.js';
import {reportVisibleSQL} from './support-visibility.js';
import {loungeActions,loungeCategories,loungeLimits,loungeReasons,loungeScopes,loungeTarget} from '../shared/lounge.js';

const controlActions=['notice','unnotice','edit','pin','unpin','flag','review','dismiss','memo'];
const guidanceActions=['advise','warn'];
const scopeConflicts={post:"'post','both','service'",comment:"'comment','both','service'",both:"'post','comment','both','service'",service:"'post','comment','both','service'"};
const scopedTitle=(scope)=>scope==='service'?'서비스 이용 제한 안내':'라운지 이용 제한 안내';
const notificationId=id=>'lounge-sanction:'+id;
const stateOf=item=>item?.deleted?'deleted':item?.hidden||item?.reported_hidden?'hidden':'public';

function noticeFor(actions,kind,scope){
 const noun=kind==='lounge_comment'?'댓글':'게시글';
 if(actions.length>1)return ['라운지 운영정책 안내','등록된 조치와 사유를 확인해 주세요.'];
 if(actions.includes('restrict'))return [scopedTitle(scope),'운영정책 위반으로 '+loungeScopes[scope]+' 조치가 적용되었습니다. 제한 사유와 기간을 확인해 주세요.'];
 if(actions.includes('cancel'))return ['라운지 조치 취소 안내','앞서 적용한 경고 또는 수정 권고가 취소되었습니다. 상세 안내를 확인해 주세요.'];
 if(actions.some(a=>a==='restore'||a==='release'))return ['라운지 이용 제한 해제 안내','이용 제한 또는 콘텐츠 공개 제한이 해제되었습니다.'];
 if(actions.includes('delete'))return [noun+' 삭제 안내','운영정책 위반으로 작성하신 '+noun+'이 삭제되었습니다. 상세 사유를 확인해 주세요.'];
 if(actions.includes('hide'))return [noun+' 비공개 처리 안내','라운지 이용 수칙 위반 또는 운영자 검토에 따라 작성하신 '+noun+'이 비공개 처리되었습니다.'];
 if(actions.includes('warn'))return ['라운지 이용 수칙 위반 안내','작성하신 '+noun+'에 대해 운영자의 경고 조치가 이루어졌습니다.'];
 return ['라운지 게시글 수정 안내','작성하신 게시글에 수정이 필요한 내용이 확인되었습니다. 상세 안내를 확인해 주세요.'];
}

function moderationInput(b,kind){
 const actions=b?.action==='edit'?['edit']:b?.actions;
 if(!Array.isArray(actions)||!actions.length||actions.length>4||new Set(actions).size!==actions.length||
   actions.some(a=>typeof a!=='string'||!Object.hasOwn(loungeActions,a)))fail(400,'처리 방식을 선택해 주세요.');
 const control=actions.find(a=>controlActions.includes(a));
 const visibility=actions.find(a=>['hide','delete','restore'].includes(a));
 if(actions.filter(a=>['hide','delete','restore'].includes(a)).length>1||
   ((control||actions.includes('release')||actions.includes('cancel')||visibility==='restore')&&actions.length!==1)||
   (kind==='member'?actions.some(a=>!['restrict','release','cancel','memo'].includes(a)):actions.includes('cancel'))||
   (kind==='lounge_comment'&&actions.some(a=>['advise','notice','unnotice','edit','pin','unpin'].includes(a))))fail(400,'대상에 맞는 처리 방식을 선택해 주세요.');
 const note=str(b.note??'',1200,actions.includes('memo')||actions.includes('flag'));
 const reason=b.reason??null,publicNote=str(b.public_note??'',1200,false);
 if(!control&&(typeof reason!=='string'||!Object.hasOwn(loungeReasons,reason)||b.confirm!==true||
  reason==='correction'&&!actions.some(a=>['restore','release','cancel'].includes(a))))fail(400,'제재 사유와 최종 확인이 필요합니다.');
 if(control&&(reason!==null||publicNote))fail(400,'운영 메모를 확인해 주세요.');
 const scope=actions.includes('restrict')?b.scope:null,endsAt=scope?b.ends_at:null;
 if(actions.includes('restrict')&&(typeof scope!=='string'||!Object.hasOwn(loungeScopes,scope)||!Number.isSafeInteger(endsAt)))fail(400,'제한 범위와 기간을 확인해 주세요.');
 const release=actions.includes('release')?b.release_id:null;
 if(actions.includes('release')&&(typeof release!=='string'||!/^[\w-]{1,96}$/.test(release)))fail(400,'해제할 이용 제한을 선택해 주세요.');
 const cancel=actions.includes('cancel')?b.cancel_id:null;
 if(actions.includes('cancel')&&(typeof cancel!=='string'||!/^[\w-]{1,96}$/.test(cancel)))fail(400,'취소할 조치를 선택해 주세요.');
 return {actions:[...actions].sort(),control,visibility,note,reason,publicNote,scope,endsAt,release,cancel};
}

export async function moderateLounge(env,user,kind,target,b){
 const {actions,control,visibility,reason,publicNote,note,scope,endsAt,release,cancel}=moderationInput(b,kind);
 const key=await requestKey(user,b.request_id,'lm'),memberOnly=!loungeTarget(kind);
 const version=memberOnly?null:loungeVersion(b);
 const edit=control==='edit'?[str(b.title,loungeLimits.title),str(b.body,loungeLimits.body)]:null;
 const fingerprint=await hash(JSON.stringify([kind,target,version,actions,reason,publicNote,note,scope,endsAt,release,cancel,...(edit||[])]));
 const find=async()=>{
  const old=await one(env,'SELECT request_hash FROM lounge_moderation WHERE id=?',key);
  if(old&&old.request_hash!==fingerprint)fail(409,'이미 다른 내용에 사용한 요청입니다.');
  return old&&json({id:target,moderation_id:key,replayed:true});
 };
 const prior=await find();if(prior)return prior;
 const post=kind==='lounge_post',table=post?'lounge_posts':'lounge_comments';
 const item=memberOnly?null:await one(env,`SELECT *,NOT(${reportVisibleSQL(kind,'content.id')}) reported_hidden
  ${post?','+officialLoungeNoticeSQL('content.id')+' official_notice':''} FROM ${table} content WHERE id=?`,target);
 if(!memberOnly&&!item)fail(404,'대상을 찾을 수 없습니다.');
 if(item&&item.version!==version)fail(409,'다른 운영자 또는 작성자가 처리했습니다. 새로 확인해 주세요.');
 if(edit&&(!item.official_notice||item.category!=='notice'||item.deleted))fail(400,'운영 공지로 작성한 게시글의 제목과 본문만 수정할 수 있습니다.');
 const origin=control==='unnotice'&&await one(env,`SELECT ${loungeNoticeOriginSQL('p.id')} category FROM lounge_posts p WHERE p.id=?`,target);
 const member=memberOnly?target:item.user_id;
 const recipient=!!await one(env,`SELECT 1 WHERE ${loungeMemberSQL('?')}`,member);
 if((memberOnly||scope||release)&&!recipient)fail(404,'대상 회원을 찾을 수 없습니다.');
 const at=now(),previous=stateOf(item);
 if(scope&&endsAt!==0&&(endsAt<=at||!Number.isFinite(+new Date(endsAt*1000))))fail(400,'종료일은 현재보다 늦은 날짜로 선택해 주세요.');
 const lifted=release&&await one(env,`SELECT scope,ends_at FROM lounge_moderation m
  WHERE id=? AND member_id=? AND scope IS NOT NULL AND ${activeRestriction()}`,release,member);
 if(release&&!lifted)fail(409,'이미 만료되었거나 해제된 이용 제한입니다.');
 const cancellable=`m.id=? AND m.member_id=? AND m.notified=1 AND NOT ${guidanceCancelled('m.id')}
  AND EXISTS(SELECT 1 FROM json_each(m.actions) WHERE value IN ('advise','warn'))`;
 const original=cancel&&await one(env,`SELECT target_kind,target_id,actions FROM lounge_moderation m WHERE ${cancellable}`,cancel,member);
 if(cancel&&!original)fail(409,'이미 취소되었거나 취소할 수 없는 조치입니다.');
 if((scope==='service'||lifted?.scope==='service')&&!canRestrictService(env,user))fail(403,'서비스 이용 제한을 처리할 권한이 필요합니다.');
 if(item&&(
   (item.deleted&&!item.admin_deleted&&!control)||
   (item.deleted&&actions.some(a=>['advise','warn','hide'].includes(a)))||
   visibility==='hide'&&previous==='hidden'||
   visibility==='delete'&&previous==='deleted'||
   visibility==='restore'&&previous==='public'||
   control==='notice'&&(item.category==='notice'||item.deleted)||
   control==='unnotice'&&(item.category!=='notice'||item.deleted||origin?.category==='notice'||!Object.hasOwn(loungeCategories,origin?.category))||
   control==='pin'&&(item.category!=='notice'||item.pinned||item.deleted)||
   control==='unpin'&&!item.pinned))fail(409,'현재 상태에서 적용할 수 없는 조치입니다.');
 const guardArgs=[],conditions=[];
 if(item){
  conditions.push(`EXISTS(SELECT 1 FROM ${table} WHERE id=? AND version=?)`);
  guardArgs.push(target,version);
 }
 if(recipient||memberOnly){conditions.push(loungeMemberSQL('?'));guardArgs.push(member);}
 if(scope){conditions.push('NOT '+restrictionExists('?',scopeConflicts[scope]));guardArgs.push(member);}
 if(release){
  conditions.push(`EXISTS(SELECT 1 FROM lounge_moderation m WHERE id=? AND member_id=? AND ${activeRestriction()})`);
  guardArgs.push(release,member);
 }
 if(cancel){
  conditions.push(`EXISTS(SELECT 1 FROM lounge_moderation m WHERE ${cancellable})`);
  guardArgs.push(cancel,member);
 }
 const guidance=actions.filter(a=>guidanceActions.includes(a));
 const contentKey=guidance.length?await hash(JSON.stringify([item.title,item.body,item.track_id])):null;
 if(contentKey){
  conditions.push(`NOT EXISTS (SELECT 1 FROM lounge_moderation past JOIN json_each(past.actions) a
   WHERE past.target_kind=? AND past.target_id=? AND past.content_key=? AND a.value IN (SELECT value FROM json_each(?))
    AND NOT ${guidanceCancelled('past.id')})`);
  guardArgs.push(kind,target,contentKey,JSON.stringify(guidance));
 }
 const before=item?{visibility:previous,category:item.category,pinned:item.pinned,review:item.review_status,updated:edit?item.updated:undefined}:null;
 const resolveReports=item&&(visibility==='restore'||control==='review'||control==='dismiss'||!control&&!release);
 const resolvedStatus=visibility==='restore'?'restored':control==='dismiss'?'dismissed':control==='review'?'reviewed':'actioned';
 const after=item?{
  visibility:visibility?{restore:'public',hide:'hidden',delete:'deleted'}[visibility]:previous,
  category:control==='notice'?'notice':origin?.category||item.category,
  pinned:control==='pin'?1:control==='unpin'||control==='unnotice'?0:item.pinned,
  review:control==='flag'?'flagged':edit?'':resolveReports?'reviewed':item.review_status,updated:edit?at:undefined
 }:null;
 const notified=Number(!control&&recipient),sendPush=notified&&!!env.FCM_SERVICE_ACCOUNT;
 const beforeState={content:before,restriction:lifted||null},afterState={content:after,restriction:scope?{scope,ends_at:endsAt}:null};
 if(original){
  beforeState.guidance=JSON.parse(original.actions).filter(a=>guidanceActions.includes(a));
  afterState.guidance=[];
 }
 const guard='EXISTS(SELECT 1 FROM lounge_moderation WHERE id=?)';
 const writes=[query(env,`INSERT INTO lounge_moderation
  (id,target_kind,target_id,actor_id,action,note,request_hash,created,member_id,actions,reason,public_note,content_key,before_state,after_state,scope,ends_at,releases_id,cancels_id,notified,push_result)
  SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${conditions.join(' AND ')} RETURNING id`,
  key,original?.target_kind||kind,original?.target_id||target,user.id,actions.join('+'),note,fingerprint,at,member,JSON.stringify(actions),reason,publicNote,contentKey,
  JSON.stringify(beforeState),JSON.stringify(afterState),scope,endsAt,release,cancel,notified,sendPush?'pending':notified?'not_configured':'',...guardArgs)];
 if(item){
  const deleted=visibility==='delete'?at:visibility==='restore'?0:item.deleted;
  const hidden=visibility==='hide'||visibility==='delete'?1:visibility==='restore'?0:item.hidden;
  const adminDeleted=visibility==='delete'?1:visibility==='restore'?0:item.admin_deleted;
  const changes=(post?',category=?,pinned=?':'')+(edit?',title=?,body=?,updated=?':'');
  writes.push(query(env,`UPDATE ${table} SET deleted=?,hidden=?,admin_deleted=?,review_status=?,version=version+1${changes}
   WHERE id=? AND version=? AND ${guard}`,deleted,hidden,adminDeleted,after.review,
   ...(post?[after.category,after.pinned]:[]),...(edit?[...edit,at]:[]),target,version,key));
 }
 if(resolveReports){
  const status=visibility==='restore'?"status IN ('removed','appealed','upheld','actioned')":"status='pending'";
  const selected=`target_kind=? AND target_id=? AND ${status} AND ${guard}`;
  writes.push(query(env,`INSERT INTO support_report_events(id,report_id,actor_id,action,note,created,moderation_id)
   SELECT ?||id,id,?,?,'',?,? FROM support_reports WHERE ${selected}`,key+':',user.id,resolvedStatus,at,key,kind,target,key));
  writes.push(query(env,`UPDATE support_reports SET status=?,decision='',version=version+1,resolved=? WHERE ${selected}`,
   resolvedStatus,at,kind,target,key));
 }
 if(notified){
  const [title,body]=noticeFor(actions,kind,scope);
  writes.push(query(env,`INSERT INTO activity_notifications(id,recipient,kind,target_kind,target,source_title,detail,created)
   SELECT ?,?,'lounge_sanction','lounge_sanction',?,?,?,? WHERE ${guard}`,notificationId(key),member,key,title,body,at,key));
  if(sendPush)writes.push(query(env,`INSERT INTO push_outbox(id,recipient,kind,target,created)
   SELECT ?,?,'lounge_sanction',?,? WHERE ${guard}`,notificationId(key),member,key,at,key));
 }
 try{
  const [saved]=await env.DB.batch(writes);
  if(!saved.results.length)fail(409,'이미 처리되었거나 제한이 적용 중입니다. 최신 상태를 확인해 주세요.');
 }catch(error){const old=await find();if(old)return old;throw error;}
 return json({id:target,moderation_id:key});
}

export async function loungeSanction(env,user,id){
 const record=await one(env,`SELECT m.id,m.target_kind,m.target_id,m.actions,m.reason,m.public_note,m.created,m.ends_at,m.scope,
  ${guidanceCancelled('m.id')} guidance_cancelled,
  CASE WHEN m.scope IS NOT NULL THEN CASE WHEN ${activeRestriction()} THEN 'active'
   WHEN EXISTS(SELECT 1 FROM lounge_moderation lift WHERE lift.releases_id=m.id) THEN 'released' ELSE 'expired' END END restriction_status,
  p.id post_id,NULLIF(p.title,'') title,COALESCE((${postVisible()}),0) post_public,
  CASE WHEN p.deleted>0 OR (m.target_kind='lounge_comment' AND c.deleted>0) THEN 'deleted'
   WHEN p.hidden>0 OR (m.target_kind='lounge_comment' AND c.hidden>0) OR NOT (${reportVisibleSQL('lounge_post','p.id')})
    OR (m.target_kind='lounge_comment' AND NOT (${commentVisible()})) THEN 'hidden'
   WHEN p.id IS NOT NULL THEN 'public' END content_status
  FROM lounge_moderation m LEFT JOIN lounge_comments c ON m.target_kind='lounge_comment' AND c.id=m.target_id
  LEFT JOIN lounge_posts p ON p.id=CASE WHEN m.target_kind='lounge_post' THEN m.target_id ELSE c.post_id END
  WHERE m.id=? AND m.member_id=? AND m.notified=1`,id,user.id);
 if(!record)fail(404,'제재 안내를 찾을 수 없습니다.');
 return {...record,actions:JSON.parse(record.actions)};
}
