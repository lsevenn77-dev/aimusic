import {activeHumanSQL,configuredAdminIds,isAdmin} from './auth.js';
import {fail,one,rows} from './db.js';
import {publicNameSQL} from './identity.js';
import {reportVisibleSQL} from './support-visibility.js';
import {trackList,VISIBLE} from './catalog.js';
import {loungeCategories,loungeLimits,loungeSearchScopes,loungeTeam} from '../shared/lounge.js';

// The same human-account requirement as the session viewer. Notices can have a console author.
export const loungeMemberSQL=id=>`EXISTS(SELECT 1 FROM users participant WHERE participant.id=${id} AND ${activeHumanSQL('participant')})`;
export const postVisible=(p='p')=>`${p}.deleted=0 AND ${p}.hidden=0 AND (${loungeMemberSQL(p+'.user_id')} OR
 (${p}.category='notice' AND NOT EXISTS(SELECT 1 FROM users WHERE id=${p}.user_id))) AND ${reportVisibleSQL('lounge_post',p+'.id')}`;
const postState=`CASE WHEN p.deleted>0 THEN 'deleted' WHEN NOT (${postVisible()}) THEN 'hidden' ELSE 'public' END`;
export function postReadable(env,user){
 if(isAdmin(env,user))return {sql:`((${postVisible()}) OR (p.body<>'' AND (p.deleted=0 OR p.admin_deleted=1)))`,args:[]};
 if(user)return {sql:`((${postVisible()}) OR (p.user_id=? AND p.deleted=0 AND p.body<>'' AND ${loungeMemberSQL('p.user_id')}))`,args:[user.id]};
 return {sql:`(${postVisible()})`,args:[]};
}
const commentAllowed=(c='c')=>`${c}.hidden=0 AND ${reportVisibleSQL('lounge_comment',c+'.id')}`;
export const commentVisible=(c='c')=>`${c}.deleted=0 AND ${commentAllowed(c)} AND
 (${c}.parent_id IS NULL OR EXISTS(SELECT 1 FROM lounge_comments root WHERE root.id=${c}.parent_id AND ${commentAllowed('root')}))`;
export const notBlocked=(env,col)=>({sql:env.AIFECT_BLOCKED?.length?` AND ${col} NOT IN (SELECT value FROM json_each(?))`:'',
 args:env.AIFECT_BLOCKED?.length?[JSON.stringify(env.AIFECT_BLOCKED)]:[]});
export const loungeAuthorSQL=`CASE WHEN u.id IS NULL OR u.provider='deleted' THEN '탈퇴한 회원' ELSE ${publicNameSQL('u')} END`;
export const loungePostAuthorSQL=`CASE WHEN p.category='notice' THEN '${loungeTeam.name}' ELSE ${loungeAuthorSQL} END`;
export const officialLoungeNoticeSQL=id=>`EXISTS(SELECT 1 FROM lounge_moderation n
 WHERE n.id='notice:'||${id} AND n.target_kind='lounge_post' AND n.action='notice')`;
export const isLoungeTeamComment=(env,post,authorId)=>post.category==='notice'&&
 (configuredAdminIds(env).includes(authorId)||post.official_notice&&post.user_id===authorId);
const searchFields={title:'p.title',body:'p.body',author:loungePostAuthorSQL};
const publicId="CASE WHEN u.provider!='deleted' THEN (SELECT code FROM public_profile_ids pp WHERE pp.user_id=u.id) END";
const profiles=`CASE WHEN u.provider!='deleted' THEN pr.id END profile_id,CASE WHEN u.provider!='deleted' THEN pr.image_version END image_version,${publicId} public_id`;
const postFrom='FROM lounge_posts p LEFT JOIN users u ON u.id=p.user_id LEFT JOIN producers pr ON pr.user_id=u.id';
const postFields=`p.id,p.category,p.title,p.created,p.updated,p.version,p.pinned,
 ${loungePostAuthorSQL} author,
 CASE WHEN p.category!='notice' AND u.provider!='deleted' THEN pr.id END profile_id,
 CASE WHEN p.category!='notice' AND u.provider!='deleted' THEN pr.image_version END image_version,
 CASE WHEN p.category!='notice' THEN ${publicId} END public_id,
 p.track_id IS NOT NULL has_music,
 EXISTS(SELECT 1 FROM lounge_images a WHERE a.post_id=p.id) has_images,
 (SELECT count(*) FROM lounge_likes l JOIN users lu ON lu.id=l.user_id AND lu.provider!='deleted' WHERE l.post_id=p.id) likes`;
