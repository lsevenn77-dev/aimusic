import {services} from '../shared/profile-links.js';
import {publicArtistSQL} from './artist-identity.js';
import {assertUnblocked} from './account-safety.js';
import {assertArtistInteraction} from './follow-management.js';
import * as AifectMessages from '../shared/system-messages.js';
import {fail,json,now,rate,query,one,run} from './db.js';
import {hash} from './auth.js';
import {cleanSource,sourceFromRequest} from './signup-source.js';

export const visitDay=(at=now())=>Math.floor((at+9*3600)/86400);
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

export async function recordVisit(req,env){
 if(req.method!=='POST')fail(405,AifectMessages.unsupportedRequest);
 if(!req.headers.get('content-type')?.startsWith('application/json'))fail(415,'JSON 형식이 필요합니다.');
 const payload=await req.json().catch(()=>null);
 if(!uuid.test(payload?.token)||typeof payload.token!=='string')fail(400,'방문 번호를 확인해 주세요.');
 const day=visitDay();
 if(payload.day!==day)return json({day,recorded:false});
 const ua=req.headers.get('user-agent')||'';
 const platform=/^AIFECT-Android\//i.test(ua)?'android':/^AIFECT-iOS\//i.test(ua)?'ios':'web';
 if(platform==='web'&&/(?:bot\b|crawler|spider|AIFECT-(?:Android|Mobile|iOS)|; wv\))/i.test(ua))return json({day,recorded:false});
 const ip=req.headers.get('cf-connecting-ip');
 if(ip)await rate(env,'visits:'+await hash(day+':'+ip),600,60);
 const token=await hash(day+':'+payload.token.toLowerCase());
 const source=platform==='web' ? cleanSource(payload.source)||sourceFromRequest(req) : sourceFromRequest(req)||'app';
 await env.DB.batch([
  query(env,'INSERT INTO visitor_days(day,platform,token,source) VALUES(?,?,?,?) ON CONFLICT(day,platform,token) DO NOTHING',day,platform,token,source),
  expiredVisits(env,day)
 ]);
 return json({day,recorded:true});
}

function expiredVisits(env,day){
 return query(env,'DELETE FROM visitor_days WHERE rowid IN (SELECT rowid FROM visitor_days WHERE day<? LIMIT 5000)',day-89);
}
export const pruneVisits=env=>expiredVisits(env,visitDay()).run();

export async function recordProfileEvent(req,env,user){
 if(req.method!=='POST')fail(405,AifectMessages.unsupportedRequest);
 const b=await req.json().catch(()=>null);
 if(!b||!['artist','producer'].includes(b.kind)||typeof b.id!=='string'||!/^[-\w]{1,96}$/.test(b.id))fail(400,'프로필을 확인해 주세요.');
 const {kind,id,event}=b,detail=b.detail;
 const events=['sns_click','sns_entry','video_start','featured_video_start','featured_video_autoplay','music_play','follow','cover'];
 if(!events.includes(event)||typeof detail!=='string'||detail.length>96||kind==='producer'&&event!=='sns_click')fail(400,'집계 항목을 확인해 주세요.');
 const day=visitDay(),ip=req.headers.get('cf-connecting-ip')||'local';
 await rate(env,'profile-events:'+await hash(day+':'+ip),180,60);
 const profile=kind==='producer'
  ?await one(env,"SELECT p.user_id,l.links FROM producers p JOIN users u ON u.id=p.user_id LEFT JOIN member_social_links l ON l.user_id=p.user_id WHERE p.id=? AND u.provider!='deleted'",id)
  :await one(env,`SELECT p.user_id,s.settings_json FROM artists a JOIN producers p ON p.id=a.producer_id LEFT JOIN artist_showcases s ON s.artist_id=a.id WHERE a.id=? AND ${publicArtistSQL()}`,id);
 if(!profile)fail(404,'프로필을 찾을 수 없습니다.');
 assertUnblocked(env,profile.user_id);
 if(kind==='artist')await assertArtistInteraction(env,id,user?.id);
 const settings=JSON.parse(profile.settings_json||'{}');
 let countDetail=detail,valid=false;
 if(event==='sns_click')valid=Object.hasOwn(services,detail)&&!!(kind==='artist'?settings.social_links:JSON.parse(profile.links||'{}'))?.[detail];
 else if(event==='sns_entry')valid=detail!=='website'&&Object.hasOwn(services,detail);
 else if(['video_start','featured_video_start','featured_video_autoplay'].includes(event))
  valid=settings.videos?.some(v=>v.id===detail)&&(event==='video_start'||settings.featured_type==='video'&&settings.featured_video_id===detail);
 else if(event==='follow'){valid=user&&await one(env,"SELECT 1 FROM follows WHERE user_id=? AND kind='artist' AND target_id=?",user.id,id);countDetail='';}
 else if(event==='cover'){valid=user&&await one(env,"SELECT 1 FROM tracks WHERE id=? AND user_id=? AND artist_id=? AND kind='cover' AND status IN ('queued','processing','published')",detail,user.id,id);countDetail='';}
 else if(event==='music_play'){valid=await one(env,"SELECT 1 FROM tracks WHERE id=? AND artist_id=? AND status='published'",detail,id);countDetail='';}
 if(!valid)fail(400,'이 프로필의 활동을 확인할 수 없습니다.');
 await run(env,`INSERT INTO profile_event_days(day,kind,profile_id,event,detail,count) VALUES(?,?,?,?,?,1)
  ON CONFLICT(day,kind,profile_id,event,detail) DO UPDATE SET count=count+1`,day,kind,id,event,countDetail);
 return json({recorded:true});
}
