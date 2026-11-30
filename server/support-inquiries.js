import {SUPPORT_MESSAGE_PREFIX} from '../shared/site-info.js';
import {one,rows,query,now,fail,str,json,rate} from './db.js';
import {hash,isAdmin,requireUser} from './auth.js';
import {inquiryTypes,noticeText} from '../shared/support-cases.js';
import {evidencePNG,imageResponse} from './support-evidence.js';
import {publicNameSQL} from './identity.js';

const uidPattern=/^[\w-]{8,80}$/;
const knownPages=new Set('home music song cover listen search play community dubbing studio account recovery delete pricing pricing-app terms privacy refund contact guide payout payouts gold membership notifications messages crew voice live creator library'.split(' '));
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
 if(creating&&!Object.hasOwn(inquiryTypes,category))fail(400,'문의 유형을 선택해 주세요.');
 const title=creating?str(b.title,160):null;
 const {source,ctx}=creating?contextFor(b,category,req):{source:null,ctx:null};
 const version=creating?0:b.version;
 if(!Number.isSafeInteger(version)||version<0||(!creating&&!version))fail(400,'문의 내용을 새로 확인해 주세요.');
 if(!['open','answer','request','close','followup'].includes(action))fail(400,'답변 처리 방법을 선택해 주세요.');
 if(admin&&!['answer','request','close'].includes(action))fail(400,'답변 처리 방법을 선택해 주세요.');
 const parent=creating?null:await one(env,'SELECT user_id,status,version FROM support_inquiries WHERE id=?',caseId);
 if(!creating&&(!parent||(!admin&&parent.user_id!==user.id)))fail(404,'문의를 찾을 수 없습니다.');
 const signature=await hash(JSON.stringify([caseId||'',category,title,body,ctx,action,version,b.evidence||null]));
 const prior=await priorMessage(env,key,signature);if(prior)return prior;
 if(parent&&(parent.status==='closed'||parent.version!==version))fail(409,'문의 상태가 변경되었습니다. 내용을 다시 확인해 주세요.');
 await rate(env,'support-inquiry:'+user.id,admin?120:16,3600);
 const image=await evidencePNG(b.evidence),at=now(),cid=caseId||key;
 const states={answer:'answered',request:'waiting',close:'closed',followup:'followup'};
 const messageArgs=[key,cid,user.id,admin?'operator':'member',body,image?new Uint8Array(image):null,signature,version+1,at];
 const insert='INSERT INTO support_inquiry_messages(id,inquiry_id,actor_id,author_role,body,image,request_hash,sequence,created) ';
 const writes=creating?[
   query(env,'INSERT INTO support_inquiries(id,user_id,category,title,source,context_json,created,updated) VALUES(?,?,?,?,?,?,?,?)',cid,user.id,category,title,source,JSON.stringify(ctx),at,at),
   query(env,insert+'VALUES(?,?,?,?,?,?,?,?,?)',...messageArgs),
   caseNotice(env,'receipt:'+key,user.id,'inquiry_received',cid,at)
 ]:[
   query(env,insert+"SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM support_inquiries WHERE id=? AND version=? AND status!='closed') RETURNING id",...messageArgs,cid,version),
   query(env,'UPDATE support_inquiries SET status=?,version=version+1,updated=?,answered_at=CASE WHEN ? THEN ? ELSE answered_at END WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM support_inquiry_messages WHERE id=?)',states[action],at,admin?1:0,at,cid,version,key)
 ];
 if(admin){
  writes.push(query(env,'INSERT INTO admin_audit(id,admin_id,action,target,created) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM support_inquiry_messages WHERE id=?)',
    'audit:'+key,user.id,'support:'+action,JSON.stringify({inquiry:cid,message:key}),at,key));
  const [label,detail]=noticeText.inquiry_answered;
  writes.push(query(env,"INSERT INTO activity_notifications(id,recipient,kind,target_kind,target,source_title,detail,created) SELECT ?,?,'inquiry_answered','inquiry',?,?,?,? WHERE EXISTS(SELECT 1 FROM support_inquiry_messages WHERE id=?)",
   'answer:'+key,parent.user_id,cid,label,detail,at,key));
 }
 try{
  const result=await env.DB.batch(writes);
  if(!creating&&!result[0].results.length)fail(409,'다른 사람이 먼저 답변했습니다. 내용을 다시 확인해 주세요.');
 }catch(error){
  const replay=await priorMessage(env,key,signature);if(replay)return replay;
  throw error;
 }
 return json({id:cid},201);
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

 const match=path.match(/^\/api\/(admin\/)?support\/inquiries(?:\/([\w-]+)(?:\/(messages|image)(?:\/([\w-]+))?)?)?$/);
 if(!match)return null;
 requireUser(user);
 const [,prefix,id,operation,asset]=match,admin=!!prefix;
 if(admin&&!isAdmin(env,user))fail(403,'관리자만 확인할 수 있습니다.');
 if(req.method==='POST'&&((!admin&&!id)||(id&&operation==='messages'&&!asset)))return send(req,env,user,admin,id);
 if(req.method!=='GET')fail(405,'지원하지 않는 요청입니다.');
 if(!id){
  if(!admin)fail(404,'문의를 찾을 수 없습니다.');
  const q=new URL(req.url).searchParams;
  const offset=Number(q.get('offset')||0);
  if(!Number.isSafeInteger(offset)||offset<0)fail(400,'목록 위치를 확인해 주세요.');
  if(q.get('source')==='email'){
   const items=await rows(env,"SELECT id,subject title,summary,received_at created,'email' source,operator_id FROM admin_email_bugs ORDER BY received_at DESC,id LIMIT 51 OFFSET ?",offset);
   return json({items:items.slice(0,50),more:items.length>50});
  }
  const items=await rows(env,`SELECT c.id,c.category,c.title,c.source,c.status,c.created,c.updated,c.answered_at,c.user_id,${publicNameSQL('u')} member_name FROM support_inquiries c LEFT JOIN users u ON u.id=c.user_id ORDER BY c.updated DESC,c.id LIMIT 51 OFFSET ?`,offset);
  return json({items:items.slice(0,50),more:items.length>50});
 }
 const item=await one(env,'SELECT * FROM support_inquiries WHERE id=? AND (? OR user_id=?)',id,admin?1:0,user.id);
 if(!item)fail(404,'문의를 찾을 수 없습니다.');
 if(operation==='image'&&asset){
   const row=await one(env,'SELECT image FROM support_inquiry_messages WHERE inquiry_id=? AND id=? AND image IS NOT NULL',id,asset);
   if(!row)fail(404,'첨부 이미지를 찾을 수 없습니다.');
   return imageResponse(row.image);
 }
 if(operation)fail(404,'문의를 찾을 수 없습니다.');
 const messages=await rows(env,'SELECT id,author_role,body,image IS NOT NULL has_image,sequence,created FROM support_inquiry_messages WHERE inquiry_id=? ORDER BY sequence',id);
 return json({inquiry:{id:item.id,title:item.title,category:item.category,status:item.status,version:item.version,created:item.created,source:item.source,
  ...(admin?{user_id:item.user_id,context:JSON.parse(item.context_json)}:{})},messages});
}
