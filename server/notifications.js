import {reportVisibleSQL} from './support-visibility.js';
import {noticeText} from '../shared/support-cases.js';
import {loungeSanctionHref,loungeTarget} from '../shared/lounge.js';
import {namedArtistSQL} from './artist-identity.js';
import {one,rows,run,now,fail,json,rate} from './db.js';
import {configuredAdminIds,requireUser} from './auth.js';
import {voiceCall} from './voice-bridge.js';
import {publicNameSQL,producerNameSQL} from './identity.js';
import {VISIBLE} from './catalog.js';
import {dubbingVisibleSQL} from './dubbing-access.js';

export const allowed=`NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.user_id=n.recipient AND b.blocked_id=n.actor_id) OR (b.user_id=n.actor_id AND b.blocked_id=n.recipient))`;
// Only the exact ledger receipt can establish a legacy work source. A recipient
// profile identifies who was paid, even when the gift originated in a room.
const giftJoins=` LEFT JOIN gifts g ON n.kind IN ('gift','person_gift') AND n.currency='gold' AND g.id=substr(n.id,6,length(n.id)-6-length(n.recipient)) AND n.id='gift:'||g.id||':'||n.recipient AND g.sender_id=n.actor_id
 LEFT JOIN free_gifts f ON n.kind IN ('gift','person_gift') AND n.currency='silver' AND f.id=substr(n.id,6) AND n.id='star:'||f.id AND f.sender_id=n.actor_id
 LEFT JOIN gift_sources gs ON gs.currency=n.currency AND gs.gift_id=COALESCE(g.id,f.id)`;
const giftFields=`COALESCE(g.gift_type,f.gift_type) gift_type,
 COALESCE(gs.source_type,CASE WHEN COALESCE(g.track_id,f.track_id) IS NOT NULL THEN 'work' END) source_type,
 COALESCE(gs.source_id,g.track_id,f.track_id) source_id,
 COALESCE(gs.work_kind,CASE WHEN COALESCE(g.track_id,f.track_id) IS NOT NULL THEN 'song' END) work_kind,
 COALESCE(gs.source_title,CASE WHEN COALESCE(g.track_id,f.track_id) IS NOT NULL THEN n.source_title END,'') gift_source_title`;
