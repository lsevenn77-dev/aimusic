import {duetHoldSQL,withdrawalReason} from './collaboration-withdrawal.js';
import {readCoverEdit} from './cover-edit.js';
import {MIN_COVER_SECONDS,MAX_COVER_SECONDS} from '../shared/recording-window.js';
import * as AifectMessages from '../shared/system-messages.js';
import {trackArtworkSQL} from './track-artwork.js';
import {productionCreditFields} from '../shared/production-credits.js';
import {queueClassification,resolveClassificationFields} from './music-classification.js';
import {nickname,nicknameBatch} from './nicknames.js';
import {chooseArtist,namedArtistSQL,artistSelectionGuard} from './artist-identity.js';
import {isPremium} from './membership.js';
import {uploadQuotaQuery,uploadQuotaResult,requireUploadQuota,completeUpload} from './upload-limits.js';
import {parseList,validGenre,validClassificationLabel,canonicalMood,moodName,trackClassification} from '../shared/genres.js';
import {one,rows,run,query,now,id,fail,str,json,rate} from './db.js';
import {requireUser,hash} from './auth.js';
import {trackBlockScope} from './block-policy.js';
import {published,GENRES,VISIBLE} from './catalog.js';
import {storeImage} from './images.js';
import {replaceStoredPNG} from './image-maintenance.js';
import {libraryTransaction} from './library-transactions.js';
import {commercialUseValue,studioRoute} from './studio.js';
import {uploadPromoWrites} from './promo-consent.js';
import {lyricsFields} from './lyrics.js';
import {alignmentInternalRoute,alignmentWrite} from './alignment.js';
import {dubbingSoundInternalRoute} from './dubbing-sound.js';
import {dubbingFinalInternalRoute} from './dubbing-final.js';
import {dubbingGenerationInternalRoute} from './dubbing-generation.js';
import {KARAOKE_TERMS_VERSION,ORIGINAL_UPLOAD_TERMS_VERSION} from '../shared/site-info.js';
import {MAX_AUDIO,put,objectResponse,imageCacheControl,parseRange,originalKey} from './storage.js';
import {originalArchiveRoute} from './original-archives.js';
import {premiumAudio,premiumAudioRoute} from './premium-audio.js';
import {premiumGrantInternalRoute} from './premium-grant.js';
import {karaokeQueue,karaokeInternalRoute} from './karaoke.js';
import {invalidateUnstampedKaraoke} from './karaoke-media.js';
import {hasKaraokeLyricsSQL,karaokeLyricsReadySQL} from './karaoke-eligibility.js';
import {closeDeletedContentReports} from './deleted-content-reports.js';
import {coverCompressionInternal} from './cover-compression.js';
import {playbackTransport,playbackTransportViewer} from './playback-transport.js';
// Released clients still show the previous AI-only wording. It grants the same
// rights for AI tracks, but must not be recorded as the current consent.
const AI_ONLY_UPLOAD_TERMS_VERSION = '2026-11-02.1';
export {parseRange};
export async function listener(req,user){return user?.id||await hash((req.headers.get('cf-connecting-ip')||'local')+'|'+(req.headers.get('user-agent')||'')+'|'+new Date().toISOString().slice(0,10));}
const similarPlayable=()=>`t.kind='original' AND ${VISIBLE()} AND t.duration>0
 AND EXISTS(SELECT 1 FROM users u WHERE u.id=t.user_id AND u.provider!='deleted')`;
