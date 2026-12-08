import {attachmentResponse} from './case-images.js';
import {fail,json,one,rows} from './db.js';
import {publicNameSQL} from './identity.js';
import {canRestrictService,guidanceCancelled,loungePermissions} from './lounge-policy.js';
import {loungeAuthorSQL,loungeMusic,loungeNoticeOriginSQL,loungePostAuthorSQL,loungePostTextSQL,officialLoungeNoticeSQL,postVisible} from './lounge-read.js';
import {reportVisibleSQL} from './support-visibility.js';
import {loungeCategories,loungeLimits} from '../shared/lounge.js';

const pageSize=loungeLimits.page;
const kinds={posts:'lounge_post',comments:'lounge_comment'};
const postState=`CASE WHEN p.deleted>0 THEN 'deleted' WHEN p.hidden>0 OR NOT(${reportVisibleSQL('lounge_post','p.id')}) THEN 'hidden' ELSE 'public' END`;
const commentState=`CASE WHEN c.deleted>0 THEN 'deleted' WHEN c.hidden>0 OR NOT(${reportVisibleSQL('lounge_comment','c.id')}) THEN 'hidden' ELSE 'public' END`;
const inheritedCommentState=`CASE WHEN c.parent_id IS NOT NULL AND EXISTS(
 SELECT 1 FROM lounge_comments parent WHERE parent.id=c.parent_id AND (parent.hidden>0 OR NOT(${reportVisibleSQL('lounge_comment','parent.id')}))) THEN 'hidden' END`;
const memberCode='(SELECT code FROM public_profile_ids WHERE user_id=u.id)';
const memberNumber='(SELECT number FROM public_member_ids WHERE user_id=u.id)';
const from=comment=>`FROM lounge_posts p ${comment?'JOIN lounge_comments c ON c.post_id=p.id':''}
 LEFT JOIN users u ON u.id=${comment?'c':'p'}.user_id`;

function candidates(comment,where='1'){
 const i=comment?'c':'p',kind=comment?kinds.comments:kinds.posts;
 const state=comment?commentState:postState,inherited=comment?`COALESCE(${inheritedCommentState},${postState})`:"'public'";
 return `SELECT '${kind}' kind,${i}.id,${i}.user_id,${i}.created,${i}.version,${comment?'c.body':loungePostTextSQL()} body,${i}.admin_deleted,${i}.review_status,
  ${comment?'c.edited':'p.updated'} updated,p.category,p.pinned,p.created post_created,p.id post_id,p.title,p.track_id,
  (${postVisible()}) post_public,(p.category='notice' AND p.deleted=0 AND ${officialLoungeNoticeSQL('p.id')}) notice_editable,
  ${comment?'c.parent_id':'NULL'} parent_id,${state} own_state,${inherited} inherited_state,
  ${comment?loungeAuthorSQL:loungePostAuthorSQL} author,
  ${memberCode} public_id,${memberNumber} public_number,(u.id IS NULL OR u.provider='deleted') withdrawn,
  (SELECT count(*) FROM support_reports r WHERE r.target_kind='${kind}' AND r.target_id=${i}.id) reports,
  (SELECT count(*) FROM support_reports r WHERE r.target_kind='${kind}' AND r.target_id=${i}.id AND r.status IN ('pending','appealed')) pending_reports,
  (EXISTS(SELECT 1 FROM lounge_moderation m WHERE m.target_kind='${kind}' AND m.target_id=${i}.id) OR
   EXISTS(SELECT 1 FROM support_reports r JOIN support_report_events e ON e.report_id=r.id WHERE r.target_kind='${kind}' AND r.target_id=${i}.id)) acted,
  EXISTS(SELECT 1 FROM lounge_moderation m WHERE m.member_id=${i}.user_id AND m.notified=1) member_history
  ${from(comment)} WHERE ${where}`;
}

