import * as AifectMessages from '../shared/system-messages.js';
import {publicContentContext} from './block-policy.js';
import {genreFilterSQL} from '../shared/genres.js';
import {producerNameSQL} from './identity.js';
import {validGenre} from '../shared/genres.js';
import {rows,now,fail,json} from './db.js';
import {trackList,published,VISIBLE,GENRES} from './catalog.js';

import {chartPeriod,rankingPeriod} from './ranking-period.js';
export {rankingPeriod} from './ranking-period.js';

export async function coverRankingRoute(req,env,path){
 if(path!=='/api/cover-rankings')return null;
 env=publicContentContext(env);
 if(req.method!=='GET')fail(405,AifectMessages.unsupportedRequest);
 const p=new URL(req.url).searchParams,allTime=p.get('view')==='ranking',kind=p.get('kind')||'tracks';
 const chart=p.get('include_unranked')==='1',requestedPeriod=p.get('period')||'today';
 const period=allTime?{period:'all',label:'전체 기간',until:now()}:(chart?chartPeriod(requestedPeriod):rankingPeriod(requestedPeriod));
 if(!['tracks','singers'].includes(kind))fail(400,'랭킹 종류를 확인해 주세요.');
 const genre=p.get('genre')||'',q=(p.get('q')||'').trim().slice(0,100),original=allTime?'':p.get('original_id')||'';
 if(genre&&!validGenre(genre))fail(400,'장르를 확인해 주세요.');
 if(original){const t=await published(env,original);if(t.kind!=='original')fail(400,'원곡을 선택해 주세요.');}
 const requested=Number(p.get('limit')||50),limit=Number.isInteger(requested)&&requested>0?Math.min(requested,100):50;
 let where=`${VISIBLE()} AND t.kind='cover'`,args=[];
 if(genre){where+=' AND '+genreFilterSQL();args.push(genre,genre);}
 if(original){where+=' AND t.original_id=?';args.push(original);}
 if(q){where+=` AND (t.title LIKE ? ESCAPE '\\' OR (${producerNameSQL()}) LIKE ? ESCAPE '\\')`;const term='%'+q.replace(/[\\%_]/g,'\\$&')+'%';args.push(term,term);}
 // Each account has one active like per cover. Unlike removes its vote immediately.
 const cte=`WITH scores AS (SELECT t.id,t.producer_id,t.created,
  (SELECT count(*) FROM likes l WHERE l.track_id=t.id AND ${allTime?'':'l.created>=? AND '}l.created<=?) rank_likes,
  (SELECT count(*) FROM likes l WHERE l.track_id=t.id) total_likes
  FROM tracks t JOIN producers p ON p.id=t.producer_id WHERE ${where})`;
 const bound=[...(allTime?[]:[period.from]),period.until,...args],lifetimeTiebreak=period.next_rollover_at?'':'total_likes DESC,';
 let tracks=[],singers=[];
 if(kind==='tracks'){
  const full=p.get('full')==='1',ranked=await rows(env,`${cte} SELECT * FROM scores ${chart?'':'WHERE rank_likes>0'} ORDER BY rank_likes DESC,${lifetimeTiebreak}created DESC,id ${full?'':'LIMIT ?'}`,...bound,...(full?[]:[limit]));
  if(ranked.length){const data=[];for(let i=0;i<ranked.length;i+=80){const chunk=ranked.slice(i,i+80);data.push(...await trackList(env,`${VISIBLE()} AND t.id IN (${chunk.map(()=>'?').join(',')})`,chunk.map(x=>x.id),'t.id',chunk.length));}const byId=new Map(data.map(t=>[t.id,t]));tracks=ranked.filter(r=>byId.has(r.id)).map((r,i)=>({...byId.get(r.id),rank:i+1,rank_likes:r.rank_likes}));}
 }else{
  singers=(await rows(env,`${cte} SELECT p.id,${producerNameSQL()} name,p.bio,p.image_version,
    sum(s.rank_likes) rank_likes,sum(s.total_likes) total_likes,count(*) ranked_covers,
    (SELECT count(*) FROM follows f WHERE f.kind='producer' AND f.target_id=p.id) followers
    FROM scores s JOIN producers p ON p.id=s.producer_id WHERE s.rank_likes>0 GROUP BY p.id
    ORDER BY rank_likes DESC,${lifetimeTiebreak}p.id LIMIT ?`,...bound,limit)).map((s,i)=>({...s,rank:i+1}));
 }
 return json({...period,kind,genre,original_id:original,basis:'active_likes',limit,tracks,singers});
}
