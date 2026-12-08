import * as AifectMessages from '../shared/system-messages.js';
import {one,rows,run,query,now,id,fail,json,rate} from './db.js';
import {producerNameSQL} from './identity.js';
import {requireUser} from './auth.js';
import {MAX_AUDIO,put,objectResponse} from './storage.js';
import {KARAOKE_MAX_SECONDS,karaokeLineTimings,karaokeLyrics,karaokeWords} from '../shared/karaoke.js';
import {karaokeRepairRoute} from './karaoke-repair.js';
import {hasKaraokeLyrics} from '../shared/karaoke-eligibility.js';
import {trackList,VISIBLE,SINGABLE} from './catalog.js';
import {chartPublication} from './popular-chart.js';
import {karaokeSearchMatch} from './search-match.js';
import {isPremium} from './membership.js';
import {punchLyricRange} from '../shared/punch-recording.js';
import {coverEditWords,readCoverEdit} from './cover-edit.js';
import {duetSource} from './duets.js';
import {validRecordingWindow,MIN_COVER_SECONDS} from '../shared/recording-window.js';
import {hasKaraokeLyricsSQL,karaokeLyricsReadySQL} from './karaoke-eligibility.js';

import {activeMedia,queueMedia,mediaKey,inputKey,audioStampSQL,sameKaraokeAudioSQL,sourceStampSQL,sameKaraokeSourceSQL,eligibleTrack,eligibleKaraokeTrack,karaokeErrorAudit,probeKaraokeObject,karaokeStatus,currentKaraokeResponse,checkKaraokeMedia,queuedCleanup} from './karaoke-media.js';
export {karaokeStatus,currentKaraokeResponse} from './karaoke-media.js';

const MR_TYPES=['wav','flac','mp3'];
const lyricsRequired='실제 가사를 등록하고 가사 싱크를 적용한 뒤 반주를 등록할 수 있습니다.';

function cancelKaraoke(env,condition,...args){
 return query(env,`UPDATE karaoke_jobs SET state=CASE WHEN mr_ready=1 THEN 'ready' ELSE 'cancelled' END,
  pending_media='',build_version='',source_stamp='',lease_until=0,lease_token=NULL,error=NULL,upload_failure='',updated=?
  WHERE ${condition}`,now(),...args);
}
const lyricsRemoved=`EXISTS(SELECT 1 FROM tracks t WHERE t.id=karaoke_jobs.track_id AND NOT ${hasKaraokeLyricsSQL('t')})`;

