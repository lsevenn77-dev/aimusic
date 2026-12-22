import {one,rows,run,query,json,fail,id,now,rate,str} from './db.js';
import {requireUser,isAdmin} from './auth.js';
import {objectResponse} from './storage.js';
import {publicNameSQL} from './identity.js';
import {jobs,canUpload,media,sourceConflictSQL} from './video-jobs.js';
import {baseSQL,readPost,tracks,event,postView,validateScript} from './video-access.js';
import {videoCueEnd,videoCountInMs,videoActingTimeline} from '../shared/dubbing.js';
import {validateDubbingTake} from '../shared/dubbing-recording.js';
import {roomAction,checkRoomTake,roomScript} from './video-room.js';
import {queueMix,hasMix,serveMix,recordingLines} from './video-mix.js';

const bounded=(n,min,max)=>{if(!Number.isFinite(n)||n<min||n>max)fail(400,'음량과 싱크 값을 확인해 주세요.');return n;};
const postQuery=(env,p)=>query(env,`INSERT INTO video_posts
 (id,owner,family,version,job,parent,kind,visibility,title,description,script,allows,created)
 SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?${p.kind==='source'?` WHERE NOT EXISTS(${sourceConflictSQL})`:''}`,
 p.id,p.owner,p.family,p.version,p.job,p.parent||null,p.kind,p.visibility,
 str(p.title,100),str(p.description||'',800,false),JSON.stringify(p.timeline||{}),p.allows===false?0:1,now(),
 ...(p.kind==='source'?[p.job,p.owner,p.family]:[]));

async function publish(env,uid,b){
 await canUpload(env,uid);
 const job=await one(env,"SELECT * FROM video_jobs WHERE owner=? AND id=? AND state='ready'",uid,b.job||'');
 if(!job||b.rights!==true)fail(403,'처리 완료와 이용 허락을 확인해 주세요.');
 const pid=id(),timeline=validateScript(b,JSON.parse(job.info).ms);
 let family=pid;
 if(b.previous){
  const prev=await readPost(env,uid,b.previous);
  if(prev.kind!=='source'||prev.visibility!=='public'||prev.owner!==uid)fail(403,'등록자만 새 버전을 만들 수 있습니다.');
  family=prev.family;
 }
 const rights=JSON.stringify({job:job.id,guide:JSON.parse(job.info).guide,credit:timeline.credit,allows:b.allows!==false});
 const [created]=await env.DB.batch([
  postQuery(env,{...b,id:pid,owner:uid,kind:'source',visibility:'public',family,job:job.id,parent:null,version:pid,timeline}),
  query(env,`INSERT INTO video_events SELECT ?,id,owner,'rights',?,? FROM video_posts WHERE id=?`,id(),rights,now(),pid)
 ]);
 if(created.meta?.changes===0)fail(409,'이미 게시했거나 등록이 제한된 영상입니다. 내 작업을 확인해 주세요.');
 return json({id:pid},201);
}

