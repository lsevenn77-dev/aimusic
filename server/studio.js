import * as AifectMessages from '../shared/system-messages.js';
import {trackArtworkSQL} from './track-artwork.js';
import {prepareListening,sceneFields,stagedWorkCover,markListeningImage} from './scene-photos.js';
import {productionCreditFields} from '../shared/production-credits.js';
import {classificationFields,coverClassificationWrites} from './music-classification.js';
import {trackClassification} from '../shared/genres.js';
import {nickname,nicknameBatch} from './nicknames.js';
import {chooseArtist,hasArtistName} from './artist-identity.js';
import {validGenre} from '../shared/genres.js';
import {one,run,query,str,fail,json,rate} from './db.js';
import {requireUser} from './auth.js';
import {GENRES} from './catalog.js';
import {originalKey} from './storage.js';
import {storeImage} from './images.js';
import {karaokeLineTimings} from '../shared/karaoke.js';
import {lyricsFields} from './lyrics.js';
import {alignmentStatus,alignmentWrite,studioEditBatch} from './alignment.js';
import {karaokeQueue,karaokeStatus} from './karaoke.js';

export async function studioRoute(req,env,path,user){
 if(path==='/api/studio/artists'&&req.method==='POST'){
  requireUser(user);await rate(env,'artist-create:'+user.id,20,3600);
  const producer=await one(env,'SELECT id FROM producers WHERE user_id=?',user.id);
  if(!producer)fail(409,'프로필을 먼저 저장해 주세요.');
  const b=await req.json(),name=str(b.name,60);
  if(!hasArtistName(name))fail(400,'아티스트 이름을 입력해 주세요.');
  if(!validGenre(b.genre))fail(400,'장르를 선택해 주세요.');
  const artist=await chooseArtist(env,producer.id,{artist:name,artist_bio:str(b.bio||'',1000,false)},b.genre);
  return json({ok:true,id:artist.id},201);
 }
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
  await rate(env,'image:'+user.id,60,3600);
  if(m[3]==='/banner'){
   // The wide image at the top of a person's profile; only people (producers) have one.
   if(table!=='producers')fail(404,'대표 이미지는 프로필에만 등록할 수 있습니다.');
   const banner=await storeImage(req,env,'banner',entityId);
   await run(env,'UPDATE producers SET banner_version=?,banner_type=? WHERE id=?',banner.version,banner.type,entityId);
   return json({ok:true,version:banner.version});
  }
  const image=await storeImage(req,env,kind,entityId);
  if(table==='tracks'&&entity.kind==='cover'&&new URL(req.url).searchParams.get('stage')==='1'){
   await markListeningImage(env,'cover-poster',entity,image.version);return json(image);
  }
  if(table==='tracks')await run(env,'UPDATE tracks SET has_cover=1,cover_version=?,cover_type=? WHERE id=?',image.version,image.type,entityId);
  else await run(env,`UPDATE ${table} SET image_version=?,image_type=? WHERE id=?`,image.version,image.type,entityId);
  return json({ok:true,version:image.version});
 }
 let uploaded;
 if(req.method==='GET'&&table==='tracks'&&entity.status==='uploading'&&new URL(req.url).searchParams.has('uploaded')){
  const [audio,cover]=await Promise.all([env.BUCKET.head(originalKey(entity)),entity.cover_version?env.BUCKET.head('images/track/'+entity.id+'/'+entity.cover_version):null]);
  uploaded={audio:audio?.size===entity.original_bytes,cover:!!cover?.size};
 }
 if(req.method==='GET')return json({uploaded,profile:table==='tracks'?trackClassification({...entity,...(entity.kind==='cover'?sceneFields('cover',entity):{}),...await one(env,`SELECT ${trackArtworkSQL()},o.has_cover original_has_cover,o.cover_version original_cover_version FROM tracks t LEFT JOIN tracks o ON o.id=t.original_id WHERE t.id=?`,entity.id)}):entity,...(table==='tracks'?{alignment:await alignmentStatus(env,entity.id),karaoke:await karaokeStatus(env,entity.id)}:{})});
 if(req.method==='DELETE'&&table==='artists'){
  const b=await req.json();
  if(b.confirmation!==entityId||b.name!==entity.name)fail(409,'아티스트 정보를 다시 확인한 뒤 삭제해 주세요.');
  await rate(env,'artist-delete:'+user.id,20,3600);
  // A single guarded write prevents cascading deletion of existing creative or social data.
  // Profile image objects are retained; this action never deletes stored media.
  const result=await env.DB.batch([
   query(env,`DELETE FROM artists WHERE id=? AND producer_id=? AND name=?
    AND NOT EXISTS(SELECT 1 FROM tracks WHERE artist_id=artists.id)
    AND NOT EXISTS(SELECT 1 FROM artist_photos WHERE artist_id=artists.id)
    AND NOT EXISTS(SELECT 1 FROM artist_fan_posts WHERE artist_id=artists.id)
    AND NOT EXISTS(SELECT 1 FROM artist_fan_settings WHERE artist_id=artists.id)
    AND NOT EXISTS(SELECT 1 FROM artist_fan_operators WHERE artist_id=artists.id)
    AND NOT EXISTS(SELECT 1 FROM artist_follow_blocks WHERE artist_id=artists.id)
    AND NOT EXISTS(SELECT 1 FROM follows WHERE kind='artist' AND target_id=artists.id)
    AND NOT EXISTS(SELECT 1 FROM activity_notifications WHERE artist_id=artists.id)
    AND NOT EXISTS(SELECT 1 FROM gift_sources WHERE source_type='artist' AND source_id=artists.id)
    RETURNING id`,entityId,entity.producer_id,entity.name),
   query(env,`UPDATE profile_artist_pins SET ids_json=(SELECT json_group_array(value) FROM json_each(profile_artist_pins.ids_json) WHERE value!=?)
    WHERE producer_id=? AND NOT EXISTS(SELECT 1 FROM artists WHERE id=?)`,entityId,entity.producer_id,entityId)
  ]);
  if(!result[0].results?.length)fail(409,'음원·팬페이지·팔로우 등 연결된 데이터가 있어 삭제할 수 없습니다. 기존 데이터는 유지됩니다.');
  return json({ok:true,id:entityId});
 }
 if(req.method!=='PUT')fail(405,AifectMessages.unsupportedRequest);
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
  const credit=productionCreditFields(b,entity);
  const performance=b.performance_mode??entity.performance_mode;if(!['solo','duet'].includes(performance))fail(400,'솔로 또는 듀엣을 선택해 주세요.');
  const editLyrics=['lyrics_mode','lyrics','lyrics_source','lyrics_job_id'].some(key=>b[key]!==undefined);
  const lyricData=editLyrics?lyricsFields(b,entity):null;
  const classification=classificationFields(b,entity);b.genre=classification.genres[0];
  if(!validGenre(b.genre))fail(400,'장르를 선택해 주세요.');
  const artist=await chooseArtist(env,entity.producer_id,{artist_id:b.artist_id||'none'},b.genre);
  const jobWrites=lyricData?await alignmentWrite(env,entityId,user.id,lyricData,b,true):[];
  const lyricArgs=lyricData&&!lyricData.auto?[lyricData.lyrics,lyricData.mode]:[];
  const lyricUpdate=lyricArgs.length?',lyrics=?,lyrics_mode=?':'';
  const guard=b.lyrics_job_id?" AND EXISTS(SELECT 1 FROM lyric_jobs WHERE track_id=tracks.id AND id=? AND state='ready')":'';
  const nextLyrics=lyricData&&!lyricData.auto?{...entity,lyrics:lyricData.lyrics,lyrics_mode:lyricData.mode}:null;
  const syncChanged=nextLyrics&&JSON.stringify(karaokeLineTimings(entity))!==JSON.stringify(karaokeLineTimings(nextLyrics));
  const karaoke=syncChanged?await karaokeQueue(env,nextLyrics,{timingsChanged:true}):[];
  const classificationChanged=JSON.stringify(classification.genres)!==entity.genres_json||JSON.stringify(classification.moods)!==entity.moods_json;
  const revision=b.expected_revision??entity.classification_revision;
  await studioEditBatch(env,entity,user.id,revision,[query(env,'UPDATE tracks SET title=?,genre=?,genres_json=?,moods_json=?,classification_source=?,classification_revision=classification_revision+1,tags=?,description=?,ai_tool=?,is_ai=?,participation=?,artist_id=?,performance_mode=?,release_date=?,lyrics_input=?'+lyricUpdate+' WHERE id=?'+guard,str(b.title,120),b.genre,JSON.stringify(classification.genres),JSON.stringify(classification.moods),(JSON.stringify(classification.genres)===entity.genres_json&&JSON.stringify(classification.moods)===entity.moods_json)?entity.classification_source:'manual',str(b.tags||'',300,false),str(b.description||'',4000,false),credit.ai_tool,credit.is_ai,str(b.participation||'',100,false),artist.id,performance,release,lyricData?(lyricData.input||''):entity.lyrics_input,...lyricArgs,entityId,...(b.lyrics_job_id?[b.lyrics_job_id]:[])),...jobWrites,...karaoke,...(classificationChanged?coverClassificationWrites(env,{originalId:entityId}):[])]);
  if(b.lyrics_job_id&&!await one(env,"SELECT id FROM lyric_jobs WHERE track_id=? AND id=? AND state='applied'",entityId,b.lyrics_job_id))fail(409,'자동 싱크 결과가 변경됐습니다. 최신 결과를 다시 불러와 주세요.');
  return json({ok:true,id:entityId,revision:revision+1,...(lyricData?.auto?{alignment:await alignmentStatus(env,entityId)}:{})});
 }else{
  const name=str(b.name,60),bio=str(b.bio||'',1000,false);
  if(table==='artists'){
   if(!validGenre(b.genre))fail(400,'장르를 선택해 주세요.');
   await run(env,'UPDATE artists SET name=?,bio=?,genre=? WHERE id=?',name,bio,b.genre,entityId);
  }else {const chosen=name;await nicknameBatch(env,user.id,chosen,[query(env,'UPDATE producers SET name=?,bio=?,nickname_confirmed=1 WHERE id=?',chosen,bio,entityId)]);}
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
