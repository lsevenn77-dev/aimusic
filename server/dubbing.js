import {officialEpisodeSoundRevision} from './dubbing-episode-sound-revision.js';
import {dubbingEditorDraftRoute} from './dubbing-editor-drafts.js';
import {dubbingEditInput} from './dubbing-edit-ai.js';
import {officialRebuild} from './dubbing-original-rebuild.js';
import {copyDubbingPoster,discardDubbingPoster,dubbingPosterSQL,projectPoster} from './dubbing-poster.js';
import {prepareListening,sceneFields,readScenePhoto,stagedWorkCover,markListeningImage} from './scene-photos.js';
import {initialListeningTemplate,listeningDescriptionInput} from './listening.js';
import {dubbingGifts} from './gifts.js';
import {recordDubbingPlay,dubbingPlayCountSQL} from './dubbing-plays.js';
import {dubbingDiscoveryCounts,eligibleDubFinal,noBlockedDubCast} from './dubbing-discovery.js';
import {dubbingSettings} from './dubbing-settings.js';
import {completedDubbingWorks} from './profile-works.js';
import {dubbingHoldSQL} from './collaboration-withdrawal.js';
import {attachWorkCollaborations} from './work-collaboration.js';
import {officialDubbingProducerId} from '../shared/dubbing-official.js';
import {dubbingVersions,startDubbingPerformance,deleteDubbingProject} from './dubbing-performances.js';
import {dubbingVisibleSQL,dubbingPartSQL,dubbingRemoved,dubbingOwnerVisibleSQL,retainedDubbingSQL} from './dubbing-access.js';
import {dubbingCommunityStatus,dubbingCommunityRoute} from './dubbing-community.js';
import {dubbingOwnerReports,dubbingReportRoute} from './dubbing-reports.js';
import {dubbingGoldEnabled,reconcileDubbingGold} from './dubbing-gold.js';
import {one,rows,query,run,now,id,json,fail,rate} from './db.js';
import {requireUser,hash} from './auth.js';
import {publicNameSQL} from './identity.js';
import {dubbingOptions,validateDubbingScript,dubbingTimeline,DUBBING_MODEL,DUBBING_GENRES,DUBBING_DAILY_AD_LIMIT} from '../shared/dubbing.js';
import {dubbingAIAvailable,generateDubbingScript} from './dubbing-ai.js';
import {generationResult} from './dubbing-generation.js';
import {dubbingSoundStatus,dubbingSoundProjectRoute} from './dubbing-sound.js';
import {pikaAvailable} from './dubbing-pika.js';
import {dubbingQuota,reserveDubbingGeneration} from './dubbing-quota.js';
import {dubbingRewardRoute} from './dubbing-rewarded.js';
import {dubbingRewardAvailable} from './dubbing-ad-config.js';
import {dubbingRecordingRoute,dubbingRecordingStatus,recordingEnabled} from './dubbing-recording.js';
import {dubbingCastingRoute,castingInfo,baseRecordingSQL,CASTING_LICENSE} from './dubbing-casting.js';

