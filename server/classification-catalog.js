import {GENRES,MOODS,canonicalGenre,canonicalMood,genreIdentity,taxonomyIdentity,validClassificationLabel} from '../shared/genres.js';
import {trackBlockScope} from './block-policy.js';
import {fail,rows} from './db.js';

export async function publishedMood(env,input,catalog){
 const id=canonicalMood(input);
 if(MOODS.some(m=>m.id===id))return id;
 if(validClassificationLabel(id)){
  const {custom_moods}=await (catalog||publishedClassifications(env));
  const existing=custom_moods.find(m=>taxonomyIdentity(m.id)===taxonomyIdentity(id));
  if(existing)return existing.id;
 }
 fail(400,'기분·활동을 다시 선택해 주세요.');
}

export async function publishedClassifications(env){
 const block=trackBlockScope(env);
 const labels=await rows(env,`WITH public_tracks AS (
  SELECT t.id,t.genre,t.genres_json,t.moods_json FROM tracks t WHERE t.status='published' AND t.kind='original'${block.sql}
 ), labels AS (
  SELECT t.id,'genre' kind,t.genre value FROM public_tracks t
  UNION SELECT t.id,'genre',j.value FROM public_tracks t,json_each(t.genres_json) j
  UNION SELECT t.id,'mood',j.value FROM public_tracks t,json_each(t.moods_json) j
 ) SELECT kind,value,count(*) count FROM labels WHERE typeof(value)='text' GROUP BY kind,value ORDER BY count DESC,value COLLATE BINARY`,...block.args);
 const genres=new Map(),moods=new Map();
 for(const {kind,value,count} of labels){
  if(!validClassificationLabel(value)||value==='분석 대기')continue;
  if(kind==='genre'){
   const name=canonicalGenre(value),key=genreIdentity(name);
   if(!GENRES.includes(name)&&!genres.has(key))genres.set(key,name);
  }else{
   const id=canonicalMood(value),key=taxonomyIdentity(id),prior=moods.get(key);
   if(prior)prior.count+=count;
   else moods.set(key,{id,name:id,caption:'',symbol:'compass',count});
  }
 }
 return {
  custom_genres:[...genres.values()],
  custom_moods:[...moods.values()].filter(m=>!MOODS.some(official=>official.id===m.id)),
  moods:MOODS.map(m=>({...m,count:moods.get(m.id)?.count||0}))
 };
}
