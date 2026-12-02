import {fault,identifier,reply} from './protocol.js';

// Only the signed Site bridge invokes these actions. Receipts created before recipient IDs
// were stored must be matched against the payment ledger, never against a display name.
export async function withdrawalRooms(env,actor,after,stamp){
 const cursor=after?identifier(after):'';
 const {results}=await env.ROOM_DB.prepare('SELECT id FROM voice_rooms WHERE closed=0 AND id>? ORDER BY id LIMIT 6').bind(cursor).all();
 const page=results.slice(0,5);
 const rooms=await Promise.all(page.map(async ({id})=>{
  const room=env.ROOMS.get(env.ROOMS.idFromName(id));
  const res=await room.fetch(new Request('https://room/withdrawal-history',{method:'POST',body:JSON.stringify({actor,stamp,input:{},roomId:id})}));
  if(!res.ok)fault(503,'방 기록을 다시 확인해 주세요.');
  return {id,gifts:(await res.json()).gifts};
 }));
 return reply({rooms,next:results.length>5?page.at(-1).id:null});
}

export async function removeRoomMembers(room,viewer,members){
 for(const entry of members)await removeRoomAccount(room,entry.id,entry.gifts);
 room.member(viewer);
 return room.snapshot(viewer);
}

export async function removeRoomAccount(room,uid,legacyGifts){
 const d=room.data,member=d.members[uid],label='탈퇴한 회원',receipts=new Set(legacyGifts||[]);
 const priorNames=new Set([member?.name,...d.chat.filter(m=>m.user_id===uid).map(m=>m.name),...d.notices.filter(n=>n.user_id===uid).map(n=>n.name)].filter(Boolean));
 const otherNames=new Set([...Object.values(d.members).filter(m=>m.id!==uid),...d.chat.filter(m=>m.user_id&&m.user_id!==uid),...d.notices.filter(n=>n.user_id&&n.user_id!==uid)].map(m=>m.name));
 const legacyInvites=new Set([...priorNames].filter(name=>!otherNames.has(name)).flatMap(name=>[name+'님에게 좌석 초대를 보냈습니다.',name+'님에게 좌석 초대를 보냈어요.']));
 let changed=false;
 d.chat=d.chat.map(m=>{
  const sender=m.user_id===uid,recipient=m.recipient_id===uid||(!m.recipient_withdrawn&&receipts.has(m.gift?.id));
  if(!sender&&!recipient)return m;
  changed=true;
  if(m.kind==='gift'){
   const from=sender?label:m.name,to=recipient?label:m.recipient_name;
   return {...m,...(sender?{user_id:null,profile_id:null,image_version:'',withdrawn:true}:{}),...(recipient?{recipient_id:null,recipient_withdrawn:true}:{}),name:from,recipient_name:to,
    body:from+'님이 '+to+'님에게 '+m.gift.name+' ×'+m.gift.quantity+'을 보냈습니다.'};
  }
  return {id:m.id,kind:'message',name:label,withdrawn:true,body:'삭제된 메시지입니다.',created:m.created,sequence:m.sequence};
 });
 d.notices=d.notices.flatMap(n=>{
  if(n.user_id===uid){changed=true;return [];}
  if(n.subject_id===uid||(!n.subject_id&&legacyInvites.has(n.body))){
   changed=true;return [{...n,subject_id:null,body:'좌석 초대를 보냈습니다.'}];
  }
  return [n];
 });
 if(d.invites[uid]||d.seatInvites[uid]){delete d.invites[uid];delete d.seatInvites[uid];changed=true;}
 if(member){
  member.name=label;member.profile_id=null;member.image_version='';
  await room.remove(member,false,false);
 }else if(uid===d.config?.host_id&&!d.config.closed){
  d.hostReconnectUntil=0;delete d.hostReconnectGeneration;
  if(Object.keys(d.members).length)room.electHost(Date.now());else await room.closeRoom();
  changed=true;
 }
 if(changed||member){d.revision++;await room.save();room.notify();}
 return {ok:true};
}