const countComments=(env)=>{const c=notBlocked(env,'c.user_id'),root=notBlocked(env,'root.user_id');return {sql:`(SELECT count(*) FROM lounge_comments c JOIN users cu ON cu.id=c.user_id AND cu.provider!='deleted'
 WHERE c.post_id=p.id AND ${commentVisible()} ${c.sql} AND NOT EXISTS(SELECT 1 FROM lounge_comments root WHERE root.id=c.parent_id AND NOT (1=1 ${root.sql}))) comment_count`,args:[...c.args,...root.args]};};
function pageParam(q,key='page'){
 const page=Number(q.get(key)||1);
 if(!Number.isSafeInteger(page)||page<1||page>1000)fail(400,'페이지 번호를 확인해 주세요.');
 return page;
}
export async function loungeList(env,q,user){
 const category=q.get('category')||'',term=(q.get('q')||'').trim().slice(0,100),sort=q.get('sort')||'new',scope=q.get('scope')||'all';
 if((category&&!Object.hasOwn(loungeCategories,category))||!['new','popular'].includes(sort)||!Object.hasOwn(loungeSearchScopes,scope))fail(400,'목록 조건을 확인해 주세요.');
 const page=pageParam(q),block=notBlocked(env,'p.user_id'),comments=countComments(env);
 const where=[postVisible()+block.sql],args=[...block.args];
 if(category){where.push('p.category=?');args.push(category);}
 if(term){
  const fields=scope==='all'?Object.values(searchFields):[searchFields[scope]];
  where.push('('+fields.map(field=>`instr(lower(${field}),lower(?))>0`).join(' OR ')+')');
  args.push(...fields.map(()=>term));
 }
 const popularity=sort==='popular'?
  "CASE WHEN category='notice' OR created<unixepoch()-2592000 THEN 0 ELSE (4.0*likes+6.0*min(comment_count,50))/(1.0+max(0,unixepoch()-created)/172800.0) END DESC,":'';
 const order=`pinned DESC,${popularity} created DESC,id DESC`;
 const staff=isAdmin(env,user);
 const list=await rows(env,`WITH matches AS NOT MATERIALIZED (
  SELECT ${postFields},${comments.sql}${staff?',p.user_id':''} ${postFrom} WHERE ${where.join(' AND ')}
 ), regular AS (
  SELECT * FROM matches WHERE category!='notice' ORDER BY ${order} LIMIT ? OFFSET ?
 )
 SELECT * FROM (SELECT * FROM regular
  ${page===1?"UNION ALL SELECT * FROM matches WHERE category='notice'":''}
 ) ORDER BY ${order}`,
 ...comments.args,...args,loungeLimits.page+1,(page-1)*loungeLimits.page);
 let regularCount=0;
 const items=list.filter(post=>post.category==='notice'||++regularCount<=loungeLimits.page);
 return {items,page,more:page<1000&&regularCount>loungeLimits.page};
}
export async function publicLoungePost(env,id,{required=true}={}){
 const block=notBlocked(env,'p.user_id');
 const post=await one(env,`SELECT * FROM lounge_posts p WHERE p.id=? AND ${postVisible()}${block.sql}`,id,...block.args);
 if(!post&&required){
  const old=await one(env,`SELECT deleted,hidden,NOT (${reportVisibleSQL('lounge_post','p.id')}) moderated FROM lounge_posts p WHERE p.id=?${block.sql}`,id,...block.args);
  if(old?.deleted)fail(410,'삭제된 게시글입니다.');
  if(old?.hidden||old?.moderated)fail(404,'공개가 제한된 게시글입니다.');
  fail(404,'게시글을 찾을 수 없습니다.');
 }
 return post;
}
const musicRow=t=>({id:t.id,title:t.title,artist:t.artist,kind:t.kind,cover_mode:t.cover_mode,duet_parent_id:t.duet_parent_id,
 has_cover:t.has_cover,cover_version:t.cover_version,artwork_id:t.artwork_id,producer_id:t.producer_id,duration:t.duration});