async function uploadTake(req,env,user,p,lineId,params){
 const uid=user.id;
 if(p.kind!=='source'||p.visibility!=='public'||!p.enabled)fail(403,'녹음할 수 없는 소재입니다.');
 const script=JSON.parse(p.timeline);
 const minCue=params.get('minCue')==='1';
 if(params.has('minCue')&&(!minCue||p.isScript||!script.lines.length||params.get('countIn')==='1'))fail(400,'대사 녹음 구간을 확인해 주세요.');
 const filmMs=p.isScript?0:JSON.parse(p.info).ms;
 const lines=minCue?videoActingTimeline(script.lines,filmMs):p.isScript?script.lines:recordingLines(script,filmMs);
 const index=lines.findIndex(l=>l.id===lineId),cue=lines[index];
 if(!cue)fail(400,'선택한 대사를 찾을 수 없습니다.');
 // The server derives the only valid extension from the published script.
 // Existing clients still submit the unmodified cue lengths.
 const joined=params.get('joined')==='1';
 const end=joined&&!p.isScript?videoCueEnd(cue,lines[index+1]):cue.end;
 if(joined&&end===cue.end)fail(400,'같은 배역의 다음 대사까지 녹음할 수 있는 구간이 아닙니다.');
 const session=params.has('room')?await checkRoomTake(env,user,p,cue,params):null;
 const countIn=params.get('countIn');
 if(countIn&&countIn!=='1'&&countIn!=='2')fail(400,'녹음 준비 구간을 확인해 주세요.');
 const lead=countIn&&!p.isScript?videoCountInMs(lines,index,end,!session&&countIn==='1'):0;
 if(countIn&&!lead)fail(400,'이 대사에서는 앞부분을 추가로 녹음할 수 없습니다.');
 const duration=end-cue.start+lead;
 const size=Number(req.headers.get('content-length'));
 if(!size||size>4608044||req.headers.get('content-type')!=='audio/wav')fail(415,'녹음 파일을 확인해 주세요.');
 await rate(env,'video-take:'+uid,750,3600);
 const bytes=new Uint8Array(await req.arrayBuffer());
 let ms;
 try{ms=Math.round(validateDubbingTake(bytes,duration/1000).duration*1000);}
 catch(e){fail(400,e.message);}
 if(minCue||lead||!script.lines.length?bytes.length!==44+duration*96:Math.abs(ms-duration)>80)fail(400,'녹음이 중단되었습니다. 다시 녹음해 주세요.');
 // Tag the immutable draft with the server-calculated lead. An untagged
 // joined take may have the very same length, so duration alone is ambiguous.
 // Consumers position WAVs relative to the original cue, including when
 // the on-screen start borrowed a little space before that timestamp.
 const storedLead=lead+(cue.scriptStart??cue.start)-cue.start;
 const tid=id(),key='vd/takes/'+(storedLead?'count-in/'+storedLead+'/':'')+tid+'.wav';
 await env.BUCKET.put(key,bytes,{httpMetadata:{contentType:'audio/wav'}});
 try{await run(env,'INSERT INTO video_takes(id,owner,version,room_script,line,role,object_key,ms,session,created) VALUES(?,?,?,?,?,?,?,?,?,?)',tid,uid,p.isScript?null:p.id,p.isScript?p.id:null,cue.id,cue.role,key,ms,session,now());}
 catch(e){await env.BUCKET.delete(key);throw e;}
 return json({id:tid,ms},201);
}

