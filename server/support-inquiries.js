import {SUPPORT_MESSAGE_PREFIX} from '../shared/site-info.js';
import {one,rows,query,now,fail,str,json,rate} from './db.js';
import {configuredAdminIds,hash,isAdmin,requireUser} from './auth.js';
import {inquiryLabels,inquiryTypes,noticeText} from '../shared/support-cases.js';
import {loungeLimits} from '../shared/lounge.js';
import {attachmentBytes,attachmentResponse} from './case-images.js';
import {evidencePNG,imageResponse} from './support-evidence.js';
import {accountPayments} from './account-overview.js';
import {publicNameSQL} from './identity.js';

const uidPattern=/^[\w-]{8,80}$/;
const knownPages=new Set('home music song cover listen search play community dubbing studio lounge support account recovery delete pricing pricing-app terms privacy refund contact guide payout payouts gold membership notifications messages crew voice live creator library'.split(' '));
function contextFor(body,category,req){
 const input=body.context||{},ua=req.headers.get('user-agent')||'';
 const signature=ua.match(/(AIFECT[-/ ](?:iOS|Android))[/ ]([\d.]{1,24})/i)||ua.match(/(Chrome|Firefox|Version|Edg)[/ ]([\d.]{1,24})/i);
 const source=/AIFECT[-/ ]Android/i.test(ua)?'android':/AIFECT[-/ ]iOS/i.test(ua)?'ios':/Mobi|Android|iPhone|iPad/i.test(ua)?'mobile_web':'pc_web';
 const ctx={};
 if(knownPages.has(input.page))ctx.page=input.page;
 if(typeof input.content_id==='string'&&/^[\w-]{1,96}$/.test(input.content_id))ctx.content_id=input.content_id;
 if(category==='technical'){
  if(signature)ctx.version=signature[1]+' '+signature[2];
  if(Number.isSafeInteger(input.error_at)&&input.error_at>0&&input.error_at<=now()+300)ctx.error_at=input.error_at;
  if(typeof input.error_code==='string'&&/^[A-Z][A-Z0-9_]{1,39}$/.test(input.error_code))ctx.error_code=input.error_code;
 }
 if(category==='billing'&&body.order_id){
  const order=str(body.order_id,80);
  if(!/^[\w.-]+$/.test(order)||/^\d{13,19}$/.test(order.replace(/[\s.-]/g,'')))fail(400,'카드번호 대신 주문번호를 입력해 주세요.');
  ctx.order_id=order;
 }
 return {source,ctx};
}
export async function requestKey(user,nonce,kind){
 if(typeof nonce!=='string'||!uidPattern.test(nonce))fail(400,'접수 요청을 다시 열어 주세요.');
 return kind+'_'+await hash(user.id+'\n'+nonce);
}
export function caseNotice(env,key,recipient,kind,target,when){
 const [title,detail]=noticeText[kind];
 return query(env,'INSERT INTO activity_notifications(id,recipient,kind,target_kind,target,source_title,detail,created) VALUES(?,?,?,?,?,?,?,?)',
  key,recipient,kind,kind.startsWith('report_')?'report':'inquiry',target,title,detail,when);
}
async function priorMessage(env,id,signature){
 const old=await one(env,'SELECT inquiry_id,request_hash FROM support_inquiry_messages WHERE id=?',id);
 if(!old)return null;
 if(old.request_hash!==signature)fail(409,'이미 다른 내용에 사용한 요청입니다.');
 return json({id:old.inquiry_id,replayed:true});
}
async function send(req,env,user,admin,caseId,content){
 const b=content??await req.json(),creating=!caseId;
 if(!b||typeof b!=='object'||Array.isArray(b))fail(400,'문의 내용을 확인해 주세요.');
 const key=await requestKey(user,b.request_id,'iq');
 const body=str(b.body,4000),action=creating?'open':admin?b.action:'followup';
 const category=creating?b.category:null;
 if(creating&&!Object.hasOwn(inquiryLabels,category))fail(400,'문의 유형을 선택해 주세요.');
 const title=creating?str(b.title,160):null;
 const {source,ctx}=creating?contextFor(b,category,req):{source:null,ctx:null};
 const sanction=creating?b.context?.sanction_id:null;
 if(sanction){
  if(typeof sanction!=='string'||!/^[\w-]{1,96}$/.test(sanction)||
   !await one(env,'SELECT 1 FROM lounge_moderation WHERE id=? AND member_id=? AND notified=1',sanction,user.id))
   fail(404,'제재 안내를 찾을 수 없습니다.');
  ctx.sanction_id=sanction;
 }
 const version=creating?0:b.version;
 if(!Number.isSafeInteger(version)||version<0||(!creating&&!version))fail(400,'문의 내용을 새로 확인해 주세요.');
 if(!['open','answer','request','close','followup'].includes(action))fail(400,'답변 처리 방법을 선택해 주세요.');
 if(admin&&!['answer','request','close'].includes(action))fail(400,'답변 처리 방법을 선택해 주세요.');
 const parent=creating?null:await one(env,'SELECT user_id,status,version FROM support_inquiries WHERE id=?',caseId);
 if(!creating&&(!parent||(!admin&&parent.user_id!==user.id)))fail(404,'문의를 찾을 수 없습니다.');
 const signature=await hash(JSON.stringify([caseId||'',category,title,body,ctx,action,version,b.evidence||null,...(b.images===undefined?[]:[b.images])]));
 const prior=await priorMessage(env,key,signature);if(prior)return prior;
 if(parent&&(parent.version!==version||(admin&&parent.status==='closed')))fail(409,'문의 상태가 변경되었습니다. 내용을 다시 확인해 주세요.');
 await rate(env,'support-inquiry:'+user.id,admin?120:16,3600);
 const image=await evidencePNG(b.evidence),images=await attachmentBytes(b.images,image?4:5),at=now(),cid=caseId||key;
 const states={answer:'answered',request:'waiting',close:'closed',followup:'followup'};
 const messageArgs=[key,cid,user.id,admin?'operator':'member',body,image?new Uint8Array(image):null,signature,version+1,at];
 const insert='INSERT INTO support_inquiry_messages(id,inquiry_id,actor_id,author_role,body,image,request_hash,sequence,created) ';
 const writes=creating?[
   query(env,'INSERT INTO support_inquiries(id,user_id,category,title,source,context_json,created,updated) VALUES(?,?,?,?,?,?,?,?)',cid,user.id,category,title,source,JSON.stringify(ctx),at,at),
   query(env,insert+'VALUES(?,?,?,?,?,?,?,?,?)',...messageArgs),
   caseNotice(env,'receipt:'+key,user.id,'inquiry_received',cid,at)
 ]:[
   query(env,insert+"SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM support_inquiries WHERE id=? AND version=? AND (? OR status!='closed')) RETURNING id",...messageArgs,cid,version,admin?0:1),
   query(env,'UPDATE support_inquiries SET status=?,version=version+1,updated=?,answered_at=CASE WHEN ? THEN ? ELSE answered_at END WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM support_inquiry_messages WHERE id=?)',states[action],at,admin?1:0,at,cid,version,key)
 ];
 if(admin){
  writes.push(query(env,'INSERT INTO admin_audit(id,admin_id,action,target,created) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM support_inquiry_messages WHERE id=?)',
    'audit:'+key,user.id,'support:'+action,JSON.stringify({inquiry:cid,message:key}),at,key));
 }
 if(admin){
  const [label,detail]=noticeText.inquiry_answered;
  writes.push(query(env,`INSERT INTO activity_notifications(id,recipient,kind,target_kind,target,source_title,detail,created)
   SELECT ?,?,'inquiry_answered','inquiry',?,?,?,? WHERE EXISTS(SELECT 1 FROM support_inquiry_messages WHERE id=?)`,
   'answer:'+key,parent.user_id,cid,label,detail,at,key));
  writes.push(query(env,`INSERT INTO push_outbox(id,recipient,kind,target,created)
   SELECT id,recipient,kind,target,created FROM activity_notifications WHERE id=?`,'answer:'+key));
 }else{
  const kind=creating?'inquiry_submitted':'inquiry_followup',admins=configuredAdminIds(env);
  const [label,detail]=noticeText[kind],prefix=kind+':'+key+':';
  writes.push(query(env,`INSERT INTO activity_notifications(id,recipient,kind,target_kind,target,source_title,detail,created)
   SELECT ?||id,id,?,'inquiry',?,?,?,? FROM users
   WHERE id IN (SELECT value FROM json_each(?)) AND provider!='deleted' AND account_type='human'
   AND EXISTS(SELECT 1 FROM support_inquiry_messages WHERE id=?)`,prefix,kind,cid,label,detail,at,JSON.stringify(admins),key));
  writes.push(query(env,`INSERT INTO push_outbox(id,recipient,kind,target,created)
   SELECT id,recipient,kind,target,created FROM activity_notifications
   WHERE target=? AND kind=? AND substr(id,1,?)=?`,cid,kind,prefix.length,prefix));
 }
 for(const [position,data] of images.entries())writes.push(query(env,`INSERT INTO support_inquiry_images(message_id,position,data)
  SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM support_inquiry_messages WHERE id=? AND request_hash=?) ON CONFLICT DO NOTHING`,key,position,data,key,signature));
 try{
  const result=await env.DB.batch(writes);
  if(!creating&&!result[0].results.length)fail(409,'다른 사람이 먼저 답변했습니다. 내용을 다시 확인해 주세요.');
 }catch(error){
  const replay=await priorMessage(env,key,signature);if(replay)return replay;
  throw error;
 }
 return json({id:cid},201);
}
const pendingStates="('open','waiting','followup')";
const answerStates="('answered','closed')";
const unreadSQL=`EXISTS(SELECT 1 FROM support_inquiry_messages m WHERE m.inquiry_id=c.id AND m.author_role='operator' AND m.sequence>c.read_sequence)`;
async function inquiryList(env,q,user,admin){
 const offset=Number(q.get('offset')||0);
 if(!Number.isSafeInteger(offset)||offset<0||offset>50000)fail(400,'목록 위치를 확인해 주세요.');
 if(admin&&q.get('source')==='email'){
  const items=await rows(env,"SELECT id,subject title,summary,received_at created,'email' source,operator_id FROM admin_email_bugs ORDER BY received_at DESC,id LIMIT 51 OFFSET ?",offset);
  return json({items:items.slice(0,50),more:items.length>50});
 }
 if(admin&&q.get('summary')==='1'){
  const summary=await one(env,`SELECT count(*) total,COALESCE(sum(status IN ('open','followup')),0) open,
   COALESCE(sum(status='waiting'),0) waiting,COALESCE(sum(status IN ${answerStates}),0) answered FROM support_inquiries`);
  return json({summary});
 }
 const filters=[],args=[];
 if(!admin){filters.push('c.user_id=?');args.push(user.id);}
 const status=q.get('status')||'';
 const states={pending:`c.status IN ${pendingStates}`,answered:`c.status IN ${answerStates}`,open:"c.status IN ('open','followup')",waiting:"c.status='waiting'",followup:"c.status='followup'"};
 if(status){if(!Object.hasOwn(states,status)||(!admin&&!['pending','answered'].includes(status)))fail(400,'문의 상태를 확인해 주세요.');filters.push(states[status]);}
 if(admin){
  const category=q.get('category'),member=q.get('member'),term=(q.get('q')||'').trim().slice(0,160);
  if(category){if(!Object.hasOwn(inquiryLabels,category))fail(400,'문의 유형을 확인해 주세요.');filters.push('c.category=?');args.push(category);}
  if(member){filters.push('c.user_id=?');args.push(member);}
  if(term){
   filters.push(`(instr(lower(${publicNameSQL('u')}),lower(?)) OR instr(lower(c.user_id),lower(?))
    OR instr(lower(COALESCE(k.code,'')),lower(?)) OR instr(lower(c.title),lower(?)) OR EXISTS(SELECT 1 FROM support_inquiry_messages m
     WHERE m.inquiry_id=c.id AND instr(lower(m.body),lower(?))))`);
   args.push(term,term,term,term,term);
  }
  for(const [key,clause] of [['from','c.created>=?'],['to','c.created<?']]){
   const value=q.get(key);
   if(!value)continue;
   const date=Date.parse(value+'T00:00:00+09:00');
   if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(date)||new Date(date+32400000).toISOString().slice(0,10)!==value)fail(400,'접수 기간을 확인해 주세요.');
   filters.push(clause);args.push(date/1000+(key==='to'?86400:0));
  }
 }
 const order=q.get('sort')||'pending';
 if(admin&&!['pending','recent'].includes(order))fail(400,'문의 정렬을 확인해 주세요.');
 const items=await rows(env,`SELECT c.id,c.category,c.title,c.source,c.status,c.created,c.updated,c.answered_at,
  ${admin?`c.user_id,k.code public_id,${publicNameSQL('u')} member_name,
   COALESCE((SELECT m.created FROM support_inquiry_messages m WHERE m.inquiry_id=c.id AND m.author_role='member' ORDER BY m.sequence DESC LIMIT 1),c.created) last_member_at`:unreadSQL+' unread'} FROM support_inquiries c
  ${admin?'LEFT JOIN users u ON u.id=c.user_id LEFT JOIN public_profile_ids k ON k.user_id=u.id':''}
  ${filters.length?'WHERE '+filters.join(' AND '):''}
  ORDER BY ${admin?(order==='pending'?`c.status IN ${pendingStates} DESC,`:'')+' last_member_at DESC,':''}
   c.updated DESC,c.id DESC LIMIT 51 OFFSET ?`,...args,offset);
 return json({items:items.slice(0,50),more:items.length>50});
}

