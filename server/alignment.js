import * as AifectMessages from '../shared/system-messages.js';
import {activeMedia,mediaKey,sameKaraokeAudioSQL} from './karaoke-media.js';
import {karaokeQueue} from './karaoke.js';
import {one,run,query,now,id,fail,json,rate} from './db.js';
import {requireUser} from './auth.js';
import {lyricsFields} from './lyrics.js';
import {libraryTransaction} from './library-transactions.js';
import {objectResponse} from './storage.js';
import {alignedLrc} from '../shared/alignment.js';
import {hasKaraokeLyrics} from '../shared/karaoke-eligibility.js';

export async function studioEditBatch(env,track,userId,revision,writes,conditions=[]){
 if(!Number.isSafeInteger(revision)||revision!==track.classification_revision)fail(409,'다른 화면에서 곡 정보가 변경되었습니다. 입력을 복사한 뒤 최신 내용을 확인해 주세요.');
 try{
  return await libraryTransaction(env,[["EXISTS(SELECT 1 FROM tracks WHERE id=? AND user_id=? AND status!='deleted' AND classification_revision=?)",[track.id,userId,revision]],...conditions],writes);
 }catch(error){
  if(error.status===409)fail(409,'곡 정보나 수정 권한이 변경되었습니다. 현재 입력을 보관한 뒤 최신 내용을 확인해 주세요.');
  throw error;
 }
}

