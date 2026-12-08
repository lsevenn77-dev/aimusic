import {fail,now,one,query,rows,run} from './db.js';
import {objectResponse} from './storage.js';
import {hasKaraokeLyricsSQL,karaokeLyricsReadySQL} from './karaoke-eligibility.js';

const versionPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const missing='현재 반주 파일을 읽을 수 없습니다.';
export const mediaKey=(trackId,version,kind='mr')=>version==='legacy'?`karaoke/${trackId}/${kind}.m4a`:`karaoke/${trackId}/media/${version}/${kind}.m4a`;
export const inputKey=(trackId,pending,ext)=>pending?.input?`karaoke/${trackId}/incoming/${pending.input}.${ext}`:`karaoke/${trackId}/mr-source.${ext}`;
function audioSourceSQL(t){
 const raw=`json_array(${t}.original_key,${t}.original_ext,${t}.original_bytes)`;
 // A checksum-verified WAV→FLAC archive changes the storage key, never the source recording.
 const archived=`(SELECT json_array('','wav',a.source_bytes) FROM original_archives a WHERE a.track_id=${t}.id
  AND a.output_key=${t}.original_key AND a.output_bytes=${t}.original_bytes AND a.state IN ('committed','done') AND length(a.pcm_sha)=64)`;
 return `CASE WHEN ${t}.original_ext='flac' AND ${t}.original_key!='' THEN COALESCE(${archived},${raw}) ELSE ${raw} END`;
}
export const audioStampSQL=t=>`json_array(json(${audioSourceSQL(t)}),${t}.uploaded_at,${t}.duration)`;
export const sameKaraokeAudioSQL=(t,k)=>`(json_extract(NULLIF(${k}.active_media,''),'$.audio_stamp') IS NULL OR json_extract(NULLIF(${k}.active_media,''),'$.audio_stamp')=${audioStampSQL(t)})`;
export function sourceStampSQL(t,staged=false){
 return `json_array(${t}.user_id,${t}.karaoke_at,${t}.karaoke_terms,${t}.rights_accepted,json(${audioSourceSQL(t)})${staged?'':','+t+'.uploaded_at,'+t+'.duration'})`;
}
export const sameKaraokeSourceSQL=(t,k)=>`(${k}.source_stamp='' OR ${k}.source_stamp IN (${sourceStampSQL(t)},${sourceStampSQL(t,true)}))`;

export function invalidateUnstampedKaraoke(env,track){
 // Only a fresh transcode invalidates legacy MR whose source identity was never recorded.
 const legacy="json_object('v','legacy','source',mr_source,'name','','bytes',mr_bytes,'vocals',CASE WHEN vocals_ready=1 THEN 'legacy' ELSE '' END)";
 return query(env,`UPDATE karaoke_jobs SET active_media=json_set(COALESCE(NULLIF(active_media,''),${legacy}),'$.audio_stamp','')
  WHERE track_id=? AND mr_ready=1 AND json_extract(NULLIF(active_media,''),'$.audio_stamp') IS NULL
  AND EXISTS(SELECT 1 FROM tracks t WHERE t.id=karaoke_jobs.track_id AND t.kind='original' AND t.status='processing' AND t.lease_token=?)`,track.id,track.lease_token);
}
export const eligibleTrack=t=>`${t}.kind='original' AND ${t}.status IN ('published','hidden') AND ${t}.karaoke_at>0 AND ${t}.rights_accepted>0`;
export const eligibleKaraokeTrack=t=>`${eligibleTrack(t)} AND ${hasKaraokeLyricsSQL(t)}`;
export const readyMediaSQL=(k,t)=>`${k}.mr_ready=1 AND (${k}.active_media!='' OR ${k}.state='ready') AND ${k}.playback_error='' AND ${sameKaraokeAudioSQL(t,k)}`;

