import {loungeTarget} from '../shared/lounge.js';
import {loungeReportTarget} from './lounge-read.js';
import {reportVisibleSQL} from './support-visibility.js';
import {one,fail,str} from './db.js';
import {published} from './catalog.js';
import {eligibleDubFinal} from './dubbing-discovery.js';
import {assertDubbingPublic} from './dubbing-access.js';
import {publicPlaylistSQL} from './playlist-visibility.js';
import {namedArtistSQL} from './artist-identity.js';
import {publicNameSQL} from './identity.js';
import {assertArtistInteraction} from './follow-management.js';
import {voiceCall,roomActorContext} from './voice-rooms.js';

import {readPost} from './video-access.js';
const queries={
 member:`SELECT u.id owner,${publicNameSQL('u')} title,u.id FROM users u WHERE u.id=?1 AND u.provider!='deleted'`,
 artist:`SELECT a.id,p.user_id owner,a.name title,a.id artist FROM artists a JOIN producers p ON p.id=a.producer_id WHERE a.id=?1 AND ${namedArtistSQL()}`,
 artist_photo:`SELECT ph.id,p.user_id owner,a.name title,ph.image_version revision,a.id artist FROM artist_photos ph JOIN artists a ON a.id=ph.artist_id JOIN producers p ON p.id=a.producer_id WHERE ph.id=?1 AND ${namedArtistSQL()}`,
 profile_photo:"SELECT ph.id,p.user_id owner,p.name title,ph.image_version revision FROM profile_photos ph JOIN producers p ON p.id=ph.producer_id LEFT JOIN profile_photo_privacy v ON v.photo_id=ph.id WHERE ph.id=?1 AND COALESCE(v.is_public,1)=1",
 playlist:`SELECT p.id,p.user_id owner,p.name title FROM playlists p WHERE p.id=?1 AND ${publicPlaylistSQL()}`,
 fan_post:"SELECT f.id,f.user_id owner,COALESCE(NULLIF(f.title,''),'팬 게시물') title,substr(f.body,1,800) excerpt,f.artist_id artist,f.parent_id parent FROM artist_fan_posts f WHERE f.id=?1 AND f.deleted=0 AND (f.parent_id IS NULL OR EXISTS(SELECT 1 FROM artist_fan_posts p WHERE p.id=f.parent_id AND p.deleted=0))",
 crew:"SELECT c.id,c.owner_id owner,c.name title FROM crews c WHERE c.id=?1 AND NOT EXISTS(SELECT 1 FROM crew_bans b WHERE b.crew_id=c.id AND b.user_id=?2) AND (c.join_policy!='invite_only' OR EXISTS(SELECT 1 FROM crew_members m WHERE m.crew_id=c.id AND m.user_id=?2))",
 crew_notice:"SELECT n.id,n.author_id owner,n.title,substr(n.body,1,800) excerpt,n.crew_id parent FROM crew_notices n JOIN crews c ON c.id=n.crew_id WHERE n.id=?1 AND n.deleted_at=0 AND NOT EXISTS(SELECT 1 FROM crew_bans b WHERE b.crew_id=c.id AND b.user_id=?2) AND (c.join_policy!='invite_only' OR EXISTS(SELECT 1 FROM crew_members m WHERE m.crew_id=c.id AND m.user_id=?2))",
 crew_message:"SELECT m.id,m.user_id owner,'크루 채팅' title,substr(m.body,1,800) excerpt,m.crew_id parent FROM crew_messages m JOIN crew_members cm ON cm.crew_id=m.crew_id AND cm.user_id=?2 WHERE m.id=?1 AND m.kind='message' AND m.rowid>=cm.joined_sequence",
 dm:"SELECT m.id,m.sender_id owner,'개인 메시지' title,substr(m.body,1,800) excerpt FROM direct_messages m LEFT JOIN dm_settings s ON s.user_id=?2 AND s.peer_id=m.sender_id WHERE m.id=?1 AND m.recipient_id=?2 AND m.rowid>COALESCE(s.cleared_sequence,0)"
};
export const trackKind=t=>t.kind==='original'?'original':t.cover_mode==='duet'?(t.duet_parent_id?'duet_cover':'duet_wait'):'solo_cover';
export async function resolveReportTarget(env,user,type,rawId,roomId){
 const id=str(rawId,160);
 if(!/^[\w:-]+$/.test(id))fail(400,'대상 ID를 확인해 주세요.');
 let row,kind=type;
 if(['track','original','solo_cover','duet_cover','duet_wait'].includes(type)){
  const t=await published(env,id);kind=trackKind(t);
  if(type!=='track'&&type!==kind)fail(400,'곡의 유형이 일치하지 않습니다.');
  row={id:t.id,owner:t.user_id,title:t.title,original:t.original_id||null,parent:t.duet_parent_id||null};
  if(t.kind==='original')await assertArtistInteraction(env,t.artist_id,user.id);
 }else if(type==='dub_script'||type==='dub_final'){
  const p=await assertDubbingPublic(env,id,user.id,type==='dub_script'?'script':'final');
  if(type==='dub_final'&&!await one(env,`SELECT 1 FROM dubbing_projects p WHERE p.id=? AND ${eligibleDubFinal('p')}`,id))fail(404,'공개된 완성작을 찾을 수 없습니다.');
  const source=type==='dub_script'&&p.root_id?await assertDubbingPublic(env,p.root_id,user.id,'script'):p;
  row={id:source.id,owner:source.owner_id,title:source.title,parent:source.root_id||null};
 }else if(type==='video'){
  const p=await readPost(env,user.id,id);
  if(p.visibility!=='public')fail(404,'공개 작품만 신고할 수 있습니다.');
  row={id,owner:p.owner,title:p.title,parent:p.version,source:JSON.parse(p.timeline).credit};
 }else if(type==='comment'){
  row=await one(env,"SELECT id,user_id owner,'댓글' title,substr(body,1,800) excerpt,parent_id parent,track_id,dubbing_id FROM comments WHERE id=? AND deleted_at=0",id);
  if(row?.track_id)await published(env,row.track_id);
  if(row?.dubbing_id)await assertDubbingPublic(env,row.dubbing_id,user.id);
 }else if(['room','room_member','room_chat'].includes(type)){
  const room=type==='room'?id:str(roomId,120);
  if(!/^[\w-]+$/.test(room))fail(400,'방 ID를 확인해 주세요.');
  const {actor}=await roomActorContext(env,user);
  const resp=await voiceCall(env,actor,room,'state');
  if(!resp.ok)fail(resp.status===403?403:404,'참여 중인 방을 찾을 수 없습니다.');
  const state=await resp.json();
  if(state.self!==user.id||state.room?.id!==room)fail(403,'방 참여자만 신고할 수 있습니다.');
  if(type==='room')row={id:room,owner:state.room.host_id,title:state.room.title,mode:state.room.mode};
  if(type==='room_member'){const m=state.members.find(m=>m.id===id);if(m)row={id:room+':'+id,owner:m.id,title:m.name,room,role:m.role};}
  if(type==='room_chat'){const m=state.chat.find(m=>m.id===id&&!m.kind&&m.user_id&&typeof m.body==='string');if(m)row={id:room+':'+id,owner:m.user_id,title:'실시간 채팅',room,excerpt:m.body.slice(0,800)};}
 }else if(loungeTarget(type)){
  row=await loungeReportTarget(env,type,id);
 }else if(Object.hasOwn(queries,type)){
  const sql=queries[type];row=await one(env,sql,...(sql.includes('?2')?[id,user.id]:[id]));
  if(row?.artist)await assertArtistInteraction(env,row.artist,user.id);
 }else fail(400,'신고 대상을 선택해 주세요.');
 if(row&&['artist_photo','profile_photo','fan_post','crew_notice','crew_message','dm'].includes(type)&&!await one(env,`SELECT 1 WHERE ${reportVisibleSQL(type,'?1')} AND ${reportVisibleSQL(type,'?2')}`,row.id,type==='fan_post'?row.parent||'':''))fail(404,'신고할 수 있는 대상을 찾을 수 없습니다.');
 if(!row?.owner)fail(404,'신고할 수 있는 대상을 찾을 수 없습니다.');
 if(row.owner===user.id)fail(400,'본인 콘텐츠의 기술적 문제는 고객센터에 문의해 주세요.');
 if(!await one(env,"SELECT 1 FROM users u WHERE u.id=?1 AND u.provider!='deleted' AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.user_id=?2 AND b.blocked_id=?1) OR (b.blocked_id=?2 AND b.user_id=?1))",row.owner,user.id))fail(404,'대상을 확인할 수 없습니다.');
 return {kind,...row};
}
