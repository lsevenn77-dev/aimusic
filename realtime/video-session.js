// Kept in the existing room Durable Object. Only the signed Site bridge can
// send video-session commands. A blind room has no SFU sessions at any time.
export function installVideoSessions(Room,fault){
 const proto=Room.prototype,{command,snapshot,prepareMedia,remove}=proto;
 const mode=r=>r.data.config?.videoMode;
 const performer=(r,uid)=>Object.values(r.data.dub?.cast||{}).includes(uid);
 const empty=()=>({session:crypto.randomUUID(),phase:'waiting',cast:{},requests:{},ready:{},done:{},submissions:{},votes:{},activity:{},reactions:{},queue:[],position:0,start:0});
 async function release(r,uid){
  const d=r.data.dub,m=r.data.members[uid];
  if(m){await r.stopPublish(m);m.seat=null;m.muted=true;}
  if(!d)return;
  for(const role in d.cast)if(d.cast[role]===uid)delete d.cast[role];
  for(const field of ['requests','ready','done','submissions','activity'])if(d[field])delete d[field][uid];
 }
 async function reset(r,keep=true){
  const old=r.data.dub;
  for(const m of Object.values(r.data.members)){await r.stopPublish(m);m.muted=true;if(!keep)m.seat=null;}
  const cast=Object.fromEntries(Object.entries(old?.cast||{}).filter(([,uid])=>r.data.members[uid]));
  r.data.dub={...empty(),...(keep&&old?{material:old.material,cast,queue:old.queue}:{})};
 }
 proto.snapshot=function(actor){
  const s=snapshot.call(this,actor),d=this.data.dub;
  if(!d||!s.self)return s;
  const {submissions,votes,ready,...pub}=d;
  const totals={};for(const target of Object.values(votes))totals[target]=(totals[target]||0)+1;
  return {...s,dub:{...pub,ready:Object.keys(ready),scope:ready[actor.id],myVote:votes[actor.id],totals,canPublish:!d.material?.script&&d.phase==='review'&&Object.values(ready).every(x=>x==='public'),
   ...(d.phase==='review'?{takes:Object.values(submissions).flat()}:{} )}};
 };
 proto.prepareMedia=function(action,actor,...args){
  if(mode(this)==='blind'||mode(this)&&action==='publish'&&(!performer(this,actor.id)||this.data.dub.phase==='review'))fault(403,'이 방에서는 음성을 송출할 수 없습니다.');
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
  if(action==='presence'&&mode(this))return {...await command.call(this,action,actor,b,roomId),videoMode:mode(this)};
  if(action==='create'&&!data.config&&['live','blind'].includes(b.videoMode)){
   if(b.mode!=='talk')fault(400,'더빙룸 유형을 확인해 주세요.');
   const result=await command.call(this,action,actor,b,roomId);
   data.config.videoMode=b.videoMode;data.dub=empty();data.members[uid].seat=null;
   return {...result,room:data.config};
  }
  if(!mode(this))return command.call(this,action,actor,b,roomId);
  const blind=mode(this)==='blind';
  if(action==='settings'&&b.mode&&b.mode!=='talk')fault(409,'더빙룸 진행 방식을 변경할 수 없습니다.');
  if(['request-mic','approve-mic','release-mic','seat-invite','seat-answer','music','karaoke'].includes(action)
    ||action==='moderate'&&['move-seat','remove-seat'].includes(b.operation))fault(409,'더빙 배역에서 변경해 주세요.');
  if((action==='published'||action==='self-mute'&&!b.muted)&&(blind||data.dub.phase==='review'||!performer(this,uid)))fault(403,'배정된 실시간 출연자만 송출할 수 있습니다.');
  if(action!=='video-session'){
   const result=await command.call(this,action,actor,b,roomId);
   if(action==='join'&&data.members[uid]&&(!performer(this,uid)||blind)){data.members[uid].seat=null;return this.snapshot(actor);}
   return result;
  }
  this.access(actor,true);
  if(!b.generation)fault(403,'다시 입장해 주세요.');
  this.member(actor,b.generation);this.limited(actor,'requests',180);
  const d=data.dub,op=b.op,now=Date.now();
  if(!d||d.session!==b.session)fault(409,'회차가 변경되었습니다.');
  if(!['request','queue','ready','finish','vote','blocked','withdraw','react','activity'].includes(op))this.moderator(actor);
  const waiting=()=>{if(d.phase!=='waiting')fault(409,'진행을 취소한 후 변경해 주세요.');};
  const role=b.role,roster=Object.values(d.cast);
  const requireRole=()=>{if(!d.material?.roles.includes(role))fault(400,'배역을 확인해 주세요.');};
  if(op==='select'){
   waiting();await reset(this,false);data.dub.material=b.material;
   data.dub.queue=d.queue.filter(x=>x.id!==b.material.id);
  }else if(op==='queue'){
   if(d.queue.length>=10)fault(409,'대기열이 가득 찼습니다.');
   if(!d.queue.some(x=>x.id===b.material.id))d.queue.push({id:b.material.id,by:uid});
  }else if(op==='request'){
   requireRole();d.requests[uid]=role;
  }else if(op==='assign'){
   waiting();requireRole();
   const m=data.members[b.target];
   if(!m||m.locked||!(b.target===uid||d.requests[b.target]===role))fault(403,'참여 의사를 확인해 주세요.');
   if(d.cast[role])await release(this,d.cast[role]);
   await release(this,m.id);d.cast[role]=m.id;m.seat=blind?null:d.material.roles.indexOf(role);
  }else if(op==='withdraw'){
   if(!performer(this,uid)||d.phase==='review')fault(409,'현재 배역을 확인해 주세요.');
   if(d.phase!=='waiting')await reset(this);
   await release(this,uid);
  }else if(op==='ready'){
   waiting();
   if(d.material?.script&&b.scope==='public'||!performer(this,uid)||!(blind?['room','public']:['live','room','public']).includes(b.scope))fault(403,'배역과 녹음 동의를 확인해 주세요.');
   d.ready[uid]=b.scope;
  }else if(op==='start'){
   waiting();
   if(!d.material||!roster.length||roster.length!==d.material.roles.length||!roster.every(x=>data.members[x]&&d.ready[x]))fault(409,'모든 배역이 준비되어야 합니다.');
   d.start=now+3000;d.phase=blind?'recording':'playing';d.record=roster.every(x=>d.ready[x]!=='live');
  }else if(op==='pause'||op==='resume'){
   if(blind||Object.keys(d.done).length||d.phase!==(op==='pause'?'playing':'paused'))fault(409,'재생 상태를 확인해 주세요.');
   if(op==='pause'){d.position+=Math.max(0,now-d.start);d.phase='paused';}
   else{d.start=now+1000;d.phase='playing';}
  }else if(op==='activity'){
   if(!blind||d.phase!=='recording'||!performer(this,uid)||d.done[uid]||!['mic','listen','idle','check'].includes(b.activity))fault(409,'녹음 상태를 확인해 주세요.');
   (d.activity||={})[uid]=b.activity;
  }else if(op==='react'){
   if(!['playing','review'].includes(d.phase)||d.results||!['laugh','fire','clap','wow','heart'].includes(b.reaction))fault(409,'감상 중에 반응을 보낼 수 있습니다.');
   d.reactions||={};d.reactions[b.reaction]=(d.reactions[b.reaction]||0)+1;
  }else if(op==='finish'){
   if(!d.record||!performer(this,uid)||!['playing','recording'].includes(d.phase)||now<d.start||d.done[uid])fault(409,'현재 제출할 수 없습니다.');
   d.submissions[uid]=b.takes;d.done[uid]=true;
   if(roster.every(x=>d.done[x])){
    d.phase='review';d.position=0;d.start=now+3000;
    for(const x of roster)await this.stopPublish(data.members[x]);
   }
  }else if(op==='results'&&d.phase==='review'){d.results=true;d.voting=false;}
  else if(op==='replay'&&d.phase==='review'){d.start=now+3000;d.results=false;}
  else if(op==='vote'&&d.phase==='review'&&d.voting&&roster.includes(b.target)){d.votes[uid]=b.target;}
  else if(op==='poll'&&d.phase==='review'&&!d.results){d.voting=!d.voting;}
  else if(op==='reset'||op==='blocked'){await reset(this,op==='reset');}
  else fault(409,'진행 상태를 확인해 주세요.');
  data.revision++;this.notify();return this.snapshot(actor);
 };
}