const norm=body=>`lower(replace(replace(substr(trim(${body}),1,240),' ',''),char(10),''))`;
function monitorSQL(){
 const recent=`older.created BETWEEN x.created-600 AND x.created AND (older.created<x.created OR older.id<x.id)`;
 const duplicate=table=>`EXISTS(SELECT 1 FROM ${table} older WHERE older.user_id=x.user_id
  AND older.created BETWEEN x.created-604800 AND x.created AND (older.created<x.created OR older.id<x.id)
  AND older.deleted=0 AND ${norm(table==='lounge_posts'?loungePostTextSQL('older.body'):'older.body')}=${norm('x.body')})`;
 const volume=(table,max)=>`(SELECT count(*) FROM (SELECT 1 FROM ${table} older WHERE older.user_id=x.user_id AND ${recent} LIMIT ${max}))>=${max}`;
 return `, monitored AS (SELECT x.*,CASE
  WHEN own_state='deleted' OR review_status='reviewed' THEN 0
  ELSE (CASE WHEN length(${norm('x.body')})>=24 AND CASE kind WHEN 'lounge_post' THEN ${duplicate('lounge_posts')} ELSE ${duplicate('lounge_comments')} END THEN 1 ELSE 0 END)
  + (CASE WHEN CASE kind WHEN 'lounge_post' THEN ${volume('lounge_posts',4)} ELSE ${volume('lounge_comments',9)} END THEN 2 ELSE 0 END)
  + (CASE WHEN (SELECT count(*) FROM (SELECT 1 FROM lounge_moderation m WHERE m.member_id=x.user_id
     AND m.created BETWEEN x.created-2592000 AND x.created AND m.notified=1 AND m.action NOT IN ('restore','release','cancel')
     AND (m.scope IS NOT NULL OR EXISTS(SELECT 1 FROM json_each(m.actions) WHERE value IN ('hide','delete'))
       OR NOT ${guidanceCancelled('m.id')}) LIMIT 3))>=3 THEN 4 ELSE 0 END)
  + (CASE WHEN lower(x.body) GLOB '*://xn--*' OR lower(x.body) GLOB '*://[0-9]*.[0-9]*.[0-9]*.[0-9]*/*'
     OR EXISTS(SELECT 1 FROM json_each(?) h WHERE instr(lower(x.body), '://' || h.value)>0) THEN 8 ELSE 0 END)
  + (CASE WHEN EXISTS(SELECT 1 FROM json_each(?) t WHERE instr(lower(x.title||' '||x.body),t.value)>0) THEN 16 ELSE 0 END)
  END signals FROM content x)`;
}
const configList=value=>JSON.stringify(String(value||'').split(',').map(s=>s.trim().toLowerCase()).filter(s=>s.length>1&&s.length<=120).slice(0,100));
const monitorArgs=env=>[configList(env.LOUNGE_REVIEW_HOSTS),configList(env.LOUNGE_REVIEW_TERMS)];
const needsReview=`(pending_reports>0 OR review_status='flagged' OR signals>0)`;
const postNumber=`CASE WHEN post_public AND category!='notice' THEN (SELECT count(*) FROM lounge_posts p
 WHERE p.category!='notice' AND ${postVisible()} AND (p.pinned,p.created,p.id)>=(monitored.pinned,monitored.post_created,monitored.post_id)) END post_number`;
const decorated=(r)=>{
 const reasons=[];
 if(r.pending_reports>0)reasons.push(r.pending_reports>=2?'여러 건의 미처리 신고':'미처리 신고');
 if(r.review_status==='flagged')reasons.push('운영자 검토 지정');
 for(const [bit,label] of [[1,'유사한 내용 반복'],[2,'짧은 시간 내 반복 작성'],[4,'최근 운영정책 위반 이력'],[8,'외부 링크 확인 필요'],[16,'운영 검토 표현 포함']]){
  if(r.signals&bit)reasons.push(label);
 }
 return {...r,views:r.views??undefined,state:r.own_state==='public'?r.inherited_state:r.own_state,
  review_state:reasons.length?'needed':r.review_status==='reviewed'?'reviewed':'none',review_reasons:reasons};
};

export async function loungeSummary(env){
 const [posts,review]=await Promise.all([
  one(env,`SELECT count(*) total,COALESCE(sum(created>=((unixepoch()+32400)/86400)*86400-32400),0) new,
    COALESCE(sum(state='hidden'),0) hidden,COALESCE(sum(state='deleted'),0) deleted
   FROM (SELECT p.created,${postState} state FROM lounge_posts p)`),
  one(env,`WITH content AS (${candidates(false)} UNION ALL ${candidates(true)})${monitorSQL()}
   SELECT COUNT(CASE WHEN ${needsReview} THEN 1 END) review,
   COALESCE(SUM(pending_reports),0) pending_reports FROM monitored`,...monitorArgs(env))
 ]);
 return {...posts,...review};
}

function readOffset(q){
 const offset=Number(q.get('offset')||0);
 if(!Number.isSafeInteger(offset)||offset<0)fail(400,'페이지 번호를 확인해 주세요.');
 return offset;
}
function day(q,name){
 const value=q.get(name)||'';
 if(!value)return null;
 const date=new Date(value+'T00:00:00+09:00');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(+date)||new Date(+date+32400000).toISOString().slice(0,10)!==value)
  fail(400,'작성 기간을 확인해 주세요.');
 return Math.floor(+date/1000);
}
const historyFields=`m.id,m.target_kind,m.target_id,m.actor_id,m.action,m.actions,m.note,m.created,m.reason,m.public_note,m.scope,m.ends_at,
 m.releases_id,m.cancels_id,m.before_state,m.after_state,m.notified,m.push_result`;
