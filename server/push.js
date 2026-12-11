import {reportVisibleSQL} from './support-visibility.js';
import * as AifectMessages from '../shared/system-messages.js';
import {SignJWT,importPKCS8} from 'jose';
import {one,rows,run,now,fail,json,rate} from './db.js';
import {requireUser,hash,cookies} from './auth.js';
import {VISIBLE} from './catalog.js';
import {resolveNotification} from './notifications.js';
import {queueArtistDigests,artistDigestBody} from './notification-digest.js';
import {queueStudioIssueDigests,refreshStudioIssueDigest} from './studio-issue-digest.js';
import {noticeVisible} from './notice-visibility.js';

const kinds=['dm','comment','gift','fan_comment','participation','artist_follower','artist_release','crew_important','work_status'];
const inquiryEvents=['inquiry_submitted','inquiry_followup','inquiry_answered'];
const eventKinds=[...kinds,'crew','person_gift','crew_invite','crew_approved','crew_request','dubbing_complete','dubbing_participation','artist_digest','official_notice','lounge_sanction',...inquiryEvents];
let credentialCache;
let retryAfter=0;
export function retryPush(env,ctx){
 if(!ctx?.waitUntil||!env.DB||now()<retryAfter)return;
 retryAfter=now()+30;
 ctx.waitUntil(dispatchScheduledPush(env).catch(()=>console.error('Push retry failed')));
}
export async function pushRoute(req,env,path,user){
 if(!path.startsWith('/api/push/'))return null;
 requireUser(user);
 if(path==='/api/push/preferences'){
  if(req.method==='GET')return json(await one(env,'SELECT '+kinds.join(',')+' FROM push_preferences WHERE user_id=?',user.id)||Object.fromEntries(kinds.map(k=>[k,1])));
  if(req.method!=='PUT')fail(405,AifectMessages.unsupportedRequest);
  const b=await req.json();
  if(b.account_id!==undefined&&b.account_id!==user.id)fail(409,'로그인 계정이 바뀌었습니다.');
  delete b.account_id;
  for(const k of Object.keys(b))if(!kinds.includes(k)||typeof b[k]!=='boolean')fail(400,'알림 설정을 확인해 주세요.');
  await run(env,'INSERT OR IGNORE INTO push_preferences(user_id) VALUES(?)',user.id);
  if(Object.hasOwn(b,'comment')&&!Object.hasOwn(b,'participation'))b.participation=b.comment;
  for(const k of kinds)if(Object.hasOwn(b,k))await run(env,`UPDATE push_preferences SET ${k}=? WHERE user_id=?`,Number(b[k]),user.id);
  return json({ok:true});
 }
 if(path!=='/api/push/device')fail(404,'알림 설정을 찾을 수 없습니다.');
 const b=await req.json();
 if(typeof b.token!=='string'||b.token.length<30||b.token.length>4096||!/^[\w:-]+$/.test(b.token))fail(400,'알림 기기를 확인해 주세요.');
 if(req.method==='DELETE'){await run(env,'DELETE FROM push_devices WHERE token=? AND user_id=?',b.token,user.id);return json({ok:true});}
 if(req.method!=='PUT')fail(405,AifectMessages.unsupportedRequest);
 if(!['android','ios'].includes(b.platform)||b.account_id!==user.id)fail(409,'로그인 계정이 바뀌었습니다.');
 await rate(env,'push-device:'+user.id,60,3600);
 const sessionHash=await hash(cookies(req).aifect_session);
 await run(env,`INSERT INTO push_devices(token,user_id,session_token,updated) VALUES(?,?,?,?)
  ON CONFLICT(token) DO UPDATE SET user_id=excluded.user_id,session_token=excluded.session_token,updated=excluded.updated`,b.token,user.id,sessionHash,now());
 return json({ok:true,configured:!!env.FCM_SERVICE_ACCOUNT});
}

async function accessToken(env){
 const serialized=env.FCM_SERVICE_ACCOUNT;
 if(credentialCache?.source===serialized&&credentialCache.expires>now()+90)return credentialCache;
 const account=JSON.parse(serialized);
 if(!/^[a-z][a-z0-9-]{4,62}$/.test(account.project_id)||!account.client_email||!account.private_key)throw Error('Invalid push configuration');
 const key=await importPKCS8(account.private_key,'RS256');
 const assertion=await new SignJWT({scope:'https://www.googleapis.com/auth/firebase.messaging'})
  .setProtectedHeader({alg:'RS256'}).setIssuer(account.client_email).setAudience('https://oauth2.googleapis.com/token')
  .setIssuedAt().setExpirationTime('1h').sign(key);
 const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion}),signal:AbortSignal.timeout(8000)});
 if(!response.ok)throw Error('Push authorization unavailable');
 const token=await response.json();
 if(!token.access_token)throw Error('Push authorization unavailable');
 return credentialCache={source:serialized,token:token.access_token,project:account.project_id,expires:now()+Number(token.expires_in||3600)};
}