export async function karaokeQueue(env,track,{mr='keep',ext='',bytes=0,input='',name='',publishing=false,expectedJobId,timingsChanged=false,lyricsAdded=false,alignedJobId}={}){
 if(track.kind!=='original')return [];
 if(!hasKaraokeLyrics(track))return mr==='keep'?[cancelKaraoke(env,`track_id=? AND state IN ('queued','processing','failed') AND ${lyricsRemoved}`,track.id)]:[];
 const firstUpload=mr==='upload'&&['uploading','queued','processing'].includes(track.status);
 if(!track.karaoke_at||!track.rights_accepted||!firstUpload&&!['published','hidden'].includes(track.status))return [];
 const k=await one(env,`SELECT k.*,t.duration,${sameKaraokeAudioSQL('t','k')} same_audio,${sameKaraokeSourceSQL('t','k')} same_request
  FROM karaoke_jobs k JOIN tracks t ON t.id=k.track_id WHERE k.track_id=?`,track.id);
 if(expectedJobId!==undefined&&(k?.id||'')!==expectedJobId)fail(409,'다른 기기에서 반주를 변경했습니다. 현재 반주를 다시 확인해 주세요.');
 const prior=activeMedia(k),a=k?.same_audio&&(!publishing||prior?.audio_stamp&&k.duration===track.duration)?prior:null;
 const pending=k?.same_request&&!lyricsAdded?queueMedia(k):null,lyrics=karaokeLyrics(track);
 const language=(await one(env,'SELECT language FROM lyric_jobs WHERE track_id=?',track.id))?.language||'ko';
 const lyricChange=!!k&&(timingsChanged||k.lyrics_text!==lyrics||k.language!==language);
 const guard=firstUpload?"status IN ('uploading','queued','processing') AND lyrics=? AND lyrics_mode=?":publishing?"status='processing' AND lease_token=?":"status IN ('published','hidden') AND lyrics=? AND lyrics_mode=?";
 const guardArgs=publishing?[track.lease_token]:[track.lyrics,track.lyrics_mode];
 const ownerGuard=track.user_id?' AND user_id=?':'';
 if(track.user_id)guardArgs.push(track.user_id);
 const expected=mr==='upload'?track.expected_source:null;
 const transferGuard=expected?' AND '+sourceStampSQL('tracks',firstUpload)+'=?':'';
 const alignmentGuard=alignedJobId?" AND changes()=1 AND EXISTS(SELECT 1 FROM lyric_jobs WHERE track_id=tracks.id AND id=? AND state='applied')":'';
 const match=`id=? AND kind='original' AND rights_accepted>0 AND karaoke_at=? AND ${guard}${ownerGuard}${transferGuard} AND ${karaokeLyricsReadySQL('tracks')}${alignmentGuard}`;
 const args=[track.id,track.karaoke_at,...guardArgs,...(expected?[expected]:[]),...(alignedJobId?[alignedJobId]:[])];
 if(publishing&&k&&track.duration>KARAOKE_MAX_SECONDS){
  const error='노래방 MR은 10분 이하 곡만 만들 수 있습니다.';
  return [query(env,`UPDATE karaoke_jobs SET state='failed',lease_until=0,lease_token=NULL,error=?,updated=? WHERE track_id=? AND id=? AND EXISTS(SELECT 1 FROM tracks WHERE ${match})`,error,now(),track.id,k.id,...args)];
 }
 const current=k?.same_request&&!lyricsAdded&&(!prior||a);
 if(mr==='auto'&&k&&(a&&k.state!=='cancelled'||current&&['queued','processing','failed'].includes(k.state)))return [];
 if(mr==='keep'&&current&&!lyricChange&&k.state!=='cancelled')return [];
 const lines=JSON.stringify(karaokeLineTimings(track));
 if(mr==='keep'&&k&&pending&&k.state==='failed'){
  return [query(env,`UPDATE karaoke_jobs SET words=?,words_state=?,lyrics_text=?,language=?,updated=?
   WHERE track_id=? AND id=? AND state='failed' AND EXISTS(SELECT 1 FROM tracks WHERE ${match})`,lines,lyrics?'attention':'none',lyrics,language,now(),track.id,k.id,...args)];
 }
 if(mr==='keep'&&k&&pending&&['queued','processing'].includes(k.state)){
  // The existing separation remains authoritative. Publish only the new line fallback while it runs.
  const stillRunning=k.state==='processing';
  const changed={...pending,keepWords:false,changedDuringBuild:stillRunning};
  return [query(env,`UPDATE karaoke_jobs SET words=?,words_state=?,pending_media=?,lyrics_text=?,language=?,updated=?
   WHERE track_id=? AND id=? AND state=? AND EXISTS(SELECT 1 FROM tracks WHERE ${match})`,
   lines,lyrics?'attention':'none',JSON.stringify(changed),stillRunning?k.lyrics_text:lyrics,language,now(),track.id,k.id,k.state,...args)];
 }
 if(mr==='keep'&&a&&!lyrics)return [];
 const needsBuild=mr!=='keep'||!a;
 const request=mr==='upload'?{source:'upload',input,name,ext,bytes,keepWords:!!a&&!lyricChange}:needsBuild?{source:'auto'}:null;
 const tooLong=track.duration>KARAOKE_MAX_SECONDS;
 const safeWords=!current||lyricChange?lines:k.words;
 const safeState=!current||lyricChange?(lyrics?'attention':'none'):k.words_state;
 const conflict=k?`DO UPDATE SET id=excluded.id,state=excluded.state,mr_source=excluded.mr_source,mr_ext=excluded.mr_ext,mr_bytes=excluded.mr_bytes,
  mr_ready=excluded.mr_ready,active_media=excluded.active_media,pending_media=excluded.pending_media,build_version='',source_stamp=excluded.source_stamp,
  lyrics_text=excluded.lyrics_text,language=excluded.language,words=excluded.words,words_state=excluded.words_state,attempts=0,lease_until=0,lease_token=NULL,error=excluded.error,playback_error=CASE WHEN excluded.mr_ready=1 THEN karaoke_jobs.playback_error ELSE '' END,updated=excluded.updated
  WHERE karaoke_jobs.id=? AND karaoke_jobs.state=? AND karaoke_jobs.active_media=?`:'DO NOTHING';
 return [query(env,`INSERT INTO karaoke_jobs(track_id,id,state,mr_source,mr_ext,mr_bytes,mr_ready,active_media,pending_media,lyrics_text,language,words,words_state,error,created,updated,source_stamp)
 SELECT id,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,${sourceStampSQL('tracks',firstUpload||publishing)} FROM tracks WHERE ${match} ON CONFLICT(track_id) ${conflict}`,
  id(),tooLong?'failed':'queued',request?.source||a?.source||'auto',ext,bytes,a?1:0,a?JSON.stringify(a):'',request?JSON.stringify(request):'',lyrics,language,safeWords,safeState,tooLong?'노래방 MR은 10분 이하 곡만 만들 수 있습니다.':null,now(),now(),...args,...(k?[k.id,k.state,k.active_media]:[]))];
}
export async function retryFailedKaraoke(env,trackId,expectedJobId,operator=null){
 const k=await one(env,`SELECT k.* FROM karaoke_jobs k JOIN tracks t ON t.id=k.track_id WHERE k.track_id=? AND k.id=? AND ${eligibleTrack('t')}
  AND ${karaokeLyricsReadySQL('t')} AND ${sameKaraokeAudioSQL('t','k')}`,trackId,expectedJobId);
 if(!k||k.state!=='failed'&&!k.playback_error)return false;
 const a=activeMedia(k),p=queueMedia(k);
 if(p?.permanent||a?.source==='upload'&&k.playback_error&&!p)return false;
 if(p?.source==='upload'&&!(await env.BUCKET.head(inputKey(trackId,p,k.mr_ext)))?.size)return false;
 const next=p||(!a||k.playback_error?{source:'auto'}:null);
 const nextId=id(),at=now();
 const update=query(env,`UPDATE karaoke_jobs SET id=?,state='queued',pending_media=?,active_media=?,build_version='',attempts=0,lease_until=0,lease_token=NULL,error=NULL,updated=?
 WHERE track_id=? AND id=? AND state=? AND state NOT IN ('queued','processing') AND EXISTS(SELECT 1 FROM tracks t WHERE t.id=karaoke_jobs.track_id AND ${eligibleTrack('t')} AND ${karaokeLyricsReadySQL('t')} AND ${sameKaraokeSourceSQL('t','karaoke_jobs')} AND ${sameKaraokeAudioSQL('t','karaoke_jobs')} AND t.duration>0 AND t.duration<=?) RETURNING id`,
 nextId,next?JSON.stringify(next):'',a?JSON.stringify(a):'',at,trackId,expectedJobId,k.state,KARAOKE_MAX_SECONDS);
 if(!operator)return !!await update.first();
 const audit=query(env,`INSERT INTO admin_audit(id,admin_id,action,target,created)
  SELECT ?,?,'karaoke:retry',?,? WHERE EXISTS(SELECT 1 FROM karaoke_jobs WHERE track_id=? AND id=? AND state='queued')`,
  id(),operator,JSON.stringify({track_id:trackId,job_id:expectedJobId}),at,trackId,nextId);
 const [result]=await env.DB.batch([update,audit]);
 return !!result.results?.length;
}

