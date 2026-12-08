import * as AifectMessages from '../shared/system-messages.js';
import {trackArtworkSQL} from './track-artwork.js';
import {latestPromoJoin} from './promo-consent.js';
import {prepareListening,sceneFields,stagedWorkCover,markListeningImage} from './scene-photos.js';
import {productionCreditFields} from '../shared/production-credits.js';
import {resolveClassificationFields,coverClassificationWrites} from './music-classification.js';
import {trackClassification} from '../shared/genres.js';
import {nickname,nicknameBatch} from './nicknames.js';
import {artistCreditAudit,studioArtistsRoute} from './studio-artists.js';
import {libraryTransaction} from './library-transactions.js';
import {chooseArtist,hasArtistName,artistSelectionGuard} from './artist-identity.js';
import {validGenre} from '../shared/genres.js';
import {one,run,query,str,fail,json,rate} from './db.js';
import {requireUser} from './auth.js';
import {GENRES} from './catalog.js';
import {originalKey} from './storage.js';
import {storeImage} from './images.js';
import {hasKaraokeLyrics,karaokeLineTimings} from '../shared/karaoke.js';
import {karaokeLyricsReadySQL} from './karaoke-eligibility.js';
import {lyricsFields} from './lyrics.js';
import {alignmentStatus,alignmentWrite,studioEditBatch} from './alignment.js';
import {karaokeQueue,karaokeStatus} from './karaoke.js';

export function commercialUseValue(body){
 if(!Object.hasOwn(body,'allow_commercial_use'))return null;
 if(typeof body.allow_commercial_use!=='boolean')fail(400,'음원 이용허락 설정을 확인해 주세요.');
 return Number(body.allow_commercial_use);
}

