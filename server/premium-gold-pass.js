import {fail,id,json,now,one,query,rate,rows} from './db.js';
import {PREMIUM_MONTH_GOLD} from '../shared/gifts.js';
import {eventUntilSQL,premiumPassFundingSQL,premiumPassPaidLotSQL} from './premium-event.js';
import {nextBillingMonth} from './nicepay.js';

const cost=PREMIUM_MONTH_GOLD;
const activePaidSQL=`MAX(u.premium_until,u.apple_premium_until)>? OR EXISTS(
 SELECT 1 FROM billing_subscriptions bs WHERE bs.user_id=u.id AND bs.state IN ('registering','pending','review','active'))`;
const outstandingSQL=`EXISTS(SELECT 1 FROM premium_gold_passes gp
 WHERE gp.user_id=u.id AND gp.ends_at>? AND ${premiumPassFundingSQL('gp')})`;
const balanceSQL=`SELECT COALESCE(SUM(gold-used),0) AS n FROM gold_purchases WHERE user_id=? AND (${premiumPassPaidLotSQL})`;
const getState=(env,uid,at)=>one(env,`SELECT ${eventUntilSQL} event_until,(${activePaidSQL}) paid,
 (${outstandingSQL}) outstanding FROM users u WHERE u.id=? AND u.account_type='human' AND u.provider!='deleted'`,at,at,uid);
const fmt=r=>({id:r.id,gold:r.gold,starts_at:r.starts_at,ends_at:r.ends_at});
const replay=(env,uid,key)=>one(env,'SELECT * FROM premium_gold_passes WHERE user_id=? AND request_id=?',uid,key);
const enabled=env=>env.GOLD_MONTH_PASS_ENABLED==='true';

export async function premiumGoldPassRoute(req,env,path,user){
 if(path!=='/api/premium/gold-pass')return null;
 if(!['GET','POST'].includes(req.method))fail(405,'지원하지 않는 요청입니다.');
 if(!enabled(env))return req.method==='GET'?json({available:false}):fail(409,'1개월권 교환을 준비하고 있습니다.');
 if(req.method==='GET'&&!user)return json({available:true,gold:cost});
 if(!user)fail(401,'로그인이 필요합니다.');
 const origin=new URL(req.url).origin;
 if(req.method==='POST'&&req.headers.get('origin')&&req.headers.get('origin')!==origin)fail(403,'유효하지 않은 요청입니다.');
 const at=now(),uid=user.id;
 if(req.method==='GET'){
  const [state,balance]=await Promise.all([getState(env,uid,at),one(env,balanceSQL,uid)]);
  if(!state)fail(403,'교환할 수 없는 계정입니다.');
  const startsAt=Math.max(at,state.event_until);
  return json({available:true,gold:cost,eligible_gold:balance.n,starts_at:startsAt,ends_at:nextBillingMonth(startsAt),
   blocked:state.paid?'paid':state.outstanding?'pass':null});
 }
 const body=await req.json().catch(()=>null),key=body?.request_id;
 if(typeof key!=='string'||!/^[a-zA-Z0-9-]{16,64}$/.test(key)||body?.confirmed!==true||body?.gold!==cost)fail(400,'사용할 골드와 이용기간을 확인해 주세요.');
 const previous=await replay(env,uid,key);
 if(previous)return json({pass:fmt(previous)});
 await rate(env,'premium-gold-pass:'+uid,10,300);
 const state=await getState(env,uid,at);
 if(!state)fail(403,'교환할 수 없는 계정입니다.');
 if(state.paid||state.outstanding)fail(409,'이미 이용 중이거나 예정된 프리미엄 이용권이 있습니다.');
 const lots=await rows(env,`SELECT * FROM gold_purchases WHERE user_id=? AND used<gold AND (${premiumPassPaidLotSQL}) ORDER BY paid_at,id`,uid);
 const allocations=[];
 let remaining=cost;
 for(const lot of lots){
  if(!remaining)break;
  const debit=Math.min(remaining,lot.gold-lot.used);
  const net=Math.max(0,lot.price_krw-lot.fee_krw-lot.tax_krw)*1000;
  const netMw=Math.floor((lot.used+debit)*net/lot.gold)-Math.floor(lot.used*net/lot.gold);
  allocations.push({lot,debit,netMw});remaining-=debit;
 }
 if(remaining)fail(409,'교환할 수 있는 충전 골드가 부족합니다.');
 const start=Math.max(at,state.event_until),end=nextBillingMonth(start),passId=id();
 try{
  // Non-null guard rolls back the whole batch if access or funding changed between quote and commit.
  await env.DB.batch([
   query(env,`INSERT INTO premium_gold_passes(id,user_id,request_id,gold,starts_at,ends_at,created) VALUES(?,
    (SELECT u.id FROM users u WHERE u.id=? AND u.account_type='human' AND u.provider!='deleted'
     AND NOT (${activePaidSQL}) AND NOT (${outstandingSQL})),?,?,?,?,?)`,passId,uid,at,at,key,cost,start,end,at),
   ...allocations.flatMap(({lot,debit,netMw})=>[
    query(env,`UPDATE gold_purchases SET used=CASE WHEN (${premiumPassPaidLotSQL})
     AND used=? THEN used+? ELSE -1 END WHERE user_id=? AND id=?`,lot.used,debit,uid,lot.id),
    query(env,'INSERT INTO premium_gold_pass_lots(pass_id,purchase_id,gold,net_mw) VALUES(?,?,?,?)',passId,lot.id,debit,netMw)
   ]),
  ]);
 }catch(e){
  const same=await replay(env,uid,key);
  if(same)return json({pass:fmt(same)});
  if(/constraint/i.test(String(e?.message)))fail(409,'잔액이나 이용권 상태가 변경되었습니다. 다시 확인해 주세요.');
  throw e;
 }
 return json({pass:fmt({id:passId,gold:cost,starts_at:start,ends_at:end})},201);
}