// An origin owns its new takes once. Copies of a performance share the immutable
// take id. A failed compare-and-set leaves no partial publication (D1 batch).
export async function makeWork(env,uid,p,b,room=null){
 if(!p.enabled||!['source','open'].includes(p.kind)||p.visibility!=='public')fail(409,'합작을 모집 중인 작품을 선택해 주세요.');
 const parent=p.kind==='open'?p.id:null,pid=id();
 const inherited=parent?await tracks(env,parent):[],taken=new Set(inherited.map(t=>t.role));
 const script=JSON.parse(p.timeline),{roles}=script;
 const lines=recordingLines(script,JSON.parse(p.info).ms);
 if(!Array.isArray(b.takes)||!b.takes.length||b.takes.length>lines.length||new Set(b.takes).size!==b.takes.length||b.takes.some(t=>typeof t!=='string'))fail(400,'채택할 녹음을 확인해 주세요.');
 const mine=await rows(env,`SELECT id,role,line,owner,session,object_key FROM video_takes WHERE version=? AND origin IS NULL AND blocked=0
  AND id IN (SELECT value FROM json_each(?))`,p.version,JSON.stringify(b.takes));
 if(mine.length!==b.takes.length||mine.some(t=>room?room.cast[t.role]!==t.owner||room.session!==t.session:t.owner!==uid||t.session!==null))fail(403,'본인이 녹음하고 동의한 대사만 게시할 수 있습니다.');
 const filled=new Set(mine.map(t=>t.role));
 if(!room&&!script.lines.length&&(filled.size!==1||mine.length!==lines.filter(l=>filled.has(l.role)).length))fail(409,'한 배역의 전체 녹음을 선택해 주세요.');
 if([...filled].some(r=>taken.has(r))||new Set(mine.map(t=>t.line)).size!==mine.length||lines.some(l=>filled.has(l.role)&&!mine.some(t=>t.line===l.id)))fail(409,'빈 배역의 대사를 모두 녹음해 주세요.');
 const kind=taken.size+filled.size===roles.length?'complete':'open';
 const visibility=b.publish===true?'public':'private';
 const scope=visibility==='private'?'private':kind==='open'?'reuse':'public';
 if(b.consent!==scope||room&&(scope!=='public'||kind!=='complete'))fail(403,'게시 및 합작 이용 범위에 동의해 주세요.');
 const items=[...inherited,...mine.map(t=>{
  // Existing players already schedule each track at cue.start + offset.
  // Apply the lead once, only on the original publication of this take.
  const lead=Number(t.object_key.match(/^vd\/takes\/count-in\/(\d{1,4})\//)?.[1]||0);
  const mix=b.mix?.[t.role];
  return {take:t.id,line:t.line,volume:bounded(mix?.volume??1,0,2),
   offset:Math.round(bounded(mix?.offset??0,-1000,1000))-lead};
 })];
 const batch=[postQuery(env,{id:pid,owner:uid,job:p.job,version:p.version,family:p.family,parent,kind,visibility,title:b.title,description:b.description})];
 for(const actor of new Set(mine.map(t=>t.owner))){
  batch.push(event(env,pid,actor,'consent',{scope,version:p.version,parent,takes:mine.filter(t=>t.owner===actor).map(t=>t.id),session:room?.session}));
 }
 batch.push(query(env,`UPDATE video_takes SET origin=?,scope=? WHERE origin IS NULL AND blocked=0 AND id IN (SELECT value FROM json_each(?))`,pid,scope,JSON.stringify(b.takes)));
 // LEFT JOIN + NOT NULL on take makes a stale/missing or previously bound take abort the whole batch.
 batch.push(query(env,`INSERT INTO video_cast(post,line,take,volume,offset)
  SELECT ?1,x.value->>'line',t.id,x.value->>'volume',x.value->>'offset' FROM json_each(?2) x
  LEFT JOIN video_takes t ON t.id=(x.value->>'take') AND t.blocked=0
  AND EXISTS(SELECT 1 FROM video_posts src WHERE src.id=?4 AND src.visibility='public' AND src.blocked=0) AND
  (t.origin=?1 OR (t.scope='reuse' AND EXISTS(SELECT 1 FROM video_cast a JOIN video_posts o ON o.id=t.origin
    WHERE a.post=?3 AND a.take=t.id AND o.blocked=0 AND o.visibility IN ('public','removed')
     AND EXISTS(SELECT 1 FROM video_posts parent WHERE parent.id=?3 AND parent.visibility='public'))))`,pid,JSON.stringify(items.map(({line,take,volume,offset})=>({line,take,volume,offset}))),parent,p.version));
 batch.push(queueMix(env,pid));
 try{await env.DB.batch(batch);}catch(e){if(/constraint/i.test(e.message))fail(409,'이미 사용했거나 동의가 변경된 녹음입니다.');throw e;}
 return json({id:pid,kind,visibility},201);
}

async function catalog(env,uid,q){
 const kind=q.get('kind')||'source',mine=kind==='mine',saved=kind==='saved',version=q.get('version')||'';
 const favorite="EXISTS(SELECT 1 FROM video_events e WHERE e.target=p.id AND e.action='save' AND e.actor=?1)";
 const where=mine?`(p.owner=?1 OR EXISTS(SELECT 1 FROM video_cast c JOIN video_takes t ON t.id=c.take WHERE c.post=p.id AND t.owner=?1))`:
 saved?favorite:`p.visibility='public' AND p.kind=?2 AND (p.kind!='open' OR v.visibility='public')`;
 const offset=Math.min(10000,Math.max(0,parseInt(q.get('offset'))||0));
 const length="json_extract(j.info,'$.ms')",cast="json_array_length(v.script,'$.roles')";
 // Room pages must count and paginate only public scenes that can be picked.
 const room=kind==='source'&&q.get('room')==='1';
 const filter=` AND ${where} AND (?3='' OR p.version=?3)
  ${room?"AND v.visibility='public' AND v.allows=1":''}
  AND instr(lower(p.title||' '||${room?publicNameSQL('u'):'u.name'}||' '||p.description||' '||coalesce(json_extract(v.script,'$.tags'),'')),lower(?4))>0
  AND (?5='' OR json_extract(v.script,'$.genre')=?5)
  AND (?6='' OR json_extract(v.script,'$.language')=?6)
  AND (?7=0 OR ${cast}=?7)
  AND ${length} BETWEEN ?8 AND ?9
  ${q.get('guide')==='1'?"AND json_extract(j.info,'$.guide')=1":''}
  ${q.get('bg')==='1'?"AND json_extract(j.info,'$.mr')=1":''}
  ${q.get('favorite')==='1'?'AND '+favorite:''}`;
 const [min,max]=q.get('length')==='short'?[0,30000]:q.get('length')==='mid'?[30001,90000]:q.get('length')==='long'?[90001,300000]:[0,300000];
 const args=[uid,kind,version,(q.get('q')||'').slice(0,100),(q.get('genre')||'').slice(0,100),(q.get('language')||'').slice(0,20),Math.min(8,Math.max(0,parseInt(q.get('roles'))||0)),min,max];
 const order=q.get('sort')==='popular'?'likes DESC,':q.get('sort')==='shortest'?length+' ASC,':'';
 const items=await rows(env,baseSQL+filter+` ORDER BY ${order}p.created DESC,p.rowid DESC LIMIT 31 OFFSET ?10`,...args,offset);
 const counts=items.length?await rows(env,`SELECT version,count(*) n FROM (${baseSQL} AND p.visibility='public' AND p.kind='complete' AND p.version IN (SELECT value FROM json_each(?2))) GROUP BY version`,uid,JSON.stringify(items.map(i=>i.version))):[];
 const extras={};
 if(q.get('stats')==='1'){
  extras.total=(await one(env,'SELECT count(*) n FROM ('+baseSQL+filter+')',...args)).n;
  if(q.get('facets')==='1'){
   extras.genres=(await rows(env,`SELECT DISTINCT json_extract(timeline,'$.genre') genre FROM (${baseSQL} AND ${where} AND ?2 IS NOT NULL) WHERE genre!='' ORDER BY genre LIMIT 100`,uid,kind)).map(x=>x.genre);
  }
 }
 return json({...extras,items:items.slice(0,30).map(p=>{const {lines,roles,...card}=postView(p);

  return {...card,roleCount:roles.length,works:counts.find(c=>c.version===p.version)?.n||0};}),more:items.length>30});
}
// Fetch actions on demand. Never expose participant lists or hidden work
// counts in the catalogue, and recheck ownership on every mutation.
async function manageWork(env,uid,p){
 const owner=p.owner===uid,source=p.kind==='source';
 const cast=source?[]:await rows(env,`SELECT DISTINCT t.owner,t.role,t.origin FROM video_cast c
  JOIN video_takes t ON t.id=c.take WHERE c.post=?`,p.id);
 const mine=cast.filter(t=>t.owner===uid);
 if(!owner&&!mine.length)fail(403,'내 작업에서만 관리할 수 있습니다.');
 const ownRoles=mine.filter(t=>t.origin===p.id);
 const roles=[...new Set((ownRoles.length?ownRoles:mine).map(t=>t.role))];
 let target=p.enabled&&(source||roles.length)?p.version:null;
 // Prefer rejoining the same open parent. If it was retired, keep the
 // actor's own roles on the original scene without copying a partner.
 if(target&&p.parent&&ownRoles.length){
  const parent=await one(env,baseSQL+" AND p.id=?2 AND p.kind='open' AND p.visibility='public'",uid,p.parent);
  if(parent?.enabled&&parent.version===p.version)target=parent.id;
 }
 let linked=0;
 if(owner&&p.kind!=='complete'&&p.visibility==='public'){
  const relation=source?"p.version=?2 AND p.kind!='source'":`EXISTS(SELECT 1 FROM video_cast c
   JOIN video_takes t ON t.id=c.take WHERE c.post=p.id AND t.origin=?2)`;
  const count=await one(env,`SELECT count(*) n FROM (${baseSQL} AND p.visibility='public' AND p.id!=?2 AND ${relation})`,uid,p.id);
  linked=count.n;
 }
 return json({id:p.id,kind:p.kind,title:p.title,visibility:p.visibility,owner,roles,target,linked,
  shared:cast.some(t=>t.owner!==uid),otherAuthors:cast.some(t=>t.origin===p.id&&t.owner!==uid),
  familyRoot:source&&p.family===p.id,sourceRemoved:!!p.sourceRemoved});
}

async function admin(req,env,user,target){
 if(!isAdmin(env,user))fail(403,'관리자만 이용할 수 있습니다.');
 if(req.method==='GET'){
  const stats=await rows(env,`SELECT state,count(*) jobs,sum(attempts) attempts,sum(json_extract(info,'$.processingMs')) ms,
   sum(coalesce(json_extract(info,'$.sizes.movie'),0)+coalesce(json_extract(info,'$.sizes.guide'),0)+coalesce(json_extract(info,'$.sizes.poster'),0)) bytes FROM video_jobs GROUP BY state`);
  const posts=await rows(env,`SELECT p.id,p.family,p.title,p.version,p.owner,p.parent,p.blocked,p.kind,p.visibility,json_extract(v.script,'$.credit') credit,
   (SELECT count(*) FROM video_posts WHERE family=p.family AND kind!='source') works FROM video_posts p JOIN video_posts v ON v.id=p.version
   WHERE ?1='overview' OR p.family=(SELECT family FROM video_posts WHERE id=?1) ORDER BY p.created DESC LIMIT 200`,target);
  const history=await rows(env,"SELECT * FROM video_events WHERE action IN ('block','restore','suspend','resume','mute','unmute','withdraw') ORDER BY rowid DESC LIMIT 100");
  const takes=await rows(env,'SELECT t.id,t.owner,t.line,t.blocked,t.scope,t.origin,t.ms FROM video_takes t JOIN video_cast c ON c.take=t.id WHERE c.post=?',target);
  const reports=await rows(env,"SELECT target_id,status,reason,created FROM support_reports WHERE target_kind='video' ORDER BY created DESC LIMIT 100");
  const audio=await one(env,'SELECT count(*) recordings,coalesce(sum(ms*96+44),0) bytes FROM video_takes');
  return json({stats,posts,history,takes,reports,audio});
 }
 if(req.method!=='POST')fail(405,'지원하지 않는 요청입니다.');
 const b=await req.json(),reason=str(b.reason,500);
 const tables={block:'video_posts',restore:'video_posts',mute:'video_takes',unmute:'video_takes',suspend:'users',resume:'users'};
 if(!Object.hasOwn(tables,b.action))fail(400,'처리 유형을 확인해 주세요.');
 const table=tables[b.action];
 if(!await one(env,'SELECT id FROM '+table+' WHERE id=?',target))fail(404,'대상이 없습니다.');
 const batch=[event(env,target,user.id,b.action,{reason})];
 if(table!=='users')batch.push(query(env,'UPDATE '+table+' SET blocked=? WHERE id=?',['block','mute'].includes(b.action)?1:0,target));
 await env.DB.batch(batch);return json({ok:true});
}

export async function videoRoute(req,env,path,user){
 if(path.startsWith('/api/admin/video/'))return admin(req,env,user,path.split('/')[4]);
 requireUser(user);
 const [resource,pid,op,sub,...tail]=path.slice(11).split('/'),uid=user.id,q=new URL(req.url).searchParams,method=req.method;
 if(tail.length)fail(404,'경로를 확인해 주세요.');
 if(resource==='jobs')return jobs(req,env,uid,pid,op);
 if(resource==='rooms')return roomAction(req,env,user,pid,op,sub,makeWork,recordingLines);
 if(resource!=='posts')fail(404,'경로를 확인해 주세요.');
 if(!pid&&method==='GET')return catalog(env,uid,q);
 if(!pid&&method==='POST')return publish(env,uid,await req.json());
 if(pid?.startsWith('script_')){
  const script=await roomScript(env,user,pid);
  if(!op&&method==='GET'){
   const {timeline,...meta}=script;
   return json({...meta,...JSON.parse(timeline),tracks:[],guide:false});
  }
  if(op==='takes'&&method==='PUT'&&q.has('room'))return uploadTake(req,env,user,script,sub,q);
  fail(403,'룸에서만 사용할 수 있는 대본입니다.');
 }
 if(op==='withdraw'&&method==='POST'){
  const r=await one(env,'SELECT id FROM video_takes WHERE origin=? AND owner=?',pid,uid);
  if(!r)fail(403,'본인 녹음만 철회할 수 있습니다.');
  await env.DB.batch([query(env,"UPDATE video_takes SET scope='revoked' WHERE origin=? AND owner=?",pid,uid),event(env,pid,uid,'withdraw')]);return json({ok:true});
 }
 const p=await readPost(env,uid,pid);
 if(op==='manage'&&!sub&&method==='GET')return manageWork(env,uid,p);
 if(!op&&method==='GET'){
  const comments=await rows(env,`SELECT e.id,${publicNameSQL('u')} name,e.actor,e.detail,e.created FROM video_events e JOIN users u ON e.actor=u.id
   WHERE e.target=?1 AND e.action='comment' AND u.provider!='deleted' AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE
    (b.user_id=?2 AND b.blocked_id=e.actor) OR (b.user_id=e.actor AND b.blocked_id=?2)) ORDER BY e.rowid DESC LIMIT 100`,pid,uid);
  const view=postView(p);
  if(!view.lines.length)view.recordingLines=recordingLines(view,view.ms);
  if(await hasMix(env,p))view.mixReady=true;
  return json({...view,...(p.owner===uid&&p.kind==='source'?{jobId:p.job}:{}),tracks:await tracks(env,pid),comments:comments.map(c=>({...c,...JSON.parse(c.detail)})),mine:p.owner===uid});
 }
 if(op==='media'&&['GET','HEAD'].includes(method)){
  if(sub==='mix')return serveMix(req,env,p);
  if(sub==='movie'||sub==='poster'||(sub==='guide'&&p.kind==='source'&&p.enabled&&JSON.parse(p.info).guide))return media(req,env,p.job,sub);
  const t=await one(env,'SELECT object_key FROM video_takes t JOIN video_cast c ON c.take=t.id WHERE c.post=? AND t.id=?',pid,sub||'');
  if(!t)fail(404,'파일을 찾을 수 없습니다.');
  return objectResponse(req,env,t.object_key,'audio/wav');
 }
 if(op==='takes'&&method==='PUT')return uploadTake(req,env,user,p,sub,q);
 if(op==='works'&&method==='POST')return makeWork(env,uid,p,await req.json());
 // Remove this listing only. Existing collaborations keep their media.
 // A previously private source or track must never become accessible again.
 if(method==='DELETE'&&!sub&&(op==='recruitment'||op==='remove')){
  if(p.owner!==uid||op==='recruitment'&&p.kind!=='open')fail(403,'직접 등록한 작품만 삭제할 수 있습니다.');
  if(op==='remove'&&(q.get('kind')!==p.kind||q.get('visibility')!==p.visibility))fail(409,'작품 상태가 변경되었습니다. 내 작업에서 다시 확인해 주세요.');
  const action=p.kind==='source'?'remove_source':p.kind==='open'?'remove_recruitment':'remove_work';
  const [change]=await env.DB.batch([
   query(env,`UPDATE video_posts SET visibility=CASE WHEN visibility='public' THEN 'removed' ELSE 'removed_private' END
    WHERE id=? AND owner=? AND kind=? AND visibility=? AND visibility IN ('private','public')`,pid,uid,p.kind,p.visibility),
   event(env,pid,uid,action)
  ]);
  if(change.meta?.changes===0)fail(409,'작품 상태가 변경되었습니다. 내 작업에서 다시 확인해 주세요.');
  return json({ok:true});
 }
 if(op==='publish'&&method==='POST'&&p.owner===uid&&p.visibility==='private'){
  const scope=p.kind==='source'?'rights':p.kind==='open'?'reuse':'public';
  if((await req.json()).consent!==scope)fail(403,'공개 범위에 동의해 주세요.');
  if(p.kind==='source')await canUpload(env,uid);
  // Room recordings with several owners can never be re-released unilaterally.
  if(await one(env,"SELECT 1 FROM video_takes WHERE origin=? AND (owner!=? OR scope='revoked' OR blocked=1)",pid,uid))fail(403,'모든 출연자의 동의가 필요합니다.');
  await env.DB.batch([query(env,"UPDATE video_posts SET visibility='public' WHERE id=? AND owner=? AND visibility='private'",pid,uid),
   query(env,"UPDATE video_takes SET scope=? WHERE origin=? AND owner=? AND scope='private'",scope,pid,uid),
   event(env,pid,uid,'consent',{scope,version:p.version})]);
  return json({ok:true});
 }
 if(op==='private'&&method==='POST'&&p.owner===uid){
  await env.DB.batch([query(env,"UPDATE video_posts SET visibility='private' WHERE id=? AND visibility='public'",pid),event(env,pid,uid,'private')]);return json({ok:true});
 }
 if(p.visibility!=='public')fail(403,'공개 작품에서만 이용할 수 있습니다.');
 if(['like','save'].includes(op)&&['PUT','DELETE'].includes(method)){
  const key=JSON.stringify([pid,uid,op]);
  if(method==='PUT')await run(env,"INSERT OR IGNORE INTO video_events VALUES(?,?,?,?,'{}',?)",key,pid,uid,op,now());
  else await run(env,'DELETE FROM video_events WHERE id=?',key);
  return json({ok:true});
 }
 if(op==='comments'&&method==='POST'){
  const b=await req.json(),body=str(b.body,1000),parent=b.parent||null;
  if(parent&&!await one(env,"SELECT id FROM video_events WHERE id=? AND target=? AND action='comment'",parent,pid))fail(400,'답글 대상을 확인해 주세요.');
  await rate(env,'comment:'+uid,20,3600);await event(env,pid,uid,'comment',{body,parent}).run();return json({ok:true},201);
 }
 fail(405,'지원하지 않는 요청입니다.');
}