const uuid=value=>{if(typeof value!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))fail(400,'요청 식별자를 확인해 주세요.');return value;};
const revision=value=>{if(!Number.isSafeInteger(value)||value<1)fail(400,'저장 버전을 확인해 주세요.');return value;};
const conflict=()=>fail(409,'다른 변경이 먼저 저장되었습니다. 최신 내용을 다시 불러와 주세요.');
const activeOwner="EXISTS(SELECT 1 FROM users u WHERE u.id=dubbing_projects.owner_id AND u.provider!='deleted')";
const unblocked=`NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.user_id=? AND b.blocked_id=p.owner_id) OR (b.blocked_id=? AND b.user_id=p.owner_id))`;
async function project(env,pid,user){
 const p=await one(env,`SELECT p.*,${retainedDubbingSQL()} retained_voice,(p.source='ai' OR EXISTS(SELECT 1 FROM dubbing_projects original WHERE original.id=p.root_id AND original.script_key=p.script_key AND original.source='ai')) ai_script,${dubbingPartSQL('p','script')} script_visible,${dubbingPartSQL('p','final')} final_visible,
  COALESCE((SELECT root.owner_id FROM dubbing_projects root WHERE root.id=p.root_id),p.owner_id) script_owner,${dubbingPosterSQL} posterUrl,${publicNameSQL('u')} owner_name FROM dubbing_projects p JOIN users u ON u.id=p.owner_id
  WHERE p.id=? AND ${dubbingOwnerVisibleSQL()} AND NOT ${dubbingHoldSQL()} AND (p.visibility='public' OR p.owner_id=? OR EXISTS(SELECT 1 FROM dubbing_role_claims c WHERE c.project_id=p.id AND c.user_id=?)) AND ${unblocked}`,pid,user?.id||'',user?.id||'',user?.id||'',user?.id||'');
 if(!p||p.deleted_at||(!p.script_visible&&(!p.final_visible||p.state!=='complete'))||(p.root_id&&p.state==='complete'&&!p.final_visible))fail(404,'더빙 작품을 찾을 수 없습니다.');
 if(p.root_id&&!p.retained_voice&&!await one(env,`SELECT p.id FROM dubbing_projects p WHERE p.id=? AND ${dubbingVisibleSQL('p','legacy')} AND ${unblocked}`,p.root_id,user?.id||'',user?.id||''))fail(404,'삭제되었거나 이용이 중단된 대본입니다.');
 if(p.retained_voice&&!await one(env,`SELECT p.id FROM dubbing_projects p WHERE p.id=? AND ${dubbingVisibleSQL('p','final')}`,p.id))fail(404,'더빙 작품을 찾을 수 없습니다.');
 p.removed=await dubbingRemoved(env,p.id);if(p.removed&&p.owner_id!==user?.id)fail(404,'더빙 작품을 찾을 수 없습니다.');
 return p;
}
export {project as readDubbingProject};
function owner(p,user){requireUser(user);if(p.owner_id!==user.id)fail(404,'더빙 작품을 찾을 수 없습니다.');}
async function dto(env,p,user){
 const claims=await rows(env,`SELECT c.role_id,c.user_id,${publicNameSQL('u')} name FROM dubbing_role_claims c JOIN users u ON u.id=c.user_id
  WHERE c.project_id=? AND u.provider!='deleted'`,p.id);
 const script=p.script_visible?JSON.parse(p.script_json):{roles:[],scenes:[],lines:[],soundCues:[]},casting=await castingInfo(env,p,user);
 const roles=script.roles.map(r=>{const c=claims.find(c=>c.role_id===r.id);const blocked=c&&env.AIFECT_BLOCKED?.includes(c.user_id);
  return {...r,claimed:!!c,mine:!!user&&c?.user_id===user.id,participant:c?(blocked?'참여자':c.name):null,participantUserId:c&&!blocked?c.user_id:null};});
 const canParticipate=!p.removed&&p.visibility==='public'&&['recruiting','recording'].includes(p.state)&&!casting.draft&&!casting.combination?.closed
  &&p.owner_id!==user?.id&&!roles.some(r=>r.mine)&&roles.some(r=>!r.claimed);
 if(p.state==='complete')await attachWorkCollaborations(env,[],[p],user);
 return {...(p.collaboration?{collaboration:p.collaboration}:{}),posterUrl:p.posterUrl,canEditPoster:!p.removed&&p.owner_id===user?.id,canRecordMultipleRoles:user?.id===officialDubbingProducerId,removed:!!p.removed,community:await dubbingCommunityStatus(env,p,user),reports:p.owner_id===user?.id?await dubbingOwnerReports(env,p):[],id:p.id,title:p.title,ownerName:p.owner_name,ownerId:p.owner_id,isOwner:p.owner_id===user?.id,options:p.script_visible?JSON.parse(p.options_json):{genres:[]},script,scriptAvailable:!!p.script_visible,isScriptOwner:p.script_owner===user?.id,
  ...sceneFields('dubbing',p),listening_description:p.listening_description||'',canParticipate,
  source:p.source,aiScript:!!(p.script_visible&&p.ai_script),rootId:p.root_id||p.id,versions:await dubbingVersions(env,p,user),state:p.state,visibility:p.visibility,revision:p.revision,duration:p.duration,created:p.created,updated:p.updated,
  roles,
  canEdit:!p.removed&&!p.root_id&&p.owner_id===user?.id&&!p.first_recorded_at&&claims.length===0&&p.visibility==='private'&&!await one(env,'SELECT id FROM dubbing_projects WHERE root_id=? LIMIT 1',p.id),recordingAvailable:recordingEnabled(env),recording:await dubbingRecordingStatus(env,p,user),
  casting,sound:p.script_visible&&!p.retained_voice?await dubbingSoundStatus(env,p):{state:'unavailable'}};
}

