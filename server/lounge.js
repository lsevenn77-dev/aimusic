import {youtubeMetadata} from './artist-showcase.js';
import {hash,isAdmin,requireUser} from './auth.js';
import {isConsoleAdmin} from './admin-session.js';
import {isMcpAdmin} from './admin-mcp-auth.js';
import {attachmentBytes,attachmentResponse} from './case-images.js';
import {fail,json,now,one,query,rate,rows,run,str} from './db.js';
import {loungeCategories,loungeDocumentPrefix,loungeDocumentText,loungeHasText,loungeLimits,loungeTarget,loungeVideoId,loungeVideoURL} from '../shared/lounge-content.js';
import {loungeAdminDetail,loungeAdminImage,loungeAdminList,loungeAdminMember,loungeSummary} from './lounge-admin.js';
import {loungeSanction,moderateLounge} from './lounge-moderation.js';
import {loungePermissions,loungeVersion,loungeWriteSQL,requireLoungeWrite} from './lounge-policy.js';
import {eraseLoungeComments,eraseLoungePosts} from './lounge-removal.js';
import {commentVisible,loungeComments,loungeCommentsOpenSQL,loungeDetail,loungeList,loungeMemberSQL,loungeMusic,loungePostMusicIds,notBlocked,postReadable,postVisible,publicLoungePost} from './lounge-read.js';
import {cleanLoungeDocument,encodeLoungeDocument,readLoungeDocument} from '../shared/lounge-document.js';
import {requestKey} from './support-inquiries.js';

const validId=s=>typeof s==='string'&&/^[\w-]{1,96}$/.test(s);
const admit=async(env,user)=>{
 requireUser(user);
 if(!await one(env,`SELECT 1 WHERE ${loungeMemberSQL('?')}`,user.id))fail(403,'이 계정은 라운지를 이용할 수 없습니다.');
};
const result=(id,replayed=false)=>json({id,...(replayed?{replayed}:{})},replayed?200:201);
const same=(old,fingerprint)=>{if(old&&old.request_hash!==fingerprint)fail(409,'이미 다른 내용에 사용한 요청입니다.');return old;};
const requireOpenComments=post=>{if(post.category==='notice')fail(403,'공지글에는 댓글과 답글을 작성할 수 없습니다.');};