export async function notificationsRoute(req,env,path,user){
 if(!path.startsWith('/api/notifications'))return null;
 requireUser(user);
 // Native clients that use the standalone API agent expect song destinations.
 const clientScope=/^AIFECT-(?:Android|iOS)\//i.test(req.headers.get('user-agent')||'')?" AND n.target_kind!='lounge'":
  " AND NOT EXISTS(SELECT 1 FROM lounge_posts p WHERE n.target_kind='lounge' AND p.id=n.target AND p.category='notice')";
 if(path==='/api/notifications/crew-requests'&&req.method==='POST'){
  const b=await req.json();if(!/^[\w-]{16,80}$/.test(b.request_id||''))fail(400,'요청 ID를 확인해 주세요.');
  await rate(env,'crew-request:'+user.id,30,3600);
  const key='crew-request:'+user.id+':'+b.request_id;
  const prior=await one(env,'SELECT * FROM crew_participation_requests WHERE id=?',key);
  if(prior){if(prior.recipient!==b.recipient_id||prior.track_id!==b.track_id||prior.crew_id!==b.crew_id)fail(409,'이미 사용된 요청 ID입니다.');return json({id:key});}
  await run(env,`INSERT OR IGNORE INTO crew_participation_requests(id,crew_id,sender,recipient,track_id,created)
   SELECT ?,cm.crew_id,cm.user_id,peer.user_id,t.id,? FROM crew_members cm JOIN crew_members peer ON peer.crew_id=cm.crew_id JOIN tracks t ON t.user_id=cm.user_id
   JOIN users u ON u.id=peer.user_id WHERE cm.user_id=? AND cm.crew_id=? AND peer.user_id=? AND peer.user_id!=cm.user_id AND t.id=? AND ${VISIBLE()} AND u.provider!='deleted'
   AND NOT EXISTS(SELECT 1 FROM user_blocks WHERE (user_id=cm.user_id AND blocked_id=peer.user_id) OR (user_id=peer.user_id AND blocked_id=cm.user_id))`,key,now(),user.id,b.crew_id,b.recipient_id,b.track_id);
  if(!await one(env,'SELECT 1 FROM crew_participation_requests WHERE id=?',key))fail(403,'내 공개 작품과 현재 크루원을 선택해 주세요.');return json({id:key},201);
 }
 const request=path.match(/^\/api\/notifications\/crew-requests\/(.+)$/);
 if(request&&req.method==='GET'){
  const item=await one(env,'SELECT r.*,t.title FROM crew_participation_requests r JOIN tracks t ON t.id=r.track_id JOIN crew_members cm ON cm.crew_id=r.crew_id AND cm.user_id=r.recipient WHERE r.id=? AND r.recipient=?',decodeURIComponent(request[1]),user.id);
  if(!item)fail(404,'참여 요청을 찾을 수 없습니다.');
  const access=await resolveNotification(env,{kind:'cover',target:item.track_id,recipient:user.id});if(!access.available)fail(404,'참여 작품을 볼 수 없습니다.');return json({title:item.title,href:access.href});
 }
 const open=path.match(/^\/api\/notifications\/([^/]+)\/open$/);
 if(open&&req.method==='POST'){
  const n=await one(env,`SELECT n.* FROM activity_notifications n WHERE n.id=? AND n.recipient=? AND ${allowed}${clientScope}`,decodeURIComponent(open[1]),user.id);
  if(!n)fail(404,'알림을 찾을 수 없습니다.');
  const resolved=await resolveNotification(env,n,{opening:true});await run(env,'UPDATE activity_notifications SET read_at=? WHERE id=? AND recipient=?',now(),n.id,user.id);
  return json(resolved);
 }
 if(path==='/api/notifications/read'&&req.method==='POST'){
  const b=await req.json();
  if(b.through!==undefined){
   if(!Number.isSafeInteger(b.through)||b.through<0)fail(400,'읽음 처리 범위를 확인해 주세요.');
   await run(env,'UPDATE activity_notifications AS n SET read_at=? WHERE recipient=? AND read_at=0 AND rowid<=?'+clientScope,now(),user.id,b.through);
  }else{
  if(!Array.isArray(b.ids)||b.ids.length>50||b.ids.some(x=>typeof x!=='string'||x.length>200))fail(400,'읽음 처리할 알림을 확인해 주세요.');
  if(b.ids.length)await run(env,`UPDATE activity_notifications AS n SET read_at=? WHERE recipient=? AND read_at=0 AND id IN (${b.ids.map(()=>'?').join(',')})${clientScope}`,now(),user.id,...b.ids);
  }
  const {unread}=await one(env,`SELECT count(*) unread FROM activity_notifications n WHERE recipient=? AND read_at=0 AND ${allowed}${clientScope}`,user.id);
  return json({ok:true,unread});
 }
 if(req.method!=='GET'||!['/api/notifications','/api/notifications/summary'].includes(path))fail(404,'알림을 찾을 수 없습니다.');
 const {unread}=await one(env,`SELECT count(*) unread FROM activity_notifications n WHERE recipient=? AND read_at=0 AND ${allowed}${clientScope}`,user.id);
 if(path.endsWith('/summary'))return json({unread});
 const q=new URL(req.url).searchParams,filter=q.get('filter')||'all';
 if(!['all','gifts','participation','comments','works','artists','crew'].includes(filter))fail(400,'알림 종류를 확인해 주세요.');
 const before=q.get('before'),cursor=before?await one(env,'SELECT created,id FROM activity_notifications WHERE id=? AND recipient=?',before,user.id):null;
 if(before&&!cursor)fail(400,'알림 목록을 새로 열어 주세요.');
 const type=filter==='gifts'?"AND n.kind IN ('gift','person_gift')":filter==='participation'?"AND n.kind IN ('cover','duet','dubbing_participation','dubbing_complete','work_status')":filter==='comments'?"AND n.kind IN ('comment','fan_comment','fan_post','lounge_comment','lounge_reply')":filter==='works'?"AND n.kind IN ('cover','duet','dubbing_participation','dubbing_complete','work_status')":filter==='artists'?"AND n.kind IN ('follow','artist_follower','artist_release')":filter==='crew'?"AND n.kind IN ('crew_notice','crew_invite','crew_approved','crew_request')":'';
 const {read_through}=await one(env,'SELECT COALESCE(MAX(rowid),0) read_through FROM activity_notifications WHERE recipient=?',user.id);
 const items=await rows(env,`SELECT n.*,((u.provider='deleted') OR (u.id IS NULL AND n.kind!='work_status' AND n.target_kind NOT IN ('report','inquiry','lounge_sanction'))) actor_withdrawn,
 CASE WHEN n.kind='work_status' AND n.actor_id IS NULL THEN 'AIFECT' WHEN u.id IS NULL OR u.provider='deleted' THEN '탈퇴한 회원' ELSE ${publicNameSQL('u')} END actor_name,
 CASE WHEN u.provider!='deleted' THEN p.id END actor_profile_id,CASE WHEN u.provider!='deleted' THEN p.image_version ELSE '' END actor_image_version,
 ${giftFields},CASE WHEN n.artist_id!='' THEN COALESCE((SELECT a.name FROM artists a JOIN producers ap ON ap.id=a.producer_id JOIN users au ON au.id=ap.user_id WHERE a.id=n.artist_id AND au.provider!='deleted' AND ${namedArtistSQL()}),'삭제된 아티스트') END artist_name
 FROM activity_notifications n LEFT JOIN users u ON u.id=n.actor_id LEFT JOIN producers p ON p.user_id=n.actor_id
 ${giftJoins}
 WHERE n.recipient=? AND ${allowed}${clientScope} ${type} ${cursor?'AND (n.created<? OR (n.created=? AND n.id<?))':''}
 ORDER BY n.created DESC,n.id DESC LIMIT 21`,user.id,...(cursor?[cursor.created,cursor.created,cursor.id]:[]));
 const more=items.length>20;items.length=Math.min(items.length,20);
 return json({items:await Promise.all(items.map(async n=>{const {recipient,actor_id,...item}=n;if(n.actor_withdrawn){item.detail='';if(['comment','fan_post','fan_comment','follow','artist_follower'].includes(n.kind))item.source_title='';}if(item.artist_name==='삭제된 아티스트'){item.artist_id=null;if(['artist_follower','artist_release','fan_comment','fan_post'].includes(n.kind))item.source_title='';}const resolved=await resolveNotification(env,n);if(['gift','person_gift'].includes(n.kind)&&['profile','artist'].includes(resolved.source_type))item.source_title=resolved.gift_source_title;return {...item,actor_user_id:n.actor_withdrawn?null:actor_id,...resolved};})),unread,read_through,next:more?items.at(-1).id:null});
}