const playbackSource=(tid,high,user)=>`/media/${tid}/${high?'premium':user?'stream':'preview'}`;
const similarKey=value=>value.normalize('NFKC').trim().toLowerCase();
function similarIds(value,max){return [...new Set((value||'').split(',').filter(id=>/^[\w-]{1,80}$/.test(id)))].slice(0,max);}
async function relatedPlayback(req,env,tid,user){
 const source=await published(env,tid),url=new URL(req.url);
 const {genres,moods}=trackClassification(source);
 const tags=[...new Set(source.tags.split(',').map(similarKey).filter(Boolean))];
 const knownMoods=new Set([...moods,...tags.map(canonicalMood).filter(mood=>moodName(mood)!==mood)].map(canonicalMood).filter(Boolean));
 const moodTerms=[...knownMoods].map(id=>({id:similarKey(id),label:similarKey(moodName(id))}));
 const moodTags=new Set(moodTerms.flatMap(({id,label})=>[id,label]));
 const recent=similarIds(url.searchParams.get('recent'),20),passed=similarIds(url.searchParams.get('exclude'),200);
 const block=trackBlockScope(env);
 const candidates=await rows(env,`WITH scored AS (
  SELECT t.id, t.created,
   (t.id IN (SELECT value FROM json_each(?))) recent,
   COALESCE((SELECT avg(CASE WHEN term.value=lower(trim(t.genre)) OR EXISTS(
    SELECT 1 FROM json_each(t.genres_json) g WHERE lower(trim(g.value))=term.value) THEN 1.0 ELSE 0 END)
     FROM json_each(?) term),0)*45 +
   COALESCE((SELECT avg(CASE WHEN EXISTS(SELECT 1 FROM json_each(t.moods_json) m
    WHERE lower(trim(m.value)) IN (term.value->>'id',term.value->>'label')) OR EXISTS(
    SELECT 1 FROM json_each('['||replace(json_quote(t.tags),',','","')||']') tag
    WHERE lower(trim(tag.value)) IN (term.value->>'id',term.value->>'label')) THEN 1.0 ELSE 0 END)
     FROM json_each(?) term),0)*35 +
   COALESCE((SELECT avg(CASE WHEN EXISTS(SELECT 1 FROM json_each('['||replace(json_quote(t.tags),',','","')||']') tag
    WHERE lower(trim(tag.value))=term.value) THEN 1.0 ELSE 0 END) FROM json_each(?) term),0)*20 score
  FROM tracks t WHERE ${similarPlayable()} AND t.id!=? AND t.id NOT IN (SELECT value FROM json_each(?))${block.sql}
 ), tiers AS (
  SELECT *,recent*2+(score=0) tier FROM scored
 ), ranked AS (
  SELECT id,tier,ROW_NUMBER() OVER(PARTITION BY tier ORDER BY score DESC,created DESC,id) position FROM tiers
 ) SELECT id FROM ranked WHERE position<=20 ORDER BY tier,random()`,
 JSON.stringify(recent),JSON.stringify([...new Set(genres.map(similarKey).filter(Boolean))]),JSON.stringify(moodTerms),
 JSON.stringify(tags.filter(tag=>!moodTags.has(tag))),tid,JSON.stringify(passed),...block.args);
 for(const candidate of candidates){
  const high=await premiumAudio(env,candidate,user);
  if(high||await env.BUCKET.head(`${user?'stream':'preview'}/${candidate.id}.m4a`))
   return json({next:{id:candidate.id,src:playbackSource(candidate.id,high,user)}});
 }
 return json({next:null});
}
const studioStateFields=`j.state alignment_state,k.state mr_job_state,k.mr_ready,
 COALESCE((SELECT group_concat(v.issue) FROM studio_processing_issues v WHERE v.track_id=t.id AND v.waiting=0
  AND (v.issue IN ('registration','lyrics') OR k.track_id IS NOT NULL)),'') processing_issues`;