async function savePost(req,env,user,post,admin){
 if(!admin){await admit(env,user);await requireLoungeWrite(env,user.id,'post');}
 if(post&&post.user_id!==user.id)fail(403,'작성자만 게시글을 수정할 수 있습니다.');
 const b=await req.json(),key=await requestKey(user,b?.request_id,'lp');
 const version=post?loungeVersion(b):0,category=admin?'notice':b.category;
 if(!Object.hasOwn(loungeCategories,category)||(category==='notice'&&!admin))fail(400,'말머리를 확인해 주세요.');
 const title=str(b.title,loungeLimits.title),keep=b.keep_images??[];
 let track=b.track_id===undefined?post?.track_id||null:b.track_id||null;
 if(track!==null&&!validId(track))fail(400,'첨부 음악을 확인해 주세요.');
 if(!Array.isArray(keep)||keep.length>loungeLimits.images||keep.some(v=>!validId(v))||new Set(keep).size!==keep.length||(!post&&keep.length))fail(400,'첨부 이미지를 확인해 주세요.');
 const imageCount=b.images===undefined?0:Array.isArray(b.images)?b.images.length:Infinity;
 if(imageCount+keep.length>loungeLimits.images)fail(400,'첨부 이미지는 최대 '+loungeLimits.images+'장까지 등록할 수 있습니다.');
 const imageIds=Array.from({length:imageCount},(_,i)=>key+'-'+i);
 let body,document,order=[...keep,...imageIds];
 if(b.document!==undefined){
  if(admin||b.track_id!==undefined)fail(400,'본문 형식을 확인해 주세요.');
  try{document=cleanLoungeDocument(b.document,{pending:true});}catch{fail(400,'본문 서식 또는 첨부 위치를 확인해 주세요.');}
  if(!loungeHasText(loungeDocumentText(document)))fail(400,'본문을 작성해 주세요.');
 }else{
  if(post&&readLoungeDocument(post.body))fail(409,'편집기를 새로 고친 뒤 수정해 주세요.');
  body=str(b.body,loungeLimits.body);
  if(!loungeHasText(body))fail(400,'본문을 작성해 주세요.');
  if(body.startsWith(loungeDocumentPrefix))fail(400,'본문 형식을 확인해 주세요.');
 }
 const fingerprint=await hash(JSON.stringify([post?.id||null,category,title,document||body,document?null:track,keep,b.images||[],version,admin&&b.pinned===true]));
 const find=()=>post?one(env,'SELECT last_edit_hash request_hash FROM lounge_posts WHERE id=? AND last_edit_id=?',post.id,key):
  one(env,'SELECT request_hash FROM lounge_posts WHERE id=? AND user_id=?',key,user.id);
 if(same(await find(),fingerprint))return result(post?.id||key,true);
 if(post&&version!==post.version)fail(409,'게시글이 변경되었습니다. 새로 확인해 주세요.');
 const previousTracks=post?loungePostMusicIds(post):[],tracks=[];
 if(document){
  const refs=new Map(keep.map(id=>[id,id]));
  imageIds.forEach((id,i)=>refs.set('new:'+i,id));
  let videos=0;
  order=[];
  for(const node of document.content){
   if(node.type==='music'){
    const id=node.attrs.id||previousTracks[node.attrs.unavailable];
    if(!id||tracks.includes(id)||tracks.length>=loungeLimits.music)fail(400,'첨부 음악을 확인해 주세요.');
    node.attrs={id,unavailable:null};tracks.push(id);continue;
   }
   if(node.type==='youtube'&&++videos>loungeLimits.videos)fail(400,'유튜브 영상은 최대 '+loungeLimits.videos+'개까지 첨부할 수 있습니다.');
   if(node.type!=='image')continue;
   const ref=node.attrs.id,id=refs.get(ref);
   if(!id)fail(400,'첨부 이미지 위치를 확인해 주세요.');
   node.attrs={...node.attrs,id};refs.delete(ref);order.push(id);
  }
  if(refs.size)fail(400,'본문의 첨부 위치를 확인해 주세요.');
  track=tracks[0]||null;
  body=encodeLoungeDocument(document);
 }else if(track)tracks.push(track);
 await rate(env,'lounge-post:'+user.id,admin?60:12,3600);
 const addedTracks=tracks.filter(id=>!previousTracks.includes(id));
 if(addedTracks.length&&(await loungeMusic(env,{ids:addedTracks})).items.length!==addedTracks.length)
  fail(400,'첨부할 수 있는 공개 음악을 선택해 주세요.');
 const images=await attachmentBytes(b.images,loungeLimits.images-keep.length);
 const postId=post?.id||key,at=now();
 if(keep.length){
  const found=await one(env,'SELECT count(*) n FROM lounge_images WHERE post_id=? AND id IN (SELECT value FROM json_each(?))',postId,JSON.stringify(keep));
  if(found.n!==keep.length)fail(400,'첨부 이미지를 확인해 주세요.');
 }
 const serviceOperator=admin&&(isConsoleAdmin(user)||isMcpAdmin(user));
 const write=post?query(env,`UPDATE lounge_posts AS p SET category=?,title=?,body=?,track_id=?,updated=?,version=version+1,
  last_edit_id=?,last_edit_hash=?,review_status='' WHERE p.id=? AND p.user_id=? AND p.version=? AND ${postVisible()}
  AND ${loungeWriteSQL('p.user_id','post')} RETURNING id`,
  category,title,body,track,at,key,fingerprint,postId,user.id,version):
  query(env,`INSERT INTO lounge_posts(id,user_id,category,title,body,track_id,request_hash,pinned,created,updated)
   SELECT ?,?,?,?,?,?,?,?,?,? WHERE ${serviceOperator?'1':loungeMemberSQL('?')}
   ${admin?'':'AND '+loungeWriteSQL('?','post')} RETURNING id`,
   postId,user.id,category,title,body,track,fingerprint,admin&&b.pinned===true?1:0,at,at,...(serviceOperator?[]:[user.id]),...(admin?[]:[user.id]));
 const guard=post?'EXISTS(SELECT 1 FROM lounge_posts WHERE id=? AND last_edit_id=? AND last_edit_hash=?)':'EXISTS(SELECT 1 FROM lounge_posts WHERE id=?)';
 const guardArgs=post?[postId,key,fingerprint]:[postId];
 const positions=new Map(order.map((id,i)=>[id,i]));
 const writes=[write];
 if(post)writes.push(query(env,`DELETE FROM lounge_images WHERE post_id=? AND id NOT IN (SELECT value FROM json_each(?)) AND ${guard}`,postId,JSON.stringify([...keep,...imageIds]),...guardArgs));
 if(admin)writes.push(query(env,`INSERT INTO lounge_moderation(id,target_kind,target_id,actor_id,action,note,request_hash,created,member_id,actions,after_state)
  SELECT ?,?,?,?,'notice','',?,?,?,'["notice"]',? WHERE ${guard}`,'notice:'+key,'lounge_post',postId,user.id,fingerprint,at,user.id,
  JSON.stringify({content:{visibility:'public',category,pinned:Number(b.pinned===true)}}),...guardArgs));
 for(const imageId of keep)writes.push(query(env,`UPDATE lounge_images SET position=? WHERE id=? AND post_id=? AND ${guard}`,positions.get(imageId),imageId,postId,...guardArgs));
 for(const [i,data] of images.entries())writes.push(query(env,`INSERT INTO lounge_images(id,post_id,position,data) SELECT ?,?,?,? WHERE ${guard} ON CONFLICT(id) DO NOTHING`,imageIds[i],postId,positions.get(imageIds[i]),data,...guardArgs));
 try{
  const [written]=await env.DB.batch(writes);
  if(!written.results.length){
   if(!serviceOperator)await admit(env,user);
   if(!admin)await requireLoungeWrite(env,user.id,'post');
   fail(409,'게시글이 변경되었습니다. 새로 확인해 주세요.');
  }
 }catch(error){if(same(await find(),fingerprint))return result(postId,true);throw error;}
 return post?json({id:postId}):result(postId);
}