async function manageInquiry(req,env,user,item){
 const b=await req.json(),key=await requestKey(user,b?.request_id,'ia'),{action,version}=b;
 if(!['note','status','edit','purge_image'].includes(action)||!Number.isSafeInteger(version)||version<1)fail(400,'처리할 내용을 확인해 주세요.');
 const purge=action==='purge_image',position=purge?b.position:null;
 if(purge&&(b.confirmation!==true||position!==null&&(!Number.isSafeInteger(position)||position<0||position>=loungeLimits.images)))
  fail(400,'첨부 이미지의 파기 조건을 확인해 주세요.');
 const status=action==='status'?b.status:null;
 if(status&&!['open','waiting','answered'].includes(status)||action==='status'&&!status)fail(400,'처리 상태를 선택해 주세요.');
 const body=purge?'처리 및 보존 필요가 끝난 첨부 이미지를 파기했습니다.':action==='status'?'':str(b.body,4000);
 const target=action==='edit'||purge?str(b.message_id,100):null;
 const recordedTarget=purge?JSON.stringify({message:target,position}):target;
 const fingerprint=await hash(JSON.stringify([item.id,action,version,body,status,recordedTarget]));
 const prior=async()=>{
  const found=await one(env,'SELECT request_hash FROM support_inquiry_actions WHERE id=?',key);
  if(found&&found.request_hash!==fingerprint)fail(409,'이미 다른 내용에 사용한 요청입니다.');
  return found&&json({id:item.id,replayed:true});
 };
 const replay=await prior();if(replay)return replay;
 if(item.version!==version)fail(409,'다른 사람이 먼저 처리했습니다. 문의를 다시 확인해 주세요.');
 const previous=action==='edit'?await one(env,"SELECT body FROM support_inquiry_messages WHERE inquiry_id=? AND id=? AND author_role='operator'",item.id,target):null;
 if(action==='edit'&&!previous)fail(404,'수정할 답변을 찾을 수 없습니다.');
 if(purge){
  const found=position===null?await one(env,'SELECT 1 FROM support_inquiry_messages WHERE inquiry_id=? AND id=? AND image IS NOT NULL',item.id,target):
   await one(env,`SELECT 1 FROM support_inquiry_images a JOIN support_inquiry_messages m ON m.id=a.message_id
    WHERE m.inquiry_id=? AND m.id=? AND a.position=?`,item.id,target,position);
  if(!found)fail(404,'첨부 이미지를 찾을 수 없습니다.');
 }
 if(status==='answered'&&!item.answered_at)fail(409,'답변을 등록한 뒤 답변 완료로 변경해 주세요.');
 await rate(env,'support-inquiry:'+user.id,120,3600);
 const at=now(),guard='EXISTS(SELECT 1 FROM support_inquiry_actions WHERE id=?)';
 const writes=[
  query(env,`INSERT INTO support_inquiry_actions(id,inquiry_id,actor_id,action,body,target,request_hash,created)
  SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM support_inquiries WHERE id=? AND version=?) RETURNING id`,
   key,item.id,user.id,action,previous?.body??status??body,recordedTarget,fingerprint,at,item.id,version),
  query(env,`UPDATE support_inquiries SET version=version+1,status=COALESCE(?,status),updated=CASE WHEN ? IN ('note','purge_image') THEN updated ELSE ? END
   WHERE id=? AND version=? AND ${guard}`,status,action,at,item.id,version,key),
  query(env,`INSERT INTO admin_audit(id,admin_id,action,target,created) SELECT ?,?,?,?,? WHERE ${guard}`,
   'audit:'+key,user.id,'support:'+action,JSON.stringify({inquiry:item.id,message:target,...(purge?{position}:{})}),at,key)
 ];
 if(action==='edit')writes.push(query(env,`UPDATE support_inquiry_messages SET body=?,edited_at=? WHERE inquiry_id=? AND id=? AND ${guard}`,body,at,item.id,target,key));
 if(purge&&position===null)writes.push(query(env,`UPDATE support_inquiry_messages SET image=NULL WHERE inquiry_id=? AND id=? AND ${guard}`,item.id,target,key));
 if(purge&&position!==null)writes.push(query(env,`DELETE FROM support_inquiry_images WHERE message_id IN
  (SELECT id FROM support_inquiry_messages WHERE inquiry_id=? AND id=?) AND position=? AND ${guard}`,item.id,target,position,key));
 try{const [written]=await env.DB.batch(writes);if(!written.results.length)fail(409,'문의 상태가 변경되었습니다. 다시 확인해 주세요.');}
 catch(error){const previous=await prior();if(previous)return previous;throw error;}
 return json({ok:true});
}

