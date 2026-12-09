import {readShowcase,prepareShowcase} from './artist-showcase.js';
import {one,query,id,now,str,json,fail,rate} from './db.js';
import {requireUser,hash} from './auth.js';
import {artistIntroduction,hasArtistName,namedArtistSQL,chooseArtist,artistSelectionGuard} from './artist-identity.js';
import {producerNameSQL} from './identity.js';
import {validGenre} from '../shared/genres.js';
import {libraryTransaction} from './library-transactions.js';
import {storeImage} from './images.js';
import {artistPinUpdate} from './profile-collections.js';

const fields=`json_array(a.name,a.bio,a.genre,a.image_version,coalesce(s.introduction,''),coalesce(s.concept,''),coalesce(s.world,'')) || coalesce(m.settings_json,'')`;
const joined='FROM artists a JOIN producers p ON p.id=a.producer_id LEFT JOIN artist_fan_settings s ON s.artist_id=a.id LEFT JOIN artist_showcases m ON m.artist_id=a.id';
const active=`${joined} WHERE a.id=? AND p.user_id=? AND ${namedArtistSQL()}`;
const linked=`SELECT count(*) FROM tracks WHERE artist_id=a.id AND kind='original' AND status!='deleted'`;

async function ownedArtist(env,aid,uid){
 const artist=await one(env,`SELECT a.*,m.settings_json,coalesce(s.introduction,'') introduction,coalesce(s.concept,'') concept,
  coalesce(s.world,'') world,${producerNameSQL()} producer_name,(${linked}) track_count,${fields} snapshot ${active}`,aid,uid);
 if(!artist)fail(404,'내 아티스트를 찾을 수 없습니다.');
 artist.showcase=readShowcase(artist.settings_json);delete artist.settings_json;
 artist.full_introduction=artistIntroduction(artist.bio,artist.introduction);
 artist.revision=await hash(artist.snapshot);
 return artist;
}
function artistGuard(artist,uid){
 return [`EXISTS(SELECT 1 ${active} AND ${fields}=?)`,[artist.id,uid,artist.snapshot]];
}
export function artistCreditAudit(env,uid,scope,args,newArtist){
 return query(env,`INSERT INTO admin_audit(id,admin_id,action,target,created)
  SELECT lower(hex(randomblob(16))),?,'track_artist_change',json_object('track',id,'from',artist_id,'to',?),?
  FROM tracks WHERE ${scope} AND artist_id!=?`,uid,newArtist,now(),...args,newArtist);
}

async function assignTracks(env,user,b){
 const ids=b.track_ids;
 if(!Array.isArray(ids)||!ids.length||ids.some(key=>typeof key!=='string'||!key||key.length>128)||new Set(ids).size!==ids.length||typeof b.artist_id!=='string'||!b.artist_id)fail(400,'변경할 제작곡과 아티스트를 선택해 주세요.');
 const producer=await one(env,'SELECT id FROM producers WHERE user_id=?',user.id);
 if(!producer)fail(404,'내 제작자 프로필을 찾을 수 없습니다.');
 const artist=await chooseArtist(env,producer.id,{artist_id:b.artist_id},'');
 if(!artist.selected&&b.artist_id!=='none')fail(404,'내 AI 아티스트를 선택해 주세요.');
 const scope="user_id=? AND producer_id=? AND kind='original' AND status!='deleted' AND id IN (SELECT value FROM json_each(?))";
 const args=[user.id,producer.id,JSON.stringify(ids)];
 await libraryTransaction(env,[artistSelectionGuard(artist,producer.id),[`(SELECT count(*) FROM tracks WHERE ${scope})=?`,[...args,ids.length]]],[
  artistCreditAudit(env,user.id,scope,args,artist.id),
  query(env,`UPDATE tracks SET artist_id=?,classification_revision=classification_revision+1 WHERE ${scope} AND artist_id!=?`,artist.id,...args,artist.id),
  query(env,"UPDATE tracks SET artist_id=? WHERE kind='cover' AND original_id IN (SELECT value FROM json_each(?)) AND artist_id!=?",artist.id,JSON.stringify(ids),artist.id)
 ]);
 return json({ok:true,track_ids:ids,artist_id:artist.selected?artist.id:null});
}

