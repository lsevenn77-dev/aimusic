// Kept in the existing room Durable Object. Only the signed Site bridge can
// send video-session commands. Room conversation and submitted takes are separate.
export function installVideoSessions(Room,fault){
 const proto=Room.prototype,{command,snapshot,prepareMedia,remove,canUseRoomMic}=proto;
 const mode=r=>r.data.config?.videoMode;
 const chatOpen=r=>mode(r)==='blind'&&['waiting','review'].includes(r.data.dub?.phase);
 // Release every reservation, including listeners and pending offers, before
 // the countdown. Late SFU replies must fail the room's identity checks.
 async function pauseConversation(r){
  const jobs=new Set();
  for(const m of Object.values(r.data.members)){
   for(const media of [m.pub,m.sub]){
    if(media?.sessionId){r.queueRetire(media);jobs.add(media.sessionId);}
   }
   m.pub=null;m.sub=null;m.muted=true;m.seat=null;
  }
  if(!jobs.size)return;
  await r.save();
  for(const job of r.data.cleanup)if(jobs.has(job.sessionId))r.startCleanup(job);
 }
 const performer=(r,uid)=>Object.values(r.data.dub?.cast||{}).includes(uid);
 const empty=()=>({session:crypto.randomUUID(),phase:'waiting',cast:{},requests:{},volunteers:{},ready:{},progress:{},done:{},submissions:{},votes:{},activity:{},reactions:{},queue:[],position:0,start:0});
 async function release(r,uid){
  const d=r.data.dub;
  if(!d)return;
  for(const role in d.cast)if(d.cast[role]===uid)delete d.cast[role];
  for(const field of ['requests','volunteers','ready','done','submissions','activity','progress'])if(d[field])delete d[field][uid];
 }
 function castRole(d,role,uid){
  const old=d.cast[role];
  if(old===uid)return;
  if(old)delete d.ready[old];
  if(uid){
   d.cast[role]=uid;
   delete d.ready[uid];
  }else delete d.cast[role];
  for(const id of Object.keys(d.requests))if(id===uid||d.requests[id]===role)delete d.requests[id];
 }
 // Keep manually assigned actors who have not opted into a shuffle. Give
 // unfilled roles to the lightest load first, counting lines, not seats.
 function distribute(d,members,host,shuffle){
  const pool=Object.values(members).filter(m=>!m.locked&&(m.id===host||d.volunteers[m.id])).map(m=>m.id);
  if(!pool.length)fault(409,'자동 배정에 참여할 사람이 없습니다.');
  const weight=r=>d.material.counts?.[r]||1;
  const load=new Map(pool.map(uid=>[uid,0]));
  const available=[];
  for(const r of d.material.roles){
   const uid=d.cast[r];
   if(!uid||shuffle&&load.has(uid))available.push(r);
   else if(load.has(uid))load.set(uid,load.get(uid)+weight(r));
  }
  if(!available.length)fault(409,'배정할 배역이 없습니다.');
  const before={...d.cast};
  for(const r of available.sort((a,b)=>weight(b)-weight(a))){
   const least=Math.min(...load.values());
   const possible=pool.filter(id=>load.get(id)===least);
   const changed=shuffle?possible.filter(id=>id!==before[r]):[];
   const next=changed.length?changed:possible;
   const id=next[Math.floor(Math.random()*next.length)];
   castRole(d,r,id);load.set(id,least+weight(r));
  }
 }
 async function reset(r,keep=true){
  const old=r.data.dub;
  const cast=Object.fromEntries(Object.entries(old?.cast||{}).filter(([,uid])=>r.data.members[uid]));
  r.data.dub={...empty(),...(keep&&old?{material:old.material,cast,queue:old.queue}:{})};
 }
 proto.snapshot=function(actor){
  const s=snapshot.call(this,actor),d=this.data.dub;
  if(!d||!s.self)return s;
  const {submissions,votes,ready,...pub}=d;
  if(pub.loaded&&Date.now()>=pub.start)delete pub.loaded;
  const totals={};for(const target of Object.values(votes))totals[target]=(totals[target]||0)+1;
  return {...s,dub:{...pub,voiceChat:chatOpen(this),ready:Object.keys(ready),scope:ready[actor.id],myVote:votes[actor.id],totals,canPublish:!d.material?.script&&d.phase==='review'&&Object.values(ready).every(x=>x==='public'),
   ...(d.phase==='review'?{takes:Object.values(submissions).flat()}:{} )}};
 };
 // Cast and talk permissions are independent. The same publisher limit
 // applies to members without a role and performers, with no reserved seats.
 proto.canUseRoomMic=function(p){
  return mode(this)?chatOpen(this)&&!p.locked:canUseRoomMic.call(this,p);
 };
 proto.prepareMedia=function(action,actor,...args){
  if(mode(this)){
   if(!chatOpen(this))fault(403,'각자 녹음 중에는 음성 대화가 중지됩니다.');
   const limit=this.data.config.mic_seats||8;
   if(action==='publish'&&Object.values(this.data.members).filter(m=>m.pub).length>=limit)
    fault(409,'마이크 '+limit+'개가 모두 사용 중입니다. 잠시 후 다시 켜 주세요.');
  }
  return prepareMedia.call(this,action,actor,...args);
 };
 proto.remove=async function(p,...rest){
  const d=this.data.dub;
  if(d&&d.phase!=='review'){
   if(performer(this,p.id)&&d.phase!=='waiting')await reset(this);
   await release(this,p.id);
  }
  return remove.call(this,p,...rest);
 };
 proto.command=async function(action,actor,b,roomId){
  const data=this.data,uid=actor.id;
  // Older clients may still send 'live'. Always create an isolated room.
  if(action==='create'&&!data.config&&b.videoMode!=null){
   if(b.mode!=='talk'||!['blind','live'].includes(b.videoMode))fault(400,'더빙룸 유형을 확인해 주세요.');
   const result=await command.call(this,action,actor,{...b,videoMode:'blind'},roomId);
   data.config.videoMode='blind';data.dub=empty();data.members[uid].seat=null;
   return {...result,room:data.config};
  }
  if(!mode(this))return command.call(this,action,actor,b,roomId);
  if(mode(this)!=='blind'){
   // Retire old microphone seats. Never convert consent to speak into consent to record.
   if(data.dub?.phase!=='review')await reset(this);
   await pauseConversation(this);
   data.config.videoMode='blind';data.revision++;this.notify();
  }
  if(action==='presence')return {...await command.call(this,action,actor,b,roomId),videoMode:'blind'};
  if(action==='settings'&&b.mode&&b.mode!=='talk')fault(409,'더빙룸 진행 방식을 변경할 수 없습니다.');
  if(['request-mic','approve-mic','release-mic','seat-invite','seat-answer','music','karaoke'].includes(action)
    ||action==='moderate'&&['move-seat','remove-seat'].includes(b.operation))fault(409,'더빙 배역에서 변경해 주세요.');
  if(!chatOpen(this)&&['published','self-mute'].includes(action))fault(403,'각자 녹음 중에는 음성 대화가 중지됩니다.');
  if(action!=='video-session'){
   const result=await command.call(this,action,actor,b,roomId);
   if(action==='join'&&data.members[uid]){data.members[uid].seat=null;return this.snapshot(actor);}
   return result;
  }
  this.access(actor,true);
  if(!b.generation)fault(403,'다시 입장해 주세요.');
  this.member(actor,b.generation);this.limited(actor,'requests',180);
  const d=data.dub,op=b.op,now=Date.now();
  if(!d||d.session!==b.session)fault(409,'회차가 변경되었습니다.');
  if(!['request','volunteer','loaded','queue','ready','finish','vote','blocked','withdraw','react','activity'].includes(op))this.moderator(actor);
  const waiting=()=>{if(d.phase!=='waiting')fault(409,'진행을 취소한 후 변경해 주세요.');};
  d.volunteers??={};d.progress??={};
  const role=b.role,roster=[...new Set(Object.values(d.cast))];
  const requireRole=()=>{if(!d.material?.roles.includes(role))fault(400,'배역을 확인해 주세요.');};
  if(op==='select'){
   waiting();await reset(this,false);data.dub.material=b.material;
   data.dub.queue=d.queue.filter(x=>x.id!==b.material.id);
  }else if(op==='queue'){
   if(d.queue.length>=10)fault(409,'대기열이 가득 찼습니다.');
   if(!d.queue.some(x=>x.id===b.material.id))d.queue.push({id:b.material.id,by:uid});
  }else if(op==='request'){
   waiting();requireRole();
   if(d.cast[role]||data.members[uid].locked)fault(409,'빈 배역에 신청해 주세요.');
   if(d.requests[uid]===role)delete d.requests[uid];else d.requests[uid]=role;
  }else if(op==='volunteer'){
   waiting();
   if(!d.material||data.members[uid].locked)fault(409,'작품과 참여 상태를 확인해 주세요.');
   if(b.join===true)d.volunteers[uid]=true;else delete d.volunteers[uid];
  }else if(op==='fill'||op==='shuffle'){
   waiting();
   if(!d.material)fault(409,'작품을 먼저 선택해 주세요.');
   distribute(d,data.members,uid,op==='shuffle');
  }else if(op==='assign'){
   waiting();requireRole();
   const m=data.members[b.target];
   if(!m||m.locked||!(b.target===uid||d.requests[b.target]===role))fault(403,'참여 의사를 확인해 주세요.');
   if(d.cast[role])fault(409,'이미 맡은 사람이 있습니다.');
   castRole(d,role,m.id);
  }else if(op==='withdraw'){
   if(!performer(this,uid)||d.phase==='review')fault(409,'현재 배역을 확인해 주세요.');
   if(role!=null){
    waiting();requireRole();
    if(d.cast[role]!==uid)fault(403,'내 배역만 내려놓을 수 있습니다.');
    castRole(d,role,null);
   }else{
    if(d.phase!=='waiting')await reset(this);
    await release(this,uid);
   }
  }else if(op==='ready'){
   waiting();
   if(d.material?.script&&b.scope==='public'||!performer(this,uid)||!['room','public'].includes(b.scope))fault(403,'배역과 녹음 동의를 확인해 주세요.');
   const mine=d.material.roles.filter(r=>d.cast[r]===uid);
   if((mine.length>1||b.roles!==undefined)&&(!Array.isArray(b.roles)||mine.length!==b.roles.length||!mine.every(r=>b.roles.includes(r))))fault(409,'바뀐 배역을 확인한 뒤 다시 준비해 주세요.');
   d.ready[uid]=b.scope;
  }else if(op==='start'){
   waiting();
   if(!d.material?.roles.length||!d.material.roles.every(r=>data.members[d.cast[r]]&&['room','public'].includes(d.ready[d.cast[r]])))fault(409,'모든 배역이 준비되어야 합니다.');
   d.start=now+3000;d.phase='recording';d.record=true;
   d.buffered=b.buffered===true;
   await pauseConversation(this);
  }else if(op==='activity'){
   if(d.phase!=='recording'||!performer(this,uid)||d.done[uid]||!['mic','listen','idle','check','upload'].includes(b.activity))fault(409,'녹음 상태를 확인해 주세요.');
   (d.activity||={})[uid]=b.activity;
   if(Number.isInteger(b.completed)&&Number.isInteger(b.total)&&b.completed>=0&&b.total>=b.completed&&b.total>0&&b.total<=200)d.progress[uid]={completed:b.completed,total:b.total};
  }else if(op==='react'){
   if(d.phase!=='review'||d.results||!['laugh','fire','clap','wow','heart'].includes(b.reaction))fault(409,'감상 중에 반응을 보낼 수 있습니다.');
   d.reactions||={};d.reactions[b.reaction]=(d.reactions[b.reaction]||0)+1;
  }else if(op==='finish'){
   if(!d.record||!performer(this,uid)||d.phase!=='recording'||now<d.start||d.done[uid])fault(409,'현재 제출할 수 없습니다.');
   d.submissions[uid]=b.takes;d.done[uid]=true;
   if(roster.every(x=>d.done[x])){
    d.phase='review';d.position=0;d.start=now+(d.buffered?45000:3000);
    if(d.buffered)d.loaded={};
   }
  }else if(op==='loaded'){
   if(d.phase!=='review'||!d.loaded||!performer(this,uid)||d.results||now>=d.start)return this.snapshot(actor);
   d.loaded[uid]=true;
   if(roster.every(id=>d.loaded[id]||!data.members[id])){
    d.start=Math.min(d.start,now+3000);delete d.loaded;
   }
  }else if(op==='results'&&d.phase==='review'){d.results=true;d.voting=false;delete d.loaded;}
  else if(op==='replay'&&d.phase==='review'){d.start=now+3000;d.results=false;delete d.loaded;d.replay=(d.replay||0)+1;}
  else if(op==='vote'&&d.phase==='review'&&d.voting&&roster.includes(b.target)){d.votes[uid]=b.target;}
  else if(op==='poll'&&d.phase==='review'&&!d.results){d.voting=!d.voting;}
  else if(op==='reset'||op==='blocked'){await reset(this,op==='reset');}
  else fault(409,'진행 상태를 확인해 주세요.');
  data.revision++;this.notify();return this.snapshot(actor);
 };
}