export function notificationData(event){
 if(event.kind==='official_notice')return {kind:'dm',target:'aifect-official-notice',recipient:event.recipient,
  title:'아이팩트 안내',body:event.body||'새 공지가 도착했습니다.'};
 if(['gift','person_gift'].includes(event.kind)&&event.source){
  const {source_type,source_id,gift_source_title,href}=event.source;
  const direct=source_id===event.target&&(source_type==='profile'&&event.kind==='person_gift'||event.kind==='gift'&&event.source.gift_source_kind==='song');
  return {kind:direct?event.kind:'notifications',activity:event.kind,notification_id:event.id,target:event.target,recipient:event.recipient,
   source_type:source_type||'',source_id:source_id||'',route:href||'#notifications?filter=gifts',title:'선물이 도착했습니다',body:gift_source_title?gift_source_title+'에서 받은 선물을 확인해 보세요.':'알림함에서 받은 선물을 확인해 보세요.'};
 }
 // Existing native apps already open song targets for comment notifications.
 if(event.kind==='artist_digest')return {notification_id:'',kind:'notifications',activity:'artist_digest',target:event.target,recipient:event.recipient,route:'#notifications?filter=artists',title:'오늘의 아티스트 소식',body:event.body||'새 팔로워와 신곡 소식을 알림함에서 확인해 보세요.'};
 if(inquiryEvents.includes(event.kind))return {notification_id:event.id,kind:'notifications',activity:event.kind,target:event.target,recipient:event.recipient,
  route:event.route,title:event.title,body:event.body};
 if(event.kind==='lounge_sanction')return {notification_id:event.id,kind:'notifications',activity:event.kind,target:event.target,recipient:event.recipient,
  route:event.route||'#notifications',title:event.title||'라운지 운영정책 안내',body:event.body||'알림에서 자세한 내용을 확인해 주세요.'};
 if(['fan_comment','crew_invite','crew_approved','crew_request','dubbing_complete','dubbing_participation','work_status'].includes(event.kind)){const titles={fan_comment:'팬라운지에 댓글·답글이 달렸습니다',crew_invite:'크루 초대를 받았습니다',crew_approved:'크루 가입이 승인되었습니다',crew_request:'작품 참여 요청이 도착했습니다',dubbing_complete:'참여한 더빙이 완성되었습니다',dubbing_participation:'내 작품에 더빙 참여가 공개되었습니다',work_status:'작품 공개 상태를 확인해 주세요'};return {notification_id:event.id||'',kind:'notifications',activity:event.kind,target:event.target,recipient:event.recipient,route:event.route||'#notifications',title:event.title||titles[event.kind],body:event.body||'알림함에서 자세한 내용을 확인해 보세요.'};}
 if(event.kind==='participation')return {kind:'comment',activity:'participation',target:event.target,recipient:event.recipient,title:'내 음악에 새로운 참여가 있습니다',body:'새 커버·듀엣이 공개되었습니다. 알림 기록에서 확인해 보세요.'};
 const title=event.kind==='crew'?'크루 새 메시지':event.kind==='dm'?'새 메시지':event.kind==='comment'?'새 댓글':'선물이 도착했습니다';
 const body=event.kind==='crew'?'크루에 새 메시지가 도착했습니다.':event.kind==='person_gift'?'나에게 선물이 도착했습니다.':event.kind==='dm'?'새 메시지가 도착했습니다.':event.kind==='comment'?'내 음악에 새로운 댓글이 달렸습니다.':'내 음악에 선물이 도착했습니다.';
 return {kind:event.kind,target:event.target,recipient:event.recipient,title,body};
}

export async function dispatchScheduledPush(env){
 await queueStudioIssueDigests(env).catch(()=>console.error('Studio notification digest pending'));
 return dispatchPush(env);
}

