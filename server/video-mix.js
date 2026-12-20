import {query,one,rows,run,id,now,json,fail} from './db.js';
import {readPost,tracks} from './video-access.js';
import {objectResponse} from './storage.js';
import {videoCountInMs} from '../shared/dubbing.js';

// A cast is immutable after makeWork. Each branch gets its own disposable
// rendition, never the source's or the parent's. Reserve one internal event
// per post so the existing (actor,action) index doubles as the work queue.
const actor='system:video-mix:v1',eventId=pid=>actor+':'+pid;
const key=(pid,file)=>'vd/mixes/v1/'+pid+'/'+file+'.m4a';
const performance=p=>p.kind==='open'||p.kind==='complete';
const batchSize=12;

export const queueMix=(env,pid)=>query(env,
 "INSERT OR IGNORE INTO video_events(id,target,actor,action,detail,created) VALUES(?,?,?,'mix_pending','{}',?)",
 eventId(pid),pid,actor,now());

export async function mixState(env,p){
 if(!performance(p))return null;
 // Lazy upgrade for existing open/finished work. Never enqueue a source,
 // inaccessible post, draft or unposted room session.
 const row=await one(env,`SELECT action,detail FROM video_events WHERE id=?`,eventId(p.id));
 if(!row)await queueMix(env,p.id).run();
 if(row?.action==='mix_ready')return 'ready';
 if(row?.action==='mix_failed')return 'failed';
 if(row?.action==='mix_running'){
  const {attempts,until}=JSON.parse(row.detail);
  if(attempts>=3&&until<=now())return 'failed';
 }
 return 'pending';
}
export const hasMix=async(env,p)=>(await mixState(env,p))==='ready';

// Called after readPost for *this viewer* on every GET, Range and HEAD.
export async function serveMix(req,env,p){
 const row=performance(p)&&await one(env,
  "SELECT detail FROM video_events WHERE id=? AND action='mix_ready'",eventId(p.id));
 if(!row)fail(404,'작품 음성이 준비되지 않았습니다.');
 try{
  return await objectResponse(req,env,key(p.id,JSON.parse(row.detail).file),'audio/mp4');
 }catch(error){
  if(error.status===404)await run(env,
   "UPDATE video_events SET action='mix_pending',detail='{}' WHERE id=? AND action='mix_ready' AND detail=?",
   eventId(p.id),row.detail);
  throw error;
 }
}

// Empty subtitles still have a recording timeline. Keep these windows out of
// the saved script and use the same immutable media duration for reads, uploads,
// publication and rendering. Balance the windows to avoid a sub-100ms last WAV.
export function recordingLines(script,ms){
 if(script.lines.length||!Number.isInteger(ms)||ms<300||ms>300000)return script.lines;
 const count=Math.ceil(ms/48000);
 return script.roles.flatMap(({id:role},r)=>Array.from({length:count},(_,i)=>({
  id:'full_'+r+'_'+i,role,start:Math.floor(ms*i/count),end:Math.floor(ms*(i+1)/count),
  text:'',protectPrevious:true
 })));
}

async function eligible(env,pid){
 const row=await one(env,'SELECT owner FROM video_posts WHERE id=?',pid);
 if(!row)fail(404,'작품이 없습니다.');
 const post=await readPost(env,row.owner,pid);
 if(!performance(post))fail(404,'더빙 작품이 아닙니다.');
 return post;
}

async function retry(env,pid,lease){
 await run(env,`UPDATE video_events SET action=CASE WHEN json_extract(detail,'$.attempts')>=3 THEN 'mix_failed' ELSE 'mix_pending' END,
  detail=json_object('attempts',json_extract(detail,'$.attempts'),'until',?)
  WHERE id=? AND action='mix_running' AND json_extract(detail,'$.lease')=?`,now()+45,eventId(pid),lease);
}

