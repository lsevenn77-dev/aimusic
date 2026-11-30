import {one,fail,id,json,now,rate,str} from './db.js';
import {requireUser} from './auth.js';
import {readImage,encodeStaticImage} from './images.js';
import {imageDimensions} from './artist-banner-image.js';
import {validateStillWebp} from './dubbing-poster.js';
import {objectResponse} from './storage.js';
import {defaultListeningTemplate,isListeningTemplate} from '../shared/listening.js';

const DAY=86400, limit=10, digestPattern=/^[a-f0-9]{64}$/;
const pending='listening-staging/', cleanup='listening-cleanup/';
const stageKey=(user,day,digest)=>pending+day+'/'+encodeURIComponent(user)+'/'+digest;
const photoKey=(kind,work,version)=>kind==='dubbing'
 ?'dubbing/'+work.owner_id+'/'+work.id+'/scenes/'+version
 :'images/track/'+work.id+'/scenes/'+version;
const dayNumber=()=>Math.floor(now()/DAY);

function unpack(work){
 const stored=work?.listening_template;
 // Legacy and photo-free works keep their original scalar template identifier.
 return stored?.startsWith('{')?JSON.parse(stored):{template:stored??null,photos:[]};
}
export function sceneFields(kind,work){
 const {template,photos}=unpack(work);
 const root=kind==='dubbing'?'/api/dubbing/projects/':'/api/tracks/';
 return {listening_template:template,scene_photos:photos.map(({id,name,crop})=>({id,name,...(crop&&{crop}),url:root+work.id+'/scene-photos/'+id}))};
}
export function sameListening(a,b){
 const key=work=>{const s=unpack(work);return JSON.stringify([s.template??defaultListeningTemplate,s.photos.map(p=>[p.id,p.name,p.crop??null])]);};
 return key(a)===key(b);
}
async function stagedImage(env,user,digest,method){
 for(const day of [dayNumber(),dayNumber()-1]){
  const image=await env.BUCKET[method](stageKey(user,day,digest));
  if(image)return image;
 }
 return null;
}
export async function stageScenePhoto(req,env,user){
 requireUser(user);
 if(req.method!=='PUT')fail(405,'사진 업로드 방식을 확인해 주세요.');
 await rate(env,'scene-photo:'+user.id,150,3600);
 const {data,type}=await encodeStaticImage(env,await readImage(req));
 if(type!=='image/webp')fail(400,'정지 사진을 선택해 주세요.');
 validateStillWebp(data);
 const {width,height}=imageDimensions(data,type);
 if(Math.max(width,height)>1600)fail(400,'사진의 긴 변을 1,600px 이하로 줄여 주세요.');
 const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
 const digest=Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('');
 const key=stageKey(user.id,dayNumber(),digest);
 if(!await env.BUCKET.head(key))await env.BUCKET.put(key,data,{httpMetadata:{contentType:type}});
 return json({id:digest},201);
}
export async function markListeningImage(env,kind,work,version){
 if(!version)return;
 const marker={kind,work:work.id,owner:work.owner_id||work.user_id,version};
 await env.BUCKET.put(cleanup+(dayNumber()+3)+'/'+version,JSON.stringify(marker));
}
export async function stagedWorkCover(env,kind,work,version){
 if(version===undefined)return null;
 if(typeof version!=='string'||!/^[a-f0-9-]{36}$/.test(version))fail(400,'커버사진을 다시 선택해 주세요.');
 const key=kind==='dubbing'?'dubbing/'+work.owner_id+'/'+work.id+'/posters/'+version+'.webp':'images/track/'+work.id+'/'+version;
 const head=await env.BUCKET.head(key);
 if(!head||Date.now()-Number(head.uploaded)>2*DAY*1000)fail(409,'커버사진을 다시 선택해 주세요.');
 return {version,type:head.httpMetadata?.contentType||'image/webp'};
}
export async function prepareListening(env,kind,work,user,body,source=work){
 const prior=unpack(source),own=unpack(work);
 const template=Object.hasOwn(body,'listening_template')?body.listening_template:prior.template??defaultListeningTemplate;
 if(!isListeningTemplate(template))fail(400,'감상 화면 템플릿을 다시 선택해 주세요.');
 const photos=Object.hasOwn(body,'scene_photos')?body.scene_photos:prior.photos;
 if(!Array.isArray(photos)||photos.length>limit)fail(400,'장면 사진은 최대 10장까지 등록할 수 있습니다.');
 // Older clients send only id/name, including when they reorder a work.
 const previous=[...prior.photos];
 const entries=photos.map(p=>{
  if(!p||!digestPattern.test(p.id)||typeof p.name!=='string')fail(400,'장면 사진을 다시 선택해 주세요.');
  let at=previous.findIndex(old=>old.id===p.id&&old.name===p.name);
  if(at<0)at=previous.findIndex(old=>old.id===p.id);
  const old=at<0?null:previous.splice(at,1)[0];
  const crop=Object.hasOwn(p,'crop')?p.crop:old?.crop;
  const entry={id:p.id,name:str(p.name,180)};
  if(crop!=null){
   const {x,y,zoom}=crop;
   if(![x,y,zoom].every(Number.isFinite)||x<0||x>1||y<0||y>1||zoom<1||zoom>4)fail(400,'장면 사진의 크롭 범위를 확인해 주세요.');
   entry.crop={x,y,zoom};
  }
  return entry;
 });
 const saved=[];
 for(const entry of entries){
  const existing=own.photos.find(p=>p.id===entry.id)||saved.find(p=>p.id===entry.id);
  if(existing){saved.push({...entry,version:existing.version});continue;}
  const inherited=prior.photos.find(p=>p.id===entry.id);
  const image=inherited?await env.BUCKET.get(photoKey(kind,source,inherited.version)):await stagedImage(env,user.id,entry.id,'get');
  if(!image)fail(409,'장면 사진을 다시 등록해 주세요. 기존 사진은 그대로 유지됩니다.');
  const version=id();
  // Each work owns its snapshot so account cleanup or replacement cannot break a participant's edition.
  await markListeningImage(env,kind,work,version);
  await env.BUCKET.put(photoKey(kind,work,version),image.body,{httpMetadata:{contentType:'image/webp'}});
  saved.push({...entry,version});
 }
 for(const old of own.photos)if(!saved.some(p=>p.version===old.version))await markListeningImage(env,kind,work,old.version);
 return saved.length?JSON.stringify({template,photos:saved}):template;
}
export async function readScenePhoto(req,env,kind,work,digest){
 if(!['GET','HEAD'].includes(req.method))fail(405,'사진을 조회할 수 없습니다.');
 const photo=unpack(work).photos.find(p=>p.id===digest);
 if(!photo)fail(404,'등록된 장면 사진을 찾을 수 없습니다.');
 return objectResponse(req,env,photoKey(kind,work,photo.version),'image/webp',false,{allowMirror:false});
}
export async function cleanScenePhotos(env){
 if(!env.BUCKET?.list)return;
 const today=dayNumber();
 const stages=await env.BUCKET.list({prefix:pending,limit:100});
 const expired=stages.objects.filter(o=>Number(o.key.split('/')[1])<today-1);
 if(expired.length)await env.BUCKET.delete(expired.map(o=>o.key));
 const jobs=await env.BUCKET.list({prefix:cleanup,limit:60});
 for(const job of jobs.objects){
  if(Number(job.key.split('/')[1])>today)break;
  const file=await env.BUCKET.get(job.key);
  if(!file)continue;
  const {kind,work,owner,version}=await file.json();
  const dub=kind.startsWith('dubbing'),poster=kind.endsWith('-poster');
  const table=dub?'dubbing_projects':'tracks',column=dub?'poster_version':'cover_version';
  const current=await one(env,'SELECT listening_template,'+column+' AS cover FROM '+table+' WHERE id=?',work);
  if(poster){
   if(current?.cover!==version)await env.BUCKET.delete(dub?'dubbing/'+owner+'/'+work+'/posters/'+version+'.webp':'images/track/'+work+'/'+version);
  }else if(!unpack(current).photos.some(p=>p.version===version))await env.BUCKET.delete(photoKey(kind,{id:work,owner_id:owner},version));
  await env.BUCKET.delete(job.key);
 }
}