const studioStateJoins=`LEFT JOIN lyric_jobs j ON j.track_id=t.id AND j.state!='cancelled' LEFT JOIN karaoke_jobs k ON k.track_id=t.id AND ${hasKaraokeLyricsSQL('t')}`;
export async function mediaRoute(req,env,path,user){
 const method=req.method;
 const download=path.match(/^\/api\/covers\/([\w-]+)\/download$/);
 if(download&&['GET','HEAD'].includes(method)){
  requireUser(user);
  const t=await published(env,download[1]);if(t.kind!=='cover'||t.user_id!==user.id)fail(403,'본인이 녹음한 커버만 저장할 수 있습니다. 다른 사람의 음악은 다운로드할 수 없습니다.');
  if(t.original_ext==='mp3'){
   const r=await objectResponse(req,env,originalKey(t),'audio/mpeg'),h=new Headers(r.headers);h.set('content-disposition',`attachment; filename="AIFECT-cover.mp3"; filename*=UTF-8''${encodeURIComponent(t.title+'.mp3')}`);return new Response(r.body,{status:r.status,headers:h});
  }
  const high=await premiumAudio(env,t,user),r=await objectResponse(req,env,high?.output_key||`stream/${t.id}.m4a`,'audio/mp4');
  const h=new Headers(r.headers);h.set('content-disposition',`attachment; filename="AIFECT-cover.m4a"; filename*=UTF-8''${encodeURIComponent(t.title+'.m4a')}`);
  return new Response(r.body,{status:r.status,headers:h});
 }
 const studio=await studioRoute(req,env,path,user);if(studio)return studio;
 if(path==='/api/studio/processing'&&method==='GET'){
  requireUser(user);const ids=(new URL(req.url).searchParams.get('ids')||'').split(',');
  if(ids.length>30||ids.some(key=>!/^[-\w]{1,128}$/.test(key)))fail(400,'확인할 작품을 선택해 주세요.');
  return json({tracks:await rows(env,`SELECT t.id,t.status,t.lyrics_mode,${studioStateFields} FROM tracks t ${studioStateJoins}
   WHERE t.user_id=? AND t.status!='deleted' AND t.id IN (SELECT value FROM json_each(?))`,user.id,JSON.stringify(ids))});
 }
 if(path==='/api/studio'&&method==='GET'){
  requireUser(user);
  const offset=Number(new URL(req.url).searchParams.get('offset')||0);
  if(!Number.isSafeInteger(offset)||offset<0)fail(400,'작품 목록 위치가 올바르지 않습니다.');
  const at=now(),[producer,artists,quota,count,tracks]=await env.DB.batch([
   query(env,'SELECT * FROM producers WHERE user_id=?',user.id),
   query(env,`SELECT a.* FROM artists a JOIN producers p ON a.producer_id=p.id WHERE p.user_id=? AND ${namedArtistSQL()}`,user.id),
   uploadQuotaQuery(env,user,at),
   query(env,"SELECT COUNT(*) AS total FROM tracks WHERE user_id=? AND status!='deleted'",user.id),
   query(env,`SELECT t.id,t.title,t.status,t.error,t.created,t.duration,t.genre,t.genres_json,t.moods_json,t.lyrics_mode,t.classification_source,(SELECT state FROM music_classification_jobs WHERE track_id=t.id) classification_state,${trackArtworkSQL()},t.producer_id,p.image_version producer_image_version,t.artist_id,t.kind,t.original_id,t.performance_mode,t.cover_mode,t.duet_parent_id,t.duet_part,t.duet_open,o.title original_title,o.has_cover original_has_cover,o.cover_version original_cover_version,k.playback_error,k.upload_failure,
    CASE WHEN t.kind='original' THEN (SELECT count(DISTINCT listener||day) FROM listens l WHERE l.track_id=t.id AND l.qualified=1) END plays,
    ${studioStateFields} FROM tracks t LEFT JOIN producers p ON p.id=t.producer_id LEFT JOIN tracks o ON o.id=t.original_id ${studioStateJoins} WHERE t.user_id=? AND t.status!='deleted' ORDER BY t.created DESC,t.id DESC LIMIT 100 OFFSET ?`,user.id,offset)
  ]);
  return json({producer:producer.results[0]||null,artists:artists.results,upload_quota:uploadQuotaResult(user,quota.results[0].used,at),track_total:Number(count.results[0]?.total||0),tracks:tracks.results});
 }
 if(path==='/api/studio/profile'&&method==='PUT'){
  requireUser(user);const b=await req.json(),p=await one(env,'SELECT id FROM producers WHERE user_id=?',user.id),pid=p?.id||id();
  const name=str(b.name,60);await nicknameBatch(env,user.id,name,[p?query(env,'UPDATE producers SET name=?,bio=?,nickname_confirmed=1 WHERE id=?',name,str(b.bio||'',1000,false),p.id):query(env,'INSERT INTO producers(id,user_id,name,bio,created,nickname_confirmed) VALUES(?,?,?,?,?,1)',pid,user.id,name,str(b.bio||'',1000,false),now())]);
  return json({ok:true,id:pid});
 }
 if(path==='/api/uploads'&&method==='POST'){
  requireUser(user);const b=await req.json();
  let tid=id();
  if(b.request_id!==undefined){
   if(typeof b.request_id!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(b.request_id))fail(400,'등록 요청을 다시 시작해 주세요.');
   const digest=await hash('original-upload:'+user.id+':'+b.request_id);
   tid=digest.slice(0,32);
  }
  const existing=async()=>b.request_id&&await one(env,`SELECT t.id,t.status,t.producer_id,CASE WHEN ${namedArtistSQL()} THEN t.artist_id END artist_id FROM tracks t JOIN artists a ON a.id=t.artist_id WHERE t.id=? AND t.user_id=? AND t.kind='original'`,tid,user.id);
  const prior=await existing();
  if(prior){if(prior.status==='deleted')fail(409,'이미 삭제한 등록 요청입니다.');if(!b.resume||prior.status!=='uploading')return json(prior);}
  const commercialUse=commercialUseValue(b),promoWrites=uploadPromoWrites(env,user.id,tid,b);
  await rate(env,'upload-original:'+user.id,30,60);if(!prior)await requireUploadQuota(env,user);
  const title=str(b.title,120),producerName=str(b.producer,60),credit=productionCreditFields(b),tool=credit.ai_tool,lyricData=lyricsFields(b);
  const performance=b.performance_mode??'solo';if(!['solo','duet'].includes(performance))fail(400,'솔로 또는 듀엣을 선택해 주세요.');
  if(b.rights!==true)fail(400,'음원 권리 보유 확인이 필요합니다.');
  if(b.karaoke!==true)fail(400,'노래방 MR 제공과 커버 허락에 동의해야 업로드할 수 있습니다.');
  const termsVersion='upload_consent_version' in b?b.upload_consent_version:KARAOKE_TERMS_VERSION;
  if('upload_consent_version' in b && termsVersion!==ORIGINAL_UPLOAD_TERMS_VERSION &&
    !(termsVersion===AI_ONLY_UPLOAD_TERMS_VERSION && credit.is_ai===1)){
   fail(400,'현재 음원 이용허락 내용을 확인하고 다시 동의해 주세요.');
  }
  const manual=b.classification_mode==='manual';
  if(manual){
   const genreList=parseList(b.genres);
   if(!genreList.length||genreList.some(g=>typeof g!=='string'||!validClassificationLabel(g.trim())||g.trim()==='분석 대기'))fail(400,'등록 장르를 입력해 주세요.');
   b.genre=undefined;
  }
  const classification=await resolveClassificationFields(env,b);b.genre=classification.genres[0];
  if(!validGenre(b.genre)||!['wav','flac','mp3'].includes(b.extension)||!Number.isInteger(b.bytes)||b.bytes<100||b.bytes>MAX_AUDIO)fail(400,'지원하는 장르와 80MB 이하 WAV·FLAC·MP3 파일을 선택해 주세요.');
  let producer=await one(env,'SELECT * FROM producers WHERE user_id=?',user.id);
  if(!producer){producer={id:id()};await nicknameBatch(env,user.id,producerName,[query(env,'INSERT INTO producers(id,user_id,name,bio,created,nickname_confirmed) VALUES(?,?,?,?,?,1)',producer.id,user.id,producerName,str(b.producer_bio||'',1000,false),now())]);}
  const artist=await chooseArtist(env,producer.id,b,b.genre);
  const jobWrites=(lyricData.auto||prior)?await alignmentWrite(env,tid,user.id,lyricData,{},true):[];
 if(prior){
  const revision=b.expected_revision;
  if(!Number.isSafeInteger(revision))fail(409,'등록 정보가 변경되었습니다. 스튜디오에서 확인해 주세요.');
  const guard="EXISTS(SELECT 1 FROM tracks WHERE id=? AND user_id=? AND kind='original' AND status='uploading' AND classification_revision=? AND original_ext=? AND original_bytes=?)";
  const karaokeWrites=await karaokeQueue(env,{id:tid,kind:'original',status:'uploading',lyrics:lyricData.lyrics,lyrics_mode:lyricData.mode});
  await libraryTransaction(env,[[guard,[tid,user.id,revision,b.extension,b.bytes]],artistSelectionGuard(artist,producer.id)],[
   query(env,`UPDATE tracks SET artist_id=?,title=?,genre=?,tags=?,description=?,ai_tool=?,is_ai=?,participation=?,lyrics=?,lyrics_mode=?,lyrics_input=?,performance_mode=?,genres_json=?,moods_json=?,classification_source=?,allow_commercial_use=COALESCE(?,allow_commercial_use),classification_revision=classification_revision+1 WHERE id=?`,
    artist.id,title,b.genre,str(b.tags||'',300,false),str(b.description||'',4000,false),tool,credit.is_ai,str(b.participation||'',100,false),lyricData.lyrics,lyricData.mode,lyricData.input||'',performance,JSON.stringify(classification.genres),JSON.stringify(classification.moods),manual?'manual':'legacy',commercialUse,tid),...jobWrites,...karaokeWrites,...promoWrites]);
  return json({id:tid,artist_id:artist.selected?artist.id:null,producer_id:producer.id,revision:revision+1});
 }
  try{
   await libraryTransaction(env,[artistSelectionGuard(artist,producer.id)],[query(env,'INSERT INTO tracks(id,user_id,artist_id,producer_id,title,genre,tags,description,ai_tool,is_ai,participation,rights_accepted,original_ext,original_bytes,created,lyrics,lyrics_mode,karaoke_terms,karaoke_at,performance_mode,genres_json,moods_json,classification_source,lyrics_input,allow_commercial_use) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',tid,user.id,artist.id,producer.id,title,b.genre,str(b.tags||'',300,false),str(b.description||'',4000,false),tool,credit.is_ai,str(b.participation||'',100,false),now(),b.extension,b.bytes,now(),lyricData.lyrics,lyricData.mode,termsVersion,now(),performance,JSON.stringify(classification.genres),JSON.stringify(classification.moods),manual?'manual':'legacy',lyricData.input||'',commercialUse??0),...jobWrites,...promoWrites]);
  }catch(error){const duplicate=await existing();if(!duplicate||duplicate.status==='deleted')throw error;return json(duplicate);}
  return json({id:tid,artist_id:artist.selected?artist.id:null,producer_id:producer.id},201);
 }
 const removal=path.match(/^\/api\/uploads\/([\w-]+)$/);
 if(removal&&method==='DELETE'){
  requireUser(user);const track=await one(env,'SELECT id,status FROM tracks WHERE id=? AND user_id=?',removal[1],user.id);if(!track)fail(404,'내 업로드를 찾을 수 없습니다.');
  // Keep the ledger's track reference; deletion is irreversible through all publishing routes.
  await env.DB.batch([
   query(env,"UPDATE tracks SET uploaded_at=CASE WHEN status='uploading' AND uploaded_at=0 THEN -1 ELSE uploaded_at END,status='deleted',lease_token=NULL,lease_until=0,error=NULL WHERE id=? AND user_id=?",track.id,user.id),
   ...closeDeletedContentReports(env,'track','t.id=? AND t.user_id=?',[track.id,user.id],user.id,now()),
   query(env,'DELETE FROM lyric_jobs WHERE track_id=?',track.id),
   query(env,'DELETE FROM karaoke_jobs WHERE track_id=?',track.id)
  ]);return json({ok:true});
 }
 let m=path.match(/^\/api\/uploads\/([\w-]+)\/(audio|cover|duet-instrument|duet-partner|complete|retry|unpublish|karaoke)$/);
 if(m){
  requireUser(user);const t=await one(env,'SELECT * FROM tracks WHERE id=? AND user_id=?',m[1],user.id);if(!t)fail(404,'내 업로드를 찾을 수 없습니다.');
  if(t.status==='deleted')fail(404,'삭제된 곡입니다.');
  if(t.error===withdrawalReason)fail(409,withdrawalReason);
  const action=m[2];
  if(action==='karaoke'&&method==='POST'){
   if(t.kind==='cover')fail(400,'커버곡은 노래방 MR 대상이 아닙니다.');
   // Tracks uploaded before the clause existed opt in here; an existing consent keeps its original version and time.
   if((await req.json().catch(()=>({}))).accept!==true)fail(400,'노래방 MR 제공과 커버 허락에 동의해 주세요.');
   if(!t.karaoke_at){
    const at=now();await run(env,"UPDATE tracks SET karaoke_terms=?,karaoke_at=? WHERE id=? AND karaoke_at=0",KARAOKE_TERMS_VERSION,at,t.id);
    const writes=await karaokeQueue(env,{...t,karaoke_at:at,karaoke_terms:KARAOKE_TERMS_VERSION});if(writes.length)await env.DB.batch(writes);
   }
   return json({ok:true});
  }
  if(action==='unpublish'&&method==='POST'){if(!['published','hidden'].includes(t.status))fail(409,'공개한 곡만 비공개로 바꿀 수 있습니다.');const changed=await query(env,"UPDATE tracks SET status='hidden' WHERE id=? AND status IN ('published','hidden') RETURNING id",t.id).first();if(!changed)fail(409,'곡의 상태가 변경되었습니다. 목록을 새로 확인해 주세요.');return json({ok:true});}
  if(action==='retry'&&method==='POST'){
   if(t.status==='hidden'){
    // Hiding changes visibility only. Reuse the existing playable rendition, even if the source was archived.
    const restored=await query(env,`UPDATE tracks SET status='published' WHERE id=? AND user_id=? AND status='hidden' AND NOT ${duetHoldSQL('tracks')} RETURNING id`,t.id,user.id).first();
    if(!restored)fail(409,'곡의 상태가 변경되었습니다.');return json({ok:true,status:'published'});
   }
   if(t.status!=='failed'||!await env.BUCKET.head(originalKey(t)))fail(409,'다시 처리할 원본이 없습니다.');
   const retried=await query(env,"UPDATE tracks SET status='queued',error=NULL,attempts=0,lease_until=0 WHERE id=? AND user_id=? AND status='failed' RETURNING id",t.id,user.id).first();
   if(!retried)fail(409,'곡의 상태가 변경되었습니다.');return json({ok:true,status:'queued'});
  }
  if(t.status!=='uploading')fail(409,'이미 제출한 업로드입니다.');
  if(['duet-instrument','duet-partner'].includes(action)&&method==='PUT'){
   if(t.kind!=='cover'||t.cover_mode!=='duet'||!t.duet_open||t.duet_parent_id)fail(409,'듀엣 모집 녹음만 트랙을 저장할 수 있습니다.');
   await put(env,'karaoke/'+t.id+'/'+action+'.mp3',req,20*1024*1024,'audio/mpeg');return json({ok:true});
  }
  if(action==='audio'&&method==='PUT'){
   if(Number(req.headers.get('content-length'))!==t.original_bytes)fail(400,'원본 파일 용량이 일치하지 않습니다.');
   await put(env,`original/${t.id}.${t.original_ext}`,req,MAX_AUDIO,'application/octet-stream');return json({ok:true});
  }
  if(action==='cover'&&method==='PUT'){
   const image=await storeImage(req,env,'track',t.id);await run(env,'UPDATE tracks SET has_cover=1,cover_version=?,cover_type=? WHERE id=?',image.version,image.type,t.id);return json({ok:true,version:image.version});
  }
  if(action==='complete'&&method==='POST'){
   const original=await env.BUCKET.head(`original/${t.id}.${t.original_ext}`);if(original?.size!==t.original_bytes)fail(409,'음원 파일 업로드를 먼저 완료해 주세요.');
   if(t.kind==='original'&&!(t.has_cover&&t.cover_version)){
    const completion=await req.json().catch(()=>({}));
    if(completion?.require_cover===true||t.classification_source==='manual'&&t.classification_revision===0)fail(409,'커버 이미지 업로드를 먼저 완료해 주세요.');
   }
   await completeUpload(env,t,user);return json({ok:true,show_upload_ad:!isPremium(user)});
  }
 }
 m=path.match(/^\/media\/([\w-]+)\/(cover|preview|stream|premium)$/);
 if(m&&['GET','HEAD'].includes(method)){
  const kind=m[2];
  if(!user&&(kind==='stream'||kind==='premium')){
   const grant=new URL(req.url).searchParams.get('transport');
   if(grant)user=await playbackTransportViewer(req,env,path,grant);
  }
  const t=kind==='cover'?await one(env,`SELECT t.id,${VISIBLE()} visible,${trackArtworkSQL()},t.cover_type,o.cover_type original_cover_type FROM tracks t LEFT JOIN tracks o ON o.id=t.original_id WHERE t.id=? AND t.status!='deleted' AND (${VISIBLE()} OR t.user_id=?)`,m[1],user?.id||''):await published(env,m[1]);if(!t)fail(404,'커버를 찾을 수 없습니다.');if(kind==='stream')requireUser(user);
  if(kind==='premium'){
   requireUser(user);if(!isPremium(user))fail(403,'AAC 256 감상은 Premium 이용권이 필요합니다.');
   const high=await premiumAudio(env,t,user);if(!high)fail(404,'고음질 파일을 준비하고 있습니다.');
   return objectResponse(req,env,high.output_key,'audio/mp4');
  }
  if(kind==='cover'){
   if(t.artwork_id){
    const key=t.cover_version?`images/track/${t.artwork_id}/${t.cover_version}`:`cover/${t.artwork_id}.jpg`;
    const type=t.cover_version?(t.artwork_id===t.id?t.cover_type:t.original_cover_type):'image/jpeg';
    return objectResponse(req,env,key,type,!!t.visible,{imageVersion:t.cover_version||'original'});
   }
   const fallback=await env.ASSETS.fetch(new Request(new URL('/assets/brand/20261117/aifect-icon-512.png',req.url),{method:req.method}));
   const headers=new Headers(fallback.headers);headers.set('cache-control',imageCacheControl(req,!!t.visible,'brand-20261117'));
   return new Response(fallback.body,{status:fallback.status,headers});
  }
  return objectResponse(req,env,`${kind}/${t.id}.m4a`,'audio/mp4');
 }
 m=path.match(/^\/media\/(artist|producer|banner)\/([\w-]+)$/);
 if(m&&['GET','HEAD'].includes(method)){
  const kind=m[1],owner=kind==='artist'?'artist':'producer',p=await one(env,kind==='artist'?`SELECT a.*,p.user_id FROM artists a JOIN producers p ON p.id=a.producer_id JOIN users u ON u.id=p.user_id WHERE a.id=? AND u.provider!='deleted' AND ${namedArtistSQL()}`:"SELECT p.* FROM producers p JOIN users u ON u.id=p.user_id WHERE p.id=? AND u.provider!='deleted'",m[2]);
  const version=kind==='banner'?p?.banner_version:p?.image_version;
  if(!version)fail(404,'프로필 이미지를 찾을 수 없습니다.');
  const isPublic=kind==='producer'||!!await one(env,`SELECT t.id FROM tracks t WHERE t.${owner}_id=? AND ${VISIBLE()} LIMIT 1`,p.id);
  if(!isPublic&&p.user_id!==user?.id)fail(404,'프로필 이미지를 찾을 수 없습니다.');
  return objectResponse(req,env,`images/${kind}/${p.id}/${version}`,kind==='banner'?p.banner_type:p.image_type,isPublic,{imageVersion:version});
 }
 const related=path.match(/^\/api\/playback\/([\w-]+)\/related$/);
 if(related&&method==='GET')return relatedPlayback(req,env,related[1],user);
 m=path.match(/^\/api\/playback\/([\w-]+)(\/transport)?$/);
 if(m&&method==='POST'){
  if(m[2])return playbackTransport(req,env,await published(env,m[1]),user);
  const t=await published(env,m[1]),lid=id(),who=await listener(req,user);
  const automatic=new URL(req.url).searchParams.get('autoplay')==='1';
  if(automatic){
   const block=trackBlockScope(env);
   if(!await one(env,`SELECT t.id FROM tracks t WHERE t.id=? AND ${similarPlayable()}${block.sql}`,t.id,...block.args))fail(404,'재생할 수 있는 곡이 아닙니다.');
  }
  const high=await premiumAudio(env,t,user);
  if(automatic&&!high&&!await env.BUCKET.head(`${user?'stream':'preview'}/${t.id}.m4a`))fail(404,'음원을 찾을 수 없습니다.');
  await rate(env,'play:'+who,150,3600);
  await run(env,'INSERT INTO listens(id,track_id,listener,user_id,started,day) VALUES(?,?,?,?,?,?)',lid,t.id,who,user?.id||null,now(),new Date().toISOString().slice(0,10));
  return json({id:lid,src:playbackSource(t.id,high,user),preview:!user,duration:t.duration,bitrate_kbps:high?256:128,high_quality_pending:isPremium(user)&&!high});
 }
 m=path.match(/^\/api\/listens\/([\w-]+)$/);
 if(m&&method==='PATCH'){
  const l=await one(env,'SELECT l.*,t.duration FROM listens l JOIN tracks t ON t.id=l.track_id WHERE l.id=?',m[1]);
  if(!l||l.listener!==await listener(req,user))fail(404,'재생 세션이 만료됐습니다.');
  const b=await req.json(),seconds=Number(b.seconds),max=Math.min(now()-l.started+2,l.duration,user?7200:60);
  if(!Number.isFinite(seconds)||seconds<l.seconds||seconds>max)fail(400,'잘못된 재생 기록입니다.');
  await run(env,'UPDATE listens SET seconds=?,qualified=? WHERE id=?',seconds,seconds>=Math.min(30,l.duration*.6)?1:0,l.id);return json({ok:true});
 }
 return null;
}
import {videoInternal} from './video-jobs.js';
export async function internalRoute(req,env,path){
 if(!env.TRANSCODER_TOKEN||req.headers.get('authorization')!==`Bearer ${env.TRANSCODER_TOKEN}`)fail(401,'인증이 필요합니다.');
 if(path.startsWith('/internal/video/'))return videoInternal(req,env,path);
 if(path==='/internal/images/replace-png'&&req.method==='POST')return replaceStoredPNG(req,env);
 const compression=await coverCompressionInternal(req,env,path);if(compression)return compression;
 const generation=await dubbingGenerationInternalRoute(req,env,path);if(generation)return generation;
 const final=await dubbingFinalInternalRoute(req,env,path);if(final)return final;
 const dubbing=await dubbingSoundInternalRoute(req,env,path);if(dubbing)return dubbing;
 const grant=await premiumGrantInternalRoute(req,env,path);if(grant)return grant;
 const premium=await premiumAudioRoute(req,env,path);if(premium)return premium;
 const archive=await originalArchiveRoute(req,env,path);if(archive)return archive;
 const alignment=await alignmentInternalRoute(req,env,path);if(alignment)return alignment;
 const karaoke=await karaokeInternalRoute(req,env,path);if(karaoke)return karaoke;
 if(path==='/internal/health'&&req.method==='GET'){
  await one(env,'SELECT 1 healthy');await env.BUCKET.head('__aifect_healthcheck__');return json({database:true,storage:true});
 }
 if(path==='/internal/jobs/claim'&&req.method==='POST'){
  await run(env,"UPDATE tracks SET status='failed',error='변환 시간이 초과됐습니다. 다시 시도해 주세요.' WHERE status='processing' AND lease_until<? AND attempts>=3",now());
  const token=id();const job=await query(env,"UPDATE tracks SET status='processing',lease_until=?,lease_token=?,attempts=attempts+1 WHERE id=(SELECT id FROM tracks WHERE (status='queued' OR (status='processing' AND lease_until<?)) AND attempts<3 ORDER BY created LIMIT 1) RETURNING id,original_ext,CASE WHEN cover_version='' THEN has_cover ELSE 0 END has_cover,lease_token",now()+900,token,now()).first();return json({job});
 }
 const m=path.match(/^\/internal\/jobs\/([\w-]+)\/(original|cover-source|stream|preview|cover|finish|fail)$/);if(!m)fail(404,'경로를 찾을 수 없습니다.');
 const t=await one(env,"SELECT * FROM tracks WHERE id=? AND status='processing' AND lease_token=? AND lease_until>?",m[1],req.headers.get('x-job-token')||'',now());if(!t)fail(409,'변환 작업이 만료됐습니다.');const action=m[2];
 if(['original','cover-source'].includes(action)&&req.method==='GET')return objectResponse(req,env,action==='original'?originalKey(t):`cover-source/${t.id}`,'application/octet-stream');
 if(['stream','preview','cover'].includes(action)&&req.method==='PUT'){
  await put(env,`${action}/${t.id}.${action==='cover'?'jpg':'m4a'}`,req,MAX_AUDIO,action==='cover'?'image/jpeg':'audio/mp4');return json({ok:true});
 }
 if(action==='finish'&&req.method==='POST'){
  const b=await req.json(),duration=Number(b.duration);if(!Number.isFinite(duration)||duration<MIN_COVER_SECONDS||duration>MAX_COVER_SECONDS)fail(400,'음원은 5초 이상 20분 이하여야 합니다.');
  const window=readCoverEdit(t.recording_edit)?.window;
  if(window&&Math.abs(duration-(window.end-window.start))>.18)fail(400,'변환한 음원의 길이가 게시 범위와 일치하지 않습니다.');
  for(const kind of ['stream','preview',...(t.has_cover&&!t.cover_version?['cover']:[])])if(!await env.BUCKET.head(`${kind}/${t.id}.${kind==='cover'?'jpg':'m4a'}`))fail(409,'변환 파일이 누락됐습니다.');
  const publish=()=>[
   ...(t.kind==='original'?[invalidateUnstampedKaraoke(env,t)]:[]),
   query(env,'DELETE FROM premium_audio_jobs WHERE track_id=? AND EXISTS(SELECT 1 FROM tracks WHERE id=? AND lease_token=?)',t.id,t.id,t.lease_token),
   query(env,"UPDATE tracks SET status='published',duration=?,error=NULL,lease_until=0,lease_token=NULL WHERE id=? AND status='processing' AND lease_token=? RETURNING id",duration,t.id,t.lease_token)
  ];
  let result;
  try{
   const writes=await karaokeQueue(env,{...t,status:'published',duration},{publishing:true});
   result=await env.DB.batch([...writes,...publish()]);
  }catch(error){
   if(t.kind!=='original'||!t.karaoke_at)throw error;
   // Keep a durable, indexed retry only when MR admission failed. Publication and its receipt commit together.
   result=await env.DB.batch([query(env,`INSERT OR IGNORE INTO admin_audit(id,admin_id,action,target,created)
    SELECT ?,'media-worker','karaoke:enqueue-pending',?,? FROM tracks t WHERE t.id=? AND t.status='processing' AND t.lease_token=? AND ${karaokeLyricsReadySQL('t')}`,'karaoke:enqueue-pending:'+t.id,t.id,now(),t.id,t.lease_token),...publish()]);
  }
  if(!result.at(-1).results?.length)fail(409,'음원 변환 작업이 변경되었습니다.');
  if(t.kind==='cover'||t.classification_source==='legacy')await queueClassification(env,t.id);
  return json({ok:true});
 }
 if(action==='fail'&&req.method==='POST'){await run(env,"UPDATE tracks SET status='failed',error='파일을 변환하지 못했습니다. 음원 형식과 파일을 확인해 주세요.',lease_until=0 WHERE id=? AND lease_token=?",t.id,t.lease_token);return json({ok:true});}
 fail(405,AifectMessages.unsupportedRequest);
}