// Singing: the list of singable songs is public; the words and the MR need a signed-in singer.
async function singRoute(req,env,path,user){
 const edit=path.match(/^\/api\/karaoke\/([\w-]+)\/(rerecord|crop)$/);
 if(edit&&['GET','POST'].includes(req.method)){
  const crop=edit[2]==='crop';
  requireUser(user);if(!isPremium(user))fail(403,`${crop?'구간 크롭':'일부 구간 재녹음'}은 프리미엄 회원 전용 기능입니다.`);
  const track=(await trackList(env,`t.id=? AND ${VISIBLE()} AND ${SINGABLE()}`,[edit[1]]))[0];if(!track)fail(404,'부를 수 있는 곡을 찾을 수 없습니다.');
  if(req.method==='GET')return json({allowed:true});
  const b=await req.json(),duration=b?.duration;
  let window=null;
  if(b?.parent){
   const duet=await duetSource(env,b.parent,user);
   if(duet.original.id!==track.id)fail(400,'원곡과 듀엣 녹음이 일치하지 않습니다.');
   window=readCoverEdit(duet.source.recording_edit)?.window;
  }
  const total=window?window.end-window.start:track.duration;
  if(!Number.isFinite(duration)||duration<=0||duration>total+.16)fail(400,'녹음 길이를 확인해 주세요.');
  if(crop){
   const {start,end}=b;
   if(!validRecordingWindow(b,duration,MIN_COVER_SECONDS))fail(400,'크롭 시작과 종료 시간을 확인해 주세요. 5초 이상 선택해야 합니다.');
   return json({allowed:true,range:{start,end}});
  }
  if(b.manual===true){
   if(!validRecordingWindow(b,Math.min(duration,total+.16)))fail(400,'재녹음 시작·끝 시간을 확인해 주세요.');
   return json({allowed:true,range:{start:b.start,end:b.end},countdown:3});
  }
  const words=(await coverEditWords(env,track.id,window)).map(w=>w.line);
  let range;
  try{range=punchLyricRange(words,Math.min(duration,total),b.first,b.last);}catch(e){fail(400,e.message);}
  return json({allowed:true,range:{start:range.start,end:range.end},countdown:3});
 }
 if(path==='/api/karaoke'&&req.method==='GET'){
  const blocked=env.AIFECT_BLOCKED||[],params=new URL(req.url).searchParams;
  const offset=Number(params.get('offset')||0),q=(params.get('q')||'').trim().slice(0,100);
  if(!Number.isSafeInteger(offset)||offset<0||offset>10000)fail(400,'목록 위치를 확인해 주세요.');
  const match=q?karaokeSearchMatch(q):null;
  const [tracks,participants,recent_covers]=await Promise.all([
   trackList(env,`${VISIBLE()} AND ${SINGABLE()}`+(match?' AND '+match.sql:''),match?.args||[],'(plays+likes*3) DESC,'+chartPublication()+' DESC,t.id',101,false,false,offset),
   rows(env,`WITH recent AS (SELECT t.id,t.original_id,t.producer_id,${producerNameSQL()} name,p.image_version,
    count(*) OVER(PARTITION BY t.original_id) cover_count,
    row_number() OVER(PARTITION BY t.original_id ORDER BY t.created DESC,t.id) position
    FROM tracks t JOIN producers p ON p.id=t.producer_id WHERE t.kind='cover' AND ${VISIBLE()}
    AND EXISTS(SELECT 1 FROM tracks original WHERE original.id=t.original_id AND ${SINGABLE('original')})
    ${blocked.length?'AND t.user_id NOT IN ('+blocked.map(()=>'?').join(',')+')':''})
    SELECT * FROM recent WHERE position<=3 LIMIT 300`,...blocked),
   trackList(env,`${VISIBLE()} AND t.kind='cover'`,[],'t.created DESC',8)
  ]);
  return json({tracks:tracks.slice(0,100).map(t=>{const previews=participants.filter(p=>p.original_id===t.id);return {...t,covers:previews[0]?.cover_count||0,cover_participants:previews};}),recent_covers,nextOffset:tracks.length>100?offset+100:null});
 }
 let s=path.match(/^\/api\/karaoke\/([\w-]+)$/);
 if(s&&req.method==='GET'){
  requireUser(user);
  const track=(await trackList(env,`t.id=? AND ${VISIBLE()} AND ${SINGABLE()}`,[s[1]]))[0];if(!track)fail(404,'부를 수 있는 곡을 찾을 수 없습니다.');
  const job=await one(env,'SELECT words,active_media FROM karaoke_jobs WHERE track_id=?',track.id);
  const version=job.active_media?JSON.parse(job.active_media).v:'legacy';
  return json({track,words:JSON.parse(job.words||'[]'),mr_version:version,mr:`/media/${track.id}/mr?version=${encodeURIComponent(version)}`});
 }
 s=path.match(/^\/media\/([\w-]+)\/mr$/);
 if(s&&['GET','HEAD'].includes(req.method)){
  requireUser(user);
  if(!await one(env,`SELECT t.id FROM tracks t WHERE t.id=? AND ${VISIBLE()} AND ${eligibleKaraokeTrack('t')}`,s[1]))fail(404,'노래방 MR을 찾을 수 없습니다.');
  return currentKaraokeResponse(req,env,s[1]);
 }
 return null;
}