export async function inquiryRoute(req,env,path,user){
 if(path==='/api/dm/support/inquiry'){
  requireUser(user);if(req.method!=='POST')fail(405,'지원하지 않는 요청입니다.');
  const b=await req.json(),category=Object.keys(inquiryTypes).find(k=>inquiryTypes[k]===b?.category);
  if(!category||category==='payout')fail(400,'문의 유형을 선택해 주세요.');
  const body=str(b.body,4000);
  await requestKey(user,b.request_id,'iq');
  const previous=await one(env,'SELECT id,body FROM direct_messages WHERE sender_id=? AND request_id=?',user.id,b.request_id);
  if(previous){
   if(!previous.id.startsWith(SUPPORT_MESSAGE_PREFIX)||previous.body!=='['+b.category+']\n'+body)fail(409,'이미 사용한 요청입니다.');
   return json({ok:true,id:previous.id,message:{id:previous.id,body:previous.body}});
  }
  const accepted=await send(req,env,user,false,null,{category,title:b.category,body,request_id:b.request_id,context:{page:'contact'}});
  const receipt=await accepted.json();return json({ok:true,id:receipt.id,message:{id:receipt.id,body:'['+b.category+']\n'+body}},accepted.status);
 }

 const match=path.match(/^\/api\/(admin\/)?support\/inquiries(?:\/([\w-]+)(?:\/(messages|image|read|manage|payments)(?:\/([\w-]+)(?:\/(\d+))?)?)?)?$/);
 if(!match)return null;
 requireUser(user);
 const [,prefix,id,operation,asset,position]=match,admin=!!prefix;
 if(admin&&!isAdmin(env,user))fail(403,'관리자만 확인할 수 있습니다.');
 if(req.method==='POST'&&((!admin&&!id)||(id&&operation==='messages'&&!asset)))return send(req,env,user,admin,id);
 if(!id){
  if(req.method!=='GET')fail(405,'지원하지 않는 요청입니다.');
  return inquiryList(env,new URL(req.url).searchParams,user,admin);
 }
 const item=await one(env,'SELECT * FROM support_inquiries WHERE id=? AND (? OR user_id=?)',id,admin?1:0,user.id);
 if(!item)fail(404,'문의를 찾을 수 없습니다.');
 if(req.method==='POST'&&operation==='manage'&&admin&&!asset)return manageInquiry(req,env,user,item);
 if(req.method==='POST'&&operation==='read'&&!admin&&!asset){
  const sequence=(await req.json())?.sequence;
  if(!Number.isSafeInteger(sequence)||sequence<0||sequence>item.version)fail(400,'문의를 다시 확인해 주세요.');
  await env.DB.batch([
   query(env,'UPDATE support_inquiries SET read_sequence=MAX(read_sequence,?) WHERE id=? AND user_id=?',sequence,id,user.id),
   query(env,`UPDATE activity_notifications SET read_at=? WHERE recipient=? AND target_kind='inquiry' AND target=? AND read_at=0
    AND (kind='inquiry_received' OR id IN (SELECT 'answer:'||m.id FROM support_inquiry_messages m WHERE m.inquiry_id=? AND m.sequence<=?))`,now(),user.id,id,id,sequence)
  ]);
  return json({ok:true});
 }
 if(!['GET','HEAD'].includes(req.method))fail(405,'지원하지 않는 요청입니다.');
 if(operation==='payments'&&admin&&!asset&&item.category==='billing')return json(await accountPayments(env,{id:item.user_id},new URL(req.url).searchParams));
 if(operation==='image'&&asset){
  if(position!==undefined){
   const row=await one(env,'SELECT a.data FROM support_inquiry_images a JOIN support_inquiry_messages m ON m.id=a.message_id WHERE m.inquiry_id=? AND m.id=? AND a.position=?',id,asset,Number(position));
   if(!row)fail(404,'첨부 이미지를 찾을 수 없습니다.');
   return attachmentResponse(req,row.data);
  }
  const row=await one(env,'SELECT image FROM support_inquiry_messages WHERE inquiry_id=? AND id=? AND image IS NOT NULL',id,asset);
  if(!row)fail(404,'첨부 이미지를 찾을 수 없습니다.');
  const image=imageResponse(row.image);
  return req.method==='HEAD'?new Response(null,{headers:image.headers}):image;
 }
 if(operation)fail(404,'문의를 찾을 수 없습니다.');
 const messages=await rows(env,`SELECT id,author_role,body,image IS NOT NULL has_image,sequence,created,edited_at,
  (SELECT json_group_array(a.position ORDER BY a.position) FROM support_inquiry_images a WHERE a.message_id=m.id) images
  ${admin?',actor_id':''} FROM support_inquiry_messages m WHERE inquiry_id=? ORDER BY sequence`,id);
 for(const m of messages)m.images=JSON.parse(m.images);
 const member=admin?await one(env,`SELECT u.id,${publicNameSQL('u')} name,k.code public_id,u.provider='deleted' withdrawn,
  CASE WHEN u.provider!='deleted' THEN p.id END profile_id,CASE WHEN u.provider!='deleted' THEN p.image_version END image_version
  FROM users u LEFT JOIN public_profile_ids k ON k.user_id=u.id LEFT JOIN producers p ON p.user_id=u.id WHERE u.id=?`,item.user_id):null;
 const history=admin?await rows(env,'SELECT actor_id,action,body,target,created FROM support_inquiry_actions WHERE inquiry_id=? ORDER BY created,rowid',id):null;
 return json({inquiry:{id:item.id,title:item.title,category:item.category,status:item.status,version:item.version,created:item.created,source:item.source,
  answered_at:item.answered_at,updated:item.updated,
  ...(admin?{user_id:item.user_id,member,context:JSON.parse(item.context_json)}:{})},messages,...(admin?{history}:{})});
}
