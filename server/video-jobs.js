import {query,one,rows,run,now,id,fail,json,rate} from './db.js';
import {reportVisibleSQL} from './support-visibility.js';
import {videoTiming} from './video-timing.js';
import {hash} from './auth.js';
import {put,objectResponse} from './storage.js';
import {claimMix,mixInternal} from './video-mix.js';

// Five minutes of 128 kbps mono AAC plus the M4A container and encoder variance.
const formats={movie:['video/mp4',80000000],guide:['audio/mp4',5*1024*1024],poster:['image/webp',1500000]};
const input=j=>'vd/tmp/'+j.id+'/source';
const key=(job,part)=>'vd/media/'+job+'/'+part;
export const media=(req,env,job,part)=>objectResponse(req,env,key(job,part),formats[part][0],false,{allowMirror:false});
export async function canUpload(env,uid){
 const last=await one(env,"SELECT action FROM video_events WHERE target=? AND action IN ('suspend','resume') ORDER BY rowid DESC LIMIT 1",uid);
 if(last?.action==='suspend')fail(403,'영상 등록이 제한되어 있습니다.');
}
const view=j=>({id:j.id,state:j.state,step:j.step,error:j.error,info:j.state==='ready'?JSON.parse(j.info):null});
// Only the uploader may reuse a retired source. A private listing is still
// active. A moderation removal must never turn into a reusable draft.
const retired=`s.visibility IN ('removed','removed_private') AND EXISTS(
 SELECT 1 FROM video_events ev WHERE ev.target=s.id AND ev.actor=s.owner AND ev.action='remove_source')`;
const clearSource=`s.blocked=0 AND ${reportVisibleSQL('video','s.id')}
 AND EXISTS(SELECT 1 FROM video_posts root WHERE root.id=s.family AND root.blocked=0
 AND ${reportVisibleSQL('video','root.id')})`;
// Also used as an INSERT guard, so two submitters cannot both create a new
// public root, or publish a draft after a moderator has restricted its source.
export const sourceConflictSQL=`SELECT 1 FROM video_posts s WHERE s.job=? AND s.kind='source'
 AND NOT (s.owner=? AND (${clearSource}) AND ((${retired}) OR s.family=?))`;
