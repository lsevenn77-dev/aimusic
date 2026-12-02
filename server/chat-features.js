import {reportVisibleSQL} from './support-visibility.js';
import * as AifectMessages from '../shared/system-messages.js';
import {legacyCrewNoticeDisplaySQL} from './crew-notice-display.js';
import {imageGrant,wantsImageGrant} from './image-mirror.js';
import {one,rows,run,query,now,id,fail,json,rate} from './db.js';
import {requireUser} from './auth.js';
import {readImage,storeImage} from './images.js';
import {assertUnblocked} from './account-safety.js';
import {playerColumnsSQL} from './player.js';
import {producerNameSQL} from './identity.js';
import {noticeVisible} from './notice-visibility.js';

export const CHAT_IMAGE_TTL=14*86400;
export async function chatPeer(env,pid,user,{history=false,settings=false,messaging=false}={}){
 requireUser(user);
 const p=await one(env,`SELECT p.id,p.user_id,u.provider='deleted' withdrawn,${producerNameSQL()} name,p.image_version,${playerColumnsSQL('p.user_id')}
  ${settings?',COALESCE(s.muted,0) muted,COALESCE(s.cleared_sequence,0) cleared_sequence':''}
  FROM producers p JOIN users u ON u.id=p.user_id
  ${settings?'LEFT JOIN dm_settings s ON s.user_id=?1 AND s.peer_id=p.user_id':''}
  WHERE p.id=?2 AND (u.provider!='deleted' OR (?3 AND EXISTS(SELECT 1 FROM direct_messages d
   WHERE (d.sender_id=?1 AND d.recipient_id=u.id) OR (d.sender_id=u.id AND d.recipient_id=?1))))`,user.id,pid,history?1:0);
 if(!p)fail(404,'대화 상대를 찾을 수 없습니다.');
 if(p.user_id===user.id){
  if(messaging)fail(400,'다른 이용자에게 메시지를 보내 주세요.');
  fail(404,'대화 상대를 찾을 수 없습니다.');
 }
 assertUnblocked(env,p.user_id);return {...p,chat_nickname:p.name};
}
export async function chatSettings(env,uid,peer){return await one(env,'SELECT muted,cleared_sequence FROM dm_settings WHERE user_id=? AND peer_id=?',uid,peer)||{muted:0,cleared_sequence:0};}
export async function chatSummary(env,user){
 requireUser(user);
 const [directResult,crewResult,welcomeResult]=await env.DB.batch([
  query(env,`SELECT count(*) count FROM direct_messages d LEFT JOIN dm_settings s ON s.user_id=d.recipient_id AND s.peer_id=d.sender_id WHERE ${reportVisibleSQL('dm','d.id')} AND d.recipient_id=? AND d.read_at=0 AND d.rowid>COALESCE(s.cleared_sequence,0) AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.user_id=d.recipient_id AND b.blocked_id=d.sender_id) OR (b.user_id=d.sender_id AND b.blocked_id=d.recipient_id))`,user.id),
  query(env,`SELECT c.id,c.name,c.image_version,m.joined_sequence,m.read_sequence,m.muted,(SELECT json_object('body',x.body,'display',${legacyCrewNoticeDisplaySQL('x')}) FROM crew_messages x WHERE x.crew_id=c.id AND ${reportVisibleSQL('crew_message','x.id')} AND x.rowid>=m.joined_sequence AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.user_id=m.user_id AND b.blocked_id=x.user_id) OR (b.blocked_id=m.user_id AND b.user_id=x.user_id)) ORDER BY x.rowid DESC LIMIT 1) last_entry,(SELECT x.created FROM crew_messages x WHERE x.crew_id=c.id AND ${reportVisibleSQL('crew_message','x.id')} AND x.rowid>=m.joined_sequence AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.user_id=m.user_id AND b.blocked_id=x.user_id) OR (b.blocked_id=m.user_id AND b.user_id=x.user_id)) ORDER BY x.rowid DESC LIMIT 1) updated,(SELECT count(*) FROM crew_messages x WHERE x.crew_id=c.id AND ${reportVisibleSQL('crew_message','x.id')} AND x.rowid>=m.joined_sequence AND x.rowid>m.read_sequence AND x.user_id!=m.user_id AND x.kind!='system' AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.user_id=m.user_id AND b.blocked_id=x.user_id) OR (b.blocked_id=m.user_id AND b.user_id=x.user_id))) unread FROM crew_members m JOIN crews c ON c.id=m.crew_id WHERE m.user_id=?`,user.id),
  query(env,`SELECT count(*) count FROM welcome_receipts r JOIN welcome_campaigns c ON c.id=r.campaign_id
   WHERE r.user_id=? AND r.read_at=0 AND ${noticeVisible}`,user.id)
 ]),direct=directResult.results[0]||null,crew=crewResult.results[0]||null,noticeUnread=welcomeResult.results[0]?.count||0;
 if(crew){const entry=JSON.parse(crew.last_entry);delete crew.last_entry;crew.last_message=entry?.body??null;if(entry?.display)crew.last_message_display=entry.display;}
 return {unread:(direct?.count||0)+(crew?.unread||0)+noticeUnread,direct_unread:(direct?.count||0)+noticeUnread,notice_unread:noticeUnread,crew};
}
// Every request denies expired media; physical cleanup also runs on the encoder's
// regular /internal queue calls, and retries failed R2 deletes without losing keys.
let nextCleanup=0;
export function queueChatImageCleanup(env,ctx){
 if(!env.BUCKET||!ctx?.waitUntil||now()<nextCleanup)return;nextCleanup=now()+300;
 ctx.waitUntil(cleanupChatImages(env).catch(()=>{nextCleanup=0;console.error('Chat image cleanup pending');}));
}
export async function cleanupChatImages(env){
 let count=0;
 for(const table of ['chat_images','crew_chat_images']){
  const expired=await rows(env,`SELECT id,object_key FROM ${table} WHERE expires<=? AND deleted=0 ORDER BY expires LIMIT 100`,now());
  for(const item of expired){await env.BUCKET.delete(item.object_key);await run(env,`UPDATE ${table} SET deleted=1 WHERE id=?`,item.id);count++;}
 }
 return count;
}
export async function chatFeaturesRoute(req,env,path,user){
 const method=req.method;
 const crewMedia=path.match(/^\/media\/crew-chat\/([\w-]+)$/);
 if(crewMedia){
  requireUser(user);if(!['GET','HEAD'].includes(method))fail(405,AifectMessages.unsupportedRequest);
  // Media obeys the same current-membership, join and block boundaries as history.
  const item=await one(env,`SELECT i.* FROM crew_chat_images i JOIN crew_members v ON v.crew_id=i.crew_id AND v.user_id=? WHERE i.id=? AND EXISTS(SELECT 1 FROM users author WHERE author.id=i.sender_id AND author.provider!='deleted') AND EXISTS(SELECT 1 FROM crew_messages m WHERE m.image_id=i.id AND ${reportVisibleSQL('crew_message','m.id')} AND m.crew_id=i.crew_id AND m.rowid>=v.joined_sequence) AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.user_id=v.user_id AND b.blocked_id=i.sender_id) OR (b.blocked_id=v.user_id AND b.user_id=i.sender_id))`,user.id,crewMedia[1]);
  if(!item)fail(404,'이미지를 찾을 수 없습니다.');
  if(item.deleted||item.expires<=now())fail(410,'보관 기간 14일이 지난 이미지입니다.');
  if(wantsImageGrant(req,env)){const grant=await imageGrant(req,env,await env.BUCKET.head(item.object_key),'image/webp');if(grant)return grant;}
  const object=await env.BUCKET.get(item.object_key);if(!object)fail(410,'이미지 보관 기간이 만료되었습니다.');
  return new Response(method==='HEAD'?null:object.body,{headers:{'content-type':'image/webp','cache-control':'private, no-store','x-content-type-options':'nosniff'}});
 }
 const image=path.match(/^\/media\/dm\/([\w-]+)$/);
 if(image){
  requireUser(user);if(!['GET','HEAD'].includes(method))fail(405,AifectMessages.unsupportedRequest);
  const item=await one(env,`SELECT * FROM chat_images i WHERE id=? AND (sender_id=? OR recipient_id=?) AND EXISTS(SELECT 1 FROM users author WHERE author.id=i.sender_id AND author.provider!='deleted') AND (NOT EXISTS(SELECT 1 FROM direct_messages d WHERE d.image_id=i.id) OR EXISTS(SELECT 1 FROM direct_messages d WHERE d.image_id=i.id AND ${reportVisibleSQL('dm','d.id')} AND (d.sender_id=? OR d.recipient_id=?)))`,image[1],user.id,user.id,user.id,user.id);
  if(!item)fail(404,'이미지를 찾을 수 없습니다.');
  if(item.recipient_id===user.id&&!await one(env,'SELECT 1 FROM direct_messages WHERE image_id=? AND recipient_id=?',item.id,user.id))fail(404,'이미지를 찾을 수 없습니다.');assertUnblocked(env,item.sender_id===user.id?item.recipient_id:item.sender_id);
  if(item.deleted||item.expires<=now())fail(410,'보관 기간 14일이 지난 이미지입니다.');
  if(wantsImageGrant(req,env)){const grant=await imageGrant(req,env,await env.BUCKET.head(item.object_key),'image/webp');if(grant)return grant;}
  const object=await env.BUCKET.get(item.object_key);if(!object)fail(410,'이미지 보관 기간이 만료되었습니다.');
  return new Response(method==='HEAD'?null:object.body,{headers:{'content-type':'image/webp','cache-control':'private, no-store','x-content-type-options':'nosniff'}});
 }
 if(path==='/api/dm/summary'&&method==='GET')return json(await chatSummary(env,user));
 if(path==='/api/dm/read-all'&&method==='POST'){
  requireUser(user);await env.DB.batch([query(env,'UPDATE direct_messages SET read_at=? WHERE recipient_id=? AND read_at=0',now(),user.id),query(env,'UPDATE crew_members SET read_sequence=COALESCE((SELECT max(rowid) FROM crew_messages WHERE crew_id=crew_members.crew_id),0) WHERE user_id=?',user.id),query(env,`UPDATE welcome_receipts AS r SET read_at=? WHERE r.user_id=? AND r.read_at=0 AND EXISTS (SELECT 1 FROM welcome_campaigns c WHERE c.id=r.campaign_id AND ${noticeVisible})`,now(),user.id)]);return json({ok:true});
 }
 if(path==='/api/dm'&&method==='DELETE'){
  requireUser(user);await env.DB.batch([
   query(env,`INSERT INTO dm_settings(user_id,peer_id,cleared_sequence) SELECT ?,CASE WHEN sender_id=? THEN recipient_id ELSE sender_id END,max(rowid) FROM direct_messages WHERE sender_id=? OR recipient_id=? GROUP BY CASE WHEN sender_id=? THEN recipient_id ELSE sender_id END ON CONFLICT(user_id,peer_id) DO UPDATE SET cleared_sequence=max(dm_settings.cleared_sequence,excluded.cleared_sequence)`,user.id,user.id,user.id,user.id,user.id),
   query(env,'UPDATE direct_messages SET read_at=? WHERE recipient_id=? AND read_at=0',now(),user.id),
   query(env,'UPDATE welcome_receipts SET read_at=? WHERE user_id=? AND read_at=0',now(),user.id)
  ]);return json({ok:true});
 }
 let m=path.match(/^\/api\/dm\/([\w-]+)(?:\/(settings|images))?$/);
 if(m&&(m[2]||method==='DELETE')){
  const p=await chatPeer(env,m[1],user,{history:method==='GET'||method==='DELETE'});
  if(m[2]==='settings'){
   if(method==='GET')return json(await chatSettings(env,user.id,p.user_id));
   if(method!=='PUT')fail(405,AifectMessages.unsupportedRequest);const b=await req.json();if(typeof b.muted!=='boolean')fail(400,'알림 설정을 확인해 주세요.');
   await run(env,'INSERT INTO dm_settings(user_id,peer_id,muted) VALUES(?,?,?) ON CONFLICT(user_id,peer_id) DO UPDATE SET muted=excluded.muted',user.id,p.user_id,b.muted?1:0);return json({ok:true,muted:b.muted});
  }
  if(m[2]==='images'){
   if(method!=='PUT')fail(405,AifectMessages.unsupportedRequest);await rate(env,'dm-image:'+user.id,15,60);
   const {data,type}=await readImage(req);if(type!=='image/webp')fail(400,'이미지를 WebP로 변환한 뒤 보내 주세요.');
   const iid=id(),key=`chat-images/${iid}.webp`,at=now();
   await env.BUCKET.put(key,data,{httpMetadata:{contentType:'image/webp'}});
   try{
    const stored=await one(env,"INSERT INTO chat_images(id,sender_id,recipient_id,object_key,created,expires) SELECT ?,?,?,?,?,? WHERE (SELECT count(*) FROM users WHERE id IN (?,?) AND provider!='deleted')=2 RETURNING id",iid,user.id,p.user_id,key,at,at+CHAT_IMAGE_TTL,user.id,p.user_id);
    if(!stored)fail(403,'메시지를 받을 수 없는 회원입니다.');
   }catch(e){await env.BUCKET.delete(key);throw e;}
   return json({id:iid,expires:at+CHAT_IMAGE_TTL},201);
  }
  if(method==='DELETE'){
   await env.DB.batch([query(env,`INSERT INTO dm_settings(user_id,peer_id,cleared_sequence) VALUES(?,?,COALESCE((SELECT max(rowid) FROM direct_messages WHERE (sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?)),0)) ON CONFLICT(user_id,peer_id) DO UPDATE SET cleared_sequence=max(dm_settings.cleared_sequence,excluded.cleared_sequence)`,user.id,p.user_id,user.id,p.user_id,p.user_id,user.id),query(env,'UPDATE direct_messages SET read_at=? WHERE sender_id=? AND recipient_id=? AND read_at=0',now(),p.user_id,user.id)]);return json({ok:true});
  }
 }
 m=path.match(/^\/api\/crews\/([\w-]+)\/(image|images|read|settings)$/);
 if(m){
  requireUser(user);const member=await one(env,'SELECT * FROM crew_members WHERE crew_id=? AND user_id=?',m[1],user.id);if(!member)fail(403,'크루 멤버만 이용할 수 있습니다.');
  if(m[2]==='images'){
   if(method!=='PUT')fail(405,AifectMessages.unsupportedRequest);await rate(env,'crew-image:'+user.id,15,60);
   const {data,type}=await readImage(req);if(type!=='image/webp')fail(400,'이미지를 WebP로 변환한 뒤 보내 주세요.');
   const iid=id(),key=`crew-chat-images/${iid}.webp`,at=now();
   await env.BUCKET.put(key,data,{httpMetadata:{contentType:'image/webp'}});
   try{await run(env,'INSERT INTO crew_chat_images(id,crew_id,sender_id,object_key,created,expires) VALUES(?,?,?,?,?,?)',iid,m[1],user.id,key,at,at+CHAT_IMAGE_TTL);}catch(e){await env.BUCKET.delete(key);throw e;}
   return json({id:iid,expires:at+CHAT_IMAGE_TTL},201);
  }
  if(m[2]==='settings'){
   if(method==='GET')return json({muted:!!member.muted});
   if(method!=='PUT')fail(405,AifectMessages.unsupportedRequest);const b=await req.json();if(typeof b.muted!=='boolean')fail(400,'알림 설정을 확인해 주세요.');
   await run(env,'UPDATE crew_members SET muted=? WHERE crew_id=? AND user_id=?',Number(b.muted),m[1],user.id);return json({muted:b.muted});
  }
  if(m[2]==='read'&&method==='POST'){
   const b=await req.json(),sequence=Number(b.sequence);if(!Number.isSafeInteger(sequence)||sequence<0)fail(400,'대화 위치를 확인해 주세요.');
   await run(env,'UPDATE crew_members SET read_sequence=max(read_sequence,min(?,COALESCE((SELECT max(rowid) FROM crew_messages WHERE crew_id=?),0))) WHERE crew_id=? AND user_id=?',sequence,m[1],m[1],user.id);return json({ok:true});
  }
  if(m[2]==='image'&&method==='PUT'){
   if(!['owner','deputy','manager','operator'].includes(member.role))fail(403,'크루 운영진만 사진을 변경할 수 있습니다.');
   const {version}=await storeImage(req,env,'crew',m[1]);await run(env,'UPDATE crews SET image_version=? WHERE id=?',version,m[1]);
   // Publish the new pointer only after the object write. Earlier crew portraits remain untouched.
   return json({image_version:version});
  }
  fail(405,AifectMessages.unsupportedRequest);
 }
 m=path.match(/^\/media\/crew\/([\w-]+)$/);
 if(m&&['GET','HEAD'].includes(method)){
  const crew=await one(env,'SELECT image_version FROM crews WHERE id=?',m[1]);if(!crew?.image_version)fail(404,'대표 이미지가 없습니다.');
  const key=`images/crew/${m[1]}/${crew.image_version}`;
  if(wantsImageGrant(req,env)){
   const head=await env.BUCKET.head(key),grant=await imageGrant(req,env,head,head?.httpMetadata?.contentType||'image/webp');if(grant)return grant;
  }
  const object=await env.BUCKET.get(key);if(!object)fail(404,'이미지를 찾을 수 없습니다.');
  const current=new URL(req.url).searchParams.get('v')===crew.image_version;
  return new Response(method==='HEAD'?null:object.body,{headers:{'vary':'X-Aifect-Image-Mirror','x-crew-image-version':crew.image_version,'content-type':object.httpMetadata?.contentType||'image/webp','cache-control':current?'public, max-age=2592000, immutable':'no-cache','x-content-type-options':'nosniff'}});
 }
 return null;
}
