import {VISIBLE} from './catalog.js';
import {chatEventStream} from './chat-stream.js';
import {fail,json,one,rows} from './db.js';

export const visibleCommentSQL=(comment='c',author='u')=>
 `${comment}.deleted_at=0 AND ${author}.provider!='deleted'`;
export const trackCommentCountSQL=`(SELECT count(*) FROM comments c JOIN users u ON u.id=c.user_id
 WHERE c.track_id=t.id AND ${visibleCommentSQL()})`;
export const trackLikeCountSQL='(SELECT count(*) FROM likes l WHERE l.track_id=t.id)';
const fields=`${trackLikeCountSQL} likes,${trackCommentCountSQL} comments`;

export const readTrackEngagement=(env,id)=>one(env,`SELECT t.id,${fields} FROM tracks t WHERE t.id=?`,id);

function engagementChanges(current,previous){
 const before=new Map((previous||[]).map(row=>[row.id,row]));
 const tracks=current.filter(row=>{
  const old=before.get(row.id);before.delete(row.id);
  return !old||row.likes!==old.likes||row.comments!==old.comments;
 });
 return tracks.length||before.size||!previous
  ?{tracks,removed:[...before.keys()]}:null;
}

export function trackEngagementRoute(req,env,path){
 if(path!=='/api/track-engagement'&&path!=='/api/track-engagement/events')return null;
 if(req.method!=='GET')fail(405,'지원하지 않는 요청입니다.');
 const url=new URL(req.url),origin=req.headers.get('origin');
 if(req.headers.get('sec-fetch-site')==='cross-site'||origin&&origin!==url.origin)fail(403,'사이트에서 다시 연결해 주세요.');
 const ids=[...new Set((url.searchParams.get('ids')||'').split(','))];
 if(ids.length>48||ids.some(id=>!/^[\w-]{1,100}$/.test(id)))fail(400,'곡 목록을 확인해 주세요.');
 const read=()=>rows(env,`SELECT t.id,${fields} FROM tracks t
  WHERE t.id IN (SELECT value FROM json_each(?)) AND ${VISIBLE()}`,JSON.stringify(ids));
 if(path.endsWith('/events'))return chatEventStream(req,read,{intervalMs:2000,projectChange:engagementChanges});
 return read().then(tracks=>json({tracks}));
}