async function draftStatus(env,j){
 const row=await one(env,`SELECT count(*) n,coalesce(max(CASE
  WHEN s.owner!=? OR NOT (${clearSource}) THEN 2 WHEN ${retired} THEN 0 ELSE 1 END),0) deny
  FROM video_posts s WHERE s.job=? AND s.kind='source'`,j.owner,j.id);
 return row.deny===2?'restricted':row.deny===1?'registered':row.n?'retired':'new';
}
async function inspect(env,j){
 const result=view(j);
 if(j.state!=='ready')return result;
 const state=await draftStatus(env,j);
 if(state==='registered'||state==='restricted'){
  result.info={...result.info,captions:[]};
  result.draft=state;
 }else if(state==='retired'){
  await canUpload(env,j.owner);
  result.draft=state;
 }
 return result;
}
export async function jobs(req,env,uid,jid,op){
 const params=new URL(req.url).searchParams;
 if(req.method==='GET'&&jid==='estimate'&&!op){
  const ms=Number(params.get('ms'));
  if(!Number.isInteger(ms)||ms<300||ms>300000)fail(400,'사용 길이는 0.3초에서 300초(5분) 사이로 선택해 주세요.');
  return json(await videoTiming(env,{ms,guide:params.get('guide')==='1',stt:params.get('stt')==='1',mr:params.get('mr')==='1'}));
 }
 if(!jid&&req.method==='POST'){
  await canUpload(env,uid);
  const {sha256,from,ms,guide,mr,stt,rights}=await req.json();
  if(rights!==true||![guide,mr,stt].every(v=>typeof v==='boolean')||!/^[a-f0-9]{64}$/.test(sha256)||!Number.isInteger(from)||from<0||from>86400000||!Number.isInteger(ms)||ms<300||ms>300000)
   fail(400,'이용 권한과 0.3~300초(5분) 사용 구간을 확인해 주세요.');
  const options=JSON.stringify({sha256,from,ms,guide,mr,stt}),fingerprint=await hash(options);
  const previous=await one(env,'SELECT * FROM video_jobs WHERE owner=? AND fingerprint=?',uid,fingerprint);
  if(previous)return json(await inspect(env,previous));
  await rate(env,'vd:upload:'+uid,20,86400);
  await run(env,"INSERT OR IGNORE INTO video_jobs(id,owner,fingerprint,options,state,created,updated) VALUES(?,?,?,?,'upload',?,?)",id(),uid,fingerprint,options,now(),now());
  return json(await inspect(env,await one(env,'SELECT * FROM video_jobs WHERE owner=? AND fingerprint=?',uid,fingerprint)),201);
 }
 const j=await one(env,'SELECT * FROM video_jobs WHERE id=? AND owner=?',jid||'',uid);
 if(!j)fail(404,'등록 작업을 찾을 수 없습니다.');
 if(req.method==='GET'&&!op){
  const result=await inspect(env,j);
  if(['queued','running','receiving'].includes(j.state)){
   result.stepSeconds=Math.max(0,now()-j.updated);
   // Keep ordinary status polls cheap. Estimation is optional and cannot block recovery.
   if(params.get('timing')==='1')result.timing=await videoTiming(env,JSON.parse(j.options),j).catch(()=>null);
  }
  return json(result);
 }
 if(['GET','HEAD'].includes(req.method)&&j.state==='ready'&&op==='movie'){
  const state=await draftStatus(env,j);
  if(state==='registered'||state==='restricted')fail(404,'미리보기를 사용할 수 없습니다.');
  if(state==='retired')await canUpload(env,uid);
  return media(req,env,jid,op);
 }
 if(req.method==='PUT'&&op==='source'){
  await canUpload(env,uid);
  if(!/^video\/(mp4|webm|quicktime|x-m4v)(;|$)/i.test(req.headers.get('content-type')||''))fail(415,'MP4, MOV 또는 WebM 파일을 선택해 주세요.');
  if(!await one(env,"UPDATE video_jobs SET state='receiving',updated=? WHERE id=? AND state='upload' RETURNING id",now(),jid))fail(409,'이미 업로드한 영상입니다.');
  try{await put(env,input(j),req,96000000,'application/octet-stream');}
  catch(e){await run(env,"UPDATE video_jobs SET state='upload' WHERE id=? AND state='receiving'",jid);throw e;}
  if(!await one(env,"UPDATE video_jobs SET state='queued',step='verify',updated=? WHERE id=? AND state='receiving' RETURNING id",now(),jid)){await env.BUCKET.delete(input(j));fail(409,'취소된 작업입니다.');}
 }else if(op==='retry'&&req.method==='POST'){
  await canUpload(env,uid);
  if(!await one(env,"UPDATE video_jobs SET state='queued',error='',updated=? WHERE id=? AND state='failed' AND attempts<4 RETURNING id",now(),jid))fail(409,'재시도할 수 없는 작업입니다.');
 }else if(req.method==='DELETE'&&!op){
  if(!await one(env,"UPDATE video_jobs SET state='cancelled',lease=NULL,updated=?,fingerprint=id WHERE id=? AND state NOT IN ('ready','cancelled') RETURNING id",now(),jid))fail(409,'이미 종료된 작업입니다.');
  await discard(env,j);
 }else fail(405,'지원하지 않는 요청입니다.');
 return json(view(await one(env,'SELECT * FROM video_jobs WHERE id=?',jid)));
}
async function discard(env,j){await env.BUCKET.delete([input(j),...Object.keys(formats).map(part=>key(j.id,part))]);}
export async function cleanVideo(env){
 const stale=await rows(env,`UPDATE video_jobs SET state='cancelled',lease=NULL,fingerprint=id WHERE id IN (SELECT id FROM video_jobs WHERE (state IN ('failed','receiving','upload','queued','running') AND updated<?)
  OR (state='ready' AND updated<? AND NOT EXISTS(SELECT 1 FROM video_posts p WHERE p.job=video_jobs.id)) LIMIT 10) RETURNING id`,now()-86400,now()-604800);
 for(const j of stale)await discard(env,j);
 const expired=await rows(env,"DELETE FROM video_takes WHERE id IN (SELECT id FROM video_takes WHERE origin IS NULL AND created < ? - CASE WHEN session IS NULL THEN 6*86400 ELSE 0 END LIMIT 40) RETURNING object_key",now()-86400);
 if(expired.length)await env.BUCKET.delete(expired.map(t=>t.object_key));
}
// Mounted after internalRoute's existing TRANSCODER_TOKEN authentication only.
export async function videoInternal(req,env,path){
 const [, , ,jid,op]=path.split('/');
 if(jid==='mix')return mixInternal(req,env,path);
 if(jid==='claim'&&req.method==='POST'){
  const j=await one(env,`UPDATE video_jobs SET state='running',lease=?,until=?,attempts=attempts+1,updated=?
   WHERE id=(SELECT id FROM video_jobs WHERE (state='queued' OR (state='running' AND until<?)) AND attempts<4 ORDER BY created LIMIT 1)
   RETURNING id,options,lease AS lease_token,info`,id(),now()+1800,now(),now());
  // Older processors only know how to handle source videos.
  if(!j&&new URL(req.url).searchParams.get('mix')==='1')return json({job:await claimMix(env)});
  return json({job:j&&{...j,options:JSON.parse(j.options),info:JSON.parse(j.info)}});
 }
 const token=req.headers.get('x-job-token')||'';
 const j=await one(env,"SELECT * FROM video_jobs WHERE id=? AND state='running' AND lease=? AND until>?",jid||'',token,now());
 if(!j)fail(409,'만료되거나 취소된 작업입니다.');
 if(op==='source'&&req.method==='GET')return objectResponse(req,env,input(j),'application/octet-stream');
 const opt=JSON.parse(j.options),info=JSON.parse(j.info);
 if(Object.hasOwn(formats,op)&&req.method==='PUT'){
  const [type,limit]=formats[op];
  if(op==='guide'&&!opt.guide||req.headers.get('content-type')!==type)fail(400,'출력 형식이 올바르지 않습니다.');
  await put(env,key(jid,op),req,limit,type);
  if(!await one(env,'SELECT id FROM video_jobs WHERE id=? AND lease=?',jid,token)){
   if((await one(env,'SELECT state FROM video_jobs WHERE id=?',jid)).state==='cancelled')await discard(env,j);
   fail(409,'작업이 취소되었습니다.');
  }
  return json({ok:true});
 }
 if(req.method!=='POST')fail(405,'잘못된 작업입니다.');
 const b=await req.json();
 if(op==='progress'){
  if(!['verify','captions','separate','encode','upload'].includes(b.step))fail(400,'처리 단계를 확인해 주세요.');
  if(Array.isArray(b.captions))info.captions=b.captions.slice(0,200);
  if(b.stt)info.stt=b.stt;
  await run(env,'UPDATE video_jobs SET step=?,info=?,until=?,updated=? WHERE id=? AND lease=?',b.step,JSON.stringify(info),now()+1800,now(),jid,token);
 }else if(op==='fail'){
  await run(env,"UPDATE video_jobs SET state='failed',error=?,lease=NULL,updated=? WHERE id=? AND lease=?",String(b.reason||'처리 실패').slice(0,140),now(),jid,token);
 }else if(op==='finish'){
  if(!Number.isInteger(b.ms)||b.ms<300||b.ms>300000||Math.abs(opt.ms-b.ms)>120||b.video!=='h264'||!['aac','silent'].includes(b.audio)||!(b.fps>0&&b.fps<=30.001)||!(Math.max(b.width,b.height)<=1280&&Math.min(b.width,b.height)<=720&&Math.min(b.width,b.height)>0)||b.guide&&!opt.guide)fail(400,'영상 규격을 확인해 주세요.');
  const sizes={};
  for(const part of ['movie','poster',...(b.guide?['guide']:[])]){
   const obj=await env.BUCKET.head(key(jid,part));if(!obj||!obj.size||obj.size>formats[part][1])fail(400,'처리 결과가 누락되었습니다.');sizes[part]=obj.size;
  }
  await run(env,"UPDATE video_jobs SET state='ready',step='done',info=?,lease=NULL,updated=? WHERE id=? AND lease=?",JSON.stringify({...info,...b,sizes}),now(),jid,token);
  await env.BUCKET.delete(input(j));
 }else fail(404,'잘못된 작업입니다.');
 return json({ok:true});
}