export function activeMedia(k){
 if(!k||!k.mr_ready)return null;
 if(k.active_media)return JSON.parse(k.active_media);
 if(k.state!=='ready')return null;
 return {v:'legacy',source:k.mr_source,name:'',bytes:k.mr_bytes||0,vocals:k.vocals_ready?'legacy':''};
}
export function queueMedia(k){
 if(k?.pending_media)return JSON.parse(k.pending_media);
 if(k&&!k.mr_ready)return {source:k.mr_source,ext:k.mr_ext,bytes:k.mr_bytes};
 return null;
}
export async function karaokeStatus(env,trackId){
 const k=await one(env,`SELECT k.*, ${sameKaraokeAudioSQL('t','k')} same_audio FROM karaoke_jobs k JOIN tracks t ON t.id=k.track_id WHERE k.track_id=? AND ${hasKaraokeLyricsSQL('t')}`,trackId);
 if(!k)return null;
 const a=k.same_audio?activeMedia(k):null,p=queueMedia(k);
 return {job_id:k.id,state:!a&&k.state==='ready'?'cancelled':k.state,mr_source:k.mr_source,mr_ready:a?1:0,vocals_ready:k.vocals_ready,words_state:k.words_state,has_lyrics:Number(!!k.lyrics_text),error:k.error,updated:k.updated,playback_error:k.playback_error,upload_failure:k.upload_failure?JSON.parse(k.upload_failure):null,
  active_version:a?.v||'',active_source:a?.source||'',active_filename:a?.name||'',active_bytes:a?.bytes||0,pending_source:p?.source||'',permanent:!!p?.permanent};
}
export function karaokeErrorAudit(env,trackId,jobId,kind,error){
 return query(env,`INSERT OR IGNORE INTO admin_audit(id,admin_id,action,target,created) SELECT ?,'media-worker','karaoke:error',?,? WHERE changes()=1`,
  'karaoke:error:'+jobId+':'+kind,JSON.stringify({track_id:trackId,job_id:jobId,error}),now());
}
export function queuedCleanup(env,trackId,key){
 return query(env,`INSERT INTO karaoke_file_cleanup(object_key,track_id,expire_at,retired) VALUES(?,?,?,0)
 ON CONFLICT(object_key) DO UPDATE SET expire_at=MAX(karaoke_file_cleanup.expire_at,excluded.expire_at)`,key,trackId,now()+7200);
}
const stagedKeys=(trackId,k)=>{
 if(!k)return [];
 const a=activeMedia(k),p=queueMedia(k);
 return [a&&mediaKey(trackId,a.v),a?.vocals&&mediaKey(trackId,a.vocals,'vocals'),p?.source==='upload'&&inputKey(trackId,p,k.mr_ext),
  ...(['processing','queued'].includes(k.state)&&k.build_version?['mr','vocals'].map(kind=>mediaKey(trackId,k.build_version,kind)):[])].filter(Boolean);
};
export async function cleanKaraokeFiles(env){
 if(!env.BUCKET?.delete)return;
 const due=await rows(env,'SELECT object_key,track_id FROM karaoke_file_cleanup WHERE expire_at<=? ORDER BY expire_at LIMIT 4',now());
 for(const file of due){
  const k=await one(env,'SELECT * FROM karaoke_jobs WHERE track_id=?',file.track_id);
  if(stagedKeys(file.track_id,k).includes(file.object_key)){
   await run(env,'UPDATE karaoke_file_cleanup SET expire_at=? WHERE object_key=? AND expire_at<=?',now()+86400,file.object_key,now());
   continue;
  }
  // Only this feature's unique temporary/generation paths enter this list. A legacy draft may still use the original fixed MR.
  const prefix=`karaoke/${file.track_id}/`;
  if(file.object_key.startsWith(prefix+'media/')||file.object_key.startsWith(prefix+'incoming/')){
   await env.BUCKET.delete(file.object_key);
  }
  await run(env,'DELETE FROM karaoke_file_cleanup WHERE object_key=? AND expire_at<=?',file.object_key,now());
 }
}
export async function currentKaraokeResponse(req,env,trackId){
 const k=await one(env,`SELECT k.* FROM karaoke_jobs k JOIN tracks t ON t.id=k.track_id WHERE k.track_id=? AND ${sameKaraokeAudioSQL('t','k')}`,trackId),a=activeMedia(k);
 if(!a)fail(404,'노래방 MR이 아직 없습니다.');
 const v=new URL(req.url).searchParams.get('version')||a.v;
 if(v!=='legacy'&&!versionPattern.test(v))fail(404,missing);
 const key=mediaKey(trackId,v);
 if(v!==a.v){
  // A disclosed legacy URL can belong to an offline pre-upgrade draft. Its immutable file stays under the same track-level permission check.
  if(!await one(env,'SELECT 1 FROM karaoke_file_cleanup WHERE track_id=? AND object_key=? AND retired=1 AND expire_at>?',trackId,key,now()))fail(404,missing);
  return objectResponse(req,env,key,'audio/mp4');
 }
 try{
  const response=await objectResponse(req,env,key,'audio/mp4');
  if((response.status===200||response.status===206)&&response.headers.get('content-length')==='0')fail(404,missing);
  if(k.playback_error&&response.ok&&req.method==='GET')await checkKaraokeMedia(env,trackId,a.v);
  return response;
 }catch(error){
  if(error.status===404&&!k.playback_error)await env.DB.batch([
   query(env,"UPDATE karaoke_jobs SET playback_error=? WHERE track_id=? AND active_media=? AND mr_ready=1 AND playback_error=''",missing,trackId,k.active_media),
   karaokeErrorAudit(env,trackId,k.id,'playback',missing)
  ]);
  throw error;
 }
}
// This is the single AAC track written by our faststart encoder. Its headers and sample-size table fit within 256 KiB for the 10-minute limit.
export async function probeKaraokeObject(env,key,expected,source){
 const object=await env.BUCKET.get(key,{range:{offset:0,length:256*1024}});
 if(!object)return {error:'missing'};
 const b=new Uint8Array(await new Response(object.body).arrayBuffer()),view=new DataView(b.buffer,b.byteOffset,b.byteLength),size=object.size;
 const u32=at=>at>=0&&at+4<=b.length?view.getUint32(at):NaN;
 const type=at=>String.fromCharCode(...b.subarray(at,at+4));
 function child(parent,name,skip=0){
  if(!parent)return null;
  for(let at=parent.start+skip;at+8<=Math.min(parent.end,b.length);){
   const length=u32(at)||parent.end-at;
   if(length<8||at+length>parent.end)return null;
   if(type(at+4)===name)return {start:at+8,end:at+length};
   at+=length;
  }
  return null;
 }
 const root={start:0,end:size},ftyp=child(root,'ftyp'),moov=child(root,'moov'),mdat=child(root,'mdat');
 const movie=child(moov,'mvhd'),mdia=child(child(moov,'trak'),'mdia'),handler=child(mdia,'hdlr');
 const table=child(child(mdia,'minf'),'stbl'),description=child(table,'stsd'),sizes=child(table,'stsz');
 if(ftyp?.start!==8||ftyp.end<16||!movie||!handler||handler.start+12>handler.end||type(handler.start+8)!=='soun'||!description||!child(description,'mp4a',8)||!sizes||sizes.start+12>sizes.end||!mdat||mdat.end<=mdat.start)return {error:'unreadable'};
 const v=b[movie.start],at=movie.start+(v===1?20:12);
 if((v!==0&&v!==1)||at+(v===1?12:8)>movie.end)return {error:'unreadable'};
 const ticks=v===1?u32(at+4)*2**32+u32(at+8):u32(at+4),duration=ticks/u32(at);
 if(!Number.isFinite(duration)||duration<=0)return {error:'unreadable'};
 const fixed=u32(sizes.start+4),samples=u32(sizes.start+8);
 if(!samples||samples>60000||(!fixed&&sizes.start+12+samples*4>Math.min(sizes.end,b.length)))return {error:'unreadable'};
 let bytes=samples*fixed;
 if(!fixed)for(let i=0;i<samples;i++)bytes+=u32(sizes.start+12+i*4);
 if(bytes<=0||bytes!==mdat.end-mdat.start)return {error:'unreadable'};
 // Preserve the creator-upload policy. A separation of the same mix needs only an AAC padding/rounded-duration allowance.
 const tolerance=source==='upload'?3:.35;
 if(Math.abs(duration-expected)>tolerance)return {error:'duration_mismatch'};
 return {size,duration};
}

// A browser error can be a network failure. Only mark an invalid container after inspecting the stored object.
export async function checkKaraokeMedia(env,trackId,version){
 const k=await one(env,`SELECT k.*,t.duration FROM karaoke_jobs k JOIN tracks t ON t.id=k.track_id WHERE k.track_id=? AND ${karaokeLyricsReadySQL('t')} AND ${sameKaraokeAudioSQL('t','k')}`,trackId),a=activeMedia(k);
 if(!a||version!==a.v)fail(409,'현재 반주가 변경되었습니다.');
 const result=await probeKaraokeObject(env,mediaKey(trackId,a.v),k.duration,a.source);
 const error=result.error?missing:'';
 const change=query(env,'UPDATE karaoke_jobs SET playback_error=? WHERE track_id=? AND active_media=? AND playback_error!=?',error,trackId,k.active_media,error);
 await env.DB.batch(error?[change,karaokeErrorAudit(env,trackId,k.id,'playback',error)]:[change]);
 return !error;
}