async function saveDubbingListening(env,p,user,body){
 owner(p,user);
 const description=listeningDescriptionInput(body);
 const template=body.scene_photos!==undefined||body.listening_template!==undefined?await prepareListening(env,'dubbing',p,user,body):undefined;
 const destination={id:p.id,owner_id:user.id};
 const staged=await stagedWorkCover(env,'dubbing',p,body.work_photo_version);
 let poster=staged?.version||'';
 if(!poster&&template!==undefined&&p.root_id&&!p.poster_version&&p.posterUrl){
  const source=await one(env,'SELECT id,owner_id,poster_version FROM dubbing_projects WHERE id=?',p.root_id);
  poster=await copyDubbingPoster(env,source,destination);
 }
 try{
  const saved=await query(env,`UPDATE dubbing_projects SET listening_template=COALESCE(?,listening_template),listening_description=COALESCE(?,listening_description),revision=revision+1,updated=?,
   poster_version=CASE WHEN ?!='' THEN ? ELSE poster_version END
   WHERE id=? AND owner_id=? AND revision=? AND poster_version=? AND ${activeOwner} AND ${dubbingVisibleSQL('dubbing_projects')} RETURNING id`,
   template??null,description??null,now(),poster,poster,p.id,user.id,revision(body.revision),p.poster_version).first();
  if(!saved)conflict();
  if(staged&&p.poster_version)await markListeningImage(env,'dubbing-poster',p,p.poster_version);
 }finally{await discardDubbingPoster(env,destination,poster);}
 return json({project:await dto(env,await project(env,p.id,user),user)});
}
async function storeScript(env,ownerId,pid,script,rev){
 if(!env.BUCKET)fail(503,'대본 저장소 연결이 필요합니다.');
 const key=`dubbing/${ownerId}/${pid}/scripts/${rev}-${id()}.json`;
 try{await env.BUCKET.put(key,JSON.stringify({script,soundPlan:script.soundCues,timeline:dubbingTimeline(script)}),{httpMetadata:{contentType:'application/json',cacheControl:'private, no-store'}});}
 catch{fail(503,'대본을 저장하지 못했습니다. 내용을 유지한 채 다시 시도해 주세요.');}
 return key;
}
async function discard(env,key){
 // A lost DB response may follow a successful commit. Never delete a referenced object.
 try{if(!await one(env,'SELECT id FROM dubbing_projects WHERE script_key=?',key))await env.BUCKET.delete(key);}
 catch{/* Unknown outcome: keep the private object for reconciliation. */}
}
export async function dubbingRoute(req,env,path,user){
 if(!path.startsWith('/api/dubbing/'))return null;
 if(path==='/api/dubbing/config'&&req.method==='GET')return json({enabled:env.DUBBING_ENABLED==='true',aiAvailable:env.DUBBING_ENABLED==='true'&&dubbingAIAvailable(env),model:DUBBING_MODEL,recordingAvailable:recordingEnabled(env),soundAvailable:env.DUBBING_ENABLED==='true'&&env.DUBBING_SOUND_ENABLED==='true',pikaAvailable:pikaAvailable(env),soundPriceGold:(await dubbingSettings(env)).soundGold,goldChargingEnabled:dubbingGoldEnabled(env),quota:env.DUBBING_ENABLED==='true'&&user?{...await dubbingQuota(env,user.id),rewardedAdAvailable:dubbingRewardAvailable(req,env)}:null});
 if(env.DUBBING_ENABLED!=='true')fail(503,'더빙 스튜디오를 준비하고 있습니다.');
 const draft=await dubbingEditorDraftRoute(req,env,path,user);if(draft)return draft;
 const casting=await dubbingCastingRoute(req,env,path,user);if(casting)return casting;
 const reward=await dubbingRewardRoute(req,env,path,user);if(reward)return reward;
 const url=new URL(req.url),method=req.method;
 if(path==='/api/dubbing/payments'&&method==='GET'){
  requireUser(user);
  return json({payments:await rows(env,`SELECT o.job_id id,o.project_id projectId,COALESCE(p.title,'삭제된 작품') title,o.gold,o.state,o.created,
   COALESCE((SELECT SUM(refunded_gold) FROM dubbing_gold_lots l WHERE l.job_id=o.job_id),0) refundedGold
   FROM dubbing_gold_orders o LEFT JOIN dubbing_projects p ON p.id=o.project_id WHERE o.user_id=? ORDER BY o.created DESC,o.job_id DESC LIMIT 50`,user.id)});
 }
 if(path==='/api/dubbing/projects'&&method==='GET'){
  const tab=url.searchParams.get('tab')||'latest';if(!['latest','popular','open','complete','mine'].includes(tab))fail(400,'목록을 확인해 주세요.');
  const search=(url.searchParams.get('q')||'').trim().slice(0,100);
  const genre=url.searchParams.get('genre')||'';if(genre&&!DUBBING_GENRES.includes(genre))fail(400,'장르를 확인해 주세요.');
  if(tab==='mine')requireUser(user);
  const offset=Math.max(0,Math.min(10000,Math.floor(Number(url.searchParams.get('offset'))||0)));
  const discovery=url.searchParams.get('discovery')==='1'&&tab!=='mine';
  const castingRoles=discovery&&tab==='open'&&url.searchParams.get('castingRoles')==='1';
  const roleColumns=castingRoles?`json_extract(p.script_json,'$.roles') cast_roles,(${baseRecordingSQL('r.role_id','p.id','p.owner_id')}) base_role,`:'';
  const where=tab==='mine'?`(p.owner_id=? OR EXISTS(SELECT 1 FROM dubbing_role_claims c WHERE c.project_id=p.id AND c.user_id=?))`:`p.visibility='public'${tab==='open'?` AND p.root_id IS NULL AND NOT ${retainedDubbingSQL()}`:" AND p.state='complete'"}`;
  const retired=tab==='open'?" AND NOT EXISTS(SELECT 1 FROM admin_audit a WHERE a.id=p.id||':original-retired')":'';
  const list=await rows(env,`SELECT p.id,${roleColumns}${dubbingPosterSQL} posterUrl,p.root_id,p.owner_id,p.title,p.options_json,p.role_count,p.duration,p.state,p.visibility,p.created,p.updated,${discovery?`root.title root_title,root.owner_id root_owner_id,${publicNameSQL('creator')} root_owner_name,${dubbingPlayCountSQL('p')} plays,`:''} ${publicNameSQL('u')} owner_name,
   EXISTS(SELECT 1 FROM dubbing_sound_jobs j WHERE j.project_id=p.id AND j.script_key=p.script_key AND j.state='ready' AND j.mode='ai' AND COALESCE(j.output_key,'')!=''
    AND EXISTS(SELECT 1 FROM json_each(j.timeline_json,'$.sounds') cue WHERE json_extract(cue.value,'$.kind') IN ('sfx','ambient') AND json_extract(cue.value,'$.volume')>0)) has_sound_effects,
   (SELECT COUNT(*) FROM dubbing_role_claims c WHERE c.project_id=p.id) participants FROM dubbing_projects p JOIN users u ON u.id=p.owner_id
   ${discovery?'JOIN dubbing_projects root ON root.id=COALESCE(p.root_id,p.id) JOIN users creator ON creator.id=root.owner_id':''}
   WHERE ${dubbingOwnerVisibleSQL()} AND p.deleted_at=0 AND (p.root_id IS NULL OR ${retainedDubbingSQL()} OR EXISTS(SELECT 1 FROM dubbing_projects root WHERE root.id=p.root_id AND root.deleted_at=0)) AND ${where}${retired} AND ${unblocked} ${tab==='mine'?'':`AND ${dubbingVisibleSQL('p',tab==='open'?'script':'final')}`}
   ${discovery?'AND '+noBlockedDubCast('p')+(tab==='open'?'':' AND '+eligibleDubFinal('p')):''}
   ${search?'AND (p.title LIKE ? OR '+publicNameSQL('u')+' LIKE ?)':''}
   ${genre?"AND EXISTS(SELECT 1 FROM json_each(p.options_json,'$.genres') g WHERE g.value=?)":''}
   ORDER BY ${tab==='popular'?'(SELECT COUNT(*) FROM likes WHERE dubbing_id=p.id) DESC,':''}${tab==='latest'?'p.updated':'p.created'} DESC,p.id LIMIT 25 OFFSET ?`,
   ...(castingRoles?[CASTING_LICENSE]:[]),...(tab==='mine'?[user.id,user.id]:[]),user?.id||'',user?.id||'',...(discovery?[user?.id||'',user?.id||'']:[]),...(search?['%'+search+'%','%'+search+'%']:[]),...(genre?[genre]:[]),offset);
  const counts=discovery?await dubbingDiscoveryCounts(env,list,user):null;
  return json({projects:list.map(p=>{
   const options=JSON.parse(p.options_json),rootId=p.root_id||p.id;
   return {id:p.id,posterUrl:p.posterUrl,title:p.title,genres:options.genres,roleCount:p.role_count,duration:p.duration,state:p.state,visibility:p.visibility,reusable:tab==='open',
    hasSoundEffects:!!p.has_sound_effects,ownerName:p.owner_name,ownerId:p.owner_id,participants:p.participants,created:p.created,
    ...(castingRoles?{availableRoles:JSON.parse(p.cast_roles||'[]').filter(role=>role.id!==p.base_role).map(role=>role.name)}:{}),
    ...(discovery?{rootId,rootTitle:p.root_title,isOfficialOriginal:p.root_owner_id===officialDubbingProducerId,rootOwnerName:p.root_owner_name,activeCount:0,weeklyActiveCount:0,completedCount:0,...counts.get(rootId),beginnerRecommended:options.beginnerRecommended===true,plays:p.plays}:{})};
  }),nextOffset:list.length===25?offset+25:null});
 }
 if(path==='/api/dubbing/generations'&&method==='POST'){
  requireUser(user);const body=await req.json(),gid=uuid(body.requestId),options=dubbingOptions(body.options),edit=dubbingEditInput(body.edit);
  const inputHash=edit?'edit:'+await hash(JSON.stringify([options,edit])):await hash(JSON.stringify(options));
  let g=await one(env,'SELECT * FROM dubbing_generations WHERE id=?',gid);
  if(g){if(g.user_id!==user.id)fail(404,'생성 요청을 찾을 수 없습니다.');if(g.input_hash!==inputHash)conflict();return generationResult(env,g);}
  if(!dubbingAIAvailable(env))fail(503,'AI 대본 연동 대기 중입니다. 직접 대본을 작성할 수 있습니다.');
  await rate(env,'dubbing-ai-user:'+user.id,20,86400);await rate(env,'dubbing-ai-all',100,86400);
  const reserved=await reserveDubbingGeneration(env,user.id,gid,inputHash);
  if(!reserved){g=await one(env,'SELECT * FROM dubbing_generations WHERE id=? AND user_id=?',gid,user.id);if(!g)fail(429,`오늘의 대본 작성 횟수를 모두 사용했습니다. 광고 보상은 하루 최대 ${DUBBING_DAILY_AD_LIMIT}회까지 받을 수 있습니다.`);if(g.input_hash!==inputHash)conflict();return generationResult(env,g);}
  try{
   await run(env,"UPDATE dubbing_generations SET result_json=? WHERE id=? AND state='running'",JSON.stringify({options,...(edit?{edit}:{})}),gid);
   const recent=await rows(env,"SELECT result_json FROM dubbing_generations WHERE user_id=? AND state='ready' ORDER BY created DESC LIMIT 6",user.id);
   const previousStories=recent.map(r=>JSON.parse(r.result_json).script).filter(Boolean).map(s=>({title:s.title,scenes:s.scenes.map(sc=>({title:sc.title,description:sc.description}))}));
   const result=await generateDubbingScript(env,options,fetch,previousStories,edit);
   await run(env,"UPDATE dubbing_generations SET state=?,result_json=?,usage_json=?,provider_id=?,updated=? WHERE id=? AND state='running'",
    result.state==='running'?'running':'ready',JSON.stringify({options,...(edit?{edit}:{}),...(result.suggestions?{suggestions:result.suggestions}:{}),...(result.script?{script:result.script,model:result.model}:{})}),JSON.stringify(result.usage||{}),result.providerRequestId,now(),gid);
  }catch(e){
   // Unknown includes network failures after the provider may have accepted a request.
   const state=e.status?'failed':'unknown',message=e.status?e.message:'응답을 확인하지 못했습니다. 자동 재요청하지 않았습니다.';
   await run(env,`UPDATE dubbing_generations SET state=CASE WHEN provider_id!='' AND ?='unknown' THEN 'running' ELSE ? END,
    error=?,usage_json=CASE WHEN usage_json='{}' THEN ? ELSE usage_json END,
    provider_id=CASE WHEN provider_id!='' THEN provider_id ELSE ? END,updated=? WHERE id=? AND state='running'`,
    state,state,message,JSON.stringify(e.usage||{}),e.providerRequestId||'',now(),gid);
  }
  g=await one(env,'SELECT * FROM dubbing_generations WHERE id=? AND user_id=?',gid,user.id);
  if(!g)fail(404,'생성 요청을 찾을 수 없습니다.');
  return generationResult(env,g);
 }
 if(path==='/api/dubbing/generations/latest'&&method==='GET'){
  requireUser(user);
  const g=await one(env,"SELECT * FROM dubbing_generations WHERE user_id=? AND input_hash NOT LIKE 'sound-plan:%' AND input_hash NOT LIKE 'edit:%' ORDER BY created DESC,id DESC LIMIT 1",user.id);
  return g?generationResult(env,g):json({id:null});
 }
 const generationMatch=path.match(/^\/api\/dubbing\/generations\/([^/]+)$/);
 if(generationMatch&&method==='GET'){requireUser(user);const g=await one(env,'SELECT * FROM dubbing_generations WHERE id=? AND user_id=?',uuid(generationMatch[1]),user.id);if(!g)fail(404,'생성 요청을 찾을 수 없습니다.');return generationResult(env,g);}
 if(path==='/api/dubbing/projects'&&method==='POST'){
  requireUser(user);await rate(env,'dubbing-create:'+user.id,30,3600);
  const body=await req.json(),pid=uuid(body.id),options=dubbingOptions(body.options),script=validateDubbingScript(body.script,options);
  const creationHash=await hash(JSON.stringify({options,script})),existing=await one(env,'SELECT * FROM dubbing_projects WHERE id=?',pid);
  if(existing){if(existing.owner_id!==user.id)fail(404,'작품을 찾을 수 없습니다.');if(existing.creation_hash!==creationHash)conflict();return json({project:await dto(env,await project(env,pid,user),user)});}
  let generationId=null;
  if(body.generationId){generationId=uuid(body.generationId);if(!await one(env,"SELECT id FROM dubbing_generations WHERE id=? AND user_id=? AND state='ready'",generationId,user.id))fail(400,'AI 대본 생성 기록을 확인해 주세요.');}
  const key=await storeScript(env,user.id,pid,script,1);
  try{
   const inserted=await query(env,`INSERT INTO dubbing_projects(id,owner_id,title,options_json,script_json,script_key,creation_hash,source,generation_id,role_count,duration,write_token,created,updated)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM users WHERE id=? AND provider!='deleted') ON CONFLICT(id) DO NOTHING RETURNING id`,
    pid,user.id,script.title,JSON.stringify(options),JSON.stringify(script),key,creationHash,generationId?'ai':'manual',generationId,script.roles.length,dubbingTimeline(script).duration,id(),now(),now(),user.id).first();
   if(!inserted){await discard(env,key);const replay=await one(env,'SELECT * FROM dubbing_projects WHERE id=? AND owner_id=? AND creation_hash=?',pid,user.id,creationHash);if(!replay)conflict();}
  }catch(e){await discard(env,key);throw e;}
  return json({project:await dto(env,await project(env,pid,user),user)},201);
 }
 const match=path.match(/^\/api\/dubbing\/projects\/([^/]+)(?:\/(poster|scene-photos|listening|gifts|plays|completed|publish|unpublish|performances|claims|sound|background|recording|final|like|comments|report|appeal)(?:\/(.+))?)?$/);
 if(!match)fail(404,'요청을 찾을 수 없습니다.');
 const pid=uuid(match[1]),action=match[2],roleId=match[3],p=await project(env,pid,user);
 if(!p.script_visible&&action&&!['final','poster','scene-photos','plays','like','comments','gifts','appeal','report'].includes(action))fail(404,'공개된 대본을 찾을 수 없습니다.');
 if(!p.final_visible&&['final','plays'].includes(action))fail(404,'공개된 완성작을 찾을 수 없습니다.');
 if(p.retained_voice&&action&&!['poster','scene-photos','final','plays','like','comments','gifts','report','appeal','unpublish'].includes(action))
  fail(404,'탈퇴 후에는 기존 완성 공동작품만 이용할 수 있습니다.');
 const report=await dubbingReportRoute(req,env,p,user,action,roleId);if(report)return report;
 if(!action&&method==='DELETE')return deleteDubbingProject(req,env,p,user);
 if(p.removed&&(action||method!=='GET'))fail(403,'권리 신고 검토로 이용이 중단된 작품입니다. 이의신청을 이용해 주세요.');
 if(action==='plays'&&!roleId)return recordDubbingPlay(req,env,p,user);
 if(action==='scene-photos'&&roleId){if(p.removed)fail(403,'이용이 중단된 작품입니다.');return readScenePhoto(req,env,'dubbing',p,roleId);}
 if(action==='poster'&&!roleId)return projectPoster(req,env,p,user);
 if(action==='listening'&&!roleId&&method==='PUT')return saveDubbingListening(env,p,user,await req.json());
 if(action==='gifts'&&!roleId&&method==='GET'){
  if(p.visibility!=='public')fail(404,'공개된 더빙 작품을 찾을 수 없습니다.');
  return json(await dubbingGifts(env,p,user));
 }
 const managed=await one(env,'SELECT project_id FROM dubbing_combinations WHERE project_id=? UNION ALL SELECT project_id FROM dubbing_casting_drafts WHERE project_id=?',pid,pid);
 if(managed&&['claims','performances'].includes(action)&&method!=='GET')fail(409,'참여 조합의 빈 배역에서 녹음해 주세요. 제출된 배역은 변경할 수 없습니다.');
 if(action==='publish'&&await one(env,'SELECT project_id FROM dubbing_casting_drafts WHERE project_id=?',pid))fail(409,'개인 녹음은 녹음 화면의 공개 설정으로 제출해 주세요.');
 if(action==='completed'&&method==='GET'){
  const offset=Number(new URL(req.url).searchParams.get('offset')||0);
  if(!Number.isSafeInteger(offset)||offset<0)fail(400,'목록 위치를 확인해 주세요.');
  const items=await completedDubbingWorks(env,p.id,user,offset),total=items[0]?.total||0;
  return json({items:items.slice(0,50).map(({options_json,...t})=>({...t,genres:JSON.parse(options_json).genres||[]})),total,next_offset:items.length>50?offset+50:null});
 }
 if(action==='performances'&&method==='POST')return startDubbingPerformance(req,env,p,user);
 const community=await dubbingCommunityRoute(req,env,p,user,action,roleId);if(community)return community;
 const recording=await dubbingRecordingRoute(req,env,p,user,action,roleId);if(recording)return recording;
 if(action==='sound'&&roleId?.startsWith('official-rebuild/'))return officialRebuild(req,env,p,user,roleId.slice('official-rebuild/'.length));
 if(action==='sound'&&roleId==='revision')return officialEpisodeSoundRevision(req,env,p,user);
 const sound=await dubbingSoundProjectRoute(req,env,p,user,action);if(sound)return sound;
 if(!action&&method==='GET')return json({project:await dto(env,p,user)});
 requireUser(user);
 const body=await req.json(),rev=revision(body.revision),token=id();
 if(!action&&method==='PUT'){
  owner(p,user);const options=dubbingOptions(body.options),script=validateDubbingScript(body.script,options);
  let generationId=p.generation_id;
  if(body.generationId){generationId=uuid(body.generationId);if(!await one(env,"SELECT id FROM dubbing_generations WHERE id=? AND user_id=? AND state='ready'",generationId,user.id))fail(400,'AI 대본 생성 기록을 확인해 주세요.');}
  const key=await storeScript(env,user.id,pid,script,rev+1);
  try{
   const updated=await query(env,`UPDATE dubbing_projects SET title=?,options_json=?,script_json=?,script_key=?,role_count=?,duration=?,generation_id=?,source=?,revision=revision+1,write_token=?,updated=?
    WHERE id=? AND owner_id=? AND revision=? AND first_recorded_at=0 AND visibility='private' AND ${activeOwner} AND ${dubbingVisibleSQL('dubbing_projects')}
    AND root_id IS NULL AND NOT EXISTS(SELECT 1 FROM dubbing_projects child WHERE child.root_id=dubbing_projects.id)
    AND NOT EXISTS(SELECT 1 FROM dubbing_role_claims WHERE project_id=?) RETURNING id`,
    script.title,JSON.stringify(options),JSON.stringify(script),key,script.roles.length,dubbingTimeline(script).duration,generationId,generationId?'ai':'manual',token,now(),pid,user.id,rev,pid).first();
   if(!updated)conflict();
  }catch(e){await discard(env,key);throw e;}
  await reconcileDubbingGold(env);
 }else if(['publish','unpublish'].includes(action)&&method==='POST'){
  owner(p,user);if(action==='publish'&&body.rightsAccepted!==true)fail(400,'대본을 공개하고 함께 연기할 권한을 확인해 주세요.');
  const updated=await query(env,`UPDATE dubbing_projects SET visibility=?,state=CASE WHEN first_recorded_at>0 THEN state ELSE ? END,rights_at=?,revision=revision+1,write_token=?,updated=?,listening_template=COALESCE(listening_template,?)
   WHERE id=? AND owner_id=? AND revision=? AND ${activeOwner} AND ${dubbingVisibleSQL('dubbing_projects')} RETURNING id`,
   action==='publish'?'public':'private',action==='publish'?'recruiting':'script_ready',action==='publish'?now():p.rights_at,token,now(),action==='publish'&&!p.root_id?initialListeningTemplate():null,pid,user.id,rev).first();
  if(!updated)conflict();
 }else if(action==='claims'&&roleId&&['POST','DELETE'].includes(method)){
  if(!JSON.parse(p.script_json).roles.some(r=>r.id===roleId))fail(404,'배역을 찾을 수 없습니다.');
  const claim=await one(env,'SELECT user_id FROM dubbing_role_claims WHERE project_id=? AND role_id=?',pid,roleId);
  if(method==='POST'&&claim?.user_id===user.id)return json({project:await dto(env,p,user)});
  if(method==='DELETE'&&claim?.user_id!==user.id)fail(403,'내가 선택한 배역만 취소할 수 있습니다.');
  if(method==='DELETE'&&await one(env,'SELECT id FROM dubbing_recordings WHERE project_id=? AND role_id=?',pid,roleId))fail(409,'이미 녹음을 시작한 배역입니다. 녹음 화면에서 이어서 진행해 주세요.');
  const update=query(env,`UPDATE dubbing_projects SET revision=revision+1,write_token=?,updated=? WHERE id=? AND revision=?
   ${method==='POST'?"AND visibility='public' AND state IN ('recruiting','recording')":'AND NOT EXISTS(SELECT 1 FROM dubbing_recordings WHERE project_id=dubbing_projects.id AND role_id=?)'} AND ${activeOwner} AND ${dubbingVisibleSQL('dubbing_projects')} RETURNING id`,token,now(),pid,rev,...(method==='DELETE'?[roleId]:[]));
  const write=method==='POST'?query(env,`INSERT INTO dubbing_role_claims(project_id,role_id,user_id,created)
   SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM dubbing_projects WHERE id=? AND write_token=?) AND EXISTS(SELECT 1 FROM users WHERE id=? AND provider!='deleted')`,pid,roleId,user.id,now(),pid,token,user.id):
   query(env,'DELETE FROM dubbing_role_claims WHERE project_id=? AND role_id=? AND user_id=? AND EXISTS(SELECT 1 FROM dubbing_projects WHERE id=? AND write_token=?)',pid,roleId,user.id,pid,token);
  let result;
  try{result=await env.DB.batch([update,write]);}catch(e){if(/unique|constraint/i.test(e.message))fail(409,'이미 선택된 배역입니다. 한 작품에서는 한 배역을 선택할 수 있습니다.');throw e;}
  if(!result[0]?.results?.length)conflict();
  if(method==='DELETE'&&p.visibility==='private'&&p.owner_id!==user.id)return json({released:true,project:null});
 }else fail(405,'허용되지 않는 요청입니다.');
 return json({project:await dto(env,await project(env,pid,user),user)});
}