async function retireArtist(env,user,a,b){
 if(b.confirmation!==a.id||b.name!==a.name||b.expected_revision!==undefined&&b.expected_revision!==a.revision)fail(409,'아티스트 정보를 다시 확인한 뒤 삭제해 주세요.');
 await rate(env,'artist-delete:'+user.id,20,3600);
 const replacement=await chooseArtist(env,a.producer_id,{artist_id:'none'},'');
 const conditions=[artistGuard(a,user.id)];
 if(b.expected_track_count!==undefined)conditions.push([`(SELECT (${linked}) FROM artists a WHERE a.id=?)=?`,[a.id,b.expected_track_count]]);
 await libraryTransaction(env,conditions,[
  query(env,`INSERT INTO admin_audit(id,admin_id,action,target,created) VALUES(?,?,'artist_retired',?,?)`,id(),user.id,a.id,now()),
  query(env,`UPDATE tracks SET artist_id=CASE WHEN kind='cover' THEN coalesce((SELECT nullif(o.artist_id,?) FROM tracks o WHERE o.id=tracks.original_id),?) ELSE ? END,classification_revision=classification_revision+1 WHERE artist_id=?`,a.id,replacement.id,replacement.id,a.id),
  query(env,"DELETE FROM follows WHERE kind='artist' AND target_id=?",a.id),
  query(env,`UPDATE profile_artist_pins SET ids_json=(SELECT json_group_array(value) FROM json_each(ids_json) WHERE value!=?) WHERE producer_id=?`,a.id,a.producer_id),
  query(env,"UPDATE artists SET name='',bio='',genre='',image_version='',image_type='' WHERE id=?",a.id)
 ]);
 return json({ok:true,id:a.id});
}