export async function karaokeRoute(req,env,path,user){
 const sing=await singRoute(req,env,path,user);if(sing)return sing;
 const m=path.match(/^\/api\/studio\/tracks\/([\w-]+)\/karaoke(\/mr(?:\/check)?)?$/);if(!m)return null;
 requireUser(user);
 const stamp=req.method==='PUT'?`,CASE WHEN status IN ('uploading','queued','processing') THEN ${sourceStampSQL('t',true)} ELSE ${sourceStampSQL('t')} END expected_source`:'';
 const track=await one(env,`SELECT t.*, ${karaokeLyricsReadySQL('t')} lyrics_ready${stamp} FROM tracks t WHERE t.id=? AND t.user_id=? AND t.status!='deleted'`,m[1],user.id);
 if(!track)fail(404,'내 음원을 찾을 수 없습니다.');
 const method=req.method;
 if(!m[2]&&method==='GET')return json({karaoke:await karaokeStatus(env,track.id),lyrics_ready:!!track.lyrics_ready});
 if(m[2]==='/mr'&&['GET','HEAD'].includes(method)){
  if(!track.karaoke_at||!track.rights_accepted||track.kind!=='original'||!['published','hidden'].includes(track.status))fail(404,'노래방 MR을 찾을 수 없습니다.');
  return currentKaraokeResponse(req,env,track.id);
 }
 if(!track.karaoke_at||track.kind!=='original'||!track.rights_accepted)fail(409,'노래방 MR 제공에 먼저 동의해 주세요.');
 if(!track.lyrics_ready)fail(409,lyricsRequired);
 const firstUpload=m[2]==='/mr'&&method==='PUT'&&['uploading','queued','processing'].includes(track.status);
 if(!firstUpload&&!['published','hidden'].includes(track.status))fail(409,'음원 변환이 끝난 뒤 반주를 등록할 수 있습니다.');
 if(m[2]==='/mr/check'&&method==='POST'){
  await rate(env,'karaoke-check:'+user.id,15,600);
  await checkKaraokeMedia(env,track.id,(await req.json()).version);
  return json({karaoke:await karaokeStatus(env,track.id)});
 }
 const k=await karaokeStatus(env,track.id);
 if(!m[2]&&method==='POST'){
  const {version}=await req.json().catch(()=>({}));if(version!==undefined&&version!==(k?.job_id||''))fail(409,'반주 작업이 변경됐습니다. 현재 상태를 확인해 주세요.');
  if(k?.state==='failed'||k?.playback_error){await rate(env,'karaoke:'+user.id,10,86400);if(!await retryFailedKaraoke(env,track.id,k.job_id))fail(409,'재시도할 수 있는 반주 작업을 확인해 주세요.');}
  else if(!k||k.state==='cancelled'){await rate(env,'karaoke:'+user.id,10,86400);const writes=await karaokeQueue(env,track,{mr:'auto'});if(writes.length)await env.DB.batch(writes);}
  return json({karaoke:await karaokeStatus(env,track.id)},202);
 }
 if(m[2]!=='/mr'||method!=='PUT')fail(405,AifectMessages.unsupportedRequest);
 const params=new URL(req.url).searchParams,ext=params.get('ext'),bytes=Number(req.headers.get('content-length'));
 if(!MR_TYPES.includes(ext))fail(400,'반주 파일은 WAV·FLAC·MP3만 올릴 수 있습니다.');
 if(!Number.isSafeInteger(bytes)||bytes<=0||bytes>MAX_AUDIO)fail(413,'반주 파일은 80MB 이하여야 합니다.');
 if(!firstUpload&&(track.duration<=0||track.duration>KARAOKE_MAX_SECONDS))fail(409,'노래방 MR은 10분 이하 곡만 등록할 수 있습니다.');
 const expected=params.get('version')??k?.job_id??'';
 if(expected!==(k?.job_id||''))fail(409,'다른 기기에서 반주를 변경했습니다. 현재 반주를 다시 확인해 주세요.');
 await rate(env,'karaoke:'+user.id,10,86400);
 const input=id(),name=(params.get('name')||'').split(/[\\/]/).pop().slice(0,180);
 const key=inputKey(track.id,{input},ext);
 await queuedCleanup(env,track.id,key).run();
 if(!await one(env,`SELECT t.id FROM tracks t WHERE t.id=? AND t.user_id=? AND t.kind='original' AND t.rights_accepted>0 AND t.karaoke_at>0
  AND t.status IN (${firstUpload?"'uploading','queued','processing'":"'published','hidden'"}) AND ${karaokeLyricsReadySQL('t')} AND ${sourceStampSQL('t',firstUpload)}=?`,track.id,user.id,track.expected_source))fail(409,lyricsRequired);
 let accepted=false;
 try{
  await put(env,key,req,MAX_AUDIO,'application/octet-stream');
  if(req.signal.aborted)fail(409,'반주 등록을 취소했습니다.');
  for(let i=0;i<2;i++){
   const writes=await karaokeQueue(env,track,{mr:'upload',ext,bytes,input,name,expectedJobId:expected});
   if(writes.length&&(await env.DB.batch(writes))[0]?.meta?.changes){
    accepted=true;
    return json({karaoke:await karaokeStatus(env,track.id)},202);
   }
  }
  fail(409,'곡이나 반주가 변경되었습니다. 입력을 유지한 채 현재 상태를 다시 확인해 주세요.');
 }finally{
  if(!accepted)await env.BUCKET.delete?.(key).catch(()=>{});
 }
}

