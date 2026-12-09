import {one,run,id,now,str,fail} from './db.js';

// Keep legacy non-null artist foreign keys while treating placeholder profiles
// as an explicit choice to publish under the creator's public nickname.
export const namedArtistSQL=(name='a.name')=>`trim(${name}) NOT IN ('','없음','미등록','-','선택 안함','선택안함','삭제된 아티스트')`;
export const hasArtistName=name=>!!name&&!['','없음','미등록','-','선택 안함','선택안함','삭제된 아티스트'].includes(name.trim());
export const publicArtistSQL=(alias='a')=>`${namedArtistSQL(alias+'.name')} AND EXISTS(SELECT 1 FROM producers ap JOIN users au ON au.id=ap.user_id WHERE ap.id=${alias}.producer_id AND au.provider!='deleted')`;
export function artistIntroduction(bio='',detail=''){
 return detail.startsWith(bio)?detail:bio.startsWith(detail)?bio:[bio,detail].join('\n\n');
}
export function artistSelectionGuard(artist,producerId){
 return [`EXISTS(SELECT 1 FROM artists a JOIN producers p ON p.id=a.producer_id JOIN users u ON u.id=p.user_id WHERE a.id=? AND a.producer_id=? AND u.provider!='deleted' AND ${artist.selected?namedArtistSQL():"a.name='없음'"})`,[artist.id,producerId]];
}
export async function chooseArtist(env,producerId,b,genre){
 const selected=b.artist_id&&b.artist_id!=='none';
 if(selected){
  const artist=await one(env,'SELECT id,name FROM artists WHERE producer_id=? AND id=?',producerId,str(b.artist_id,80));
  if(!artist||!artist.name?.trim()||artist.name.trim()==='삭제된 아티스트')fail(404,'내 AI 아티스트를 선택해 주세요.');
  if(hasArtistName(artist.name))return {...artist,selected:true};
  if(artist.name==='없음')return {...artist,selected:false};
  return chooseArtist(env,producerId,{artist_id:'none'},genre);
 }
 const name=b.artist_id==='none'?'없음':str(b.artist||'',60,false)||'없음';
 if(!hasArtistName(name)&&name!=='없음')fail(400,'아티스트 이름을 확인해 주세요.');
 let artist=await one(env,'SELECT id,name FROM artists WHERE producer_id=? AND name=?',producerId,name);
 if(!artist){
  await run(env,'INSERT INTO artists(id,producer_id,name,bio,genre,created) SELECT ?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM artists WHERE producer_id=? AND name=?)',id(),producerId,name,str(b.artist_bio||'',1000,false),genre,now(),producerId,name);
  artist=await one(env,'SELECT id,name FROM artists WHERE producer_id=? AND name=?',producerId,name);
  if(!artist)fail(409,'아티스트가 변경되었습니다. 다시 선택해 주세요.');
 }
 return {...artist,selected:hasArtistName(name)};
}
