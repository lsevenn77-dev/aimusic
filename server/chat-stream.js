import * as AifectMessages from '../shared/system-messages.js';
import {one,now,fail} from './db.js';
import {cookies,hash,requireUser} from './auth.js';
import {isOfficialNoticePeer} from './welcome-notices.js';
import {noticeVisible} from './notice-visibility.js';

const noticeRevision=`(SELECT json_array(COALESCE(MAX(r.rowid),0),COUNT(*),COALESCE(SUM(c.version),0),
 COUNT(CASE WHEN r.read_at=0 THEN 1 END)) FROM welcome_receipts r JOIN welcome_campaigns c ON c.id=r.campaign_id
 WHERE r.user_id=s.user_id AND ${noticeVisible}) notice_revision`;

// Cross-instance, database-backed notifications: one indexed check/client/sec.
// A bounded stream stays below the free D1 per-invocation query limit.
export function chatEventStream(req,readState,{intervalMs=1000,durationMs=20000,projectChange}={}){
 const encoder=new TextEncoder();let stopped=false,timer,wake,controller;
 const stop=()=>{if(stopped)return;stopped=true;clearTimeout(timer);wake?.();req.signal.removeEventListener('abort',stop);try{controller?.close();}catch{}};
 const send=(event,data)=>{if(!stopped)try{controller.enqueue(encoder.encode('event: '+event+'\ndata: '+JSON.stringify(data)+'\n\n'));}catch{stop();}};
 const body=new ReadableStream({start(c){controller=c;req.signal.addEventListener('abort',stop,{once:true});
  if(req.signal.aborted){stop();return;}
  void(async()=>{let previous;const started=Date.now();
   try{while(!stopped&&Date.now()-started<durationMs){
    const state=await readState();if(stopped)break;
    if(!state){send('revoked',{error:'로그인 또는 크루 가입 상태를 다시 확인해 주세요.'});return;}
    const revision=projectChange?state:JSON.stringify(state);
    const change=projectChange?projectChange(state,previous):revision!==previous?{}:null;
    previous=revision;
    if(change)send('change',change);else send('heartbeat',{});
    await new Promise(resolve=>{wake=resolve;timer=setTimeout(resolve,intervalMs);});wake=null;
   }
   if(!stopped)send('rotate',{});
   }catch{if(!stopped)send('retry',{});}finally{stop();}
  })().catch(stop);
 },cancel(){stop();}});
 return new Response(body,{headers:{'content-type':'text/event-stream; charset=utf-8','cache-control':'no-store, no-transform','x-content-type-options':'nosniff','x-accel-buffering':'no'}});
}

export async function chatStreamRoute(req,env,path,user){
 if(path!=='/api/chat/events')return null;
 requireUser(user);if(req.method!=='GET')fail(405,AifectMessages.unsupportedRequest);
 const url=new URL(req.url),origin=req.headers.get('origin');
 if(req.headers.get('sec-fetch-site')==='cross-site'||origin&&origin!==url.origin)fail(403,'사이트에서 다시 연결해 주세요.');
 const crew=url.searchParams.get('crew'),peer=url.searchParams.get('peer');
 if(crew&&peer||[crew,peer].some(v=>v!==null&&!/^[\w-]{1,80}$/.test(v)))fail(400,'대화방을 확인해 주세요.');
 const token=await hash(cookies(req).aifect_session||'');
 const session='s.token=? AND s.user_id=? AND s.expires>?';
 let readState;
 if(crew){
  readState=()=>one(env,'SELECT cm.role,cm.joined_sequence,(SELECT version FROM crews WHERE id=cm.crew_id) crew_revision,COALESCE((SELECT rowid FROM crew_messages WHERE crew_id=cm.crew_id AND rowid>=cm.joined_sequence ORDER BY rowid DESC LIMIT 1),0) sequence FROM sessions s JOIN crew_members cm ON cm.user_id=s.user_id AND cm.crew_id=? WHERE '+session,crew,token,user.id,now());
 }else if(isOfficialNoticePeer(peer)){
  // Official channels have no member profile. Every legacy alias follows the
  // same recipient-scoped receipts without creating a DM or acknowledging it.
  readState=()=>one(env,`SELECT ${noticeRevision} FROM sessions s JOIN users u ON u.id=s.user_id
   WHERE ${session} AND u.account_type='human' AND u.provider!='deleted'`,token,user.id,now());
 }else{
  const p=peer?await one(env,"SELECT p.user_id FROM producers p JOIN users u ON u.id=p.user_id WHERE p.id=? AND (u.provider!='deleted' OR EXISTS(SELECT 1 FROM direct_messages d WHERE (d.sender_id=? AND d.recipient_id=u.id) OR (d.sender_id=u.id AND d.recipient_id=?)))",peer,user.id,user.id):null;
  if(peer&&(!p||p.user_id===user.id))fail(404,'대화 상대를 찾을 수 없습니다.');
  // Separate indexed directions avoid sorting the entire DM history.
  readState=()=>one(env,'SELECT COALESCE((SELECT rowid FROM direct_messages WHERE sender_id=s.user_id'+(p?' AND recipient_id=?':'')+' ORDER BY rowid DESC LIMIT 1),0) sent,COALESCE((SELECT rowid FROM direct_messages WHERE recipient_id=s.user_id'+(p?' AND sender_id=?':'')+' ORDER BY rowid DESC LIMIT 1),0) received'+(p?',(SELECT count(*) FROM direct_messages WHERE sender_id=s.user_id AND recipient_id=? AND read_at=0) awaiting_read':',(SELECT count(*) FROM direct_messages WHERE recipient_id=s.user_id AND read_at=0) unread,'+noticeRevision)+",(SELECT count(*) FROM dm_settings ds JOIN users peer ON peer.id=ds.peer_id WHERE ds.user_id=s.user_id AND peer.provider='deleted') withdrawn_peers FROM sessions s WHERE "+session,...(p?[p.user_id,p.user_id,p.user_id]:[]),token,user.id,now());
 }
 if(!await readState())fail(403,'로그인 또는 크루 가입 상태를 다시 확인해 주세요.');
 return chatEventStream(req,readState);
}

