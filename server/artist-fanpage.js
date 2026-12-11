import {readShowcase,youtubeMetadata} from './artist-showcase.js';
import {acceptLegacyReport} from './support-reports.js';
import {reportVisibleSQL} from './support-visibility.js';
import * as AifectMessages from '../shared/system-messages.js';
import {assertArtistInteraction} from './follow-management.js';
import {canManageArtist} from './artist-fan-access.js';
import {one,rows,run,query,id,now,str,json,fail,rate} from './db.js';
import {artistIntroduction,hasArtistName} from './artist-identity.js';
import {requireUser} from './auth.js';
import {assertUnblocked} from './account-safety.js';
import {publicNameSQL,producerNameSQL} from './identity.js';
import {storeImage} from './images.js';
import {objectResponse} from './storage.js';
import {validateArtistBanner} from './artist-banner-image.js';

const focusFields=['focus_x','focus_y','mobile_x','mobile_y'];
function bannerFocus(values){
 return focusFields.map(key=>{
  const value=values[key],n=Number(value);
  if(value==null||value===''||!Number.isFinite(n)||n<0||n>100)fail(400,'초점은 0~100 범위로 설정해 주세요.');
  return n;
 });
}
export async function fanpageData(env,aid){
 const [settings,media]=await Promise.all([one(env,'SELECT * FROM artist_fan_settings WHERE artist_id=?',aid),one(env,'SELECT settings_json FROM artist_showcases WHERE artist_id=?',aid)]);
 const owner=await one(env,`SELECT p.id,${producerNameSQL()} name,a.bio FROM artists a JOIN producers p ON p.id=a.producer_id WHERE a.id=?`,aid);
 const intro=settings?.introduction||'',bio=owner?.bio||'';
 const fullIntro=artistIntroduction(bio,intro);
 return {showcase:readShowcase(media?.settings_json),settings:{...settings,full_introduction:fullIntro},producer:owner?{id:owner.id,name:owner.name}:null,operators:[]};
}
// News keeps its placeholders. A lounge reply is public only while its thread is public.
const publicFanPosts=`(SELECT p.* FROM artist_fan_posts p JOIN users author ON author.id=p.user_id
 WHERE p.kind='news' OR (p.deleted=0 AND author.provider!='deleted' AND (p.parent_id IS NULL OR EXISTS (
  SELECT 1 FROM artist_fan_posts thread JOIN users owner ON owner.id=thread.user_id
  WHERE thread.id=p.parent_id AND thread.artist_id=p.artist_id AND thread.deleted=0 AND owner.provider!='deleted'
 ))))`;
