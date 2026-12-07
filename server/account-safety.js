import {eraseLoungeComments,eraseLoungePosts} from './lounge-removal.js';
import {sharedDuetSQL,sharedDubbingsSQL,closeDubbingParticipation,recordDuetWithdrawal,withdrawalReason} from './collaboration-withdrawal.js';
import {retainedDubbingSQL} from './dubbing-access.js';
import {reportRows} from './support-report-queue.js';
import * as AifectMessages from '../shared/system-messages.js';
import {one,rows,query,run,now,id,fail,json,rate} from './db.js';
import {requireUser,appleClientSecret,viewerBlockedIds,viewerBlockedArtists} from './auth.js';
import {voiceCall,voiceConfigured} from './voice-bridge.js';
import {cancelSubscription} from './billing.js';
import {closeDeletedContentReports} from './deleted-content-reports.js';

const encoder=new TextEncoder();
const to64=b=>btoa(String.fromCharCode(...new Uint8Array(b)));
const from64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function tokenKey(env){
 if(!env.AUTH_PEPPER)fail(503,'계정 보안 설정을 확인하고 있습니다.');
 return crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',encoder.encode('aifect:apple-revocation:v1:'+env.AUTH_PEPPER)),'AES-GCM',false,['encrypt','decrypt']);
}
export async function rememberAppleToken(env,uid,token){
 if(!token)return;
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(uid)},await tokenKey(env),encoder.encode(token));
 await run(env,'INSERT INTO apple_login_tokens(user_id,cipher) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET cipher=excluded.cipher',uid,to64(iv)+'.'+to64(cipher));
}
export async function revokeAppleLogin(env,uid){
 const saved=await one(env,'SELECT cipher FROM apple_login_tokens WHERE user_id=?',uid);
 if(!saved)fail(409,'Apple로 다시 로그인한 뒤 계정 삭제를 진행해 주세요.');
 const [iv,cipher]=saved.cipher.split('.');
 const token=new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:from64(iv),additionalData:encoder.encode(uid)},await tokenKey(env),from64(cipher)));
 let response;try{response=await fetch('https://appleid.apple.com/auth/revoke',{method:'POST',body:new URLSearchParams({client_id:env.APPLE_CLIENT_ID,client_secret:await appleClientSecret(env),token,token_type_hint:'refresh_token'}),signal:AbortSignal.timeout(10000)});}catch{fail(502,'Apple 연결 해제를 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.');}
 if(!response.ok)fail(502,'Apple 연결 해제를 완료하지 못했습니다. 다시 로그인한 뒤 시도해 주세요.');
}

