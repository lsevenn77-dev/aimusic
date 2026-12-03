import * as AifectMessages from '../shared/system-messages.js';
import {one,rows,query,run,now,id,fail,json,rate} from './db.js';
import {webGoldPacks} from '../shared/gifts.js';
import {includedKoreanVat} from '../shared/gifts.js';
import {niceRequest,digest,equalSecret,verifyNiceSignature,findPayment} from './nicepay.js';
import {reviewAccount,reviewAvailable} from './billing-review.js';
import {tossGoldTestCheckoutReady} from './toss-gold-test-checkout.js';

import {checkedTossPayment,isTossKey,isTossOrigin,signedTossWebhookJson,smallJson,tossApprovedCards,TOSS_GOLD_CHANNEL,tossConfirm,tossFeeBasis,tossGoldCredentials,tossGoldEnabled,tossLookup,tossPaymentResult} from './toss-gold-live.js';

const SELECT='SELECT o.*,p.channel,p.gold,p.price_krw,p.fee_krw,p.used,p.status purchase_status FROM gold_orders o JOIN gold_purchases p ON p.id=o.id';
const readOrder=(env,oid)=>one(env,SELECT+' WHERE o.id=?',oid);
const ACK=()=>new Response('OK',{headers:{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store'}});
const feeBasis=env=>/^\d{1,4}$/.test(env.GOLD_WEB_FEE_BP||'')?Number(env.GOLD_WEB_FEE_BP):null;
export const goldCheckoutEnabled=env=>env.GOLD_CHECKOUT_ENABLED==='true'&&!!env.NICEPAY_CLIENT_ID&&!!env.NICEPAY_SECRET_KEY&&feeBasis(env)!==null;
export function goldCheckoutStatus(env,user){
 const publicUser=!reviewAccount(env,user),nice=publicUser&&goldCheckoutEnabled(env),toss=publicUser&&tossGoldEnabled(env);
 return {checkout_available:nice||toss,nice_checkout_available:nice,review_only:reviewAvailable(env,user),test_checkout_available:tossGoldTestCheckoutReady(env),payment_type:'one_time',...(toss?{toss_card_companies:tossApprovedCards(env)}:{})};
}
const channelIsToss=(b,status)=>(b.provider??(status.nice_checkout_available?'nicepay':TOSS_GOLD_CHANNEL))===TOSS_GOLD_CHANNEL;
const stateFor=(env,oid)=>digest('aifect-gold-callback:'+oid+':'+env.NICEPAY_SECRET_KEY);
const safeOrder=o=>({id:o.id,gold:o.gold,price:o.price_krw,state:o.state,review_only:!!o.review_only,created:o.created});

export async function createGoldCheckout(req,env,user){
 const review=reviewAvailable(env,user),status=goldCheckoutStatus(env,user),nice=status.nice_checkout_available;
 const tossReady=!!status.toss_card_companies&&isTossOrigin(req);
 if(!review&&!nice&&!tossReady)fail(409,'골드 충전은 결제 준비가 끝나면 열립니다.');
 await rate(env,'gold-checkout:'+user.id,20,3600);
 const b=await req.json(),pack=webGoldPacks(env.GOLD_MONTH_PASS_ENABLED==='true'&&(!review?channelIsToss(b,status):false)).find(p=>p.gold===b.gold);
 // Older clients that request no provider can still use their original NICE path.
 const channel=b.provider??(nice||review?'nicepay':TOSS_GOLD_CHANNEL),toss=channel===TOSS_GOLD_CHANNEL;
 if(!['nicepay',TOSS_GOLD_CHANNEL].includes(channel))fail(400,'결제수단을 다시 선택해 주세요.');
 if(toss?!tossReady:!nice&&!review)fail(409,'선택한 결제수단을 현재 사용할 수 없습니다.');
 if(!toss&&(!env.NICEPAY_CLIENT_ID||!env.NICEPAY_SECRET_KEY))fail(503,'결제 연결을 준비하고 있습니다.');
 if(!pack||typeof b.request_id!=='string'||!/^[\w-]{16,64}$/.test(b.request_id))fail(400,'충전할 골드 상품을 다시 선택해 주세요.');
 if(toss&&!tossApprovedCards(env).some(card=>card.code===b.card_company))fail(400,'결제할 카드사를 선택해 주세요.');
 if(!review&&b.consent!==true)fail(400,'골드 구매 및 환불 안내를 확인해 주세요.');
 // Retries preserve the quantity recorded on the original order, including pre-promotion orders.
 let order=await one(env,SELECT+' WHERE o.user_id=? AND o.request_id=?',user.id,b.request_id);
 if(order&&(order.price_krw!==pack.price||![pack.gold,pack.total_gold].includes(order.gold)||!!order.review_only!==review||order.channel!==channel))fail(409,'새 결제 요청으로 다시 선택해 주세요.');
 if(!order){
  const oid=(toss?'ag_t_':'ag_')+id().replaceAll('-',''),at=now(),fee=review?0:toss?Math.floor(pack.price*tossFeeBasis(env)/10000):Math.ceil(pack.price*feeBasis(env)/10000);
  try{await env.DB.batch([
   query(env,"INSERT INTO gold_purchases(id,user_id,channel,gold,price_krw,fee_krw,tax_krw,status,created) VALUES(?,?,?,?,?,?,?,'pending',?)",oid,user.id,channel,pack.total_gold,pack.price,fee,review?0:includedKoreanVat(pack.price),at),
   query(env,'INSERT INTO gold_orders(id,user_id,request_id,review_only,created,expires,updated) VALUES(?,?,?,?,?,?,?)',oid,user.id,b.request_id,review?1:0,at,at+1800,at),
  ]);}catch(e){if(!/UNIQUE constraint/i.test(String(e.message)))throw e;}
  order=await one(env,SELECT+' WHERE o.user_id=? AND o.request_id=?',user.id,b.request_id);
 }
 if(order&&(order.price_krw!==pack.price||![pack.gold,pack.total_gold].includes(order.gold)||!!order.review_only!==review||order.channel!==channel))fail(409,'새 결제 요청으로 다시 선택해 주세요.');
 if(!order||order.state!=='created'||order.expires<=now())fail(409,'결제 내역을 확인한 뒤 새로 시도해 주세요.');
 const origin=new URL(req.url).origin;
 if(toss)return json({provider:TOSS_GOLD_CHANNEL,order:safeOrder(order),payment:{clientKey:env.TOSS_GOLD_CLIENT_KEY,customerKey:'agp_'+order.id.slice(5),method:'CARD',amount:{currency:'KRW',value:order.price_krw},orderId:order.id,orderName:'AIFECT 골드 '+order.gold+'G',card:{flowMode:'DIRECT',cardCompany:b.card_company,cardInstallmentPlan:0},successUrl:origin+'/checkout/toss/gold-live/success',failUrl:origin+'/checkout/toss/gold-live/fail'}},201,{'referrer-policy':'no-referrer'});
 return json({order:safeOrder(order),payment:{clientId:env.NICEPAY_CLIENT_ID,method:'card',orderId:order.id,amount:order.price_krw,goodsName:`AIFECT 골드 ${order.gold}G`,returnUrl:origin+'/api/gold/nicepay/callback?state='+await stateFor(env,order.id),mallReserved:order.id,currency:'KRW',cardQuota:'0',skinType:'purple'}},201);
}

// Always re-query NICE. A browser callback or webhook alone never credits gold.
async function reconcile(env,order){
 if(order.review_only||order.channel!=='nicepay')return;
 const p=await findPayment(env,{id:order.id,created:order.created});
 await run(env,'UPDATE gold_orders SET last_checked=? WHERE id=?',now(),order.id);
 if(p.resultCode!=='0000')return;
 if(p.orderId!==order.id||p.amount!==order.price_krw||p.currency!=='KRW'||p.payMethod!=='card'||typeof p.tid!=='string'||!p.tid||(order.tid&&order.tid!==p.tid)||!Number.isInteger(p.balanceAmt)||p.balanceAmt<0||p.balanceAmt>p.amount||(p.signature&&!await verifyNiceSignature(env,p)))fail(502,'골드 결제 확인이 필요합니다. 고객센터로 문의해 주세요.');
 const at=now();
 if(p.status==='paid'&&p.balanceAmt===p.amount){
  // Terminal refunds/holds cannot be undone by a delayed success notification.
  if(!['created','approving','checking','paid'].includes(order.state))return;
  await env.DB.batch([
   query(env,"UPDATE gold_purchases SET status='paid',provider_ref=?,paid_at=CASE WHEN paid_at=0 THEN ? ELSE paid_at END WHERE id=? AND status='pending'",p.tid,at,order.id),
   query(env,"UPDATE gold_orders SET state='paid',tid=?,lease_until=0,updated=? WHERE id=? AND state IN ('created','approving','checking','paid')",p.tid,at,order.id),
  ]);
 }else if(['cancelled','partialCancelled'].includes(p.status)){
  // An unused full refund removes the lot. Other refunds freeze its remaining
  // balance and creator settlement until an operator reconciles the allocation.
  const full=p.status==='cancelled'&&p.balanceAmt===0;
  await env.DB.batch([
   query(env,"UPDATE gold_orders SET state=CASE WHEN ?=1 AND (SELECT used FROM gold_purchases WHERE id=gold_orders.id)=0 THEN 'cancelled' ELSE 'refund_review' END,refunded=?,tid=?,lease_until=0,updated=? WHERE id=?",full?1:0,p.amount-p.balanceAmt,p.tid,at,order.id),
   query(env,"UPDATE gold_purchases SET status=CASE WHEN used=0 THEN 'refunded' ELSE status END WHERE id=?",order.id),
  ]);
 }else if(['failed','expired'].includes(p.status)&&order.purchase_status!=='paid'){
  await env.DB.batch([query(env,"UPDATE gold_orders SET state=?,lease_until=0,updated=? WHERE id=?",p.status,at,order.id),query(env,"UPDATE gold_purchases SET status='failed' WHERE id=? AND status='pending'",order.id)]);
 }
}
export async function syncGoldOrder(env,oid){
 const at=now(),lease=at+180;
 const held=await query(env,'UPDATE gold_orders SET lease_until=? WHERE id=? AND lease_until<? RETURNING id',lease,oid,at).first();
 if(!held)return false;
 try{const o=await readOrder(env,oid);if(o.channel===TOSS_GOLD_CHANNEL)await lookupTossOrder(env,o,lease);else await reconcile(env,o);return true;}finally{await run(env,'UPDATE gold_orders SET lease_until=0 WHERE id=? AND lease_until=?',oid,lease);}
}
export async function goldCallback(req,env){
 if(req.method!=='POST')fail(405,AifectMessages.unsupportedRequest);
 const text=await req.text();if(text.length>16384)fail(413,AifectMessages.requestTooLarge);
 const b=Object.fromEntries(new URLSearchParams(text)),order=await readOrder(env,String(b.orderId||''));
 if(!order||order.channel!=='nicepay'||!equalSecret(new URL(req.url).searchParams.get('state')||'',await stateFor(env,order.id)))fail(403,'결제 요청을 확인할 수 없습니다.');
 const done=()=>new Response(null,{status:303,headers:{Location:'/#gold?order='+encodeURIComponent(order.id),'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
 if(order.review_only)return done(); // Review sessions can NEVER approve or credit.
 if(b.authResultCode!=='0000')return done();
 if(b.clientId!==env.NICEPAY_CLIENT_ID||String(order.price_krw)!==b.amount||b.mallReserved!==order.id||typeof b.tid!=='string'||!/^[\w-]{1,64}$/.test(b.tid)||!b.authToken||!equalSecret((b.signature||'').toLowerCase(),await digest(b.authToken+b.clientId+b.amount+env.NICEPAY_SECRET_KEY)))fail(403,'결제 인증 정보가 일치하지 않습니다.');
 if(order.state!=='created'){if(order.tid&&order.tid!==b.tid)fail(403,'결제 정보가 일치하지 않습니다.');return done();}
 if(!goldCheckoutEnabled(env)||order.expires<=now())fail(409,'결제 요청이 만료되었거나 현재 충전할 수 없습니다.');
 const held=await query(env,"UPDATE gold_orders SET state='approving',tid=?,lease_until=?,updated=? WHERE id=? AND state='created' AND lease_until<? RETURNING id",b.tid,now()+180,now(),order.id,now()).first();
 if(!held)return done();
 try{
  const ediDate=new Date().toISOString();
  try{await niceRequest(env,'/v1/payments/'+encodeURIComponent(b.tid),{amount:order.price_krw,ediDate,signData:await digest(b.tid+order.price_krw+ediDate+env.NICEPAY_SECRET_KEY)});}
  catch{
   // NICE requires a network cancel for an ambiguous approval timeout.
   await run(env,"UPDATE gold_orders SET state='checking',updated=? WHERE id=?",now(),order.id);
   try{const at=new Date().toISOString();await niceRequest(env,'/v1/payments/netcancel',{orderId:order.id,ediDate:at,signData:await digest(order.id+at+env.NICEPAY_SECRET_KEY)});}catch{}
  }
  await reconcile(env,await readOrder(env,order.id));
 }catch{await run(env,"UPDATE gold_orders SET state='checking',updated=? WHERE id=? AND state='approving'",now(),order.id);}
 finally{await run(env,'UPDATE gold_orders SET lease_until=0 WHERE id=?',order.id);}
 return done();
}
export async function goldWebhook(env,body){
 const o=await readOrder(env,String(body.orderId||''));if(!o||o.review_only||o.channel!=='nicepay')return ACK();
 if(body.amount!==o.price_krw||!await verifyNiceSignature(env,body))fail(403,'결제 알림을 확인할 수 없습니다.');
 // Let NICE retry if a callback owns the lease; do not acknowledge an unprocessed refund.
 if(o.lease_until>=now())fail(503,'결제를 확인하고 있습니다.');
 if(!await syncGoldOrder(env,o.id))fail(503,'결제를 확인하고 있습니다.');return ACK();
}
export async function goldTick(env){
 const pending=await rows(env,"SELECT id FROM gold_orders WHERE review_only=0 AND id NOT LIKE 'ag_t_%' AND state IN ('approving','checking') AND lease_until<? AND last_checked<? ORDER BY last_checked LIMIT 10",now(),now()-60);
 for(const o of pending)try{await syncGoldOrder(env,o.id);}catch{}
}
export async function goldOrderRoute(req,env,path,user){
 const m=path.match(/^\/api\/gold\/orders\/(ag_[\w-]+)$/);if(!m)return null;
 if(!user)fail(401,AifectMessages.signIn);
 const o=await readOrder(env,m[1]);if(!o||o.user_id!==user.id)fail(404,'내 결제 내역을 찾을 수 없습니다.');
 if(req.method==='POST'){await rate(env,'gold-sync:'+user.id,20,300);if(o.last_checked<now()-10)await syncGoldOrder(env,o.id);}
 else if(req.method!=='GET')fail(405,AifectMessages.unsupportedRequest);
 return json({order:safeOrder(await readOrder(env,o.id))});
}

// A Toss webhook/redirect is only a hint. Gold becomes spendable only after
// the server has matched a Toss API Payment to the owned, persisted order.
async function applyTossPayment(env,o,p,lease){
 if(!p)return;
 const at=now(),sync=()=>query(env,'UPDATE gold_orders SET last_checked=?,updated=? WHERE id=? AND lease_until=?',at,at,o.id,lease);
 if(p.status==='DONE'&&p.balanceAmount===p.totalAmount&&['approving','checking','paid'].includes(o.state)){
  await env.DB.batch([
   query(env,"UPDATE gold_purchases SET status='paid',provider_ref=?,paid_at=CASE WHEN paid_at=0 THEN ? ELSE paid_at END WHERE id=? AND channel=? AND status='pending' AND EXISTS(SELECT 1 FROM gold_orders WHERE id=? AND lease_until=? AND state IN ('approving','checking','paid'))",p.paymentKey,at,o.id,TOSS_GOLD_CHANNEL,o.id,lease),
   query(env,"UPDATE gold_orders SET state='paid',tid=?,updated=?,last_checked=? WHERE id=? AND lease_until=? AND state IN ('approving','checking','paid')",p.paymentKey,at,at,o.id,lease),
  ]);
 }else if(['CANCELED','PARTIAL_CANCELED'].includes(p.status)){
  if(p.balanceAmount===p.totalAmount||(p.status==='CANCELED'&&p.balanceAmount!==0))fail(502,'토스 취소 금액을 확인하고 있습니다.');
  const unusedFull=p.status==='CANCELED'&&p.balanceAmount===0;
  await env.DB.batch([
   query(env,"UPDATE gold_orders SET state=CASE WHEN ?=1 AND (SELECT used FROM gold_purchases WHERE id=gold_orders.id)=0 THEN 'cancelled' ELSE 'refund_review' END,refunded=?,tid=?,last_checked=?,updated=? WHERE id=? AND lease_until=?",unusedFull?1:0,p.totalAmount-p.balanceAmount,p.paymentKey,at,at,o.id,lease),
   query(env,"UPDATE gold_purchases SET status=CASE WHEN used=0 THEN 'refunded' ELSE status END WHERE id=? AND channel=? AND EXISTS(SELECT 1 FROM gold_orders WHERE id=? AND lease_until=?)",o.id,TOSS_GOLD_CHANNEL,o.id,lease),
  ]);
 }else if(['ABORTED','EXPIRED'].includes(p.status)&&['approving','checking'].includes(o.state)){
  await env.DB.batch([
   query(env,"UPDATE gold_orders SET state=?,last_checked=?,updated=? WHERE id=? AND lease_until=? AND state IN ('approving','checking')",p.status==='EXPIRED'?'expired':'failed',at,at,o.id,lease),
   query(env,"UPDATE gold_purchases SET status='failed' WHERE id=? AND status='pending' AND channel=? AND EXISTS(SELECT 1 FROM gold_orders WHERE id=? AND lease_until=? AND state IN ('expired','failed'))",o.id,TOSS_GOLD_CHANNEL,o.id,lease),
  ]);
 }else await sync().run();
}
async function lookupTossOrder(env,o,lease){
 if(o.review_only||o.channel!==TOSS_GOLD_CHANNEL||(!o.tid&&o.state==='created'))return;
 const p=await tossLookup(env,o);
 if(!p){await run(env,'UPDATE gold_orders SET last_checked=? WHERE id=? AND lease_until=?',now(),o.id,lease);return;}
 await applyTossPayment(env,o,checkedTossPayment(env,o,p),lease);
}
export async function tossGoldConfirmRoute(req,env,user){
 if(req.method!=='POST')fail(405,AifectMessages.unsupportedRequest);
 if(!user)fail(401,AifectMessages.signIn);
 if(!isTossOrigin(req)||req.headers.get('origin')!==new URL(req.url).origin||reviewAccount(env,user))fail(403,'결제 요청을 확인할 수 없습니다.');
 await rate(env,'gold-toss-confirm:'+user.id,30,300);
 const b=await smallJson(req);
 if(typeof b.orderId!=='string'||!/^ag_t_[\da-f]{32}$/.test(b.orderId)||!isTossKey(b.paymentKey)||!Number.isSafeInteger(b.amount))fail(400,'결제 정보를 확인할 수 없습니다.');
 const o=await readOrder(env,b.orderId);
 if(!o||o.user_id!==user.id||o.channel!==TOSS_GOLD_CHANNEL||o.review_only)fail(404,'내 결제 내역을 찾을 수 없습니다.');
 if(o.price_krw!==b.amount||(o.tid&&o.tid!==b.paymentKey))fail(409,'결제 금액 또는 주문이 일치하지 않습니다.');
 if(!['created','approving','checking'].includes(o.state))return json({order:safeOrder(o)});
 if(!tossGoldCredentials(env)||o.expires<=now()||(!tossGoldEnabled(env)&&o.state==='created'))fail(409,'결제 요청이 만료되었거나 현재 충전할 수 없습니다.');
 const at=now(),lease=at+90;
 const held=await query(env,"UPDATE gold_orders SET state='approving',tid=?,lease_until=?,updated=? WHERE id=? AND lease_until<? AND state IN ('created','approving','checking') AND (tid IS NULL OR tid=?) RETURNING id",b.paymentKey,lease,at,o.id,at,b.paymentKey).first();
 if(!held)return json({order:safeOrder(await readOrder(env,o.id))},202);
 try{
  // On a retry, look up first; repeat approval only with the same order and key.
  const current=await readOrder(env,o.id);
  const prior=o.state==='created'?null:await tossLookup(env,current);
  const p=prior||await tossConfirm(env,current,b.paymentKey);
  await applyTossPayment(env,current,checkedTossPayment(env,current,p,b.paymentKey),lease);
 }catch{
  await run(env,"UPDATE gold_orders SET state='checking',last_checked=?,updated=? WHERE id=? AND lease_until=? AND state='approving'",now(),now(),o.id,lease);
  // If Toss finished while the direct response was lost, authoritative lookup can recover.
  try{await lookupTossOrder(env,await readOrder(env,o.id),lease);}catch{}
 }finally{await run(env,'UPDATE gold_orders SET lease_until=0 WHERE id=? AND lease_until=?',o.id,lease);}
 const result=await readOrder(env,o.id);
 return json({order:safeOrder(result)},['created','approving','checking'].includes(result.state)?202:200,{'referrer-policy':'no-referrer'});
}
export async function tossGoldWebhook(req,env){
 if(req.method!=='POST'||!isTossOrigin(req))fail(404,AifectMessages.notFound);
 const b=await signedTossWebhookJson(req,env);
 if(b.eventType!=='PAYMENT_STATUS_CHANGED'||typeof b.data?.orderId!=='string'||!/^ag_t_[\da-f]{32}$/.test(b.data.orderId))return tossPaymentResult();
 const o=await readOrder(env,b.data.orderId);
 if(!o||o.channel!==TOSS_GOLD_CHANNEL||o.review_only||!o.tid||b.data.paymentKey!==o.tid)return tossPaymentResult();
 if(!await syncGoldOrder(env,o.id))fail(503,'결제를 확인하고 있습니다.');
 return tossPaymentResult();
}

export async function tossGoldTick(env){
 if(!tossGoldCredentials(env))return;
 const at=now();
 const pending=await rows(env,"SELECT o.id FROM gold_orders o JOIN gold_purchases p ON p.id=o.id WHERE p.channel=? AND o.review_only=0 AND o.state IN ('approving','checking') AND o.lease_until<? AND o.last_checked<? AND o.created>? ORDER BY o.last_checked LIMIT 10",TOSS_GOLD_CHANNEL,at,at-60,at-86400);
 for(const o of pending)try{await syncGoldOrder(env,o.id);}catch{}
}