const attachable=()=>`${VISIBLE()} AND NOT (t.kind='cover' AND t.cover_mode='duet' AND t.duet_parent_id IS NULL)`;
export async function loungeMusic(env,{id,term,kind,page=1}){
 const where=[attachable()],args=[];
 if(id){where.push('t.id=?');args.push(id);}
 if(kind){where.push('t.kind=?');args.push(kind);}
 if(term){where.push(`(instr(lower(t.title),lower(?))>0 OR (t.kind='original' AND instr(lower(COALESCE(a.name,'')),lower(?))>0)
  OR instr(lower((SELECT ${publicNameSQL('song_user')} FROM users song_user WHERE song_user.id=t.user_id)),lower(?))>0)`);args.push(term,term,term);}
 const tracks=await trackList(env,where.join(' AND '),args,'t.created DESC,t.id DESC',id?1:21,false,false,(page-1)*20);
 return {items:tracks.slice(0,20).map(musicRow),more:tracks.length>20};
}
export async function loungeComments(env,id,user,q){
 const staff=isAdmin(env,user)&&q.get('manage')==='1';
 const access=staff?postReadable(env,user):{sql:postVisible(),args:[]};
 const postBlock=notBlocked(env,'p.user_id');
 const post=await one(env,`SELECT p.category,p.user_id,${officialLoungeNoticeSQL('p.id')} official_notice
  FROM lounge_posts p WHERE p.id=? AND ${access.sql}${postBlock.sql}`,id,...access.args,...postBlock.args);
 if(!post){await publicLoungePost(env,id);fail(404,'게시글을 찾을 수 없습니다.');}
 const block=notBlocked(env,'c.user_id'),replyBlock=notBlocked(env,'child.user_id');
 const own=!staff&&user;
 const owned=(c)=>own?` OR (${c}.user_id=? AND ${c}.deleted=0 AND ${c}.body<>'')`:'';
 const ownerArgs=own?[user.id]:[];
 const target=q.get('comment')||'',page=pageParam(q,'comments'),replyPage=pageParam(q,'replies');
 const parent=q.get('parent')||'';
 if(parent&&!await one(env,`SELECT 1 FROM lounge_comments c WHERE c.id=? AND c.post_id=? AND c.parent_id IS NULL
  AND (${staff?'1':commentAllowed()}${owned('c')})${block.sql}`,parent,id,...ownerArgs,...block.args))fail(404,'댓글을 찾을 수 없습니다.');
 const replies=`SELECT 1 FROM lounge_comments child JOIN users cu ON cu.id=child.user_id AND cu.provider!='deleted'
  WHERE child.parent_id=c.id AND (${staff?"child.body<>''":commentVisible('child')}${owned('child')})${replyBlock.sql}`;
 const visible=staff?`(c.body<>'' AND u.provider!='deleted' OR EXISTS(${replies}))`:
  `((${commentAllowed()} AND (${commentVisible()} AND u.provider!='deleted' OR EXISTS(${replies})))${owned('c')})`;
 const scrubbed=staff?"c.body='' OR u.provider='deleted'":"c.deleted>0 OR u.provider='deleted'";
 const list=await rows(env,`SELECT c.id,c.parent_id,c.created,c.edited,c.version,c.user_id, c.user_id=? own,
 EXISTS(${replies}) has_replies,
 CASE WHEN ${scrubbed} THEN '' ELSE c.body END body,
 CASE WHEN ${scrubbed} THEN '' ELSE ${loungeAuthorSQL} END author,
 ${profiles},CASE WHEN c.deleted>0 THEN 'deleted' WHEN NOT (${commentVisible()}) THEN 'hidden' ELSE 'public' END state
 ${staff?',c.admin_deleted':''}
 FROM lounge_comments c JOIN users u ON u.id=c.user_id LEFT JOIN producers pr ON pr.user_id=u.id
 WHERE c.post_id=? AND c.parent_id IS ? AND ${visible}${block.sql}
 AND EXISTS(SELECT 1 FROM lounge_posts p WHERE p.id=c.post_id AND ${access.sql})
 ORDER BY (c.id=? OR c.id=(SELECT parent_id FROM lounge_comments WHERE id=? AND post_id=c.post_id)) DESC,c.created,c.id
 LIMIT 31 OFFSET ?`,user?.id||'',...ownerArgs,...replyBlock.args,id,parent||null,...ownerArgs,...replyBlock.args,...ownerArgs,...block.args,...access.args,
 target,target,((parent?replyPage:page)-1)*30);
 const items=list.slice(0,30).map(({user_id,...c})=>{
  if(!c.body)return {id:c.id,parent_id:c.parent_id,created:c.created,has_replies:c.has_replies,deleted:true};
  if(staff)c.user_id=user_id;
  return isLoungeTeamComment(env,post,user_id)?
   {...c,official:true,author:loungeTeam.name,profile_id:null,image_version:null,public_id:null}:c;
 });
 return {items,more:list.length>30};
}
export async function loungeDetail(env,id,user){
 const comments=countComments(env),access=postReadable(env,user),block=notBlocked(env,'p.user_id'),staff=isAdmin(env,user);
 const post=await one(env,`SELECT ${postFields},${comments.sql},p.body,p.user_id=? own,p.track_id,${postState} state
 ${staff?',p.user_id,p.admin_deleted':''},
 EXISTS(SELECT 1 FROM lounge_likes l WHERE l.post_id=p.id AND l.user_id=?) liked
 ${postFrom} WHERE p.id=? AND ${access.sql}${block.sql}`,...comments.args,user?.id||'',user?.id||'',id,...access.args,...block.args);
 if(!post){
  await publicLoungePost(env,id);
  fail(404,'게시글을 찾을 수 없습니다.');
 }
 const images=await rows(env,'SELECT id FROM lounge_images WHERE post_id=? ORDER BY position,id',id);
 const track=post.track_id?(await loungeMusic(env,{id:post.track_id})).items[0]||null:null;
 const reason=post.own&&post.state==='hidden'?await one(env,`SELECT m.id,m.reason,m.public_note FROM lounge_moderation m
  JOIN json_each(m.actions) a ON a.value='hide' WHERE m.target_kind='lounge_post' AND m.target_id=? AND m.member_id=? AND m.notified=1
  ORDER BY m.created DESC,m.rowid DESC LIMIT 1`,id,user.id):null;
 const {track_id,...safe}=post;
 return {...safe,images:images.map(i=>i.id),track,restriction_reason:reason||null};
}
export async function loungeReportTarget(env,kind,id){
 if(kind==='lounge_post'){
  const post=await publicLoungePost(env,id,{required:false});
  return post&&{id,owner:post.user_id,title:post.title,excerpt:post.body.slice(0,800),post_id:id};
 }
 const scope=notBlocked(env,'c.user_id'),parentScope=notBlocked(env,'p.user_id');
 return one(env,`SELECT c.id,c.user_id owner,c.post_id,p.category,p.user_id post_owner,${officialLoungeNoticeSQL('p.id')} official_notice,
 '라운지 댓글' title,substr(c.body,1,800) excerpt
 FROM lounge_comments c JOIN lounge_posts p ON p.id=c.post_id JOIN users u ON u.id=c.user_id
 WHERE c.id=? AND u.provider!='deleted' AND ${commentVisible()}${scope.sql} AND ${postVisible()}${parentScope.sql}
 AND NOT EXISTS(SELECT 1 FROM lounge_comments p WHERE p.id=c.parent_id AND NOT(1=1 ${parentScope.sql}))`,id,...scope.args,...parentScope.args,...parentScope.args);
}