export async function blockedContext(env,user){
 if(!user)return env;
 const resolved=viewerBlockedIds(user);
 if(resolved)return {...env,AIFECT_VIEWER_ID:user.id,AIFECT_BLOCKED:resolved,AIFECT_INTERACTION_BLOCKED:resolved,AIFECT_BLOCKED_ARTISTS:viewerBlockedArtists(user)||[]};
 const blocked=await rows(env,'SELECT CASE WHEN user_id=? THEN blocked_id ELSE user_id END id FROM user_blocks WHERE user_id=? OR blocked_id=?',user.id,user.id,user.id);
 const artists=await rows(env,"SELECT artist_id FROM artist_follow_blocks WHERE user_id=? AND direction='artist'",user.id);
 return {...env,AIFECT_VIEWER_ID:user.id,AIFECT_BLOCKED:blocked.map(x=>x.id),AIFECT_INTERACTION_BLOCKED:blocked.map(x=>x.id),AIFECT_BLOCKED_ARTISTS:artists.map(x=>x.artist_id)};
}
export function assertUnblocked(env,uid){if((env.AIFECT_INTERACTION_BLOCKED||env.AIFECT_BLOCKED)?.includes(uid))fail(403,'차단된 이용자와는 소통할 수 없습니다.');}
// Apply before pagination in track and chat queries, with a final guard for nested discovery shelves.
export async function filterBlockedResponse(env,response){
 if(env.AIFECT_PUBLIC_CONTENT||(!env.AIFECT_BLOCKED?.length&&!env.AIFECT_BLOCKED_ARTISTS?.length)||!response.ok||!response.headers.get('content-type')?.includes('application/json'))return response;
 const ids=env.AIFECT_BLOCKED||[],marks=ids.map(()=>'?').join(',');
 const [profiles,artists]=await Promise.all([
  rows(env,`SELECT id FROM producers WHERE user_id IN (${marks})`,...ids),
  rows(env,`SELECT a.id FROM artists a JOIN producers p ON p.id=a.producer_id WHERE p.user_id IN (${marks})`,...ids)]);
 const all=new Set([...ids,...profiles.map(p=>p.id),...artists.map(a=>a.id)]),individualArtists=new Set(env.AIFECT_BLOCKED_ARTISTS||[]);
 const hidden=o=>o&&typeof o==='object'&&(['user_id','owner_id','producer_id','artist_id','profile_id','target_id'].some(k=>all.has(o[k]))||(o.kind!=='cover'&&individualArtists.has(o.artist_id))||individualArtists.has(o.id));
 // A recommendation may omit a playlist owner, but never rewrite a published
 // playlist's preview, duration, stored order or track membership.
 const playlist=o=>o&&typeof o==='object'&&o.is_public===1&&Array.isArray(o.covers);
 const publicRanks=new Set(['ranking','rankings','support_ranking','individualRanking']);
 const clean=o=>Array.isArray(o)?o.filter(x=>playlist(x)||!hidden(x)&&!(x&&all.has(x.id))).map(clean):o&&typeof o==='object'?(playlist(o)?o:Object.fromEntries(Object.entries(o).map(([k,v])=>[k,publicRanks.has(k)?v:clean(v)]))):o;
 const body=await response.json();if(hidden(body.profile)||hidden(body.track))fail(403,'차단된 이용자의 콘텐츠입니다.');
 return new Response(JSON.stringify(clean(body)),{status:response.status,headers:response.headers});
}

