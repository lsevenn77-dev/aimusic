import {hash,isAdmin,requireUser} from './auth.js';
import {isConsoleAdmin} from './admin-session.js';
import {isMcpAdmin} from './admin-mcp-auth.js';
import {attachmentBytes,attachmentResponse} from './case-images.js';
import {fail,json,now,one,query,rate,rows,run,str} from './db.js';
import {publicNameSQL} from './identity.js';
import {loungeCategories,loungeLimits,loungeTarget} from '../shared/lounge.js';
import {eraseLoungeComments,eraseLoungePosts} from './lounge-removal.js';
import {commentVisible,loungeComments,loungeDetail,loungeList,loungeMemberSQL,loungeMusic,notBlocked,postVisible,publicLoungePost} from './lounge-read.js';
import {requestKey} from './support-inquiries.js';
import {reportVisibleSQL} from './support-visibility.js';

const validId=s=>typeof s==='string'&&/^[\w-]{1,96}$/.test(s);
const pageSize=loungeLimits.page;
const admit=async(env,user)=>{
 requireUser(user);
 if(!await one(env,`SELECT 1 WHERE ${loungeMemberSQL('?')}`,user.id))fail(403,'이 계정은 라운지를 이용할 수 없습니다.');
};
const result=(id,replayed=false)=>json({id,...(replayed?{replayed}:{})},replayed?200:201);
const same=(old,fingerprint)=>{if(old&&old.request_hash!==fingerprint)fail(409,'이미 다른 내용에 사용한 요청입니다.');return old;};
function versionFor(b){if(!Number.isSafeInteger(b?.version)||b.version<1)fail(400,'내용을 다시 확인해 주세요.');return b.version;}

