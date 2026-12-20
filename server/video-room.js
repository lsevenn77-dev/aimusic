import {one,rows,fail,json,rate} from './db.js';
import {voiceCall,roomActorContext} from './voice-rooms.js';
import {readPost} from './video-access.js';
import {readDubbingProject} from './dubbing.js';
import {objectResponse} from './storage.js';
import {mixState,serveMix} from './video-mix.js';

// Read the public script through the existing checks, including holds, blocks
// and withdrawals. A reading room never copies legacy recordings or grants
// permission to publish them. The round pins the exact revision.
export async function roomScript(env,user,id){
 if(env.DUBBING_ENABLED!=='true'||!/^script_[a-f0-9-]{36}$/.test(id))fail(404,'공개 대본을 확인해 주세요.');
 const p=await readDubbingProject(env,id.slice(7),user);
 if(!p.script_visible||p.removed||p.visibility!=='public'||p.root_id||p.retained_voice||await one(env,"SELECT id FROM admin_audit WHERE id=?",p.id+':original-retired'))fail(404,'공개 원본 대본만 선택할 수 있습니다.');
 const script=JSON.parse(p.script_json);
 const roles=script.roles.map((r,i)=>({id:'r'+i,name:r.name,color:['#8eddd2','#ceafff','#ffc993'][i%3]}));
 let ms=0;
 const lines=script.lines.map((l,i)=>{
  const start=ms,end=start+Math.round(l.durationSeconds*1000);
  ms=end+Math.round(l.gapSeconds*1000);
  return {id:'l'+i,start,end,text:l.text,role:roles[script.roles.findIndex(r=>r.id===l.roleId)].id,
   scene:script.scenes.find(s=>s.id===l.sceneId)?.title||''};
 });
 if(!lines.length||ms>360000||roles.length>8)fail(404,'대본 길이와 배역을 확인해 주세요.');
 return {id,version:id,title:p.title,ms,enabled:1,kind:'source',visibility:'public',isScript:true,revision:p.revision,timeline:JSON.stringify({roles,lines})};
}
const source=(env,user,id)=>String(id).startsWith('script_')?roomScript(env,user,id):readPost(env,user?.id||'',id);
async function connection(env,user,rid,generation){
 if(!/^[\w-]{1,100}$/.test(rid||'')||!generation)fail(400,'방과 입장 정보를 확인해 주세요.');
 const {actor}=await roomActorContext(env,user);
 async function send(action,input){
  const res=await voiceCall(env,actor,rid,action,{...input,generation});
  const data=await res.json();if(!res.ok)fail(res.status,data.error||'더빙룸 연결을 확인해 주세요.');return data;
 }
 const s=await send('state',{});
 if(!s.dub||s.self!==user.id||s.generation!==generation)fail(403,'더빙룸에 먼저 입장해 주세요.');
 const d=s.dub;
 const command=input=>send('video-session',{...input,session:d.session});
 if(d.material){
  const valid=await source(env,null,d.material.id).catch(e=>{if(e.status!==404)throw e;});
  if(!valid?.enabled||d.material.script&&valid.revision!==d.material.revision){
   await command({op:'blocked'});fail(410,'이용이 제한된 소재입니다.');
  }
  await source(env,user,d.material.id);
 }
 return {s,d,command};
}
export async function checkRoomTake(env,user,p,cue,q){
 const {d}=await connection(env,user,q.get('room'),q.get('generation'));
 if(d.session!==q.get('session')||d.material?.id!==p.id||d.cast[cue.role]!==user.id||d.done[user.id]||!d.record||
 d.phase!=='recording'||Date.now()<d.start)fail(403,'지금 이 배역을 녹음할 수 없습니다.');
 return d.session;
}
// Only the exact, publicly released cast for the current round can be
// reused. A room-only screening must not create a post or a render job.
async function roomPublication(env,user,d){
 if(!d.canPublish||d.phase!=='review'||!d.takes?.length||d.material?.script)return null;
 const work=await one(env,`SELECT origin FROM video_takes WHERE session=? AND version=? AND origin IS NOT NULL
  AND id IN (SELECT value FROM json_each(?)) GROUP BY origin HAVING COUNT(*)=?`,
  d.session,d.material.id,JSON.stringify(d.takes.map(t=>t.id)),d.takes.length);
 if(!work)return null;
 const post=await readPost(env,user.id,work.origin);
 if(post.kind!=='complete'||post.visibility!=='public'||post.version!==d.material.id)fail(404,'감상할 수 없는 작품입니다.');
 return post;
}