async function addComment(env,post,user,b){
 await requireLoungeWrite(env,user.id,'comment');
 const key=await requestKey(user,b?.request_id,'lc'),body=str(b.body,loungeLimits.comment),parent=b.parent_id||null;
 const replyTo=b.reply_to_id||null;
 if(replyTo&&(!parent||!validId(replyTo)))fail(400,'답글 대상을 확인해 주세요.');
 if(parent!==null&&!validId(parent))fail(400,'댓글을 확인해 주세요.');
 const fingerprint=await hash(JSON.stringify(replyTo?[post.id,body,parent,replyTo]:[post.id,body,parent]));
 const find=()=>one(env,'SELECT request_hash FROM lounge_comments WHERE id=? AND user_id=?',key,user.id);
 if(same(await find(),fingerprint))return result(key,true);
 let parentOwner;
 if(parent){
  const block=notBlocked(env,'c.user_id'),p=await one(env,`SELECT c.user_id,u.provider FROM lounge_comments c JOIN users u ON u.id=c.user_id
   WHERE c.post_id=? AND c.id=? AND c.parent_id IS NULL AND ${commentVisible()}${block.sql}`,post.id,parent,...block.args);
  if(!p||p.provider==='deleted')fail(404,'답글을 달 수 없는 댓글입니다.');parentOwner=p.user_id;
 }
 if(replyTo){
  const block=notBlocked(env,'c.user_id');
  const target=await one(env,`SELECT c.user_id FROM lounge_comments c JOIN users u ON u.id=c.user_id
   WHERE c.post_id=? AND c.id=? AND c.parent_id=? AND u.provider!='deleted' AND ${commentVisible()}${block.sql}`,post.id,replyTo,parent,...block.args);
  if(!target)fail(404,'답글을 달 수 없는 댓글입니다.');
  parentOwner=target.user_id;
 }
 await rate(env,'lounge-comment:'+user.id,24,600);
 const at=now(),shown=`EXISTS(SELECT 1 FROM lounge_posts p WHERE p.id=? AND ${loungeCommentsOpenSQL} AND ${postVisible()})`;
 const block=notBlocked(env,'c.user_id');
 const guard=parent?` AND EXISTS(SELECT 1 FROM lounge_comments c JOIN users u ON u.id=c.user_id WHERE c.id=? AND c.post_id=? AND c.parent_id IS NULL AND u.provider!='deleted' AND ${commentVisible()}${block.sql})`:'';
 const targetGuard=replyTo?` AND EXISTS(SELECT 1 FROM lounge_comments c JOIN users u ON u.id=c.user_id
  WHERE c.id=? AND c.post_id=? AND c.parent_id=? AND u.provider!='deleted' AND ${commentVisible()}${block.sql})`:'';
 const writes=[query(env,`INSERT INTO lounge_comments(id,post_id,user_id,parent_id,reply_to_id,body,request_hash,created)
  SELECT ?,?,?,?,?,?,?,? WHERE ${shown} AND ${loungeMemberSQL('?')} AND ${loungeWriteSQL('?','comment')}${guard}${targetGuard} RETURNING id`,
  key,post.id,user.id,parent,replyTo,body,fingerprint,at,post.id,user.id,user.id,...(parent?[parent,post.id,...block.args]:[]),
  ...(replyTo?[replyTo,post.id,parent,...block.args]:[]))];
 const targets=new Map([[post.user_id,'lounge_comment']]);
 if(parentOwner)targets.set(parentOwner,'lounge_reply');
 for(const [recipient,kind] of targets){
  if(recipient===user.id||(env.AIFECT_BLOCKED||[]).includes(recipient))continue;
  const batchId=['lounge',recipient,post.id,kind,Math.floor(at/300)].join(':');
  writes.push(query(env,`INSERT INTO activity_notifications(id,recipient,actor_id,kind,target_kind,target,entity_id,source_title,detail,created)
  SELECT ?,?,?,?,'lounge',?,?,?,?,? WHERE EXISTS(SELECT 1 FROM lounge_comments WHERE id=?) AND ${shown}
   AND EXISTS(SELECT 1 FROM users WHERE id=? AND provider!='deleted')
   AND NOT EXISTS(SELECT 1 FROM user_blocks WHERE (user_id=? AND blocked_id=?) OR (user_id=? AND blocked_id=?))
  ON CONFLICT(id) DO UPDATE SET actor_id=excluded.actor_id,entity_id=excluded.entity_id,created=excluded.created,read_at=0`,
  batchId,recipient,user.id,kind,post.id,key,post.title,kind==='lounge_reply'?'내 댓글에 답글이 등록되었습니다.':'내 게시글에 댓글이 등록되었습니다.',at,
  key,post.id,recipient,recipient,user.id,user.id,recipient));
 }
 let saved;
 try{
  [saved]=await env.DB.batch(writes);
 }
 catch(error){if(same(await find(),fingerprint))return result(key,true);throw error;}
 if(!saved.results.length){
  requireOpenComments(await publicLoungePost(env,post.id));
  await requireLoungeWrite(env,user.id,'comment');
  fail(404,'댓글을 등록할 수 없습니다.');
 }
 return result(key);
}