async function savePost(req,env,user,post,admin){
 if(!admin)await admit(env,user);
 if(post&&post.user_id!==user.id)fail(403,'작성자만 게시글을 수정할 수 있습니다.');
 const b=await req.json(),key=await requestKey(user,b?.request_id,'lp');
 const version=post?versionFor(b):0,category=admin?'notice':b.category;
 if(!Object.hasOwn(loungeCategories,category)||(category==='notice'&&!admin))fail(400,'말머리를 확인해 주세요.');
 const title=str(b.title,loungeLimits.title),body=str(b.body,loungeLimits.body),track=b.track_id===undefined?post?.track_id||null:b.track_id||null,keep=b.keep_images??[];
 if(track!==null&&!validId(track))fail(400,'첨부 음악을 확인해 주세요.');
 if(!Array.isArray(keep)||keep.length>loungeLimits.images||keep.some(v=>!validId(v))||new Set(keep).size!==keep.length||(!post&&keep.length))fail(400,'첨부 이미지를 확인해 주세요.');
 const fingerprint=await hash(JSON.stringify([post?.id||null,category,title,body,track,keep,b.images||[],version,admin&&b.pinned===true]));
 const find=()=>post?one(env,'SELECT last_edit_hash request_hash FROM lounge_posts WHERE id=? AND last_edit_id=?',post.id,key):
  one(env,'SELECT request_hash FROM lounge_posts WHERE id=? AND user_id=?',key,user.id);
 if(same(await find(),fingerprint))return result(post?.id||key,true);
 if(post&&version!==post.version)fail(409,'게시글이 변경되었습니다. 새로 확인해 주세요.');
 await rate(env,'lounge-post:'+user.id,admin?60:12,3600);
 if(track&&track!==post?.track_id&&!(await loungeMusic(env,{id:track})).items.length)fail(400,'첨부할 수 있는 공개 음악을 선택해 주세요.');
 const images=await attachmentBytes(b.images,loungeLimits.images-keep.length);
 const postId=post?.id||key,at=now();
 if(keep.length){
  const found=await one(env,'SELECT count(*) n FROM lounge_images WHERE post_id=? AND id IN (SELECT value FROM json_each(?))',postId,JSON.stringify(keep));
  if(found.n!==keep.length)fail(400,'첨부 이미지를 확인해 주세요.');
 }
 const serviceOperator=admin&&(isConsoleAdmin(user)||isMcpAdmin(user));
 const write=post?query(env,`UPDATE lounge_posts AS p SET category=?,title=?,body=?,track_id=?,updated=?,version=version+1,
  last_edit_id=?,last_edit_hash=? WHERE p.id=? AND p.user_id=? AND p.version=? AND ${postVisible()} RETURNING id`,
  category,title,body,track,at,key,fingerprint,postId,user.id,version):
  query(env,`INSERT INTO lounge_posts(id,user_id,category,title,body,track_id,request_hash,pinned,created,updated)
   SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${serviceOperator?'1':loungeMemberSQL('?')} RETURNING id`,
   postId,user.id,category,title,body,track,fingerprint,admin&&b.pinned===true?1:0,at,at,...(serviceOperator?[]:[user.id]));
 const guard=post?'EXISTS(SELECT 1 FROM lounge_posts WHERE id=? AND last_edit_id=? AND last_edit_hash=?)':'EXISTS(SELECT 1 FROM lounge_posts WHERE id=?)';
 const guardArgs=post?[postId,key,fingerprint]:[postId],imageIds=images.map((_,i)=>key+'-'+i);
 const writes=[write];
 if(post)writes.push(query(env,`DELETE FROM lounge_images WHERE post_id=? AND id NOT IN (SELECT value FROM json_each(?)) AND ${guard}`,postId,JSON.stringify([...keep,...imageIds]),...guardArgs));
 for(const [i,imageId] of keep.entries())writes.push(query(env,`UPDATE lounge_images SET position=? WHERE id=? AND post_id=? AND ${guard}`,i,imageId,postId,...guardArgs));
 for(const [i,data] of images.entries())writes.push(query(env,`INSERT INTO lounge_images(id,post_id,position,data) SELECT ?,?,?,? WHERE ${guard} ON CONFLICT(id) DO NOTHING`,imageIds[i],postId,keep.length+i,data,...guardArgs));
 if(admin)writes.push(query(env,`INSERT INTO lounge_moderation(id,target_kind,target_id,actor_id,action,note,request_hash,created)
  SELECT ?,?,?,?,?,?,?,? WHERE ${guard}`,'notice:'+key,'lounge_post',postId,user.id,'notice','',fingerprint,at,...guardArgs));
 try{
  const [written]=await env.DB.batch(writes);
  if(!written.results.length){
   if(!serviceOperator)await admit(env,user);
   fail(409,'게시글이 변경되었습니다. 새로 확인해 주세요.');
  }
 }catch(error){if(same(await find(),fingerprint))return result(postId,true);throw error;}
 return post?json({id:postId}):result(postId);
}