export async function dispatchPush(env){
 if(!env.FCM_SERVICE_ACCOUNT)return;
 // Claims expire after a crashed worker. Event creation is atomic with the source transaction.
 const at=now();
 await queueArtistDigests(env,at);
 await env.DB.batch([
  env.DB.prepare(`UPDATE lounge_moderation SET push_result='exhausted' WHERE push_result IN ('pending','retry')
   AND id IN (SELECT target FROM push_outbox WHERE kind='lounge_sanction' AND delivered=0
    AND (created<? OR attempts>=8) AND lease_until<?)`).bind(at-86400,at),
  env.DB.prepare('DELETE FROM push_outbox WHERE created<? AND lease_until<?').bind(at-86400,at)
 ]);
 const events=await rows(env,`UPDATE push_outbox SET lease_until=?,attempts=attempts+1 WHERE id IN
  (SELECT id FROM push_outbox WHERE delivered=0 AND lease_until<? AND attempts<8 ORDER BY created LIMIT 5) RETURNING *`,at+60,at);
 if(!events.length)return;
 let auth;try{auth=await accessToken(env);}catch{console.error('Push authorization failed');return;}
 await Promise.allSettled(events.map(async event=>{
  if(!eventKinds.includes(event.kind))return;
  const sanction=event.kind==='lounge_sanction',inquiry=inquiryEvents.includes(event.kind);
  const pushResult=result=>env.DB.prepare('UPDATE lounge_moderation SET push_result=? WHERE id=? AND member_id=?').bind(result,event.target,event.recipient);
  const finish=async result=>{
   const complete=env.DB.prepare('UPDATE push_outbox SET delivered=1 WHERE id=?').bind(event.id);
   if(sanction)await env.DB.batch([complete,pushResult(result)]);
   else await complete.run();
  };
  if(event.kind==='official_notice'){
   const notice=await one(env,`SELECT c.title FROM welcome_receipts r JOIN welcome_campaigns c ON c.id=r.campaign_id
    JOIN users u ON u.id=r.user_id WHERE c.id=? AND r.user_id=? AND ${noticeVisible}
    AND c.test=0 AND u.account_type='human' AND u.provider<>'deleted'`,event.target,event.recipient);
   if(!notice){await run(env,'UPDATE push_outbox SET delivered=1 WHERE id=?',event.id);return;}
   event.body=notice.title.slice(0,180);
  }
  if(event.kind==='crew'&&!await one(env,'SELECT 1 FROM crew_members WHERE user_id=? AND crew_id=? AND muted=0',event.recipient,event.target)){await run(env,'UPDATE push_outbox SET delivered=1 WHERE id=?',event.id);return;}
  if(event.kind==='person_gift'&&!await one(env,'SELECT 1 FROM producers WHERE id=? AND user_id=?',event.target,event.recipient)){await run(env,'UPDATE push_outbox SET delivered=1 WHERE id=?',event.id);return;}
  const studio=event.kind==='work_status'&&event.id.startsWith('studio-issues:');
  if(studio)await refreshStudioIssueDigest(env,event.recipient,at);
  let activity=await one(env,'SELECT * FROM activity_notifications WHERE id=?',event.id);
  if(sanction&&(!activity||activity.recipient!==event.recipient||activity.target!==event.target||activity.target_kind!=='lounge_sanction')){
   await finish('unavailable');return;
  }
  if(inquiry&&(!activity||activity.recipient!==event.recipient||activity.target!==event.target||activity.target_kind!=='inquiry'||activity.kind!==event.kind)){
   await finish('unavailable');return;
  }
  if(studio&&activity?.entity_id!=='open'){await run(env,'UPDATE push_outbox SET delivered=1 WHERE id=?',event.id);return;}
  if(!activity&&event.kind==='comment'){const cid=event.id.slice(8).split(':')[0],c=await one(env,'SELECT user_id,deleted_at FROM comments WHERE id=?',cid);if(!c||c.deleted_at){await run(env,'UPDATE push_outbox SET delivered=1 WHERE id=?',event.id);return;}activity={kind:'comment',target:event.target,recipient:event.recipient,actor_id:c.user_id,entity_id:cid};}
  if(event.kind==='dm'){const m=await one(env,`SELECT m.sender_id FROM direct_messages m JOIN users u ON u.id=m.sender_id WHERE ${reportVisibleSQL('dm','m.id')} AND m.id=? AND m.recipient_id=? AND u.provider!='deleted' AND NOT EXISTS(SELECT 1 FROM user_blocks WHERE (user_id=m.sender_id AND blocked_id=m.recipient_id) OR (user_id=m.recipient_id AND blocked_id=m.sender_id))`,event.id.slice(3),event.recipient);if(!m){await run(env,'UPDATE push_outbox SET delivered=1 WHERE id=?',event.id);return;}}
  if(!await one(env,"SELECT 1 FROM users WHERE id=? AND provider!='deleted'",event.recipient)){await finish('unavailable');return;}
  if(activity){
   const resolved=await resolveNotification(env,activity);
   const gift=['gift','person_gift'].includes(event.kind);
   if((!resolved.available&&!(gift&&resolved.unavailable_reason==='source'))||activity.actor_id&&!await one(env,"SELECT 1 FROM users WHERE id=? AND provider!='deleted'",activity.actor_id)){await run(env,'UPDATE push_outbox SET delivered=1 WHERE id=?',event.id);return;}
   if(gift)event.source=resolved;
   event.route=resolved.href;
   if(studio||sanction||inquiry){event.title=activity.source_title;event.body=activity.detail.slice(0,180);}
   else event.body=[activity.source_title,activity.detail].filter(Boolean).join(' · ').slice(0,180);
  }
  if(event.kind==='artist_digest'){event.body=await artistDigestBody(env,event.recipient,event.target);if(!event.body){await run(env,'UPDATE push_outbox SET delivered=1 WHERE id=?',event.id);return;}}
  if(activity?.actor_id&&await one(env,'SELECT 1 FROM user_blocks WHERE (user_id=? AND blocked_id=?) OR (user_id=? AND blocked_id=?)',event.recipient,activity.actor_id,activity.actor_id,event.recipient)){await run(env,'UPDATE push_outbox SET delivered=1 WHERE id=?',event.id);return;}
  const preference=sanction||inquiry?'work_status':['crew','official_notice','artist_digest'].includes(event.kind)?'dm':event.kind==='person_gift'?'gift':
   event.kind.startsWith('crew_')?'crew_important':event.kind.startsWith('dubbing_')?'participation':event.kind;
  const preferenceSQL=event.kind==='artist_digest'?'1=1':`COALESCE(p.${preference},1)=1`;
  if(event.kind==='participation'&&!await one(env,`SELECT t.id FROM tracks t WHERE t.id=? AND ${VISIBLE()}`,event.target)){await run(env,'UPDATE push_outbox SET delivered=1 WHERE id=?',event.id);return;}
  if(event.kind==='dm'&&await one(env,'SELECT 1 FROM dm_settings s JOIN producers p ON p.user_id=s.peer_id WHERE s.user_id=? AND p.id=? AND s.muted=1',event.recipient,event.target)){
   await run(env,'UPDATE push_outbox SET delivered=1 WHERE id=?',event.id);return;
  }
  if(['comment','gift','participation'].includes(event.kind)&&!await one(env,"SELECT id FROM tracks WHERE id=? AND status='published'",event.target)){
   await run(env,'UPDATE push_outbox SET delivered=1 WHERE id=?',event.id);return;
  }
  // A revoked/expired login can never continue receiving pushes. Preference names are server-owned.
  const devices=await rows(env,`SELECT d.token FROM push_devices d JOIN sessions s ON s.token=d.session_token AND s.user_id=d.user_id
   LEFT JOIN push_preferences p ON p.user_id=d.user_id WHERE d.user_id=? AND s.expires>? AND ${preferenceSQL} LIMIT 10`,event.recipient,at);
  if(sanction&&!devices.length){
   const pref=await one(env,'SELECT work_status FROM push_preferences WHERE user_id=?',event.recipient);
   await finish(pref?.work_status===0?'disabled':'no_device');return;
  }
  const collapse=sanction?event.target.slice(3):event.kind==='artist_digest'||studio?event.id:undefined;
  let retry=false;const deliveredDevices=new Set(JSON.parse(event.delivered_devices||'[]'));
  await Promise.allSettled(devices.map(async device=>{
   try{
    const deviceKey=await hash(device.token);if(deliveredDevices.has(deviceKey))return;
    const response=await fetch(`https://fcm.googleapis.com/v1/projects/${auth.project}/messages:send`,{
     method:'POST',headers:{authorization:`Bearer ${auth.token}`,'content-type':'application/json'},signal:AbortSignal.timeout(8000),
     body:JSON.stringify({message:{token:device.token,data:notificationData(event),android:{priority:'high',ttl:'86400s',collapse_key:collapse},apns:{headers:{'apns-priority':'10','apns-push-type':'alert','apns-expiration':String(at+86400),...(collapse?{'apns-collapse-id':collapse}:{})},payload:{aps:{alert:{title:notificationData(event).title,body:notificationData(event).body},sound:'default'}}}}})});
    if(!response.ok){
     const error=await response.json();
     if(error.error?.details?.some(d=>d.errorCode==='UNREGISTERED'))await run(env,'DELETE FROM push_devices WHERE token=? AND user_id=?',device.token,event.recipient);
     else retry=true;
    }else{
     await run(env,"UPDATE push_outbox SET delivered_devices=json_insert(delivered_devices,'$[#]',?) WHERE id=?",deviceKey,event.id);
     deliveredDevices.add(deviceKey);
    }
   }catch{retry=true;}
  }));
  if(retry){
   const reschedule=env.DB.prepare('UPDATE push_outbox SET lease_until=? WHERE id=?').bind(at+Math.min(3600,30*2**event.attempts),event.id);
   if(sanction)await env.DB.batch([reschedule,pushResult('retry')]);
   else await reschedule.run();
  }else await finish(deliveredDevices.size?'sent':'no_device');
 }));
}