async function changeComment(req,env,pid,user,cid){
 const b=await req.json(),version=loungeVersion(b),deleteIt=req.method==='DELETE';
 const existing=await one(env,'SELECT user_id FROM lounge_comments WHERE id=? AND post_id=?',cid,pid);
 if(!existing)fail(404,'댓글을 찾을 수 없습니다.');
 if(existing.user_id!==user.id)fail(403,'작성자만 댓글을 변경할 수 있습니다.');
 if(!deleteIt)await requireLoungeWrite(env,user.id,'comment');
 const at=now(),args=[cid,user.id,pid,version],owned="c.id=? AND c.user_id=? AND c.post_id=? AND c.version=? AND c.body<>''";
 const saved=deleteIt?(await env.DB.batch(eraseLoungeComments(env,owned,args,at))).at(-1).meta.changes:
  await one(env,`UPDATE lounge_comments AS c SET body=?,edited=?,review_status='',version=version+1 WHERE ${owned}
   AND ${commentVisible()} AND ${loungeWriteSQL('c.user_id','comment')}
   AND EXISTS(SELECT 1 FROM lounge_posts p WHERE p.id=c.post_id AND ${loungeCommentsOpenSQL} AND ${postVisible()}) RETURNING id`,str(b.body,loungeLimits.comment),at,...args);
 if(!saved){
  if(!deleteIt)await requireLoungeWrite(env,user.id,'comment');
  fail(409,'댓글이 변경되었습니다. 새로 확인해 주세요.');
 }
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
export async function loungeRoute(req,env,path,user){
 const admin=path==='/api/admin/lounge'||path.startsWith('/api/admin/lounge/');
 if(!admin&&path!=='/api/lounge'&&!path.startsWith('/api/lounge/'))return null;
 const q=new URL(req.url).searchParams,method=req.method;
 if(admin){
  if(!isAdmin(env,user))fail(403,'관리자만 이용할 수 있습니다.');
  if(path==='/api/admin/lounge/summary'&&method==='GET')return json(await loungeSummary(env));
  if(path==='/api/admin/lounge'&&method==='GET')return json(await loungeAdminList(env,q));
  if(path==='/api/admin/lounge'&&method==='POST')return savePost(req,env,user,null,true);
  const image=/^\/api\/admin\/lounge\/lounge_post\/([\w-]{1,96})\/images\/([\w-]{1,96})$/.exec(path);
  if(image&&['GET','HEAD'].includes(method))return loungeAdminImage(req,env,image[1],image[2]);
  const match=/^\/api\/admin\/lounge\/(lounge_post|lounge_comment|member)\/([\w-]{1,96})$/.exec(path);
  if(match){
   const [,kind,id]=match;
   if(method==='GET')return json(await (loungeTarget(kind)?loungeAdminDetail(env,user,kind,id,q):loungeAdminMember(env,user,id,q)));
   if(method==='POST')return moderateLounge(env,user,kind,id,await req.json());
  }
  fail(404,'관리 대상을 찾을 수 없습니다.');
 }
 if(path==='/api/lounge'){
  if(method==='GET')return json(await loungeList(env,q,user));
  if(method==='POST')return savePost(req,env,user,null,false);
 }
 if(path==='/api/lounge/permissions'&&method==='GET')return json(await loungePermissions(env,requireUser(user).id));
 if(path==='/api/lounge/youtube'&&method==='GET'){
  const id=q.get('id');
  if(!loungeVideoId(id))fail(400,'유튜브 영상 주소를 확인해 주세요.');
  const title=(await youtubeMetadata(id,false))?.original_title||null;
  return new Response(JSON.stringify({title}),{headers:{'content-type':'application/json; charset=utf-8','cache-control':title?'public, max-age=300':'public, max-age=20'}});
 }
 const sanction=/^\/api\/lounge\/sanctions\/([\w-]{1,96})$/.exec(path);
 if(sanction&&method==='GET')return json(await loungeSanction(env,requireUser(user),sanction[1]));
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
 if((method==='GET'||method==='HEAD')&&section==='images'&&sub){
  const access=postReadable(env,user),block=notBlocked(env,'p.user_id');
  const found=await one(env,`SELECT a.data FROM lounge_images a JOIN lounge_posts p ON p.id=a.post_id
   WHERE a.post_id=? AND a.id=? AND ${access.sql}${block.sql}`,pid,sub,...access.args,...block.args);
  if(!found){await publicLoungePost(env,pid);fail(404,'첨부 이미지를 찾을 수 없습니다.');}
  return attachmentResponse(req,found.data);
 }
 if(method==='GET'&&section==='comments'&&!sub)return json(await loungeComments(env,pid,user,q));
 if(method==='DELETE'&&!section){
  await admit(env,user);
  const b=await req.json(),target=await one(env,'SELECT user_id,deleted,admin_deleted FROM lounge_posts WHERE id=?',pid);
  if(!target)fail(404,'게시글을 찾을 수 없습니다.');
  if(target.user_id!==user.id)fail(403,'작성자만 게시글을 삭제할 수 있습니다.');
  if(target.deleted&&!target.admin_deleted)fail(410,'삭제된 게시글입니다.');
  const writes=eraseLoungePosts(env,`p.id=? AND p.user_id=? AND p.version=? AND (p.deleted=0 OR p.admin_deleted=1)`,[pid,user.id,loungeVersion(b)],now());
  if(!(await env.DB.batch(writes)).at(-1).meta.changes)fail(409,'게시글이 변경되었습니다. 새로 확인해 주세요.');
  return json({ok:true});
 }
 if(method==='DELETE'&&section==='comments'&&sub){
  await admit(env,user);return changeComment(req,env,pid,user,sub);
 }
 if(method==='GET'&&section==='music'){
  const access=postReadable(env,user),block=notBlocked(env,'p.user_id');
  const post=await one(env,`SELECT p.track_id,p.body FROM lounge_posts p WHERE p.id=? AND ${access.sql}${block.sql}`,pid,...access.args,...block.args);
  if(!post){await publicLoungePost(env,pid);fail(404,'게시글을 찾을 수 없습니다.');}
  const ids=loungePostMusicIds(post),id=sub||ids[0];
  const track=ids.includes(id)&&(await loungeMusic(env,{id})).items[0];
  if(!track)fail(404,'현재 감상할 수 없는 곡입니다.');
  return json({track});
 }
 const post=await publicLoungePost(env,pid);
 if(method==='POST'&&section==='views'&&!sub)return countView(req,env,post,user);
 await admit(env,user);
 if(!section&&method==='PATCH')return savePost(req,env,user,post,false);
 if(section==='comments'){
  requireOpenComments(post);
  if(method==='POST'&&!sub)return addComment(env,post,user,await req.json());
  if(sub&&method==='PATCH')return changeComment(req,env,pid,user,sub);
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