async function addComment(env,post,user,b){
 const key=await requestKey(user,b?.request_id,'lc'),body=str(b.body,loungeLimits.comment),parent=b.parent_id||null;
 if(parent!==null&&!validId(parent))fail(400,'댓글을 확인해 주세요.');
 const fingerprint=await hash(JSON.stringify([post.id,body,parent]));
 const find=()=>one(env,'SELECT request_hash FROM lounge_comments WHERE id=? AND user_id=?',key,user.id);
 if(same(await find(),fingerprint))return result(key,true);
 let parentOwner;
 if(parent){
  const block=notBlocked(env,'c.user_id'),p=await one(env,`SELECT c.user_id,u.provider FROM lounge_comments c JOIN users u ON u.id=c.user_id
   WHERE c.post_id=? AND c.id=? AND c.parent_id IS NULL AND ${commentVisible()}${block.sql}`,post.id,parent,...block.args);
  if(!p||p.provider==='deleted')fail(404,'답글을 달 수 없는 댓글입니다.');parentOwner=p.user_id;
 }
 await rate(env,'lounge-comment:'+user.id,24,600);
 const at=now(),shown=`EXISTS(SELECT 1 FROM lounge_posts p WHERE p.id=? AND ${postVisible()})`;
 const block=notBlocked(env,'c.user_id');
 const guard=parent?` AND EXISTS(SELECT 1 FROM lounge_comments c JOIN users u ON u.id=c.user_id WHERE c.id=? AND c.post_id=? AND c.parent_id IS NULL AND u.provider!='deleted' AND ${commentVisible()}${block.sql})`:'';
 const writes=[query(env,`INSERT INTO lounge_comments(id,post_id,user_id,parent_id,body,request_hash,created)
  SELECT ?,?,?,?,?,?,? WHERE ${shown} AND ${loungeMemberSQL('?')}${guard} RETURNING id`,key,post.id,user.id,parent,body,fingerprint,at,post.id,user.id,...(parent?[parent,post.id,...block.args]:[]))];
 const targets=new Map([[post.user_id,'lounge_comment']]);
 if(parentOwner)targets.set(parentOwner,'lounge_reply');
 for(const [recipient,kind] of targets){
  if(recipient===user.id||(env.AIFECT_BLOCKED||[]).includes(recipient))continue;
  const batchId=['lounge',recipient,post.id,kind,Math.floor(at/300)].join(':');
  writes.push(query(env,`INSERT INTO activity_notifications(id,recipient,actor_id,kind,target_kind,target,entity_id,source_title,detail,created)
  SELECT ?,?,?,?,'lounge',?,?,?,?,? WHERE EXISTS(SELECT 1 FROM lounge_comments WHERE id=?)
   AND EXISTS(SELECT 1 FROM users WHERE id=? AND provider!='deleted')
   AND NOT EXISTS(SELECT 1 FROM user_blocks WHERE (user_id=? AND blocked_id=?) OR (user_id=? AND blocked_id=?))
  ON CONFLICT(id) DO UPDATE SET actor_id=excluded.actor_id,entity_id=excluded.entity_id,created=excluded.created,read_at=0`,
  batchId,recipient,user.id,kind,post.id,key,post.title,kind==='lounge_reply'?'내 댓글에 답글이 등록되었습니다.':'내 게시글에 댓글이 등록되었습니다.',at,
  key,recipient,recipient,user.id,user.id,recipient));
 }
 try{const [saved]=await env.DB.batch(writes);if(!saved.results.length)fail(404,'댓글을 등록할 수 없습니다.');}
 catch(error){if(same(await find(),fingerprint))return result(key,true);throw error;}
 return result(key);
}