const historySource=`WITH history AS (SELECT ${historyFields},COALESCE(m.member_id,
  CASE m.target_kind WHEN 'lounge_post' THEN (SELECT user_id FROM lounge_posts WHERE id=m.target_id)
   WHEN 'lounge_comment' THEN (SELECT user_id FROM lounge_comments WHERE id=m.target_id) END) member_id,m.rowid serial
  FROM lounge_moderation m
  UNION ALL
  SELECT min(e.id),r.target_kind,r.target_id,e.actor_id,e.action,'[]',e.note,e.created,NULL,'',NULL,NULL,NULL,NULL,NULL,NULL,0,'',r.owner_id,0
  FROM support_report_events e JOIN support_reports r ON r.id=e.report_id
  WHERE e.moderation_id IS NULL AND r.target_kind IN ('lounge_post','lounge_comment')
  GROUP BY r.target_kind,r.target_id,r.owner_id,e.actor_id,e.action,e.note,e.created)`;
const historyItem=r=>({...r,actions:JSON.parse(r.actions||'[]'),before_state:JSON.parse(r.before_state||'null'),after_state:JSON.parse(r.after_state||'null')});
async function loungeHistory(env,where,args,offset){
 const found=await rows(env,`${historySource} SELECT ${historyFields},m.member_id,${guidanceCancelled('m.id')} guidance_cancelled FROM history m
  WHERE ${where} ORDER BY m.created DESC,m.serial DESC,m.id DESC LIMIT ? OFFSET ?`,...args,pageSize+1,offset);
 return {items:found.slice(0,pageSize).map(historyItem),more:found.length>pageSize};
}

export async function loungeAdminList(env,q){
 const mode=q.get('mode')||'posts',offset=readOffset(q),term=(q.get('q')||'').trim().slice(0,120);
 if(mode==='history'){
  const where=term?"(m.member_id=? OR m.target_id=? OR m.id=? OR m.actor_id=?)":'1';
  return loungeHistory(env,where,term?[term,term,term,term]:[],offset);
 }
 if(!['posts','comments','review'].includes(mode))fail(400,'목록 조건을 확인해 주세요.');
 const category=q.get('category')||'',state=q.get('state')||'',review=q.get('review')||'',reported=q.get('reported')||'',
  sanctioned=q.get('sanctioned')||'',search=q.get('search')||'all',since=day(q,'from'),until=day(q,'to');
 if((category&&!Object.hasOwn(loungeCategories,category))||!['','public','hidden','deleted'].includes(state)||
  !['','needed','reviewed','none'].includes(review)||!['','yes','no','pending'].includes(reported)||!['','yes','no'].includes(sanctioned)||
  !['all','title','body','comment','author','member','post'].includes(search)||(since!==null&&until!==null&&since>until))fail(400,'목록 조건을 확인해 주세요.');
 const base=[],baseArgs=[],where=[],args=[],post=q.get('post')||'';
 if(post){
  if(!/^[\w-]{1,96}$/.test(post))fail(400,'게시글 ID를 확인해 주세요.');
  base.push('p.id=?');baseArgs.push(post);
 }
 if(category){base.push('p.category=?');baseArgs.push(category);}
 if(since!==null){base.push('ITEM.created>=?');baseArgs.push(since);}
 if(until!==null){base.push('ITEM.created<?');baseArgs.push(until+86400);}
 if(term){
  const plainMatch=k=>`instr(lower(${k}),lower(?))>0`;
  const match={title:plainMatch('title'),body:plainMatch('body'),
   comment:`(kind='lounge_comment' AND ${plainMatch('body')} OR kind='lounge_post' AND EXISTS(
    SELECT 1 FROM lounge_comments body_search WHERE body_search.post_id=monitored.id AND ${plainMatch('body_search.body')}))`,
   author:plainMatch('author'),member:`(${plainMatch('user_id')} OR ${plainMatch('public_id')} OR ${plainMatch('CAST(public_number AS TEXT)')})`,
   post:'post_id=?'};
  const fields=search==='all'?Object.values(match):[match[search]];
  where.push('('+fields.join(' OR ')+')');args.push(...Array(fields.join('').split('?').length-1).fill(term));
 }
 if(state){where.push("CASE WHEN own_state='public' THEN inherited_state ELSE own_state END=?");args.push(state);}
 if(reported)where.push(reported==='yes'?'reports>0':reported==='no'?'reports=0':'pending_reports>0');
 if(sanctioned)where.push(sanctioned==='yes'?'member_history=1':'member_history=0');
 if(mode==='review'||review==='needed')where.push(needsReview);
 else if(review)where.push(`NOT ${needsReview} AND review_status${review==='reviewed'?'=':'!='}'reviewed'`);
 const source=(comment)=>candidates(comment,base.join(' AND ').replaceAll('ITEM',comment?'c':'p')||'1');
 const content=mode==='review'?source(false)+' UNION ALL '+source(true):source(mode==='comments');
 const found=await rows(env,`WITH content AS (${content})${monitorSQL()}
  SELECT kind,id,post_id,user_id,version,created,updated,category,title,pinned,parent_id,admin_deleted,author,public_id,public_number,withdrawn,
   own_state,inherited_state,review_status,reports,pending_reports,acted,member_history,signals,substr(body,1,180) excerpt,${postNumber},
   (SELECT count(*) FROM lounge_comments ALL_C WHERE ALL_C.post_id=monitored.post_id AND ALL_C.deleted=0) comments,
   (SELECT count(*) FROM lounge_likes l WHERE l.post_id=monitored.post_id) likes,
   CASE WHEN kind='lounge_post' THEN COALESCE((SELECT sum(v.count) FROM lounge_views v WHERE v.post_id=monitored.post_id),0) END views
  FROM monitored ${where.length?'WHERE '+where.join(' AND '):''}
  ORDER BY created DESC,id DESC LIMIT ? OFFSET ?`,...(mode==='review'?[...baseArgs,...baseArgs]:baseArgs),...monitorArgs(env),...args,pageSize+1,offset);
 return {items:found.slice(0,pageSize).map(decorated),more:found.length>pageSize};
}