async function posts(env,aid,user,kind,parent,offset,focus=null){
 const source=kind==='lounge'?publicFanPosts:'artist_fan_posts';
 const blocked=env.AIFECT_BLOCKED||[],visible=blocked.length?' AND f.user_id NOT IN ('+blocked.map(()=>'?').join(',')+')':'';
 const items=await rows(env,`SELECT f.id,f.user_id,u.provider='deleted' withdrawn,f.kind,f.title,f.body,f.parent_id,f.reply_to_id,f.pinned,f.created,f.edited,f.deleted,(f.deleted=0 AND (f.user_id=? OR root.user_id=?)) can_delete,
 ${publicNameSQL()} author,p.id producer_id,p.id profile_id,p.image_version image_version,(u.id=auser.user_id) official,0 operator,
 (SELECT count(*) FROM artist_fan_likes l WHERE l.post_id=f.id) likes,
 EXISTS(SELECT 1 FROM artist_fan_likes l WHERE l.post_id=f.id AND l.user_id=?) liked,
 (SELECT count(*) FROM ${source} r WHERE r.artist_id=f.artist_id AND r.kind=f.kind AND r.parent_id=f.id AND r.deleted=0 AND ${reportVisibleSQL('fan_post','r.id')}) replies
 FROM ${source} f LEFT JOIN artist_fan_posts root ON root.id=f.parent_id AND root.artist_id=f.artist_id JOIN users u ON u.id=f.user_id LEFT JOIN producers p ON p.user_id=u.id
 JOIN artists a ON a.id=f.artist_id JOIN producers auser ON auser.id=a.producer_id
 WHERE (f.parent_id IS NULL OR f.deleted=0) AND ${reportVisibleSQL('fan_post','f.id')} AND ${reportVisibleSQL('fan_post','f.parent_id')} AND f.artist_id=? AND f.kind=? ${focus?`AND (f.id=? OR f.id=(SELECT parent_id FROM ${source} WHERE id=? AND artist_id=f.artist_id))`:'AND f.parent_id IS ?'}${visible} ORDER BY f.pinned DESC,f.created DESC,f.id DESC LIMIT 21 OFFSET ?`,user?.id||'',user?.id||'',user?.id||'',aid,kind,...(focus?[focus,focus]:[parent]),...blocked,offset);
 return {items:items.slice(0,20).map(p=>p.withdrawn?{...p,user_id:null,author:'탈퇴한 회원',producer_id:null,profile_id:null,image_version:'',title:'',body:'',official:0,operator:0,deleted:1,can_delete:0}:p),next:items.length>20?offset+20:null,...(parent?{parent_replies:(await one(env,`SELECT count(*) n FROM ${source} f WHERE artist_id=? AND kind=? AND parent_id=? AND deleted=0 AND ${reportVisibleSQL('fan_post','f.id')}`,aid,kind,parent)).n}:{})};
}
export async function artistFanpageRoute(req,env,path,user){
 const m=path.match(/^\/api\/artists\/([\w-]+)\/fanpage(?:\/(banner|photos|posts|youtube)(?:\/([\w-]+)(?:\/(like|report|replies|pin))?)?)?$/),media=path.match(/^\/media\/artist-banner\/([\w-]+)$/);
 if(!m&&!media)return null;
 const aid=m?.[1]||media[1],artist=await one(env,"SELECT a.id,a.name,p.user_id FROM artists a JOIN producers p ON p.id=a.producer_id JOIN users u ON u.id=p.user_id WHERE a.id=? AND u.provider!='deleted'",aid);
 if(!artist||!hasArtistName(artist.name))fail(404,'아티스트를 찾을 수 없습니다.');assertUnblocked(env,artist.user_id);await assertArtistInteraction(env,aid,user?.id);
 const owner=user?.id===artist.user_id,manage=await canManageArtist(env,aid,user),part=m?.[2],pid=m?.[3],action=m?.[4],url=new URL(req.url);
 if(media){
  if(!['GET','HEAD'].includes(req.method))fail(405,AifectMessages.unsupportedRequest);
  const s=await one(env,'SELECT banner_version,banner_type FROM artist_fan_settings WHERE artist_id=?',aid);
  if(!s?.banner_version)fail(404,'배경이 없습니다.');
  return objectResponse(req,env,`images/artist/${aid}/banner/${s.banner_version}`,s.banner_type,true,{imageVersion:s.banner_version});
 }
 if(part==='youtube'){
  requireUser(user);
  if(!manage)fail(403,'해당 아티스트의 제작자만 관리할 수 있습니다.');
  if(req.method!=='GET'||pid)fail(405,AifectMessages.unsupportedRequest);
  await rate(env,'artist-video-info:'+user.id,60,60);
  const video=await youtubeMetadata(url.searchParams.get('id'));
  if(!video)fail(422,'YouTube에서 영상 정보를 확인할 수 없습니다. 공개 상태와 주소를 확인해 주세요.');
  return json({video});
 }
 const post=pid?await one(env,`SELECT f.*,u.provider='deleted' withdrawn FROM ${req.method==='GET'?publicFanPosts:'artist_fan_posts'} f JOIN users u ON u.id=f.user_id WHERE f.id=? AND f.artist_id=? AND ${reportVisibleSQL('fan_post','f.id')} AND ${reportVisibleSQL('fan_post','f.parent_id')}`,pid,aid):null;
 if(pid&&!post)fail(404,'게시물을 찾을 수 없습니다.');if(post)assertUnblocked(env,post.user_id);
 if(req.method==='GET'){
  if(!part)return json({...await fanpageData(env,aid),can_manage:manage,is_owner:owner});
  if(part==='posts'){
   const kind=url.searchParams.get('kind')||'lounge',rawOffset=Number(url.searchParams.get('offset')||0);
   if(!['news','lounge'].includes(kind)||!Number.isSafeInteger(rawOffset)||rawOffset<0||rawOffset>100000)fail(400,'목록 카테고리와 위치를 확인해 주세요.');
   const offset=rawOffset;
   if(pid&&action!=='replies')return json({post:post.withdrawn?{id:post.id,artist_id:aid,kind:post.kind,parent_id:post.parent_id,created:post.created,withdrawn:true,deleted:1,user_id:null,title:'',body:''}:post});
   return json(await posts(env,aid,user,post?.kind||kind,action==='replies'?pid:null,offset,url.searchParams.get('focus')));
  }
  fail(405,AifectMessages.unsupportedRequest);
 }
 requireUser(user);
 if(part!=='posts'&&!manage)fail(403,'해당 아티스트의 제작자만 관리할 수 있습니다.');
 if(part==='banner'){
  await rate(env,'artist-banner:'+user.id,20,3600);
  if(req.method==='DELETE'){await run(env,"INSERT INTO artist_fan_settings(artist_id) VALUES(?) ON CONFLICT(artist_id) DO UPDATE SET banner_version='',banner_type='',focus_x=50,focus_y=50,mobile_x=50,mobile_y=50",aid);return json({ok:true});}
  if(req.method!=='PUT')fail(405,AifectMessages.unsupportedRequest);
  const focus=focusFields.some(k=>url.searchParams.has(k))?bannerFocus(Object.fromEntries(url.searchParams)):null;
  const columns=focus?','+focusFields.join(','):'',updates=focus?','+focusFields.map(k=>k+'=excluded.'+k).join(','):'';
  const image=await storeImage(req,env,'artist',aid+'/banner',validateArtistBanner);
  try{await run(env,`INSERT INTO artist_fan_settings(artist_id,banner_version,banner_type${columns}) VALUES(?,?,?${focus?',?,?,?,?':''}) ON CONFLICT(artist_id) DO UPDATE SET banner_version=excluded.banner_version,banner_type=excluded.banner_type${updates}`,aid,image.version,image.type,...(focus||[]));}
  catch(e){await env.BUCKET.delete(`images/artist/${aid}/banner/${image.version}`).catch(()=>{});throw e;}
  return json({ok:true});
 }
 if(!part&&req.method==='PUT'){
  const b=await req.json();
  const updates=['introduction','concept','world'].filter(key=>Object.hasOwn(b,key));
  const limits={introduction:4000,concept:2000,world:4000};
  // Older clients sent the complete form. Position-only saves never overwrite profile text.
  await run(env,`INSERT INTO artist_fan_settings(artist_id,focus_x,focus_y,mobile_x,mobile_y${updates.map(k=>','+k).join('')}) VALUES(?,?,?,?,?${updates.map(()=>',?').join('')}) ON CONFLICT(artist_id) DO UPDATE SET focus_x=excluded.focus_x,focus_y=excluded.focus_y,mobile_x=excluded.mobile_x,mobile_y=excluded.mobile_y${updates.map(k=>','+k+'=excluded.'+k).join('')}`,aid,...bannerFocus(b),...updates.map(k=>str(b[k]||'',limits[k],false)));return json({ok:true});
 }
 if(part==='photos'&&req.method==='PUT'){
  const b=await req.json(),all=await rows(env,'SELECT id FROM artist_photos WHERE artist_id=?',aid);
  if(!Array.isArray(b.photos)||b.photos.length!==all.length||new Set(b.photos.map(p=>p.id)).size!==all.length||b.photos.some(p=>!all.some(a=>a.id===p.id)||typeof p.carousel!=='boolean')||b.photos.filter(p=>p.carousel).length>10)fail(400,'전체 사진 순서와 캐러셀 최대 10장을 확인해 주세요.');
  if(all.length)await env.DB.batch(b.photos.map((p,i)=>query(env,'INSERT INTO artist_photo_layout(photo_id,position,carousel) VALUES(?,?,?) ON CONFLICT(photo_id) DO UPDATE SET position=excluded.position,carousel=excluded.carousel',p.id,i,p.carousel?1:0)));
  return json({ok:true});
 }
 if(part!=='posts')fail(405,AifectMessages.unsupportedRequest);
 if(action==='like'&&['PUT','DELETE'].includes(req.method)){
  if(post.deleted)fail(409,'삭제된 글입니다.');await rate(env,'fan-like:'+user.id,120,60);
  await run(env,req.method==='PUT'?'INSERT OR IGNORE INTO artist_fan_likes(user_id,post_id) VALUES(?,?)':'DELETE FROM artist_fan_likes WHERE user_id=? AND post_id=?',user.id,pid);return json({ok:true});
 }
 if(action==='report'&&req.method==='POST'){
  if(post.deleted)fail(409,'삭제된 글입니다.');
  const b=await req.json(),details=str(b.reason,500);
  if(post.user_id===user.id)fail(400,'본인 게시물은 신고할 수 없습니다.');
  await acceptLegacyReport(env,user,'fan_post',pid,{reason:'other',details,request_id:b.request_id},{
   table:'artist_fan_reports',prefix:'fan',
   insert:(row,at,pending,args)=>query(env,`INSERT INTO artist_fan_reports(id,post_id,user_id,reason,created)
    SELECT ?,f.id,?,?,? FROM artist_fan_posts f WHERE f.id=? AND f.deleted=0 AND NOT EXISTS(${pending})
    ON CONFLICT DO NOTHING RETURNING id`,row,user.id,details,at,pid,...args)
  });
  return json({ok:true});
 }
 if(action==='pin'&&req.method==='PUT'){
  if(!manage)fail(403,'제작자만 고정할 수 있습니다.');if(post.parent_id||post.deleted)fail(400,'답글이나 삭제된 글은 고정할 수 없습니다.');
  const b=await req.json();await run(env,'UPDATE artist_fan_posts SET pinned=? WHERE id=?',b.pinned?1:0,pid);return json({ok:true});
 }
 if(action)fail(405,AifectMessages.unsupportedRequest);
 if(pid){
  if(post.user_id!==user.id){
   const parent=req.method==='DELETE'&&post.parent_id&&await one(env,'SELECT user_id FROM artist_fan_posts WHERE id=? AND artist_id=?',post.parent_id,aid);
   if(parent?.user_id!==user.id)fail(403,'이 글을 변경할 권한이 없습니다.');
  }
  if(req.method==='DELETE'){await run(env,"UPDATE artist_fan_posts SET body='',title='',deleted=1,pinned=0 WHERE id=?",pid);return json({ok:true});}
  if(req.method==='PUT'){
   if(post.deleted)fail(409,'삭제된 글입니다.');if(post.kind==='news'&&!manage)fail(403,'공식 소식 작성 권한이 없습니다.');
   const b=await req.json();await run(env,'UPDATE artist_fan_posts SET title=?,body=?,edited=? WHERE id=?',str(b.title||'',160,false),str(b.body,2000),now(),pid);return json({ok:true});
  }
 }else if(req.method==='POST'){
  const b=await req.json(),kind=b.kind==='news'?'news':'lounge';let parent=b.parent_id||null;const replyTo=b.reply_to_id||parent,key=str(b.request_id,80),body=str(b.body,2000);
  if(kind==='news'&&!manage)fail(403,'제작자만 공식 소식을 작성할 수 있습니다.');
  const existing=await one(env,'SELECT id FROM artist_fan_posts WHERE artist_id=? AND user_id=? AND request_id=?',aid,user.id,key);if(existing)return json(existing);
  if(replyTo){const target=await one(env,"SELECT id,user_id,parent_id FROM artist_fan_posts WHERE id=? AND artist_id=? AND kind=? AND deleted=0",replyTo,aid,kind);if(!target)fail(400,'답글 대상을 확인해 주세요.');assertUnblocked(env,target.user_id);parent=target.parent_id||target.id;const root=await one(env,'SELECT user_id FROM artist_fan_posts WHERE id=? AND artist_id=? AND deleted=0',parent,aid);if(!root)fail(400,'삭제된 응원글입니다.');assertUnblocked(env,root.user_id);}
  await rate(env,'fan-post:'+user.id,5,60);
  if(await one(env,'SELECT id FROM artist_fan_posts WHERE artist_id=? AND user_id=? AND body=? AND created>?',aid,user.id,body,now()-60))fail(409,'같은 내용을 연속으로 등록할 수 없습니다.');
  const postId=id();await run(env,'INSERT INTO artist_fan_posts(id,artist_id,user_id,kind,title,body,parent_id,reply_to_id,request_id,created) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(artist_id,user_id,request_id) DO NOTHING',postId,aid,user.id,kind,str(b.title||'',160,false),body,parent,replyTo,key,now());
  return json(await one(env,'SELECT id FROM artist_fan_posts WHERE artist_id=? AND user_id=? AND request_id=?',aid,user.id,key),201);
 }
 fail(405,AifectMessages.unsupportedRequest);
}