async function changeComment(req,env,post,user,cid){
 const b=await req.json(),version=versionFor(b),deleteIt=req.method==='DELETE';
 const existing=await one(env,'SELECT user_id FROM lounge_comments WHERE id=? AND post_id=?',cid,post.id);
 if(!existing)fail(404,'댓글을 찾을 수 없습니다.');
 if(existing.user_id!==user.id)fail(403,'작성자만 댓글을 변경할 수 있습니다.');
 const at=now(),args=[cid,user.id,post.id,version];
 const scope=`c.id=? AND c.user_id=? AND c.post_id=? AND c.version=? AND ${commentVisible()}
  AND EXISTS(SELECT 1 FROM lounge_posts p WHERE p.id=c.post_id AND ${postVisible()})`;
 const saved=deleteIt?(await env.DB.batch(eraseLoungeComments(env,scope,args,at))).at(-1).meta.changes:
  await one(env,`UPDATE lounge_comments AS c SET body=?,edited=?,version=version+1 WHERE ${scope} RETURNING id`,str(b.body,loungeLimits.comment),at,...args);
 if(!saved)fail(409,'댓글이 변경되었습니다. 새로 확인해 주세요.');
 return json({ok:true});
}
async function countView(req,env,post,user){
 if(user?.id===post.user_id)return json({counted:false});
 const at=now(),day=Math.floor(at/86400);
 const ip=req.headers.get('cf-connecting-ip')||'local',key='lounge-view:'+day+':'+await hash((env.VISITOR_HASH_SECRET||'')+'\n'+(user?'member:'+user.id:'guest:'+ip)+'\n'+post.id);
 const [inserted]=await env.DB.batch([
  query(env,`INSERT INTO rate_limits(key,count,expires) SELECT ?,1,? WHERE EXISTS(SELECT 1 FROM lounge_posts p WHERE p.id=? AND ${postVisible()})
   ON CONFLICT(key) DO NOTHING RETURNING key`,key,(day+1)*86400,post.id),
  query(env,`INSERT INTO lounge_views(post_id,day,count) SELECT ?,?,1 WHERE changes()=1
   ON CONFLICT(post_id,day) DO UPDATE SET count=count+1`,post.id,day)
 ]);
 return json({counted:!!inserted.results.length});
}
async function adminList(env,q){
 const term=(q.get('q')||'').trim().slice(0,100),category=q.get('category')||'',comments=q.get('mode')==='comments',offset=Number(q.get('offset')||0);
 if(!Number.isSafeInteger(offset)||offset<0||offset>25000||(category&&!Object.hasOwn(loungeCategories,category)))fail(400,'목록 조건을 확인해 주세요.');
 const who=`CASE WHEN ${comments?'0':"p.category='notice'"} THEN '운영자' WHEN u.id IS NULL OR u.provider='deleted' THEN '탈퇴한 회원' ELSE ${publicNameSQL('u')} END`;
 const item=comments?'c':'p',kind=comments?'lounge_comment':'lounge_post';
 const filters=[],args=[];
 if(category){filters.push('p.category=?');args.push(category);}
 if(term){filters.push(`(instr(lower(p.title),lower(?)) OR instr(lower(${item}.body),lower(?)) OR instr(lower(${who}),lower(?)))`);args.push(term,term,term);}
 const items=await rows(env,`SELECT ${item}.id,${item}.version,${item}.created,${item}.deleted,${item}.hidden,${item}.body,${item}.user_id,
 p.category,CASE WHEN p.deleted>0 THEN '삭제된 게시글' ELSE p.title END title,p.id post_id,p.pinned,${who} author,u.provider='deleted' withdrawn,
 (SELECT code FROM public_profile_ids k WHERE k.user_id=u.id) public_id,
 CASE WHEN ${reportVisibleSQL(kind,item+'.id')} THEN 0 ELSE 1 END reported_hidden,
 (SELECT count(*) FROM support_reports r WHERE r.target_kind='${kind}' AND r.target_id=${item}.id) reports
 FROM lounge_posts p ${comments?'JOIN lounge_comments c ON p.id=c.post_id':''} LEFT JOIN users u ON u.id=${item}.user_id
 ${filters.length?'WHERE '+filters.join(' AND '):''} ORDER BY ${item}.created DESC,${item}.id DESC LIMIT ? OFFSET ?`,...args,pageSize+1,offset);
 return json({items:items.slice(0,pageSize),more:items.length>pageSize});
}