export async function roomAction(req,env,user,rid,op,sub,makeWork,recordingLines){
 // Use the same full-length recording windows as the personal editor for
 // videos without captions. Script-only projects have no video duration.
 const timeline=p=>{
  const script=JSON.parse(p.timeline);
  return p.isScript?script:{...script,lines:recordingLines(script,JSON.parse(p.info).ms)};
 };
 const read=['GET','HEAD'].includes(req.method);
 if(!read&&req.method!=='POST')fail(405,'잘못된 요청입니다.');
 const b=read?Object.fromEntries(new URL(req.url).searchParams):await req.json();
 const {s,d,command}=await connection(env,user,rid,b.generation);
 if(read&&!op){
  if(b.publication==='1'&&d.canPublish){
   try{
    const post=await roomPublication(env,user,d);
    if(post)s.publication=await mixState(env,post);
   }catch(e){
    if(e.status!==404)throw e;
    s.publication='unavailable';
   }
  }
  return json(s);
 }
 if(d.session!==b.session)fail(409,'회차가 변경되었습니다.');
 if(read&&op==='media'&&sub==='mix'){
  const post=await roomPublication(env,user,d);
  if(!post)fail(404,'저장된 완성작이 없습니다.');
  return serveMix(req,env,post);
 }
 if(read&&op==='media'&&d.phase==='review'&&d.takes.some(t=>t.id===sub)){
  const t=await one(env,"SELECT object_key,origin FROM video_takes WHERE session=? AND id=? AND blocked=0 AND scope!='revoked'",d.session,sub);
  if(t){
   if(t.origin){
    const published=await readPost(env,user.id,t.origin);
    if(published.visibility!=='public')fail(403,'비공개로 전환된 작품입니다.');
   }
   return objectResponse(req,env,t.object_key,'audio/wav');
  }
 }
 if(read)fail(403,'모든 출연자가 완료한 뒤 감상할 수 있습니다.');
 if(!['select','queue','request','assign','withdraw','ready','start','volunteer','fill','shuffle','loaded','reset','finish','replay','vote','poll','publish','activity','react','results'].includes(op))fail(400,'더빙 동작을 확인해 주세요.');
 await rate(env,'video-room:'+user.id,90,60);
 const input={op,role:b.role,target:b.target,scope:b.scope,activity:b.activity,reaction:b.reaction};
 if(op==='volunteer')input.join=b.join===true;
 if(op==='activity'){input.completed=b.completed;input.total=b.total;}
 if(op==='start')input.buffered=b.buffered===true;
 if(op==='ready'&&b.roles!==undefined)input.roles=b.roles;
 if(op==='select'||op==='queue'){
  const p=await source(env,user,b.version||'');
  const script=timeline(p);
  if(p.kind!=='source'||p.visibility!=='public'||!p.enabled||!script.lines.length)fail(400,'배역 대사가 있는 소재를 선택해 주세요.');
  const counts=Object.fromEntries(script.roles.map(r=>[r.id,script.lines.filter(l=>l.role===r.id).length]));
  if(Object.values(counts).includes(0))fail(400,'대사가 있는 배역으로 구성된 작품을 선택해 주세요.');
  input.material={id:p.id,roles:script.roles.map(r=>r.id),counts,...(p.isScript?{script:true,revision:p.revision}:{})};
 }
 if(op==='finish'){
  if(!d.material||!Array.isArray(b.takes)||b.takes.length>200||!b.takes.length)fail(400,'출연 대사를 녹음해 주세요.');
  const v=await source(env,user,d.material.id);
  const needed=timeline(v).lines.filter(l=>d.cast[l.role]===user.id);
  const recorded=await rows(env,`SELECT id,line,object_key FROM video_takes WHERE session=? AND owner=? AND COALESCE(version,room_script)=? AND origin IS NULL AND blocked=0
    AND id IN (SELECT value FROM json_each(?))`,d.session,user.id,v.id,JSON.stringify(b.takes));
  if(!needed.length||recorded.length!==needed.length||!needed.every(l=>recorded.some(t=>t.line===l.id)))fail(409,'모든 대사의 녹음을 확인해 주세요.');
  input.takes=needed.map(l=>{
   const t=recorded.find(t=>t.line===l.id);
   const mix=b.mix?.[l.role],volume=mix?.volume??1,offset=mix?.offset??0;
   if(!Number.isFinite(volume)||volume<0||volume>2||!Number.isFinite(offset)||Math.abs(offset)>1000)fail(400,'음량과 싱크 보정을 확인해 주세요.');
   const lead=Number(t.object_key.match(/^vd\/takes\/count-in\/(\d{1,4})\//)?.[1]||0);
   return {id:t.id,line:l.id,role:l.role,volume,offset:Math.round(offset),lead};
  });
 }
 if(op==='publish'){
  if(d.material?.script||!d.canPublish||s.room.host_id!==user.id||d.phase!=='review')fail(403,'모든 출연자의 게시 동의가 필요합니다.');
  const v=await readPost(env,user.id,d.material.id);
  return makeWork(env,user.id,v,{title:v.title,publish:true,consent:'public',takes:d.takes.map(t=>t.id),mix:Object.fromEntries(d.takes.map(t=>[t.role,{volume:t.volume,offset:t.offset}]))},d);
 }
 return json(await command(input));
}