// Room access is enforced by the normal room entry flow. Check liveness only
// on open: listing a page must neither wake 20 rooms nor create memberships.
async function resolveGift(env,n,opening){
 const receipt='source_type' in n?n:await one(env,`SELECT ${giftFields} FROM activity_notifications n ${giftJoins} WHERE n.id=? AND n.recipient=?`,n.id,n.recipient);
 const decoration=n.id?.startsWith('decoration:');
 const type=decoration?'inventory':receipt?.source_type;
 const id=decoration?n.id.slice(11):receipt?.source_id;
 const routes={artist:'artist',profile:'producer',talking_room:'voice',karaoke:'live',work:receipt?.work_kind==='dubbing'?'dubbing':'song',inventory:'inventory',shop:'gifts'};
 const route=routes[type];
 const passive=['talking_room','karaoke','message'].includes(type);
 let title=decoration?n.gift_name:receipt?.gift_source_title||'';
 let href='',reason='source';
 if(route&&id&&!passive){
  href='#'+route+(['inventory','gifts'].includes(route)?'':'/'+encodeURIComponent(id));
  reason='content';
  if(route==='voice'||route==='live'){
   if(opening){
    const response=await voiceCall(env,{id:n.recipient},id,'presence');
    if(!response.ok&&response.status!==404&&response.status!==410)fail(503,'방 상태를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    const state=response.ok?await response.json():null;
    if(!state?.active||(state.mode==='karaoke')!==(route==='live')){href='';reason='room';}
   }
  }else if(['producer','artist','song','dubbing'].includes(route)){
   const queries={
    artist:`SELECT p.user_id owner,a.name title FROM artists a JOIN producers p ON p.id=a.producer_id JOIN users u ON u.id=p.user_id WHERE a.id=? AND u.provider!='deleted' AND ${namedArtistSQL()}`,
    producer:`SELECT p.user_id owner,${producerNameSQL()} title FROM producers p JOIN users u ON u.id=p.user_id WHERE p.id=? AND u.provider!='deleted'`,
    song:`SELECT t.user_id owner,t.title FROM tracks t JOIN users u ON u.id=t.user_id WHERE t.id=? AND u.provider!='deleted' AND ${VISIBLE()}`,
    dubbing:`SELECT p.owner_id owner,p.title FROM dubbing_projects p JOIN users u ON u.id=p.owner_id WHERE p.id=? AND p.visibility='public' AND u.provider!='deleted' AND ${dubbingVisibleSQL()}`
   };
   const current=await one(env,`WITH source AS (${queries[route]}) SELECT title,NOT EXISTS(SELECT 1 FROM user_blocks WHERE (user_id=? AND blocked_id=source.owner) OR (user_id=source.owner AND blocked_id=?)) can_open FROM source`,id,n.recipient,n.recipient);
   if(current?.can_open)title=current.title;
   else{href='';title=current?'':route==='artist'?'삭제된 아티스트':route==='producer'?'탈퇴한 회원':'';}
  }
 }
 return {source_type:type||null,source_id:id||null,gift_source_kind:route||null,gift_source_target:id||null,gift_source_title:title,
  clickable:!passive,href,available:Number(passive||!!href),unavailable_reason:passive||href?'':reason,unavailable:passive||href?'':reason==='source'?'이 선물의 발생 위치를 확인할 수 없습니다.':reason==='room'?'종료되었거나 삭제된 방입니다.':'삭제·비공개 또는 접근 권한이 변경된 콘텐츠입니다.'};
}

// Revalidate at click/dispatch time: stored history never grants access to content.
export async function resolveNotification(env,n,{opening=false}={}){
 if(n.target_kind==='lounge_sanction'){
  return {actor_name:'AIFECT',available:1,href:loungeSanctionHref(n.target),unavailable:''};
 }
 if(n.target_kind==='report'){
  if(n.kind==='report_resolved'){
   const [source_title,detail]=noticeText.report_resolved;
   return {actor_name:'AIFECT',source_title,detail,clickable:false,available:1,href:''};
  }
  const {findReport}=await import('./support-report-queue.js');
  const report=await findReport(env,n.target);
  const owned=report&&(report.reporter_id===n.recipient||!loungeTarget(report.target_kind)&&report.owner_id===n.recipient&&!['pending','dismissed'].includes(report.status));
  return {actor_name:'AIFECT',available:Number(!!owned),href:owned?'#notifications?report='+encodeURIComponent(n.target):'',unavailable:owned?'':'신고 처리 내용을 확인할 수 없습니다.'};
 }
 if(n.target_kind==='inquiry'){
  const adminNotice=n.kind==='inquiry_submitted'||n.kind==='inquiry_followup';
  const allowedAdmin=adminNotice&&configuredAdminIds(env).includes(n.recipient);
  const inquiry=adminNotice&&!allowedAdmin?null:await one(env,'SELECT id FROM support_inquiries WHERE id=? AND (? OR user_id=?)',n.target,Number(allowedAdmin),n.recipient);
  const route=adminNotice?'#notifications?inquiry_admin=':n.kind==='inquiry_answered'?'#support/inquiries/':'#notifications?inquiry=';
  return {actor_name:'AIFECT',available:Number(!!inquiry),href:inquiry?route+encodeURIComponent(inquiry.id):'',unavailable:inquiry?'':'문의 내용을 확인할 수 없습니다.'};
 }
 if(n.kind==='gift'||n.kind==='person_gift')return resolveGift(env,n,opening);
 const enc=encodeURIComponent,blocked=async uid=>uid&&await one(env,'SELECT 1 FROM user_blocks WHERE (user_id=? AND blocked_id=?) OR (user_id=? AND blocked_id=?)',n.recipient,uid,uid,n.recipient);
 let href='',ok=false;
 if(n.target_kind==='lounge'){
  const {loungeReportTarget}=await import('./lounge-read.js');
  const {blockedContext}=await import('./account-safety.js');
  const scope=await blockedContext(env,{id:n.recipient});
  const target=await loungeReportTarget(scope,'lounge_comment',n.entity_id);
  const available=target?.post_id===n.target;
  return {available:Number(available),href:available?'#lounge/'+enc(n.target)+'?comment='+enc(n.entity_id):'',
   ...(!available?{source_title:'',unavailable:'삭제·비공개 또는 접근 권한이 변경된 콘텐츠입니다.'}:{})};
 }
 if(n.target_kind==='fan'){
  const p=await one(env,`SELECT f.*,pr.user_id owner FROM artist_fan_posts f JOIN artists a ON a.id=f.artist_id JOIN producers pr ON pr.id=a.producer_id JOIN users u ON u.id=f.user_id JOIN users owner_user ON owner_user.id=pr.user_id WHERE f.id=? AND f.deleted=0 AND owner_user.provider!='deleted' AND ${namedArtistSQL()} AND ${reportVisibleSQL('fan_post','f.id')} AND ${reportVisibleSQL('fan_post','f.parent_id')} AND u.provider!='deleted' AND (f.parent_id IS NULL OR EXISTS(SELECT 1 FROM artist_fan_posts root WHERE root.id=f.parent_id AND root.deleted=0))`,n.target);
  ok=!!p&&!await blocked(p.user_id)&&!await blocked(p.owner);href='#artist/'+enc(p?.artist_id||n.artist_id)+'?tab=lounge&post='+enc(n.target);
 }else if(n.target_kind==='artist'){
  const a=await one(env,`SELECT p.user_id FROM artists a JOIN producers p ON p.id=a.producer_id JOIN users u ON u.id=p.user_id WHERE a.id=? AND u.provider!='deleted' AND ${namedArtistSQL()}`,n.target);
  ok=!!a&&!await blocked(a.user_id);href='#artist/'+enc(n.target);
 }else if(n.target_kind==='studio'&&n.kind==='work_status'){
  ok=true;href='#studio';
 }else if(n.target_kind==='work'){
  const track=await one(env,'SELECT kind,status FROM tracks WHERE id=? AND user_id=?',n.target,n.recipient);
  const failedSong=track?.kind==='original'&&n.entity_id==='failed';
  ok=!!track&&(failedSong||track.status!=='deleted');href=failedSong?'#studio':'#studio?track='+enc(n.target);
 }else if(n.target_kind==='dubbing_manage'){
  ok=!!await one(env,'SELECT 1 FROM dubbing_projects WHERE id=? AND owner_id=? AND deleted_at=0',n.target,n.recipient);href='#dubbing/'+enc(n.target);
 }else if(n.target_kind==='dubbing'){
  const p=await one(env,`SELECT p.owner_id FROM dubbing_projects p JOIN users u ON u.id=p.owner_id WHERE p.id=? AND p.visibility='public' AND p.state='complete' AND u.provider!='deleted' AND ${dubbingVisibleSQL()}`,n.target);
  ok=!!p&&!await blocked(p.owner_id);href='#dubbing/'+enc(n.target);
 }else if(n.target_kind==='crew'||n.kind==='crew_notice'){
  const c=await one(env,'SELECT c.owner_id,c.join_policy,EXISTS(SELECT 1 FROM crew_members WHERE crew_id=c.id AND user_id=?) member FROM crews c WHERE c.id=? AND NOT EXISTS(SELECT 1 FROM crew_bans WHERE crew_id=c.id AND user_id=?)',n.recipient,n.target,n.recipient);
  ok=!!c&&!await blocked(c.owner_id)&&!!(c.member||n.kind==='crew_invite');
  if(n.kind==='crew_invite')ok=ok&&!!await one(env,'SELECT 1 FROM direct_messages WHERE id=? AND recipient_id=? AND crew_invite_id=?',n.entity_id,n.recipient,n.target);
  if(n.kind==='crew_request')ok=ok&&!!await one(env,'SELECT 1 FROM crew_participation_requests WHERE id=? AND recipient=?',n.entity_id,n.recipient);
  href=n.kind==='crew_request'?'#notifications?request='+enc(n.entity_id):'#crew/'+enc(n.target)+(n.kind==='crew_notice'?'?tab=notice':'');
 }else if(n.kind==='follow'){
  const p=await one(env,"SELECT p.user_id FROM producers p JOIN users u ON u.id=p.user_id WHERE p.id=? AND u.provider!='deleted'",n.target);ok=!!p&&!await blocked(p.user_id);href='#producer/'+enc(n.target);
 }else{
  const t=await one(env,`SELECT t.user_id FROM tracks t JOIN users u ON u.id=t.user_id WHERE t.id=? AND u.provider!='deleted' AND ${VISIBLE()}`,n.target);ok=!!t&&!await blocked(t.user_id);href='#song/'+enc(n.target);
  if(n.kind==='comment'){
   const cid=n.entity_id||n.id.slice(8),c=await one(env,'SELECT id FROM comments WHERE id=? AND track_id=? AND deleted_at=0',cid,n.target);ok=ok&&!!c;href+='?comment='+enc(cid);
  }
 }
 return {available:Number(ok),href:ok?href:'',unavailable:ok?'':'삭제·비공개 또는 접근 권한이 변경된 콘텐츠입니다.'};
}