async function moderate(env,user,kind,target,b){
 const version=versionFor(b),action=b.action,key=await requestKey(user,b.request_id,'lm');
 if(!['hide','restore','pin','unpin','edit'].includes(action))fail(400,'처리 방식을 선택해 주세요.');
 const edit=action==='edit',note=edit?'':str(b.note,1200);
 const content=edit?[str(b.title,loungeLimits.title),str(b.body,loungeLimits.body)]:[];
 const post=kind==='lounge_post',table=post?'lounge_posts':'lounge_comments';
 const current=await one(env,`SELECT version,deleted${post?',category':''} FROM ${table} WHERE id=?`,target);
 if(!current)fail(404,'대상을 찾을 수 없습니다.');
 const fingerprint=await hash(JSON.stringify([kind,target,action,note,version,...content]));
 const find=()=>one(env,'SELECT request_hash FROM lounge_moderation WHERE id=?',key);
 if(same(await find(),fingerprint))return result(target,true);
 if(current.deleted||current.version!==version)fail(409,'대상이 변경되었습니다. 다시 확인해 주세요.');
 const pin=action==='pin'||action==='unpin';
 if(pin&&current.category!=='notice')fail(400,'공지글만 고정할 수 있습니다.');
 if(edit&&current.category!=='notice')fail(400,'공지글만 제목과 본문을 수정할 수 있습니다.');
 const at=now(),col=pin?'pinned':'hidden',next=action==='hide'||action==='pin'?1:0;
 const guard='EXISTS(SELECT 1 FROM lounge_moderation WHERE id=?)';
 const writes=[
  query(env,`INSERT INTO lounge_moderation(id,target_kind,target_id,actor_id,action,note,request_hash,created)
   SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM ${table} WHERE id=? AND version=? AND deleted=0) RETURNING id`,
   key,kind,target,user.id,action,note,fingerprint,at,target,version),
  edit?query(env,`UPDATE lounge_posts SET title=?,body=?,updated=?,version=version+1 WHERE id=? AND version=? AND ${guard}`, ...content,at,target,version,key):
   query(env,`UPDATE ${table} SET ${col}=?,version=version+1 WHERE id=? AND version=? AND ${guard}`,next,target,version,key)
 ];
 if(action==='restore'){
  const selected="target_kind=? AND target_id=? AND status IN ('removed','appealed','upheld')";
  writes.push(query(env,`INSERT INTO support_report_events(id,report_id,actor_id,action,note,created)
   SELECT ?||id,id,?,'restored',?,? FROM support_reports WHERE ${selected} AND ${guard}`,key+':',user.id,note,at,kind,target,key));
  writes.push(query(env,`UPDATE support_reports SET status='restored',decision=?,version=version+1,resolved=? WHERE ${selected} AND ${guard}`,note,at,kind,target,key));
 }
 try{const [saved]=await env.DB.batch(writes);if(!saved.results.length)fail(409,'대상이 변경되었습니다. 다시 확인해 주세요.');}
 catch(error){if(same(await find(),fingerprint))return result(target,true);throw error;}
 return json({ok:true});
}

