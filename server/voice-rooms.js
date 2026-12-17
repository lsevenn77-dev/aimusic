import {talkingRoomPage} from './talking-directory.js';
import {roomThemeChoices,resolveRoomDecoration,decorateRoomResult,currentRoomHistory} from './room-decorations.js';
import {selectRoomEntitlement,themeApplicationReplay,commitRoomTheme} from './room-theme-application.js';
import {voiceMusicRoute} from './voice-music.js';
import {voiceKaraokeRoute} from './voice-karaoke.js';
import {one,rows,run,rate,json,fail,str,now} from './db.js';
import {requireUser,hash,viewerBlockedIds} from './auth.js';
import {assertUnblocked} from './account-safety.js';
import {giftRoute} from './gifts.js';
import {socialRoute} from './social.js';
import {dispatchPush} from './push.js';
import {voiceCall,voiceConfigured} from './voice-bridge.js';
export {voiceCall,voiceConfigured} from './voice-bridge.js';
import {identifier,requestId} from '../realtime/protocol.js';
import {productById,giftRuntime} from './product-catalog.js';
import {DEFAULT_ROOM_THEME} from '../shared/decorations.js';

const roomTitles={
 talk:['자유토크방','음악과 수다','편하게 이야기해요','잠깐 쉬어가는 수다방','오늘 하루 어땠어요?','음악 들으며 이야기해요','소소한 이야기','지금은 수다 시간','반가워요, 같이 얘기해요','우리 잠깐 수다 떨어요'],
 karaoke:['같이 한 곡 불러요','오늘의 노래 한 곡','마이크 켜고 노래해요','편하게 부르는 노래방','내 애창곡을 들려줄게요','한 곡씩 돌아가며 불러요','발라드 한 곡 어때요?','노래로 채우는 시간','오늘도 신나게 노래해요','노래하고 함께 응원해요']
};
function suggestedRoomTitle(mode,key,exclude=''){
 const titles=roomTitles[mode==='karaoke'?'karaoke':'talk'].filter(title=>title!==exclude);
 let index=0;
 for(const char of key)index=(index*31+char.charCodeAt(0))>>>0;
 return titles[index%titles.length];
}
async function result(response) {const r=await response.json();if(!response.ok)fail(response.status,r.error||'토킹룸 연결에 실패했습니다.');return r;}
const themeFingerprint=b=>JSON.stringify(Object.fromEntries(['theme_sku','background','inventory_id','activate_theme','revision','title','visibility','crew_id','max_members','announcement','seating_mode','mode'].filter(k=>b[k]!==undefined).map(k=>[k,b[k]])));
async function applyVoiceSettings(env,actor,room,action,input){
 const response=await voiceCall(env,actor,room,action,input);
 if(!response.ok)console.error(JSON.stringify({event:'room_settings_rejected',action,status:response.status,theme_sku:input.theme_sku,request_id:room}));
 return result(response);
}