export async function loungeAdminDetail(env,user,kind,id,q){
 const comment=kind===kinds.comments;
 const item=await one(env,`WITH content AS (${candidates(comment,(comment?'c':'p')+'.id=?')})${monitorSQL()}
  SELECT *,${postNumber},
   CASE WHEN kind='lounge_post' AND category='notice' THEN ${loungeNoticeOriginSQL('monitored.id')} END notice_from
   FROM monitored`,id,...monitorArgs(env));
 if(!item)fail(404,'대상을 찾을 수 없습니다.');
 const [post,images,track,permissions,history,reports]=await Promise.all([
  comment?one(env,`SELECT p.id,p.title,${loungePostTextSQL()} body FROM lounge_posts p WHERE p.id=?`,item.post_id):null,
  rows(env,'SELECT id FROM lounge_images WHERE post_id=? ORDER BY position,id',item.post_id),
  item.track_id?loungeMusic(env,{id:item.track_id}):null,
  loungePermissions(env,item.user_id),
  loungeHistory(env,'m.target_kind=? AND m.target_id=?',[kind,id],readOffset(q)),
  rows(env,`SELECT reason,count(*) total,sum(status='pending') pending FROM support_reports WHERE target_kind=? AND target_id=? GROUP BY reason`,kind,id)
 ]);
 return {item:decorated(item),post,images:images.map(row=>row.id),track:track?.items[0]||null,permissions,
  history:history.items,more:history.more,reports,can_restrict_service:canRestrictService(env,user)};
}

export async function loungeAdminMember(env,user,id,q){
 const member=await one(env,`SELECT u.id,${publicNameSQL('u')} name,${memberCode} public_id,(u.provider='deleted' OR u.account_type!='human') inactive FROM users u WHERE u.id=?`,id);
 if(!member)fail(404,'대상 회원을 찾을 수 없습니다.');
 const [history,permissions,counts]=await Promise.all([
  loungeHistory(env,'m.member_id=?',[id],readOffset(q)),
  loungePermissions(env,id),
  one(env,`${historySource} SELECT count(*) total,
   count(CASE WHEN (m.action='warning' OR EXISTS(SELECT 1 FROM json_each(m.actions) WHERE value='warn')) AND NOT ${guidanceCancelled('m.id')} THEN 1 END) warnings,
   count(CASE WHEN (m.action IN ('advice','revision') OR EXISTS(SELECT 1 FROM json_each(m.actions) WHERE value='advise')) AND NOT ${guidanceCancelled('m.id')} THEN 1 END) advice,
   count(CASE WHEN m.target_kind='lounge_post' AND (m.action IN ('hide','removed') OR EXISTS(SELECT 1 FROM json_each(m.actions) WHERE value='hide')) THEN 1 END) hidden,
   count(CASE WHEN m.target_kind='lounge_post' AND EXISTS(SELECT 1 FROM json_each(m.actions) WHERE value='delete') THEN 1 END) deleted,
   count(CASE WHEN m.target_kind='lounge_comment' AND (m.action IN ('hide','removed','warning') OR m.notified=1) THEN 1 END) comments
   FROM history m WHERE m.member_id=?`,id)
 ]);
 return {member,counts,permissions,...history,can_restrict_service:canRestrictService(env,user)};
}

export async function loungeAdminImage(req,env,postId,asset){
 const image=await one(env,'SELECT data FROM lounge_images WHERE post_id=? AND id=?',postId,asset);
 if(!image)fail(404,'첨부 이미지를 찾을 수 없습니다.');
 return attachmentResponse(req,image.data);
}
