import {one,rows,query,now,id,fail,str} from './db.js';
import {reportVisibleSQL} from './support-visibility.js';
import {publicNameSQL} from './identity.js';

export const event=(env,target,actor,action,detail={})=>query(env,'INSERT INTO video_events VALUES(?,?,?,?,?,?)',id(),target,actor,action,JSON.stringify(detail),now());
const unrestricted=alias=>`${alias}.blocked=0 AND ${reportVisibleSQL('video',alias+'.id')}`;
const safeOwner=alias=>`EXISTS (SELECT 1 FROM users vu WHERE vu.id=${alias}.owner AND vu.provider!='deleted')
 AND NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE (ub.user_id=?1 AND ub.blocked_id=${alias}.owner) OR (ub.blocked_id=?1 AND ub.user_id=${alias}.owner))`;
// Check the original, the exact version, the performance and *every* contributing
// recording on every read, including Range, HEAD, search, room and descendant reads.
// A removed public source may back existing works, never a direct source
// request or a new cast. Removing a private source must not reopen access.
export const visible=`(p.visibility='public' OR (p.visibility='private' AND p.owner=?1))
 AND ${unrestricted('p')} AND ${safeOwner('p')}
 AND EXISTS(SELECT 1 FROM video_posts src JOIN video_posts root ON root.id=src.family
 WHERE src.id=p.version AND ((src.visibility IN ('public','removed') AND root.visibility IN ('public','removed'))
 OR (p.kind='source' AND p.owner=?1 AND p.visibility='private' AND (root.id=p.id OR root.visibility IN ('public','removed'))))
 AND ${unrestricted('src')} AND ${unrestricted('root')} AND ${safeOwner('src')})
 AND NOT EXISTS(SELECT 1 FROM video_cast vc JOIN video_takes t ON t.id=vc.take JOIN video_posts orig ON orig.id=t.origin
 WHERE vc.post=p.id AND (t.blocked=1 OR t.scope='revoked' OR NOT (${unrestricted('orig')}) OR NOT (${safeOwner('t')})
 OR (orig.id!=p.id AND (orig.visibility NOT IN ('public','removed') OR t.scope!='reuse'))))`;
export const baseSQL=`SELECT p.*,${publicNameSQL('u')} name,j.info,v.script AS timeline,
 CASE WHEN v.visibility='public' THEN v.allows ELSE 0 END AS enabled,
 (v.visibility='removed') AS sourceRemoved,v.title AS sourceTitle,
 (SELECT COUNT(*) FROM video_events WHERE target=p.id AND action='like') likes,
 EXISTS(SELECT 1 FROM video_events WHERE target=p.id AND actor=?1 AND action='like') liked,
 EXISTS(SELECT 1 FROM video_events WHERE target=p.id AND actor=?1 AND action='save') saved
 FROM video_posts p JOIN video_jobs j ON j.id=p.job JOIN users u ON u.id=p.owner JOIN video_posts v ON v.id=p.version
 WHERE ${visible}`;
export async function readPost(env,uid,pid){
 const p=await one(env,baseSQL+' AND p.id=?2',uid,pid);
 if(!p)fail(404,'더빙 소재 또는 작품을 이용할 수 없습니다.');
 return p;
}
export const postView=p=>{
 const {info,timeline,script,job,...publicFields}=p;
 const {ms,guide,width,height,mr}=JSON.parse(info);
 return {...publicFields,ms,guide,width,height,mr,...JSON.parse(timeline)};
};
export async function tracks(env,pid){
 return rows(env,`SELECT vc.take,vc.line,vc.volume,vc.offset,t.role,t.owner,${publicNameSQL('u')} name,t.ms,
 CASE WHEN t.object_key LIKE 'vd/takes/count-in/%' THEN CAST(substr(t.object_key,length('vd/takes/count-in/')+1) AS INTEGER) ELSE 0 END leadMs,
 (SELECT id FROM producers WHERE user_id=t.owner) profile
 FROM video_cast vc JOIN video_takes t ON t.id=vc.take JOIN users u ON u.id=t.owner WHERE vc.post=?`,pid);
}
export function validateScript(b,ms){
 const {roles,lines}=b;
 if(!Array.isArray(roles)||!roles.length||roles.length>8||!Array.isArray(lines)||lines.length>200)fail(400,'배역은 1~8명, 대사는 최대 200개까지 등록할 수 있습니다.');
 const ids=new Set(),last=new Map();
 const key=s=>{if(typeof s!=='string'||!/^[a-zA-Z0-9_-]{1,48}$/.test(s)||s in Object.prototype||ids.has(s))fail(400,'중복되거나 잘못된 식별자입니다.');ids.add(s);return s;};
 const cast=roles.map(r=>{
  if(!r||typeof r!=='object')fail(400,'배역 정보를 확인해 주세요.');
  const validFrame=Number.isInteger(r.frame)&&r.frame>=0&&r.frame<ms;
  const role={id:key(r.id),name:str(r.name,32),color:/^#[a-fA-F0-9]{6}$/.test(r.color)?r.color:'#8EDDD2',frame:validFrame?r.frame:0};
  // Basis points of the short edge and available travel on each axis.
  // Keep the crop on the immutable script version, never on the shared movie.
  if(r.crop!=null){
   const {x,y,size}=r.crop;
   if(!validFrame||![x,y,size].every(n=>Number.isInteger(n)&&n>=0&&n<=10000)||size<600)
    fail(400,'배역 사진의 시점과 선택 영역을 확인해 주세요.');
   role.crop={x,y,size};
  }
  return role;
 });
 const cues=lines.map(l=>{
  const {start,end,role}=l;
  if(!cast.some(r=>r.id===role)||![start,end].every(Number.isInteger)||start<0||end>ms||end-start<100||end-start>48000)fail(400,'배역과 대사 구간을 확인해 주세요. 한 대사는 0.1~48초입니다.');
  const text=str(l.text||'',500,false);
  let at=start;
  const words=Array.isArray(l.words)&&l.words.length<=120&&l.words.map(w=>w.text).join('').replace(/\s/g,'')===text.replace(/\s/g,'')?l.words.map(w=>{
   if(![w.start,w.end].every(Number.isInteger)||w.start<at||w.end>end||w.end<=w.start)fail(400,'단어 시간을 확인해 주세요.');
   at=w.end;return {text:(/^\s/.test(w.text)?' ':'')+str(w.text,100),start:w.start,end:w.end};
  }):[];
  return {id:key(l.id),role,text,start,end,words};
 }).sort((a,b)=>a.start-b.start);
 for(const cue of cues){
  if(cue.start<(last.get(cue.role)||0))fail(400,'같은 배역의 대사 구간이 겹칩니다.');
  last.set(cue.role,cue.end);
 }
 if(cues.length&&cast.some(r=>!last.has(r.id)))fail(400,'사용하지 않는 배역을 삭제하거나 대사를 추가해 주세요.');
 return {roles:cast,lines:cues,language:['ko','ja','en','zh','other'].includes(b.language)?b.language:'',credit:str(b.credit,250),genre:str(b.genre||'',100,false),tags:str(b.tags||'',180,false)};
}