async function saveProfile(req,env,user,a,producer,newProducer=false){
 let b,imageFile;
 if(req.headers.get('content-type')?.startsWith('multipart/form-data')){
  const form=await req.formData().catch(()=>fail(400,'사진과 입력 내용을 확인해 주세요.'));
  try{b=JSON.parse(form.get('profile'));}catch{fail(400,'프로필 입력 내용을 확인해 주세요.');}
  imageFile=form.get('image');
  if(!(imageFile instanceof Blob)||!imageFile.size)fail(400,'사진을 선택해 주세요.');
 }else b=await req.json();
 if(!b||typeof b!=='object'||Array.isArray(b))fail(400,'프로필 입력 내용을 확인해 주세요.');
 const name=str(b.name,60),genre=b.genre??a?.genre??'';
 if(!hasArtistName(name)||(b.genre!==undefined&&genre!==''&&!validGenre(genre)))fail(400,'아티스트 이름과 장르를 확인해 주세요.');
 if(a&&b.expected_revision!==undefined&&b.expected_revision!==a.revision)fail(409,'다른 화면에서 프로필이 변경되었습니다. 입력을 보관한 뒤 최신 프로필을 확인해 주세요.');
 if(imageFile&&b.reset_image)fail(400,'사진 변경과 기본 이미지 복원 중 하나를 선택해 주세요.');
 const intro=b.introduction===undefined?(a?.introduction??''):str(b.introduction,4000,false);
 const concept=b.concept===undefined?(a?.concept??''):str(b.concept,2000,false);
 const world=b.world===undefined?(a?.world??''):str(b.world,4000,false);
 const bio=b.bio===undefined?(b.introduction===undefined?(a?.bio??''):intro.slice(0,1000)):str(b.bio,1000,false);
 // Repeating a create for the same owner/name resolves to the original artist.
 if(!a){
  const existing=await one(env,'SELECT id,name,image_version FROM artists WHERE producer_id=? AND name=?',producer,name);
  if(existing)return json({ok:true,id:existing.id,profile:existing,existing:true},201);
 }
 const aid=a?.id||id(),conditions=a?[artistGuard(a,user.id)]:[['NOT EXISTS(SELECT 1 FROM artists WHERE producer_id=? AND name=?)',[producer,name]]];
 const writes=[];
 if(b.showcase!==undefined){
  if(!a||b.expected_revision===undefined)fail(400,'현재 아티스트 설정을 다시 열어 주세요.');
  const showcase=await prepareShowcase(b.showcase,a.showcase);
  writes.push(query(env,'INSERT INTO artist_showcases(artist_id,settings_json) VALUES(?,?) ON CONFLICT(artist_id) DO UPDATE SET settings_json=excluded.settings_json',aid,JSON.stringify(showcase)));
 }
 if(b.pins!==undefined){
  if(!a||!Array.isArray(b.expected_pins))fail(400,'기존 상단 고정을 확인해 주세요.');
  const pins=artistPinUpdate(env,producer,b.pins);
  conditions.push(pins.guard,["coalesce((SELECT ids_json FROM profile_artist_pins WHERE producer_id=?),'[]')=?",[producer,JSON.stringify(b.expected_pins)]]);
  writes.push(pins.write);
 }
 let image;
 if(imageFile)image=await storeImage(new Response(imageFile,{headers:{'content-type':imageFile.type}}),env,'artist',aid);
 const version=image?.version??(b.reset_image?'':a?.image_version??''),type=image?.type??(b.reset_image?'':a?.image_type??'');
 try{
  writes.unshift(a?query(env,'UPDATE artists SET name=?,bio=?,genre=?,image_version=?,image_type=? WHERE id=?',name,bio,genre,version,type,aid):
   query(env,'INSERT INTO artists(id,producer_id,name,bio,genre,image_version,image_type,created) VALUES(?,?,?,?,?,?,?,?)',aid,producer,name,bio,genre,version,type,now()));
  if(newProducer)writes.unshift(query(env,'INSERT INTO producers(id,user_id,name,bio,created) VALUES(?,?,?,?,?)',producer,user.id,user.display_name||user.name,'',now()));
  writes.push(query(env,`INSERT INTO artist_fan_settings(artist_id,introduction,concept,world) VALUES(?,?,?,?)
   ON CONFLICT(artist_id) DO UPDATE SET introduction=excluded.introduction,concept=excluded.concept,world=excluded.world`,aid,intro,concept,world));
  await libraryTransaction(env,conditions,writes);
 }catch(error){
  if(image)await env.BUCKET.delete('images/artist/'+aid+'/'+image.version).catch(()=>{});
  if(!a&&error.status===409){
   const existing=await one(env,'SELECT id,name,image_version FROM artists WHERE producer_id=? AND name=?',producer,name);
   if(existing)return json({ok:true,id:existing.id,profile:existing,existing:true},201);
  }
  throw error;
 }
 return json({ok:true,id:aid,profile:{id:aid,name,image_version:version}},a?200:201);
}

export async function studioArtistsRoute(req,env,path,user){
 const bulk=path==='/api/studio/tracks/artists'&&req.method==='PUT';
 const match=path.match(/^\/api\/studio\/artists(?:\/([\w-]+))?$/);
 if(!match&&!bulk)return null;
 requireUser(user);
 if(bulk)return assignTracks(env,user,await req.json());
 const aid=match[1];
 if(!aid){
  if(req.method!=='POST')fail(405,'등록 요청을 확인해 주세요.');
  await rate(env,'artist-create:'+user.id,20,3600);
  const producer=await one(env,'SELECT id FROM producers WHERE user_id=?',user.id);
  return saveProfile(req,env,user,null,producer?.id||id(),!producer);
 }
 const a=await ownedArtist(env,aid,user.id);
 if(req.method==='GET'){delete a.snapshot;return json({profile:a});}
 if(req.method==='DELETE')return retireArtist(env,user,a,await req.json());
 if(req.method==='PUT')return saveProfile(req,env,user,a,a.producer_id);
 fail(405,'지원하지 않는 요청입니다.');
}