export async function loungeRoute(req,env,path,user){
 const admin=path==='/api/admin/lounge'||path.startsWith('/api/admin/lounge/');
 if(!admin&&path!=='/api/lounge'&&!path.startsWith('/api/lounge/'))return null;
 const q=new URL(req.url).searchParams,method=req.method;
 if(admin){
  if(!isAdmin(env,user))fail(403,'관리자만 이용할 수 있습니다.');
  if(path==='/api/admin/lounge'&&method==='GET')return adminList(env,q);
  if(path==='/api/admin/lounge'&&method==='POST')return savePost(req,env,user,null,true);
  const match=/^\/api\/admin\/lounge\/(lounge_post|lounge_comment)\/([\w-]{1,96})$/.exec(path);
  if(match&&loungeTarget(match[1])){
   if(method==='GET'){
    const own=await rows(env,'SELECT actor_id,action,note,created FROM lounge_moderation WHERE target_kind=? AND target_id=? ORDER BY created,id',match[1],match[2]);
    const reports=await rows(env,`SELECT e.actor_id,e.action,e.note,e.created FROM support_report_events e JOIN support_reports r ON r.id=e.report_id WHERE r.target_kind=? AND r.target_id=? ORDER BY e.created,e.id`,match[1],match[2]);
    return json({history:[...own,...reports].sort((a,b)=>a.created-b.created)});
   }
   if(method==='POST')return moderate(env,user,match[1],match[2],await req.json());
  }
  fail(404,'관리 대상을 찾을 수 없습니다.');
 }
 if(path==='/api/lounge'){
  if(method==='GET')return json(await loungeList(env,q));
  if(method==='POST')return savePost(req,env,user,null,false);
 }
 if(path==='/api/lounge/music'&&method==='GET'){
  await admit(env,user);
  const trackId=q.get('id');
  if(trackId!==null){
   if(!validId(trackId))fail(400,'곡을 확인해 주세요.');
   const {items}=await loungeMusic(env,{id:trackId});
   if(!items.length)fail(404,'현재 감상할 수 없는 곡입니다.');
   return json({track:items[0]});
  }
  const page=Number(q.get('page')||1),kind=q.get('kind')||'';
  if(!Number.isSafeInteger(page)||page<1||page>1000||!['','original','cover'].includes(kind))fail(400,'검색 조건을 확인해 주세요.');
  return json(await loungeMusic(env,{term:(q.get('q')||'').trim().slice(0,100),kind,page}));
 }
 const match=/^\/api\/lounge\/([\w-]{1,96})(?:\/(images|comments|like|views|music)(?:\/([\w-]{1,96}))?)?$/.exec(path);
 if(!match)fail(404,'라운지 페이지를 찾을 수 없습니다.');
 const [,pid,section,sub]=match;
 if(method==='GET'&&!section)return json({post:await loungeDetail(env,pid,user)});
 const post=await publicLoungePost(env,pid);
 if((method==='GET'||method==='HEAD')&&section==='images'&&sub){
  const found=await one(env,`SELECT a.data FROM lounge_images a JOIN lounge_posts p ON p.id=a.post_id WHERE a.post_id=? AND a.id=? AND ${postVisible()}`,pid,sub);
  if(!found)fail(404,'첨부 이미지를 찾을 수 없습니다.');return attachmentResponse(req,found.data);
 }
 if(method==='GET'&&section==='music'&&!sub){
  const track=post.track_id&&(await loungeMusic(env,{id:post.track_id})).items[0];
  if(!track)fail(404,'현재 감상할 수 없는 곡입니다.');
  return json({track});
 }
 if(method==='GET'&&section==='comments'&&!sub)return json(await loungeComments(env,pid,user,q));
 if(method==='POST'&&section==='views'&&!sub)return countView(req,env,post,user);
 await admit(env,user);
 if(!section&&method==='PATCH')return savePost(req,env,user,post,false);
 if(!section&&method==='DELETE'){
  if(post.user_id!==user.id)fail(403,'작성자만 게시글을 삭제할 수 있습니다.');
  const b=await req.json();
  const writes=eraseLoungePosts(env,`p.id=? AND p.user_id=? AND p.version=? AND ${postVisible()}`,[pid,user.id,versionFor(b)],now());
  const deleted=(await env.DB.batch(writes)).at(-1).meta.changes;
  if(!deleted)fail(409,'게시글이 변경되었습니다. 다시 확인해 주세요.');
  return json({ok:true});
 }
 if(section==='comments'){
  if(method==='POST'&&!sub)return addComment(env,post,user,await req.json());
  if(sub&&['PATCH','DELETE'].includes(method))return changeComment(req,env,post,user,sub);
 }
 if(section==='like'&&!sub&&['PUT','DELETE'].includes(method)){
  await rate(env,'lounge-like:'+user.id,100,3600);
  if(method==='PUT')await run(env,`INSERT INTO lounge_likes(post_id,user_id,created) SELECT ?,?,? WHERE EXISTS(
   SELECT 1 FROM lounge_posts p WHERE p.id=? AND ${postVisible()}) AND ${loungeMemberSQL('?')} ON CONFLICT DO NOTHING`,pid,user.id,now(),pid,user.id);
  else await run(env,'DELETE FROM lounge_likes WHERE post_id=? AND user_id=?',pid,user.id);
  const current=await loungeDetail(env,pid,user);
  return json({liked:!!current.liked,likes:current.likes});
 }
 fail(405,'지원하지 않는 요청입니다.');
}