export async function claimMix(env){
 const lease=id(),at=now();
 const job=await one(env,`UPDATE video_events SET action='mix_running',
  detail=json_object('lease',?1,'until',?2+600,'attempts',coalesce(json_extract(detail,'$.attempts'),0)+1)
  WHERE id=(SELECT id FROM video_events WHERE actor=?3 AND action IN ('mix_pending','mix_running')
   AND coalesce(json_extract(detail,'$.until'),0)<=?2 AND coalesce(json_extract(detail,'$.attempts'),0)<3
   ORDER BY created,rowid LIMIT 1) RETURNING target`,lease,at,actor);
 if(!job)return null;
 const pid=job.target;
 try{
  const p=await eligible(env,pid),ms=JSON.parse(p.info).ms;
  const lines=recordingLines(JSON.parse(p.timeline),ms);
  const cast=await tracks(env,pid);
  if(!cast.length||cast.length>200)fail(409,'배역 녹음을 확인해 주세요.');
  // Same ordering as the immutable inputs below. Keep original video time:
  // removing overlap from a count-in must not shift the following line.
  const parts=cast.sort((a,b)=>a.line<b.line?-1:a.line>b.line?1:0).map(t=>{
   const index=lines.findIndex(c=>c.id===t.line),cue=lines[index];
   const allowed=t.leadMs?videoCountInMs(lines,index,cue.end):0;
   const skip=Math.min(t.leadMs,Math.max(0,-t.offset-allowed));
   return {at:cue.start+t.offset,skip,volume:t.volume,ms:t.ms};
  });
  return {kind:'mix',id:pid,lease_token:lease,ms,batchSize,parts};
 }catch(error){
  await retry(env,pid,lease);
  if(error.status===404)return null;
  throw error;
 }
}

// The existing authenticated video processor receives bounded groups of
// self-delimiting WAVs. No paths or signed storage URLs leave the server.
export async function mixInternal(req,env,path){
 const [, , , ,pid,op,index,...rest]=path.split('/');
 if(!pid||rest.length||op!=='parts'&&index!==undefined)fail(404,'경로를 확인해 주세요.');
 const lease=req.headers.get('x-job-token');
 if(!lease||!await one(env,`SELECT 1 FROM video_events WHERE id=? AND action='mix_running'
  AND json_extract(detail,'$.lease')=? AND json_extract(detail,'$.until')>?`,eventId(pid),lease,now()))
  fail(409,'만료된 음성 작업입니다.');
 if(op==='fail'&&req.method==='POST'){
  await retry(env,pid,lease);return json({ok:true});
 }
 await eligible(env,pid);
 if(op==='parts'&&req.method==='GET'&&/^\d{1,3}$/.test(index)){
  const files=await rows(env,`SELECT t.object_key FROM video_cast c JOIN video_takes t ON t.id=c.take
   WHERE c.post=? ORDER BY c.line LIMIT ? OFFSET ?`,pid,batchSize,Number(index)*batchSize);
  if(!files.length)fail(404,'녹음 구간이 없습니다.');
  let next=0;
  return new Response(new ReadableStream({
   async pull(controller){
    if(next===files.length){controller.close();return;}
    const obj=await env.BUCKET.get(files[next++].object_key);
    if(!obj||obj.size>4608044)throw Error('Missing recording');
    controller.enqueue(new Uint8Array(await new Response(obj.body).arrayBuffer()));
   }
  }),{headers:{'content-type':'application/octet-stream','cache-control':'private, no-store'}});
 }
 if(op!=='audio'||req.method!=='PUT')fail(405,'지원하지 않는 음성 작업입니다.');
 const limit=8_000_000,size=Number(req.headers.get('content-length'));
 if(req.headers.get('content-type')!=='audio/mp4'||!(size>=128&&size<=limit))fail(400,'음성 파일을 확인해 주세요.');
 const bytes=new Uint8Array(await req.arrayBuffer());
 if(bytes.length!==size||String.fromCharCode(...bytes.subarray(4,8))!=='ftyp')fail(400,'올바른 M4A 파일이 아닙니다.');
 // Unique attempt keys prevent a late upload from replacing a newer render.
 const file=id(),objectKey=key(pid,file);
 await env.BUCKET.put(objectKey,bytes,{httpMetadata:{contentType:'audio/mp4'}});
 try{
  const done=await one(env,`UPDATE video_events SET action='mix_ready',detail=?
   WHERE id=? AND action='mix_running' AND json_extract(detail,'$.lease')=?
   AND json_extract(detail,'$.until')>? RETURNING id`,JSON.stringify({file,size}),eventId(pid),lease,now());
  if(!done)fail(409,'이미 끝난 음성 작업입니다.');
 }catch(error){await env.BUCKET.delete(objectKey);throw error;}
 return json({ok:true});
}