// Only server-issued receipt events survive this match. Ordinary chat text,
// timestamps and the recipient's profile are never evidence of a room gift.
async function rememberRoomReceipts(env,source,chat){
 const receipts=chat.filter(m=>m.kind==='gift'&&m.gift?.id&&m.id==='gift-'+m.gift.id)
  .map(m=>({id:m.gift.id,sender:m.user_id}));
 if(!receipts.length)return;
 await run(env,`INSERT INTO gift_sources(currency,gift_id,source_type,source_id,source_title)
  SELECT 'gold',g.id,?,?,? FROM json_each(?) e JOIN gifts g ON g.id=json_extract(e.value,'$.id')
  AND g.sender_id=json_extract(e.value,'$.sender') WHERE g.track_id IS NULL
  ON CONFLICT(currency,gift_id) DO NOTHING`,source.type,source.id,source.title,JSON.stringify(receipts));
}
export async function roomActorContext(env,user){
 // A realtime page must not cache another user's room membership or permission.
 const [crews,followed]=await Promise.all([
  rows(env,'SELECT c.id,c.name FROM crews c JOIN crew_members m ON m.crew_id=c.id WHERE m.user_id=? LIMIT 50',user.id),
  rows(env,"SELECT DISTINCT p.user_id FROM follows f JOIN producers p ON p.id=f.target_id WHERE f.user_id=? AND f.kind='producer'",user.id)
 ]);
 // Authentication already resolves the privacy-safe public nickname. Crew
 // membership still authorizes room access, but is not part of a room label.
 const actor={id:user.id,profile_id:user.profile_id||null,name:user.name,image_version:user.image_version||'',crews:crews.map(c=>c.id),followedHosts:followed.map(p=>p.user_id),blocks:viewerBlockedIds(user)||[]};
 return {actor,crews};
}
export async function voiceRoomsRoute(req,env,path,user,ctx) {
 if(!path.startsWith('/api/voice/'))return null;
 if(path==='/api/voice/status'&&req.method==='GET')return json({enabled:voiceConfigured(env),max_members:30,mic_seats:8});
 if(path==='/api/voice/public-rooms'&&req.method==='GET'&&new URL(req.url).searchParams.has('limit')){
  if(!voiceConfigured(env))return json({enabled:false,rooms:[],next_cursor:null,crews:[]});
  const read=(action,input)=>voiceCall(env,{id:'public-directory'},'directory',action,input).then(result);
  return talkingRoomPage(env,user,new URL(req.url).searchParams,read);
 }
 if(path==='/api/voice/public-rooms'&&req.method==='GET')return json({...await decorateRoomResult(env,await result(await voiceCall(env,{id:'public-directory',crews:[],followedHosts:[],blocks:[]},'directory','list'))),crews:[]});
 requireUser(user);
 const {actor,crews}=await roomActorContext(env,user);
 if(path==='/api/voice/options'&&req.method==='GET'){
  const themes=await roomThemeChoices(env,user.id);
  const params=new URL(req.url).searchParams,mode=params.get('mode')==='karaoke'?'karaoke':'talk';
  const current=params.get('room_id')?await result(await voiceCall(env,actor,identifier(params.get('room_id')),'state')):null;
  const current_theme=current?await resolveRoomDecoration(env,current.room):null;
  const exclude=str(params.get('exclude')??'',60,false);
  const suggested_titles=Object.fromEntries(Object.keys(roomTitles).map(type=>[type,suggestedRoomTitle(type,crypto.randomUUID(),type===mode?exclude:'')]));
  return json({crews,themes,current_theme,server_now:now(),suggested_titles,suggested_title:suggested_titles[mode],preferred_theme:themes.find(t=>t.paid&&t.status==='ACTIVE')?.sku||DEFAULT_ROOM_THEME});
 }
 if(path==='/api/voice/rooms'&&req.method==='GET')return json({...await decorateRoomResult(env,await result(await voiceCall(env,actor,'directory','list'))),crews});
 if(path==='/api/voice/rooms'&&req.method==='POST') {
  if(!actor.profile_id)fail(409,'마이에서 프로필을 먼저 만들어 주세요.');
  const b=await req.json();
  await rate(env,'voice-create:'+user.id,20,3600);
  let crew_id=null;
  if(b.visibility==='crew'){
   if(!crews.length)fail(403,'소속 크루가 있어야 크루 방을 만들 수 있습니다.');
   if(crews.length!==1)fail(409,'크루 소속 정보를 확인해 주세요.');
   crew_id=crews[0].id;
   if(b.crew_id&&b.crew_id!==crew_id)fail(409,'소속 크루가 변경되었습니다. 방 만들기를 다시 열어 주세요.');
  }
  const roomId=requestId(b.request_id);
  const fingerprint=themeFingerprint(b),receipt=await themeApplicationReplay(env,user.id,roomId,roomId,'create',fingerprint);
  if(receipt||await one(env,'SELECT room_id FROM room_decorations WHERE room_id=? AND host_id=?',roomId,user.id))return json(await decorateRoomResult(env,await result(await voiceCall(env,actor,roomId,'state'))),201);
  const preferred=b.theme_sku||b.background||(await roomThemeChoices(env,user.id)).find(t=>t.paid&&t.status==='ACTIVE')?.sku||DEFAULT_ROOM_THEME;
  const selected=await selectRoomEntitlement(env,user.id,preferred,b.inventory_id,b.activate_theme===true);
  if(b.videoMode!=null&&!['live','blind'].includes(b.videoMode))fail(400,'더빙룸 유형을 확인해 주세요.');
  const title=str(b.title??'',60,false)||suggestedRoomTitle(b.mode,roomId);
  // Voice transport needs only a free base skin. Site D1 owns paid artwork and
  // the catalog, so adding a product cannot depend on a second Worker's catalog.
  const data=await applyVoiceSettings(env,actor,roomId,'create',{title,visibility:b.visibility,crew_id,max_members:b.max_members,theme_sku:selected.transport,announcement:b.announcement,seating_mode:b.seating_mode,mode:b.mode,videoMode:b.videoMode==null?undefined:'blind'});
  await commitRoomTheme(env,user.id,data.room,selected,{key:roomId,action:'create',fingerprint});return json(await decorateRoomResult(env,data),201);
 }
 const m=path.match(/^\/api\/voice\/rooms\/([\w-]+)\/([a-z-]+)$/);if(!m)fail(404,'토킹룸을 찾을 수 없습니다.');
 const [,room,action]=m;
 if(action==='socket'&&req.method==='GET') {
  if(req.headers.get('origin')!==new URL(req.url).origin||req.headers.get('upgrade')?.toLowerCase()!=='websocket')fail(403,'사이트에서 토킹룸에 다시 입장해 주세요.');
  const generation=new URL(req.url).searchParams.get('generation');if(!generation)fail(409,'토킹룸에 다시 입장해 주세요.');
  await currentRoomHistory(env,await result(await voiceCall(env,actor,room,'state',{generation})));
  return voiceCall(env,actor,room,'socket',{generation},true);
 }
 if(action==='theme'&&req.method==='GET'){
  const data=await result(await voiceCall(env,actor,room,'state'));return json({theme:await resolveRoomDecoration(env,data.room)});
 }
 if(action==='state'&&req.method==='GET')return json(await decorateRoomResult(env,await result(await voiceCall(env,actor,room,'state'))));
 if(['karaoke-search','karaoke'].includes(action)){const b=req.method==='POST'?await req.json():{};await rate(env,'voice-karaoke:'+user.id,90,60);return voiceKaraokeRoute(req,env,room,action,b,async(a,input)=>{const data=await result(await voiceCall(env,actor,room,a,input));return ['state','karaoke-library'].includes(a)?currentRoomHistory(env,data):decorateRoomResult(env,data);});}
 if(['music-search','music-stream','music-consent','music'].includes(action)){const b=req.method==='POST'?await req.json():{};await rate(env,'voice-music:'+user.id,90,60);return voiceMusicRoute(req,env,user,room,action,b,async(a,input)=>currentRoomHistory(env,await result(await voiceCall(env,actor,room,a,input))));}
 if(req.method!=='POST')fail(405,'허용되지 않는 요청입니다.');
 await rate(env,'voice-api:'+user.id,180,60);
 const b=await req.json();
 if(action==='settings'){
  const current=await result(await voiceCall(env,actor,room,'state'));
  if(current.room.host_id!==user.id)fail(403,'방장만 테마를 변경할 수 있습니다.');
  const fingerprint=themeFingerprint(b),key=b.request_id?requestId(b.request_id):crypto.randomUUID();
  if(await themeApplicationReplay(env,user.id,key,room,'settings',fingerprint))return json(await decorateRoomResult(env,current));
  if(Number(b.max_members??current.room.max_members)<current.members.length)fail(409,'현재 참여 인원보다 작게 저장할 수 없습니다.');
  if(b.visibility==='crew'){
   if(crews.length!==1)fail(403,'소속 크루가 하나인 회원만 크루 공개를 선택할 수 있습니다.');
   b.crew_id=crews[0].id;
  }
  const {theme_sku,background,inventory_id,activate_theme,...settings}=b;
  const applied=await resolveRoomDecoration(env,current.room),sku=theme_sku||background||applied.sku;
  const selected=await selectRoomEntitlement(env,user.id,sku,inventory_id||(!theme_sku&&!background?applied.inventory_id:null),activate_theme===true);
  const data=await applyVoiceSettings(env,actor,room,'settings',{...settings,theme_sku:selected.transport});
  if(settings.mode && data.room?.mode!==settings.mode)fail(502,'방 유형 변경이 확인되지 않았습니다. 방 설정을 다시 열어 주세요.');
  await commitRoomTheme(env,user.id,data.room,selected,{key,action:'settings',fingerprint,refreshVersion:!!(theme_sku||background)});return json(await decorateRoomResult(env,data));
 }
 if(action==='invite') {
  const note=String(b.note??'').trim();if(note.length>200)fail(400,'함께 보낼 메시지는 200자까지 입력해 주세요.');
  const target=await one(env,"SELECT id,user_id,name FROM producers WHERE id=? AND user_id IN (SELECT id FROM users WHERE provider!='deleted')",identifier(b.profile_id));if(!target)fail(404,'회원이 없습니다.');
  await assertUnblocked(env,user,target.user_id);if(!actor.followedHosts.some(id=>id===target.user_id))fail(403,'팔로우한 회원에게만 방 초대를 보낼 수 있습니다.');const rid=requestId(b.request_id);
  const [targetCrews,targetFollows,targetBlocks]=await Promise.all([
   rows(env,'SELECT crew_id FROM crew_members WHERE user_id=?',target.user_id),
   rows(env,"SELECT p.user_id FROM follows f JOIN producers p ON p.id=f.target_id WHERE f.user_id=? AND f.kind='producer'",target.user_id),
   rows(env,'SELECT CASE WHEN user_id=? THEN blocked_id ELSE user_id END id FROM user_blocks WHERE user_id=? OR blocked_id=?',target.user_id,target.user_id,target.user_id)
  ]);
  const {room:info}=await result(await voiceCall(env,actor,room,'invite',{generation:b.generation,target_id:target.user_id,target_crews:targetCrews.map(c=>c.crew_id),target_followed_hosts:targetFollows.map(p=>p.user_id),target_blocks:targetBlocks.map(p=>p.id)}));
  const dmPath='/api/dm/'+target.id;
  const response=await socialRoute(new Request(new URL(dmPath,req.url),{method:'POST',body:JSON.stringify({request_id:await hash('voice-invite:'+room+':'+rid),body:`「${info.title}」 ${info.mode==='karaoke'?'라이브 노래방':'토킹룸'}에 초대합니다.\nhttps://aifect.co.kr/#${info.mode==='karaoke'?'live':'voice'}/${room}${note?'\n'+note:''}`})}),env,dmPath,user);
  if(response.ok&&ctx?.waitUntil)ctx.waitUntil(dispatchPush(env));return response;
 }
 if(action==='gifts') {
  const product=giftRuntime(await productById(env,b.gift_type));
  if(!product?.gold)fail(400,'골드 선물을 선택해 주세요.');
  const pid=identifier(b.profile_id),rid=await hash('voice-gift:'+room+':'+requestId(b.request_id));
  const target=await one(env,"SELECT id,user_id,name FROM producers WHERE id=? AND user_id IN (SELECT id FROM users WHERE provider!='deleted')",pid);if(!target)fail(404,'회원이 없습니다.');
  await assertUnblocked(env,user,target.user_id);
  const prior=await one(env,'SELECT id FROM gifts WHERE sender_id=? AND request_id=?',user.id,rid);
  let source,history;
  if(!prior){
   const state=await result(await voiceCall(env,actor,room,'state',{generation:b.generation}));
   if(!state.members.some(member=>member.id===target.user_id&&member.profile_id===pid))fail(404,'선물 받을 회원이 방을 나갔습니다.');
   if(state.room?.id!==room||!state.room.title||state.room.closed)fail(409,'방 정보를 다시 확인해 주세요.');
   source={type:state.room.mode==='karaoke'?'karaoke':'talking_room',id:room,title:state.room.title};
   history=state.chat;
  }
  // Server catalogue and existing atomic FIFO ledger remain the sole authority for price and settlement.
  const giftPath='/api/producers/'+pid+'/gifts';
  const response=await giftRoute(new Request(new URL(giftPath,req.url),{method:'POST',body:JSON.stringify({gift_type:b.gift_type,quantity:b.quantity,request_id:rid})}),env,giftPath,user,source);
  if(!response.ok)return response;
  const receipt=await response.json();if(receipt.gift.free)fail(400,'토킹룸에서는 골드 선물을 선택해 주세요.');
  if(history?.length&&ctx?.waitUntil)ctx.waitUntil(rememberRoomReceipts(env,source,history));
  let animation_pending=false;
  // Only the room broadcast needs the seat owner's ID. The client receipt and stored chat keep their existing shape.
  const roomReceipt={...receipt.gift,target_id:target.user_id,
   ...(product.artwork?{image:product.image,artwork:product.artwork,animation:product.animation,effect:product.effect}:{})};
  try{await result(await voiceCall(env,actor,room,'gift-receipt',{generation:b.generation,receipt:roomReceipt,target_name:target.name}));}catch{animation_pending=true;}
  if(ctx?.waitUntil)ctx.waitUntil(dispatchPush(env));
  return json({...receipt,animation_pending},response.status);
 }
 const allowed=['join','heartbeat','leave','close','settings','seat-invite','seat-answer','self-mute','request-mic','cancel-mic','reject-mic','approve-mic','release-mic','mute','moderate','chat','publish','published','subscribe','answer'];
 if(!allowed.includes(action))fail(404,'지원하지 않는 토킹룸 요청입니다.');
 const response=await voiceCall(env,actor,room,action,b);
 if(response.ok&&action==='close')await run(env,'DELETE FROM room_decorations WHERE room_id=? AND host_id=?',room,user.id);
 // The transport service owns membership and audio, while the Site owns paid
 // theme/frame entitlement. Native listeners receive both on entry/refresh.
 if(!response.ok)return response;
 const data=await response.json();
 return json(await (['join','heartbeat'].includes(action)?decorateRoomResult(env,data):currentRoomHistory(env,data)),response.status);
}