export async function alignmentStatus(env,trackId){return one(env,"SELECT id,track_id,source_text,(SELECT lyrics_input FROM tracks WHERE id=lyric_jobs.track_id) source_raw,language,state,result_lrc,needs_attention,error,created,updated FROM lyric_jobs WHERE track_id=? AND state!='cancelled'",trackId);}
export async function alignmentWrite(env,trackId,userId,data,body={},keepDraft=false,jobId){
 if(!data.auto){
  if(body.lyrics_job_id){const job=await one(env,"SELECT id FROM lyric_jobs WHERE track_id=? AND id=? AND state='ready'",trackId,body.lyrics_job_id);if(!job)fail(409,'자동 싱크 결과가 변경됐습니다. 최신 결과를 다시 불러와 주세요.');}
  return [query(env,`UPDATE lyric_jobs SET state=?,lease_token=NULL,lease_until=0,updated=? WHERE track_id=?${body.lyrics_job_id?" AND id=? AND state='ready'":''}`,body.lyrics_job_id?'applied':'cancelled',now(),trackId,...(body.lyrics_job_id?[body.lyrics_job_id]:[]))];
 }
 const existing=await one(env,'SELECT * FROM lyric_jobs WHERE track_id=?',trackId);
 if(jobId&&existing?.id===jobId){
  if(existing.source_text!==data.source||existing.language!==data.language||existing.state==='cancelled')fail(409,'이 요청의 내용이나 상태가 바뀌었습니다. 현재 싱크 상태를 확인해 주세요.');
  return [];
 }
 if(existing&&existing.source_text===data.source&&existing.language===data.language&&(['queued','processing'].includes(existing.state)||!body.regenerate&&['ready','applied'].includes(existing.state)))return [];
 let error=null;
 try{await rate(env,'lyrics-align:'+userId,10,86400);}catch(e){
  if(!keepDraft||e.status!==429)throw e;
  error='자동 싱크 요청 한도에 도달했습니다. 입력한 가사를 보관했습니다. 나중에 다시 시도해 주세요.';
 }
 return [query(env,`INSERT INTO lyric_jobs(track_id,id,source_text,language,state,error,created,updated) VALUES(?,?,?,?,?,?,?,?)
 ON CONFLICT(track_id) DO UPDATE SET id=excluded.id,source_text=excluded.source_text,language=excluded.language,state=excluded.state,result_lrc='',needs_attention=0,attempts=0,lease_until=0,lease_token=NULL,error=excluded.error,created=excluded.created,updated=excluded.updated`,trackId,jobId||id(),data.source,data.language,error?'failed':'queued',error,now(),now())];
}
export async function alignmentRoute(req,env,path,user){
 const m=path.match(/^\/api\/studio\/tracks\/([\w-]+)\/lyrics\/(align|audio)$/);if(!m)return null;
 requireUser(user);const track=await one(env,'SELECT * FROM tracks WHERE id=? AND user_id=?',m[1],user.id);if(!track||track.status==='deleted')fail(404,'내 음원을 찾을 수 없습니다.');
 if(m[2]==='audio'){
  if(!['GET','HEAD'].includes(req.method))fail(405,AifectMessages.unsupportedRequest);
  return objectResponse(req,env,`stream/${track.id}.m4a`,'audio/mp4');
 }
 if(req.method==='GET')return json({alignment:await alignmentStatus(env,track.id),revision:track.classification_revision});
 if(req.method==='POST'){
  const body=await req.json(),data=lyricsFields({...body,lyrics_mode:'auto'},track);
  if(body.request_id!==undefined&&!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(body.request_id))fail(400,'싱크 요청을 확인하지 못했습니다. 상태를 확인해 주세요.');
  const jobId=body.request_id&&track.id+'-'+body.request_id;
  const revision=body.expected_revision??track.classification_revision;
  if(revision!==track.classification_revision)fail(409,'다른 요청으로 곡 정보가 변경되었습니다. 접수 상태를 확인해 주세요.');
  const writes=await alignmentWrite(env,track.id,user.id,data,body,false,jobId);
  const changed=writes.length>0||track.lyrics_input!==data.input;
  await studioEditBatch(env,track,user.id,revision,changed?[
   query(env,'UPDATE tracks SET lyrics_input=?,classification_revision=classification_revision+1 WHERE id=?',data.input,track.id),...writes
  ]:[]);
  return json({alignment:await alignmentStatus(env,track.id),revision:revision+(changed?1:0)},202);
 }
 fail(405,AifectMessages.unsupportedRequest);
}
export async function alignmentInternalRoute(req,env,path){
 if(!path.startsWith('/internal/lyrics/'))return null;
 // Called only after the shared worker credential was validated by internalRoute.
 if(path==='/internal/lyrics/claim'&&req.method==='POST'){
  await run(env,"UPDATE lyric_jobs SET state='failed',error='처리 시간이 초과됐습니다. 다시 시도하거나 직접 시간을 지정해 주세요.',lease_token=NULL,updated=? WHERE state='processing' AND lease_until<? AND attempts>=3",now(),now());
  const job=await query(env,`UPDATE lyric_jobs SET state='processing',lease_until=?,lease_token=?,attempts=attempts+1,updated=? WHERE track_id=(
   SELECT j.track_id FROM lyric_jobs j JOIN tracks t ON t.id=j.track_id WHERE (j.state='queued' OR (j.state='processing' AND j.lease_until<?)) AND j.attempts<3 AND t.status IN ('published','hidden') AND t.duration>=5 AND t.duration<=1200 ORDER BY j.created LIMIT 1)
   RETURNING id,track_id,source_text,language,lease_token,(SELECT duration FROM tracks WHERE tracks.id=lyric_jobs.track_id) duration`,now()+2100,id(),now(),now()).first();
  return json({job});
 }
 const m=path.match(/^\/internal\/lyrics\/([\w-]+)\/(audio|finish|fail)$/);if(!m)fail(404,'작업 경로를 찾을 수 없습니다.');
 const job=await one(env,"SELECT j.*,t.duration,t.kind,t.status,t.karaoke_at,t.rights_accepted,t.lyrics_mode,t.lyrics FROM lyric_jobs j JOIN tracks t ON t.id=j.track_id WHERE j.id=? AND j.state='processing' AND j.lease_token=? AND j.lease_until>?",m[1],req.headers.get('x-job-token')||'',now());if(!job)fail(409,'가사 작업이 변경되었거나 만료됐습니다.');
 if(m[2]==='audio'&&req.method==='GET'){
  // Separated vocals align far better than the full mix; fall back to the mix before the karaoke build exists.
  const media=await one(env,`SELECT k.* FROM karaoke_jobs k JOIN tracks t ON t.id=k.track_id WHERE k.track_id=? AND ${sameKaraokeAudioSQL('t','k')}`,job.track_id);
  const version=activeMedia(media)?.vocals;
  const obj=version&&await env.BUCKET.get(mediaKey(job.track_id,version,'vocals'))||await env.BUCKET.get(`stream/${job.track_id}.m4a`);if(!obj)fail(404,'감상용 음원을 찾을 수 없습니다.');
  return new Response(obj.body,{headers:{'content-type':'audio/mp4','content-length':String(obj.size),'cache-control':'private, no-store'}});
 }
 if(m[2]==='finish'&&req.method==='POST'){
  if(Number(req.headers.get('content-length')||0)>32768)fail(413,'결과가 너무 큽니다.');
  const body=await req.json();let result;try{result=alignedLrc(job.source_text,body.timings,job.duration);}catch(e){fail(400,e.message);}
  if(!hasKaraokeLyrics({lyrics:result}))fail(400,'자동 싱크 결과에 실제 가사가 없습니다.');
  const karaoke=await karaokeQueue(env,{...job,id:job.track_id,lyrics:result,lyrics_mode:'synced'},{timingsChanged:true,lyricsAdded:!hasKaraokeLyrics(job),alignedJobId:job.id});
  const at=now();
  const [updated]=await env.DB.batch([
   query(env,"UPDATE tracks SET lyrics=?,lyrics_mode='synced' WHERE id=? AND status!='deleted' AND EXISTS(SELECT 1 FROM lyric_jobs WHERE track_id=tracks.id AND id=? AND lease_token=? AND state='processing' AND lease_until>?) RETURNING id",result,job.track_id,job.id,job.lease_token,at),
   query(env,"UPDATE lyric_jobs SET state='applied',result_lrc=?,needs_attention=?,error=NULL,lease_until=0,lease_token=NULL,updated=? WHERE id=? AND lease_token=? AND state='processing' AND lease_until>? AND EXISTS(SELECT 1 FROM tracks WHERE id=lyric_jobs.track_id AND status!='deleted' AND lyrics=? AND lyrics_mode='synced')",result,body.needs_attention===true?1:0,at,job.id,job.lease_token,at,result),
   ...karaoke
  ]);
  if(!updated.results?.length)fail(409,'가사 작업이 변경됐습니다.');
  return json({ok:true});
 }
 if(m[2]==='fail'&&req.method==='POST'){
  await run(env,"UPDATE lyric_jobs SET state='failed',error='자동 싱크를 완료하지 못했습니다. 정확한 원인을 확인할 수 없습니다. 가사와 언어를 확인한 뒤 다시 시도해 주세요.',lease_until=0,lease_token=NULL,updated=? WHERE id=? AND lease_token=?",now(),job.id,job.lease_token);return json({ok:true});
 }
 fail(405,AifectMessages.unsupportedRequest);
}