export async function studioRoute(req,env,path,user){
 const artistResult=await studioArtistsRoute(req,env,path,user);
 if(artistResult)return artistResult;
 const m=path.match(/^\/api\/studio\/(artists|producers|tracks)\/([\w-]+)(\/image|\/banner)?$/);if(!m)return null;
 requireUser(user);const [,,entityId]=m,table=m[1],kind={artists:'artist',producers:'producer',tracks:'track'}[table];
 const entity=await one(env,table==='artists'?'SELECT a.* FROM artists a JOIN producers p ON p.id=a.producer_id WHERE a.id=? AND p.user_id=?':`SELECT * FROM ${table} WHERE id=? AND user_id=?`,entityId,user.id);
 if(!entity||(table==='tracks'&&entity.status==='deleted')||(table==='artists'&&!hasArtistName(entity.name)))fail(404,'내 스튜디오 항목을 찾을 수 없습니다.');
 if(m[3]){
  if(req.method==='DELETE'&&m[3]==='/image'&&table==='tracks'&&entity.kind==='cover'){
   await run(env,"UPDATE tracks SET has_cover=0,cover_version='',cover_type='' WHERE id=? AND user_id=? AND status!='deleted'",entityId,user.id);
   return json({ok:true});
  }
  if(req.method!=='PUT')fail(405,AifectMessages.unsupportedRequest);
  const params=new URL(req.url).searchParams,expectedCover=params.get('expected_version'),requestVersion=table==='tracks'&&expectedCover!==null?params.get('request_version'):null;
  if(requestVersion&&!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/u.test(requestVersion))fail(400,'앨범 커버의 저장 요청을 확인해 주세요.');
  if(table==='tracks'&&expectedCover!==null&&expectedCover!==entity.cover_version){
   if(requestVersion===entity.cover_version)return json({ok:true,version:requestVersion});
   fail(409,'앨범 커버가 변경되었습니다. 최신 커버를 확인해 주세요.');
  }
  await rate(env,'image:'+user.id,60,3600);
  if(m[3]==='/banner'){
   // The wide image at the top of a person's profile; only people (producers) have one.
   if(table!=='producers')fail(404,'대표 이미지는 프로필에만 등록할 수 있습니다.');
   const banner=await storeImage(req,env,'banner',entityId);
   await run(env,'UPDATE producers SET banner_version=?,banner_type=? WHERE id=?',banner.version,banner.type,entityId);
   return json({ok:true,version:banner.version});
  }
  const image=await storeImage(req,env,kind,entityId,undefined,requestVersion);
  if(table==='artists'){
   try{await libraryTransaction(env,[artistSelectionGuard({...entity,selected:true},entity.producer_id),['(SELECT image_version FROM artists WHERE id=?)=?',[entityId,entity.image_version]]],[
    query(env,'UPDATE artists SET image_version=?,image_type=? WHERE id=?',image.version,image.type,entityId)]);
   }catch(error){await env.BUCKET.delete('images/artist/'+entityId+'/'+image.version).catch(()=>{});throw error;}
   return json({ok:true,version:image.version});
  }
  if(table==='tracks'&&entity.kind==='cover'&&new URL(req.url).searchParams.get('stage')==='1'){
   await markListeningImage(env,'cover-poster',entity,image.version);return json(image);
  }
  if(table==='tracks'&&expectedCover!==null){
   const saved=await query(env,"UPDATE tracks SET has_cover=1,cover_version=?,cover_type=? WHERE id=? AND user_id=? AND status!='deleted' AND cover_version=? RETURNING id",image.version,image.type,entityId,user.id,expectedCover).first();
   if(!saved){
    if(requestVersion){
     if(await one(env,"SELECT 1 FROM tracks WHERE id=? AND user_id=? AND status!='deleted' AND cover_version=?",entityId,user.id,requestVersion))return json({ok:true,version:requestVersion});
    }else await env.BUCKET.delete('images/track/'+entityId+'/'+image.version).catch(()=>{});
    fail(409,'앨범 커버가 변경되었습니다. 최신 커버를 확인해 주세요.');
   }
  }else if(table==='tracks')await run(env,'UPDATE tracks SET has_cover=1,cover_version=?,cover_type=? WHERE id=?',image.version,image.type,entityId);
  else await run(env,`UPDATE ${table} SET image_version=?,image_type=? WHERE id=?`,image.version,image.type,entityId);
  return json({ok:true,version:image.version});
 }
 let uploaded;
 if(req.method==='GET'&&table==='tracks'&&entity.status==='uploading'&&new URL(req.url).searchParams.has('uploaded')){
  const [audio,cover]=await Promise.all([env.BUCKET.head(originalKey(entity)),entity.cover_version?env.BUCKET.head('images/track/'+entity.id+'/'+entity.cover_version):null]);
  uploaded={audio:audio?.size===entity.original_bytes,cover:!!cover?.size};
 }
 if(req.method==='GET')return json({uploaded,profile:table==='tracks'?trackClassification({...entity,allow_commercial_use:entity.kind==='original'&&entity.allow_commercial_use===1,...(entity.kind==='cover'?sceneFields('cover',entity):{}),...await one(env,`SELECT ${trackArtworkSQL()},${karaokeLyricsReadySQL('t')} karaoke_lyrics_ready,promo.promo_consent,COALESCE(promo.id,0) promo_revision,o.has_cover original_has_cover,o.cover_version original_cover_version FROM tracks t ${latestPromoJoin} LEFT JOIN tracks o ON o.id=t.original_id WHERE t.id=?`,entity.id)}):entity,...(table==='tracks'?{alignment:await alignmentStatus(env,entity.id),karaoke:await karaokeStatus(env,entity.id)}:{})});
 const partial=req.method==='PATCH'&&table==='tracks'&&entity.kind==='original';
 if(req.method!=='PUT'&&!partial)fail(405,AifectMessages.unsupportedRequest);
 const b=await req.json();
 const release=table==='tracks'?releaseDate(b.release_date,entity.release_date):'';
 if(table==='tracks'&&entity.kind==='cover'){
  const description=Object.hasOwn(b,'description')?str(b.description||'',1000,false):null;
  const listening=b.scene_photos!==undefined||b.listening_template!==undefined?await prepareListening(env,'cover',entity,user,b):entity.listening_template;
  const cover=await stagedWorkCover(env,'cover',entity,b.work_photo_version);
  const saved=await query(env,"UPDATE tracks SET description=COALESCE(?,description),release_date=?,listening_template=?,has_cover=CASE WHEN ? IS NULL THEN has_cover ELSE 1 END,cover_version=COALESCE(?,cover_version),cover_type=COALESCE(?,cover_type) WHERE id=? AND user_id=? AND listening_template IS ? AND cover_version=? AND status!='deleted' RETURNING id",description,release,listening,cover?.version??null,cover?.version??null,cover?.type??null,entityId,user.id,entity.listening_template,entity.cover_version).first();
  if(!saved)fail(409,'작품이 변경되었습니다. 새로고침 후 다시 시도해 주세요.');
  return json({ok:true,id:entityId});
 }
 if(table==='tracks'){
  if(partial&&(!Number.isSafeInteger(b.expected_revision)||b.expected_revision<0))fail(400,'곡 정보의 변경 상태를 다시 확인해 주세요.');
  // Older Android builds PUT a copy of the profile they opened, including unknown fields.
  const commercialUse=partial?commercialUseValue(b):null,credit=productionCreditFields(b,entity);
  const performance=b.performance_mode??entity.performance_mode;if(!['solo','duet'].includes(performance))fail(400,'솔로 또는 듀엣을 선택해 주세요.');
  const legacyEcho=!partial&&b.lyrics_mode==='none'&&entity.lyrics_mode==='none'&&b.lyrics===entity.lyrics&&hasKaraokeLyrics(entity);
  const editLyrics=!legacyEcho&&['lyrics_mode','lyrics','lyrics_source','lyrics_job_id'].some(key=>b[key]!==undefined);
  const lyricData=editLyrics?lyricsFields(b,entity):null;
  const editGenres=!partial||Object.hasOwn(b,'genres')||Object.hasOwn(b,'genre'),editMoods=!partial||Object.hasOwn(b,'moods');
  const classification=editGenres||editMoods?await resolveClassificationFields(env,b,entity):null;
  const genre=editGenres?classification.genres[0]:entity.genre;
  if(editGenres&&!validGenre(genre))fail(400,'장르를 선택해 주세요.');
  const genres=editGenres?JSON.stringify(classification.genres):entity.genres_json,moods=editMoods?JSON.stringify(classification.moods):entity.moods_json;
  const artist=!partial||Object.hasOwn(b,'artist_id')?await chooseArtist(env,entity.producer_id,{artist_id:b.artist_id||'none'},genre):null;
  const jobWrites=lyricData?await alignmentWrite(env,entityId,user.id,lyricData,b,true):[];
  const lyricArgs=lyricData&&!lyricData.auto?[lyricData.lyrics,lyricData.mode]:[];
  const lyricUpdate=lyricArgs.length?',lyrics=?,lyrics_mode=?':'';
  const guard=b.lyrics_job_id?" AND EXISTS(SELECT 1 FROM lyric_jobs WHERE track_id=tracks.id AND id=? AND state='ready')":'';
  const nextLyrics=lyricData&&!lyricData.auto?{...entity,lyrics:lyricData.lyrics,lyrics_mode:lyricData.mode}:null;
  const syncChanged=nextLyrics&&JSON.stringify(karaokeLineTimings(entity))!==JSON.stringify(karaokeLineTimings(nextLyrics));
  const karaoke=nextLyrics?await karaokeQueue(env,nextLyrics,{timingsChanged:syncChanged,lyricsAdded:!hasKaraokeLyrics(entity)}):[];
  const classificationChanged=genres!==entity.genres_json||moods!==entity.moods_json;
  const revision=b.expected_revision??entity.classification_revision;
  const value=(key,max,required=false)=>partial&&!Object.hasOwn(b,key)?entity[key]:str(required?b[key]:b[key]||'',max,required);
  await studioEditBatch(env,entity,user.id,revision,[
   ...(artist?[artistCreditAudit(env,user.id,'id=?',[entityId],artist.id)]:[]),
   query(env,'UPDATE tracks SET title=?,genre=?,genres_json=?,moods_json=?,classification_source=?,classification_revision=classification_revision+1,tags=?,description=?,ai_tool=?,is_ai=?,participation=?,artist_id=?,performance_mode=?,release_date=?,lyrics_input=?,allow_commercial_use=COALESCE(?,allow_commercial_use)'+lyricUpdate+' WHERE id=?'+guard,
    value('title',120,true),genre,genres,moods,classificationChanged?'manual':entity.classification_source,
    value('tags',300),value('description',4000),credit.ai_tool,partial&&!Object.hasOwn(b,'ai_tool')?entity.is_ai:credit.is_ai,
    value('participation',100),artist?.id??entity.artist_id,performance,release,lyricData?(lyricData.input||''):entity.lyrics_input,commercialUse,...lyricArgs,entityId,...(b.lyrics_job_id?[b.lyrics_job_id]:[])),
   ...(artist?[query(env,"UPDATE tracks SET artist_id=? WHERE kind='cover' AND original_id=? AND artist_id!=?",artist.id,entityId,artist.id)]:[]),
   ...jobWrites,...karaoke,...(classificationChanged?coverClassificationWrites(env,{originalId:entityId}):[])
  ],artist?[artistSelectionGuard(artist,entity.producer_id)]:[]);
  if(b.lyrics_job_id&&!await one(env,"SELECT id FROM lyric_jobs WHERE track_id=? AND id=? AND state='applied'",entityId,b.lyrics_job_id))fail(409,'자동 싱크 결과가 변경됐습니다. 최신 결과를 다시 불러와 주세요.');
  return json({ok:true,id:entityId,revision:revision+1,...(lyricData?.auto?{alignment:await alignmentStatus(env,entityId)}:{})});
 }else{
  const name=str(b.name,60),bio=str(b.bio||'',1000,false);
  await nicknameBatch(env,user.id,name,[query(env,'UPDATE producers SET name=?,bio=?,nickname_confirmed=1 WHERE id=?',name,bio,entityId)]);
 }
 return json({ok:true,id:entityId});
}

function releaseDate(value,current=''){
 if(value===undefined)return current||'';
 if(value==='')return '';
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'1900-01-01'||value>'2199-12-31')fail(400,'올바른 발매일을 선택해 주세요.');
 const date=new Date(value+'T00:00:00Z');if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==value)fail(400,'올바른 발매일을 선택해 주세요.');
 return value;
}