async function storageTargets(env,uid,hasDubbing=false){
 const targets=[];
 if(hasDubbing)targets.push({prefix:`dubbing/${uid}/`});
 if(hasDubbing&&await one(env,"SELECT name FROM sqlite_master WHERE type='table' AND name='dubbing_final_jobs'")){
  const owned=await rows(env,`SELECT r.id,r.user_id,r.project_id FROM dubbing_recordings r JOIN dubbing_projects p ON p.id=r.project_id WHERE p.owner_id=? AND p.id NOT IN (${sharedDubbingsSQL})`,uid);
  for(const r of owned)targets.push({prefix:`dubbing/${r.user_id}/${r.project_id}/voices/${r.id}/`});
  const shared=await rows(env,`SELECT DISTINCT p.owner_id,p.id,j.id job_id FROM dubbing_projects p JOIN dubbing_final_jobs j ON j.project_id=p.id
   WHERE p.owner_id=?1 OR EXISTS(SELECT 1 FROM dubbing_recordings r WHERE r.project_id=p.id AND r.user_id=?1)
   OR EXISTS(SELECT 1 FROM dubbing_projects root WHERE root.id=p.root_id AND root.owner_id=?1)`,uid);
  for(const p of shared)targets.push({prefix:`dubbing/${p.owner_id}/${p.id}/final/${p.job_id}-`});
 }
 const tracks=await rows(env,`SELECT t.id,t.original_key,t.user_id FROM tracks t WHERE t.user_id=?1 OR
  (t.kind='cover' AND t.duet_parent_id IN (SELECT id FROM tracks WHERE user_id=?1))`,uid);
 for(const t of tracks){
  for(const prefix of [`original/${t.id}.`,`stream/${t.id}.`,`preview/${t.id}.`,`karaoke/${t.id}/`,`archive/${t.id}/`,`premium/${t.id}/`])targets.push({prefix});
  if(t.user_id===uid)targets.push({prefix:`cover/${t.id}.`},{prefix:`images/track/${t.id}/`});
  targets.push({key:`cover-source/${t.id}`});if(t.original_key)targets.push({key:t.original_key});
 }
 for(const p of await rows(env,'SELECT id FROM producers WHERE user_id=?',uid)){
  targets.push({prefix:`images/producer/${p.id}/`},{prefix:`images/banner/${p.id}/`});
  for(const a of await rows(env,'SELECT id FROM artists WHERE producer_id=?',p.id))targets.push({prefix:`images/artist/${a.id}/`});
 }
 for(const list of await rows(env,'SELECT id FROM playlists WHERE user_id=?',uid))targets.push({prefix:`images/playlist/${list.id}/`});
 for(const image of await rows(env,'SELECT object_key FROM crew_chat_images WHERE sender_id=?',uid))targets.push({key:image.object_key});
 for(const image of await rows(env,'SELECT object_key FROM chat_images WHERE sender_id=?',uid))targets.push({key:image.object_key});
 return targets;
}
async function drainRoomWithdrawal(env,job,task){
 const actor={id:task.user};
 const page=await voiceCall(env,actor,'directory','withdrawal-rooms',{after:task.after});
 if(!page.ok)throw Error('Room directory unavailable');
 const {rooms,next}=await page.json();
 const receiptIds=[...new Set(rooms.flatMap(room=>room.gifts))];
 const receipts=receiptIds.length?await rows(env,`SELECT g.id FROM gifts g JOIN producers p ON p.id=COALESCE(g.singer_profile_id,g.creator_profile_id)
  WHERE g.id IN (SELECT value FROM json_each(?)) AND p.user_id=?`,JSON.stringify(receiptIds),task.user):[];
 const owned=new Set(receipts.map(r=>r.id));
 await Promise.all(rooms.map(async room=>{
  const result=await voiceCall(env,actor,room.id,'withdraw-account',{gifts:room.gifts.filter(id=>owned.has(id))});
  if(!result.ok)throw Error('Room cleanup pending');
 }));
 if(!next&&job.pass>0){
  await run(env,'DELETE FROM account_file_deletions WHERE id=? AND targets=? AND pass=?',job.id,job.targets,job.pass);
 }else{
  // The second sweep catches room admissions that were already in flight at withdrawal.
  await run(env,'UPDATE account_file_deletions SET targets=?,pass=?,ready_at=? WHERE id=? AND targets=? AND pass=?',
   JSON.stringify({...task,after:next||''}),next?job.pass:1,now()+(next?0:90),job.id,job.targets,job.pass);
 }
}
export async function drainDeletedFiles(env){
 if(!env.BUCKET)return;
 for(const job of await rows(env,'SELECT * FROM account_file_deletions WHERE ready_at<=? ORDER BY ready_at LIMIT 2',now())){
  try{
   const targets=JSON.parse(job.targets);
   if(targets.type==='withdraw-rooms'){await drainRoomWithdrawal(env,job,targets);continue;}
   const dubs=await rows(env,`SELECT j.output_key key FROM dubbing_final_jobs j JOIN dubbing_projects p ON p.id=j.project_id
    WHERE j.output_key IS NOT NULL AND ${retainedDubbingSQL()}`);
   const pending=await rows(env,`WITH pending AS (SELECT p.id FROM dubbing_projects p WHERE ${retainedDubbingSQL()}
    AND NOT EXISTS(SELECT 1 FROM dubbing_final_jobs j WHERE j.project_id=p.id AND j.script_key=p.script_key AND j.state='ready' AND j.output_key!=''))
    SELECT l.audio_key key FROM pending p JOIN dubbing_recordings r ON r.project_id=p.id JOIN dubbing_recording_lines l ON l.recording_id=r.id
    UNION SELECT j.output_key FROM pending p JOIN dubbing_sound_jobs j ON j.project_id=p.id WHERE j.output_key IS NOT NULL`);
   const finalKeys=new Set([...dubs,...pending].map(row=>row.key));
   const duets=new Set((await rows(env,"SELECT DISTINCT work_id FROM collaboration_voice_consents WHERE kind='duet' AND retained_at>0")).map(row=>row.work_id));
   const kept=key=>finalKeys.has(key)||duets.has(key.match(/^(?:stream|preview)\/([\w-]+)\.m4a$/)?.[1])||duets.has(key.match(/^premium\/([\w-]+)\//)?.[1]);
   let paused=false;
   for(const target of targets){
    if(target.key){if(!kept(target.key))await env.BUCKET.delete(target.key);continue;}
    for(let page=0;page<10;page++){
     const result=await env.BUCKET.list({prefix:target.prefix,limit:100,...(target.cursor?{cursor:target.cursor}:{})});
     const removable=result.objects.map(object=>object.key).filter(key=>!kept(key));
     if(removable.length)await env.BUCKET.delete(removable);
     if(!result.truncated){delete target.cursor;break;}
     if(result.cursor)target.cursor=result.cursor;
     if(page===9){paused=true;break;}
    }
    if(paused)break;
   }
   if(paused){await run(env,'UPDATE account_file_deletions SET targets=?,ready_at=? WHERE id=?',JSON.stringify(targets),now()+60,job.id);continue;}
   // A second sweep also removes an upload already in flight when deletion began.
   const awaitingFinal=pending.some(row=>targets.some(target=>target.key===row.key||target.prefix&&row.key.startsWith(target.prefix)));
   if(job.pass===0||awaitingFinal)await run(env,'UPDATE account_file_deletions SET targets=?,pass=1,ready_at=? WHERE id=?',JSON.stringify(targets),now()+3600,job.id);
   else await run(env,'DELETE FROM account_file_deletions WHERE id=?',job.id);
  }catch{await run(env,'UPDATE account_file_deletions SET ready_at=? WHERE id=?',now()+60,job.id);}
 }
}
export async function deleteAccount(env,user){
 if(user.provider==='apple')await revokeAppleLogin(env,user.id);
 await cancelSubscription(env,user);
 // The feature may be disabled after migration; deletion must still clean its data.
 const hasDubbing=!!await one(env,"SELECT name FROM sqlite_master WHERE type='table' AND name='dubbing_projects'");
 const targets=await storageTargets(env,user.id,hasDubbing),q=(sql,...args)=>query(env,sql,...args),uid=user.id;
 const writes=[];
 // Keep the case number and disposition when its source row is removed, without making a new copy of the member's text.
 writes.push(q(`INSERT INTO support_reports(id,target_kind,target_id,owner_id,reporter_id,reason,title,body,snapshot,status,decision,version,created,resolved,request_hash)
  SELECT id,target_kind,target_id,owner_id,reporter_id,reason,CASE target_kind WHEN 'comment' THEN '댓글' ELSE '팬 게시물' END,'','{}',status,'',version,created,resolved,'legacy'
  FROM (${reportRows}) c WHERE (id LIKE 'comment:%' OR id LIKE 'fan:%') AND NOT EXISTS(SELECT 1 FROM support_reports s WHERE s.id=c.id)
   AND (reporter_id=?1 OR (target_kind='comment' AND (owner_id=?1 OR target_id IN
    (SELECT c.id FROM comments c JOIN tracks t ON t.id=c.track_id WHERE t.user_id=?1))))`,uid));

 if(await one(env,"SELECT name FROM sqlite_master WHERE type='table' AND name='crew_participation_requests'"))writes.push(q('DELETE FROM crew_participation_requests WHERE sender=? OR recipient=?',uid,uid),q('DELETE FROM notification_digests WHERE recipient=?',uid));
 if(hasDubbing)writes.push(...closeDubbingParticipation(env,uid));
 if(await one(env,"SELECT name FROM sqlite_master WHERE type='table' AND name='dubbing_script_rewards'"))writes.push(q('DELETE FROM dubbing_script_rewards WHERE user_id=?',uid));
 if(await one(env,"SELECT name FROM sqlite_master WHERE type='table' AND name='dubbing_ad_sessions'"))writes.push(q('DELETE FROM dubbing_ad_sessions WHERE user_id=?',uid));
 writes.push(q('DELETE FROM activity_notifications WHERE recipient=?',uid),q("UPDATE activity_notifications SET detail='',source_title=CASE WHEN kind IN ('comment','fan_post','fan_comment','follow','artist_follower') THEN '' ELSE source_title END WHERE actor_id=?",uid));
 // A former crew member can still be present in the chat history of a crew they left.
 writes.push(q('UPDATE crews SET version=version+1 WHERE id IN (SELECT crew_id FROM crew_messages WHERE user_id=? UNION SELECT crew_id FROM crew_members WHERE user_id=?)',uid,uid));
 for(const crew of await rows(env,'SELECT id FROM crews WHERE owner_id=?',uid)){
  const next=await one(env,'SELECT user_id FROM crew_members WHERE crew_id=? AND user_id!=? ORDER BY joined,user_id LIMIT 1',crew.id,uid);
  if(next)writes.push(q('UPDATE crews SET owner_id=? WHERE id=?',next.user_id,crew.id),q("UPDATE crew_members SET role='owner' WHERE crew_id=? AND user_id=?",crew.id,next.user_id));
  else writes.push(q('DELETE FROM crews WHERE id=?',crew.id));
 }
 writes.push(recordDuetWithdrawal(env,uid));
 const ownTracks=`SELECT t.id FROM tracks t WHERE t.user_id=? AND NOT ${sharedDuetSQL()}`;
 // Remove playback references as before, while retaining an unavailable typed
 // slot in another user's private mix if the departing user supplied a cover.
 // Otherwise account deletion can turn duplicate mixed titles into AI-only lists.
 writes.push(q(`INSERT OR IGNORE INTO playlist_extra_items(playlist_id,kind,content_id,position,created)
  SELECT pt.playlist_id,'cover',pt.track_id,pt.position,pt.created FROM playlist_tracks pt
  JOIN playlists p ON p.id=pt.playlist_id JOIN tracks t ON t.id=pt.track_id
  WHERE t.user_id=? AND t.kind='cover' AND p.user_id!=?`,uid,uid));
 writes.push(q(`UPDATE playlists SET is_public=0,revision=revision+1,updated=unixepoch()
  WHERE is_public=1 AND EXISTS(SELECT 1 FROM playlist_tracks pt JOIN tracks t ON t.id=pt.track_id WHERE pt.playlist_id=playlists.id AND t.user_id=?)
  AND NOT EXISTS(SELECT 1 FROM playlist_tracks pt JOIN tracks t ON t.id=pt.track_id WHERE pt.playlist_id=playlists.id AND t.user_id!=?)`,uid,uid));

 for(const table of ['lyric_jobs','lyric_search_tags','lyric_search_terms','lyric_tag_overrides','karaoke_jobs','premium_audio_jobs','original_archives','playlist_tracks','likes'])writes.push(q(`DELETE FROM ${table} WHERE track_id IN (${ownTracks})`,uid));
 for(const table of ['welcome_receipts','notice_signup_deliveries','player_equipment','player_inventory','player_xp','sessions','account_handles','apple_login_tokens','push_devices','push_preferences','user_blocks','comment_reports','comment_likes','likes','follows','playlist_saves','playlist_preferences','playlists','listens','free_gift_claims','free_gift_wallets','crew_bans','crew_xp','crew_members'])writes.push(q(`DELETE FROM ${table} WHERE user_id=?`,uid));
 writes.push(q("UPDATE track_reports SET rightsholder='',contact='',details='',evidence_json='[]' WHERE user_id=?",uid));
 writes.push(q('DELETE FROM user_blocks WHERE blocked_id=?',uid),q("UPDATE direct_messages SET body='삭제된 메시지입니다.',image_id=NULL,crew_invite_id=NULL WHERE sender_id=?",uid),q('DELETE FROM push_outbox WHERE recipient=?',uid),q("DELETE FROM oauth_states WHERE provider='mobile' AND nonce=?",uid));
 writes.push(q("DELETE FROM follows WHERE (kind='member' AND target_id=?) OR (kind='producer' AND target_id IN (SELECT id FROM producers WHERE user_id=?)) OR (kind='artist' AND target_id IN (SELECT a.id FROM artists a JOIN producers p ON p.id=a.producer_id WHERE p.user_id=?))",uid,uid,uid));
 // Retain only an anonymous root where a different member's visible reply needs its parent.
 writes.push(q('DELETE FROM comments WHERE user_id=? AND NOT EXISTS(SELECT 1 FROM comments child WHERE child.parent_id=comments.id AND child.deleted_at=0 AND child.user_id!=?)',uid,uid),
  q("UPDATE comments SET body='',timestamp=NULL,edited=NULL,deleted_at=MAX(deleted_at,?),deleted_by=NULL WHERE user_id=?",now(),uid),
  ...eraseLoungePosts(env,'p.user_id=?',[uid],now()),
  ...eraseLoungeComments(env,'c.user_id=?',[uid],now()),
  q('DELETE FROM lounge_likes WHERE user_id=?',uid),
  q("UPDATE crew_messages SET body='삭제된 메시지입니다.',image_id=NULL,author_role='member' WHERE user_id=? AND kind!='system'",uid),
  q("DELETE FROM crew_messages WHERE user_id=? AND kind='system'",uid),
  q("UPDATE crew_messages SET body='탈퇴한 회원에 대한 크루 운영 안내입니다.' WHERE kind='system' AND EXISTS(SELECT 1 FROM crew_audit a WHERE a.crew_id=crew_messages.crew_id AND a.actor_id=crew_messages.user_id AND a.created=crew_messages.created AND ((a.action='member_removed' AND a.detail=? AND crew_messages.body LIKE '%님이 크루에서 내보내졌습니다.') OR (a.action='role_changed' AND substr(a.detail,1,instr(a.detail,':')-1)=? AND crew_messages.body LIKE '%님의 직책이 %')))",uid,uid),
  q('DELETE FROM crew_chat_images WHERE sender_id=?',uid));
 writes.push(q(`INSERT INTO dm_settings(user_id,peer_id,muted) SELECT peer,?,1 FROM (SELECT sender_id peer FROM direct_messages WHERE recipient_id=? UNION SELECT recipient_id FROM direct_messages WHERE sender_id=?) WHERE peer!=? ON CONFLICT(user_id,peer_id) DO UPDATE SET muted=1`,uid,uid,uid,uid),q('DELETE FROM dm_settings WHERE user_id=?',uid),q('DELETE FROM chat_images WHERE sender_id=?',uid));
 writes.push(q('DELETE FROM profile_photos WHERE producer_id IN (SELECT id FROM producers WHERE user_id=?)',uid));
 writes.push(q("UPDATE artist_fan_posts SET body='',title='',deleted=1,pinned=0 WHERE user_id=?",uid),q('DELETE FROM artist_fan_likes WHERE user_id=?',uid),q('DELETE FROM artist_fan_reports WHERE user_id=?',uid));
 writes.push(q('DELETE FROM artist_fan_operators WHERE user_id=? OR approved_by=?',uid,uid));
 writes.push(q('DELETE FROM artist_fan_settings WHERE artist_id IN (SELECT a.id FROM artists a JOIN producers p ON p.id=a.producer_id WHERE p.user_id=?)',uid));
 // Minimal anonymous keys remain only where accounting rows require stable foreign keys.
 writes.push(q("UPDATE tracks SET status='deleted',title='삭제된 음악',genre='',tags='',description='',lyrics='',lyrics_input='',lyrics_mode='none',ai_tool='',participation='',original_key='',original_bytes=0,duration=0,has_cover=0,cover_version='',cover_type='',error=NULL,lease_token=NULL,lease_until=0,karaoke_terms='',karaoke_at=0,duet_open=0,duet_guide='',recording_edit='' WHERE id IN ("+ownTracks+")",uid));
 writes.push(q(`UPDATE tracks AS t SET status='hidden',error=?2,duet_open=0,original_key='',original_bytes=0,lease_token=NULL,lease_until=0,
  description=CASE WHEN user_id=?1 THEN '' ELSE description END,has_cover=CASE WHEN user_id=?1 THEN 0 ELSE has_cover END,
  cover_version=CASE WHEN user_id=?1 THEN '' ELSE cover_version END
  WHERE ${sharedDuetSQL()} AND (t.user_id=?1 OR t.duet_parent_id IN (SELECT id FROM tracks WHERE user_id=?1))
  AND NOT EXISTS(SELECT 1 FROM collaboration_voice_consents vc WHERE vc.kind='duet' AND vc.work_id=t.id AND vc.user_id=?1 AND vc.retained_at>0)`,uid,withdrawalReason));
 writes.push(q(`UPDATE collaboration_voice_consents SET retained_at=0 WHERE kind='duet' AND retained_at>0 AND work_id IN (
  SELECT t.id FROM tracks t WHERE t.error=? AND t.status='hidden')`,withdrawalReason));
 writes.push(q(`DELETE FROM lyric_analysis_jobs WHERE track_id IN (${ownTracks})`,uid));
 writes.push(...closeDeletedContentReports(env,'track',`t.user_id=? AND NOT ${sharedDuetSQL()}`,[uid],uid,now()));
 writes.push(q("UPDATE artists SET name='삭제된 아티스트',bio='',genre='',image_version='',image_type='' WHERE producer_id IN (SELECT id FROM producers WHERE user_id=?)",uid));
 writes.push(q("UPDATE producers SET name='탈퇴한 회원',bio='',image_version='',image_type='',banner_version='',banner_type='',nickname_confirmed=1 WHERE user_id=?",uid));
 writes.push(q("UPDATE users SET email=?||'@deleted.aifect.invalid',name='탈퇴한 회원',password=NULL,provider='deleted',subject=NULL,premium_until=0,apple_premium_until=0,playlist_selection='[]' WHERE id=?",uid,uid));
 // Unused payout enrollment is removed; earned payout/tax records follow the published retention policy.
 writes.push(q('DELETE FROM payout_accounts WHERE user_id=? AND NOT EXISTS(SELECT 1 FROM payout_statements WHERE user_id=?) AND NOT EXISTS(SELECT 1 FROM gifts WHERE creator_profile_id IN (SELECT id FROM producers WHERE user_id=?) OR singer_profile_id IN (SELECT id FROM producers WHERE user_id=?)) AND NOT EXISTS(SELECT 1 FROM diamond_ledger WHERE user_id=? GROUP BY user_id HAVING SUM(amount_mw)>0 OR SUM(eligible_mw)>0)',uid,uid,uid,uid,uid));
 writes.push(q('INSERT INTO account_file_deletions(id,targets,ready_at,pass) VALUES(?,?,?,0)',id(),JSON.stringify(targets),now()));
 const roomTask=voiceConfigured(env)?{type:'withdraw-rooms',user:uid,after:''}:null;
 const roomJob=roomTask?{id:id(),targets:JSON.stringify(roomTask),pass:0}:null;
 if(roomJob)writes.push(q('INSERT INTO account_file_deletions(id,targets,ready_at,pass) VALUES(?,?,?,0)',roomJob.id,roomJob.targets,now()));
 await env.DB.batch(writes);
 if(roomJob)try{await drainRoomWithdrawal(env,roomJob,roomTask);}catch{ /* The committed cleanup job retries independently of file deletion. */ }
}

export async function accountSafetyRoute(req,env,path,user){
 if(path==='/api/account/delete'&&req.method==='POST'){
  requireUser(user);await rate(env,'account-delete:'+user.id,5,900);
  const {confirmation,account_id}=await req.json();
  if(account_id!==undefined&&account_id!==user.id)fail(409,'로그인 계정이 변경됐습니다. 화면을 새로고침해 삭제할 계정을 확인해 주세요.');
  if(confirmation!=='DELETE')fail(400,'계정 영구 삭제를 확인해 주세요.');
  await deleteAccount(env,user);
  return json({ok:true,deleted:true},200,{'set-cookie':'aifect_session=; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=0'});
 }
 if(path==='/api/blocks'&&req.method==='GET'){
  requireUser(user);return json({blocks:await rows(env,"SELECT b.blocked_id id,COALESCE(p.name,'이용자') name,p.id profile_id FROM user_blocks b LEFT JOIN producers p ON p.user_id=b.blocked_id WHERE b.user_id=? ORDER BY b.created DESC",user.id)});
 }
 const m=path.match(/^\/api\/blocks\/([\w-]+)$/);if(!m)return null;
 requireUser(user);const target=await one(env,"SELECT id FROM users WHERE id=? AND provider!='deleted'",m[1]);
 if(!target||target.id===user.id)fail(400,'차단할 이용자를 확인해 주세요.');
 if(req.method==='PUT'){
  await rate(env,'block:'+user.id,60,3600);
  await run(env,'INSERT OR IGNORE INTO user_blocks(user_id,blocked_id,created) VALUES(?,?,?)',user.id,target.id,now());
 }else if(req.method==='DELETE')await run(env,'DELETE FROM user_blocks WHERE user_id=? AND blocked_id=?',user.id,target.id);
 else fail(405,AifectMessages.unsupportedRequest);
 return json({ok:true});
}