const FAIL_REASONS={
 duration_mismatch:'올린 반주 파일의 재생시간이 원곡과 다릅니다. 원곡과 길이가 같은 반주를 올려 주세요.',
 unreadable:'반주 파일을 읽지 못했습니다. WAV·FLAC·MP3 파일인지 확인해 주세요.',
 silent:'반주 파일에서 소리를 확인하지 못했습니다. 무음이 아닌 파일을 올려 주세요.',
 invalid_output:'생성된 반주 파일의 형식 또는 재생시간을 확인하지 못했습니다.'
};
const leaseGuard=`id=? AND lease_token=? AND state='processing' AND lease_until>? AND EXISTS(
 SELECT 1 FROM tracks t WHERE t.id=karaoke_jobs.track_id AND ${eligibleKaraokeTrack('t')} AND ${sameKaraokeAudioSQL('t','karaoke_jobs')} AND karaoke_jobs.source_stamp=${sourceStampSQL('t')})`;
async function requireLease(env,job){
 if(!await one(env,`SELECT id FROM karaoke_jobs WHERE ${leaseGuard}`,job.id,job.lease_token,now()))fail(409,'노래방 작업이 변경되었거나 만료됐습니다.');
}
async function retireFailed(env,job,reason,expired=false){
 const pending=queueMedia(job),a=activeMedia(job),explicit=Object.hasOwn(FAIL_REASONS,reason||'');
 const technical=FAIL_REASONS[reason]||'노래방 작업을 완료하지 못했습니다. 잠시 뒤 다시 시도해 주세요.';
 const transient=!explicit&&job.attempts<3;
 const uploadFailure=pending?.source==='upload'&&!transient;
 const fallback=uploadFailure&&!a;
 const next=fallback?{source:'auto'}:pending&&explicit&&reason!=='invalid_output'?{...pending,permanent:true}:pending;
 if(next?.permanent)delete next.input;
 const state=transient||fallback?'queued':'failed';
 const failed=uploadFailure?JSON.stringify({id:job.id,error:technical}):job.upload_failure;
 const guard=expired?`id=? AND lease_token=? AND state='processing' AND lease_until<? AND EXISTS(
  SELECT 1 FROM tracks t WHERE t.id=karaoke_jobs.track_id AND ${eligibleKaraokeTrack('t')} AND ${sameKaraokeSourceSQL('t','karaoke_jobs')})`:leaseGuard;
 const change=query(env,`UPDATE karaoke_jobs SET id=?,state=CASE WHEN ?='queued' AND NOT EXISTS(SELECT 1 FROM tracks t WHERE t.id=karaoke_jobs.track_id AND ${karaokeLyricsReadySQL('t')}) THEN 'failed' ELSE ? END,
  mr_source=?,pending_media=?,build_version='',attempts=?,lease_token=NULL,lease_until=0,error=?,upload_failure=?,updated=?
 WHERE ${guard} RETURNING id`,fallback?id():job.id,state,state,next?.source||job.mr_source,next?JSON.stringify(next):'',fallback?0:job.attempts,transient?null:technical,failed,now(),job.id,job.lease_token,now());
 const writes=[change];
 if(!transient)writes.push(karaokeErrorAudit(env,job.track_id,job.id,uploadFailure?'upload':pending?'generate':'words',technical));
 const result=await env.DB.batch(writes);
 if(!result[0]?.results?.length&&!expired)fail(409,'노래방 작업이 변경되었습니다.');
}
export async function karaokeInternalRoute(req,env,path){
 if(!path.startsWith('/internal/karaoke/'))return null;
 const repair=await karaokeRepairRoute(req,env,path);if(repair)return repair;
 if(path==='/internal/karaoke/claim'&&req.method==='POST'){
  const at=now();
  await cancelKaraoke(env,`state IN ('queued','processing') AND ${lyricsRemoved}`).run();
  const valid=t=>`${t}.kind='original' AND ${t}.status!='deleted' AND ${t}.karaoke_at>0 AND ${t}.rights_accepted>0`;
  const matches=k=>`(${valid('t')} AND ${sameKaraokeSourceSQL('t',k)} AND ${sameKaraokeAudioSQL('t',k)})`;
  const exceptional=await one(env,`SELECT k.*,${matches('k')} same_source,${sameKaraokeAudioSQL('t','k')} same_audio,
   (${eligibleTrack('t')} AND ${karaokeLyricsReadySQL('t')} AND t.duration>0 AND t.duration<=?) eligible
   FROM karaoke_jobs k JOIN tracks t ON t.id=k.track_id WHERE k.state IN ('queued','processing') AND
   (NOT ${matches('k')} OR (k.state='processing' AND k.lease_until<? AND k.attempts>=3 AND ${eligibleKaraokeTrack('t')})) ORDER BY k.lease_until LIMIT 1`,KARAOKE_MAX_SECONDS,at);
  if(exceptional){
   if(exceptional.same_source)await retireFailed(env,exceptional,null,true);
   else{
    // A restart may see a new owner, source or consent. Never attach an earlier creator upload to it.
    const active=exceptional.same_audio?activeMedia(exceptional):null,generate=!active&&!!exceptional.eligible;
    await run(env,`UPDATE karaoke_jobs SET id=?,state=CASE WHEN ?='queued' AND NOT EXISTS(SELECT 1 FROM tracks t WHERE t.id=karaoke_jobs.track_id AND ${eligibleTrack('t')} AND ${karaokeLyricsReadySQL('t')}) THEN 'cancelled' ELSE ? END,
     mr_source=?,pending_media=?,mr_ready=?,vocals_ready=?,active_media=?,build_version='',source_stamp='',lease_token=NULL,lease_until=0,
     attempts=0,error=NULL,upload_failure='',updated=? WHERE track_id=? AND id=? AND source_stamp=? AND state=? AND EXISTS(
     SELECT 1 FROM tracks t WHERE t.id=karaoke_jobs.track_id AND NOT ${matches('karaoke_jobs')})`,
     id(),generate?'queued':'cancelled',active?'ready':generate?'queued':'cancelled',active?.source||'auto',generate?'{"source":"auto"}':'',active?1:0,active?.vocals?1:0,active?JSON.stringify(active):'',at,exceptional.track_id,exceptional.id,exceptional.source_stamp,exceptional.state);
   }
  }
  const job=await query(env,`UPDATE karaoke_jobs SET state='processing',lease_until=?,lease_token=?,build_version=?,
   source_stamp=(SELECT ${sourceStampSQL('t')} FROM tracks t WHERE t.id=karaoke_jobs.track_id),attempts=attempts+1,updated=? WHERE track_id=(
   SELECT k.track_id FROM karaoke_jobs k JOIN tracks t ON t.id=k.track_id WHERE (k.state='queued' OR (k.state='processing' AND k.lease_until<?)) AND k.attempts<3 AND ${eligibleTrack('t')} AND ${karaokeLyricsReadySQL('t')} AND ${sameKaraokeSourceSQL('t','k')} AND ${sameKaraokeAudioSQL('t','k')} AND t.duration>0 AND t.duration<=?
    AND NOT EXISTS(SELECT 1 FROM karaoke_jobs busy WHERE busy.state='processing' AND busy.lease_until>=?)
   ORDER BY k.updated,k.track_id LIMIT 1)
   RETURNING *, (SELECT duration FROM tracks WHERE tracks.id=karaoke_jobs.track_id) duration`,at+3600,id(),id(),at,at,KARAOKE_MAX_SECONDS,at).first();
  if(!job){
   const receipt=await one(env,`SELECT a.id,a.target FROM admin_audit a WHERE a.id GLOB 'karaoke:enqueue-pending:*' AND NOT EXISTS(
    SELECT 1 FROM lyric_jobs l WHERE l.track_id=a.target AND l.state IN ('queued','processing','ready')) ORDER BY a.id LIMIT 1`);
   if(receipt){
    const track=await one(env,`SELECT t.* FROM tracks t WHERE t.id=? AND ${eligibleTrack('t')} AND ${karaokeLyricsReadySQL('t')}`,receipt.target);
    const writes=track?await karaokeQueue(env,track):[];
    await env.DB.batch([...writes,query(env,"UPDATE admin_audit SET id=?,action='karaoke:enqueue-recovered' WHERE id=? AND (NOT EXISTS(SELECT 1 FROM tracks t WHERE t.id=? AND "+eligibleKaraokeTrack('t')+") OR EXISTS(SELECT 1 FROM karaoke_jobs WHERE track_id=?))",'karaoke:enqueue-recovered:'+receipt.target,receipt.id,receipt.target,receipt.target)]);
   }
   return json({job:null});
  }
  const pending=queueMedia(job),a=activeMedia(job);
  return json({job:{id:job.id,track_id:job.track_id,mr_source:pending?.source||a?.source||job.mr_source,mr_ext:job.mr_ext,
   mr_ready:pending?0:1,vocals_ready:a?.vocals?1:0,lyrics_text:pending?.keepWords?'':job.lyrics_text,language:job.language,lease_token:job.lease_token,duration:job.duration}});
 }
 const m=path.match(/^\/internal\/karaoke\/([\w-]+)\/(lease|audio|vocals|mr-source|mr|finish|fail)$/);if(!m)fail(404,'작업 경로를 찾을 수 없습니다.');
 const token=req.headers.get('x-job-token')||'',at=now();
 if(m[2]==='lease'&&req.method==='GET'){
  await requireLease(env,{id:m[1],lease_token:token});
  return new Response(null,{status:204,headers:{'cache-control':'no-store'}});
 }
 // Adopt an already-running worker from the previous release without allowing a write to the live file name.
 let job=await one(env,`SELECT k.*,t.duration,t.lyrics_mode,t.lyrics,${sourceStampSQL('t')} current_stamp,${audioStampSQL('t')} audio_stamp FROM karaoke_jobs k JOIN tracks t ON t.id=k.track_id WHERE k.id=? AND k.lease_token=? AND k.lease_until>? AND k.state='processing' AND ${eligibleKaraokeTrack('t')} AND ${sameKaraokeAudioSQL('t','k')}`,m[1],token,at);
 if(job&&!job.source_stamp&&!job.build_version){
  const version=job.mr_ready&&!job.active_media&&!job.pending_media?'legacy':id();
  await run(env,`UPDATE karaoke_jobs SET source_stamp=?,build_version=? WHERE id=? AND lease_token=? AND state='processing' AND lease_until>? AND source_stamp='' AND build_version='' AND EXISTS(SELECT 1 FROM tracks t WHERE t.id=karaoke_jobs.track_id AND ${eligibleKaraokeTrack('t')} AND ${sourceStampSQL('t')}=?)`,job.current_stamp,version,job.id,token,now(),job.current_stamp);
  job=await one(env,`SELECT k.*,t.duration,t.lyrics_mode,t.lyrics,${sourceStampSQL('t')} current_stamp,${audioStampSQL('t')} audio_stamp FROM karaoke_jobs k JOIN tracks t ON t.id=k.track_id WHERE k.id=? AND k.lease_token=? AND k.lease_until>? AND k.state='processing' AND ${eligibleKaraokeTrack('t')} AND ${sameKaraokeAudioSQL('t','k')}`,m[1],token,at);
 }
 if(!job||job.source_stamp!==job.current_stamp)fail(409,'노래방 작업이 변경되었거나 만료됐습니다.');
 const action=m[2],method=req.method,pending=queueMedia(job);
 const a=activeMedia(job)||(job.mr_ready&&job.build_version==='legacy'?{v:'legacy',source:job.mr_source,name:'',bytes:job.mr_bytes,vocals:job.vocals_ready?'legacy':''}:null);
 if(method==='GET'){
  if(action==='mr-source'&&pending?.source!=='upload')fail(404,'직접 등록한 반주 원본이 없습니다.');
  if(action==='vocals'&&!a?.vocals)fail(404,'분리한 보컬 파일이 없습니다.');
  const source={audio:`stream/${job.track_id}.m4a`,vocals:mediaKey(job.track_id,a?.vocals||'legacy','vocals'),'mr-source':inputKey(job.track_id,pending,job.mr_ext)}[action];
  if(!source)fail(405,AifectMessages.unsupportedRequest);
  return objectResponse(req,env,source,'application/octet-stream');
 }
 if(method==='PUT'&&['mr','vocals'].includes(action)){
  if(!pending)fail(409,'현재 반주를 다시 생성하지 않습니다.');
  const key=mediaKey(job.track_id,job.build_version,action);
  await queuedCleanup(env,job.track_id,key).run();
  await requireLease(env,job);
  await put(env,key,req,MAX_AUDIO,'audio/mp4');
  try{await requireLease(env,job);}catch(error){
   if(error.status===409&&!await one(env,`SELECT id FROM karaoke_jobs WHERE track_id=? AND
    ? IN (json_extract(NULLIF(active_media,''),'$.v'),json_extract(NULLIF(active_media,''),'$.vocals'))`,job.track_id,job.build_version))await env.BUCKET.delete?.(key).catch(()=>{});
   throw error;
  }
  return json({ok:true});
 }
 if(action==='finish'&&method==='POST'){
  if(Number(req.headers.get('content-length')||0)>262144)fail(413,'결과가 너무 큽니다.');
  const body=await req.json();
  const version=pending?job.build_version:a?.v;
  if(!version)fail(409,'완료한 반주 파일이 없습니다.');
  const mrKey=mediaKey(job.track_id,version);
  const mr=pending?await probeKaraokeObject(env,mrKey,job.duration,pending.source):await env.BUCKET.head(mrKey);
  if(!mr||mr.error==='missing')fail(409,'노래방 MR 파일이 누락됐습니다.');
  if(mr.error){
   const reason=pending?.source==='upload'?mr.error:'invalid_output';
   await retireFailed(env,job,reason);
   fail(422,FAIL_REASONS[reason]);
  }
  let vocals=a?.vocals||'';
  if(pending?.source==='auto'&&(await env.BUCKET.head(mediaKey(job.track_id,version,'vocals')))?.size)vocals=version;
  const currentLyrics=karaokeLyrics(job),same=currentLyrics===job.lyrics_text&&!pending?.changedDuringBuild;
  let words=JSON.stringify(karaokeLineTimings(job)),wordsState=currentLyrics?'attention':'none';
  if(currentLyrics&&same){
   if(pending?.keepWords){words=job.words||words;wordsState=job.words_state;}
   else if(Array.isArray(body.words)){try{words=karaokeWords(currentLyrics,body.words,job.duration);wordsState=body.needs_attention===true?'attention':'ready';}catch(e){fail(400,e.message);}}
  }
  const active={...(pending?{v:version,source:pending.source,name:pending.name||'',bytes:pending.bytes||mr.size,vocals}:a),audio_stamp:job.audio_stamp};
  const redoWords=!!currentLyrics&&!same;
  const writes=[query(env,`UPDATE karaoke_jobs SET state=CASE WHEN ? AND EXISTS(SELECT 1 FROM tracks t WHERE t.id=karaoke_jobs.track_id AND ${karaokeLyricsReadySQL('t')}) THEN 'queued' ELSE 'ready' END,
   attempts=CASE WHEN ? THEN 0 ELSE attempts END,mr_ready=1,vocals_ready=?,active_media=?,pending_media='',build_version='',source_stamp='',playback_error='',
   upload_failure=CASE WHEN ? THEN '' ELSE upload_failure END,lyrics_text=?,words=?,words_state=?,error=NULL,lease_until=0,lease_token=NULL,updated=?
   WHERE ${leaseGuard} AND EXISTS(SELECT 1 FROM tracks t WHERE t.id=karaoke_jobs.track_id AND t.lyrics=? AND t.lyrics_mode=?) RETURNING id`,
   redoWords?1:0,redoWords?1:0,vocals?1:0,JSON.stringify(active),pending?.source==='upload'?1:0,currentLyrics,words,wordsState,now(),job.id,token,now(),job.lyrics,job.lyrics_mode)];
  // Guard every cleanup write by this exact completed job. Drafts pre-dating immutable versions still refer to the fixed legacy MR.
  const done="EXISTS(SELECT 1 FROM karaoke_jobs WHERE track_id=? AND id=? AND state IN ('ready','queued') AND active_media=?)";
  const doneArgs=[job.track_id,job.id,JSON.stringify(active)];
  if(a&&a.v!==version){
   writes.push(query(env,`INSERT INTO karaoke_file_cleanup(object_key,track_id,expire_at,retired) SELECT ?,?,?,1 WHERE ${done}
   ON CONFLICT(object_key) DO UPDATE SET expire_at=MAX(expire_at,excluded.expire_at),retired=1`,mediaKey(job.track_id,a.v),job.track_id,a.v==='legacy'?Number.MAX_SAFE_INTEGER:now()+8*3600,...doneArgs));
  }
  if(a?.vocals&&a.vocals!==vocals&&a.vocals!=='legacy'){
   writes.push(query(env,`INSERT OR IGNORE INTO karaoke_file_cleanup(object_key,track_id,expire_at) SELECT ?,?,? WHERE ${done}`,mediaKey(job.track_id,a.vocals,'vocals'),job.track_id,now(),...doneArgs));
  }
  writes.push(query(env,`DELETE FROM karaoke_file_cleanup WHERE object_key IN (?,?) AND ${done}`,mrKey,mediaKey(job.track_id,vocals||'legacy','vocals'),...doneArgs));
  if(pending?.input)writes.push(query(env,`UPDATE karaoke_file_cleanup SET expire_at=? WHERE object_key=? AND ${done}`,now(),inputKey(job.track_id,pending,job.mr_ext),...doneArgs));
  const result=await env.DB.batch(writes);
  if(!result[0]?.results?.length)fail(409,'노래방 작업이 변경됐습니다.');
  return json({ok:true});
 }
 if(action==='fail'&&method==='POST'){
  const reason=(await req.json().catch(()=>({}))).reason;
  await retireFailed(env,job,reason);
  return json({ok:true});
 }
 fail(405,AifectMessages.unsupportedRequest);
}
