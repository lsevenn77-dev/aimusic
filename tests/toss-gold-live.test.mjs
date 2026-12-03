import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {fixture} from './fixture.mjs';
import worker from '../server/index.js';

const origin='https://aifect.co.kr',mid='aifect8u3v';
const valid={TOSS_GOLD_ENABLED:'true',TOSS_GOLD_CLIENT_KEY:'live_ck_mock_fixture',TOSS_GOLD_SECRET_KEY:'live_sk_mock_fixture',TOSS_GOLD_MID:mid,TOSS_GOLD_FEE_BP:'374',TOSS_GOLD_WEBHOOK_SECURITY_KEY:'fixture_only_toss_signing_key',TOSS_GOLD_CARD_COMPANIES:'11,21,31,41,61,71,91,33'};
async function setup(t,overrides={}){
 const f=await fixture(t),payments=new Map(),requests=[];
 let transform=p=>p,afterApproval=()=>{},lookupAllowed=true;
 const env={...valid,...overrides,DB:f.DB,TOSS_GOLD_HTTP:async(url,options)=>{
  const path=new URL(url).pathname,b=options.body?JSON.parse(options.body):null;requests.push({path,b,options});
  assert.equal(new URL(url).origin,'https://api.tosspayments.com');
  assert.equal(options.headers.authorization,'Basic '+btoa(valid.TOSS_GOLD_SECRET_KEY+':'));
  if(options.method==='GET'){
   if(!lookupAllowed)throw Error('network');
   const p=payments.get(path.split('/').at(-1));
   return p?Response.json(p):Response.json({code:'NOT_FOUND_PAYMENT'},{status:404});
  }
  assert.equal(path,'/v1/payments/confirm');assert.equal(options.headers['Idempotency-Key'],'aifect-gold-v1-'+b.orderId);
  const p=transform({mId:mid,paymentKey:b.paymentKey,orderId:b.orderId,totalAmount:b.amount,balanceAmount:b.amount,currency:'KRW',type:'NORMAL',method:'카드',status:'DONE'});
  payments.set(b.orderId,p);await afterApproval();return Response.json(p);
 }};
 const call=async(path,method='GET',body,user='owner',other={})=>{
  const address=other.origin??origin;
  const r=await worker.fetch(new Request(address+path,{method,headers:{...(user?{Cookie:'aifect_session='+user}:{}),Origin:other.headerOrigin??address,'Content-Type':'application/json',...other.headers},body:body?(other.raw??JSON.stringify(body)):undefined}),env,{waitUntil(){}});
  return {status:r.status,headers:r.headers,body:r.headers.get('content-type')?.includes('application/json')?await r.json():await r.text()};
 };
 const create=(overrides={},user='owner',opts)=>call('/api/gold/checkout','POST',{gold:500,request_id:crypto.randomUUID(),consent:true,provider:'toss_payments',card_company:'11',...overrides},user,opts);
 const input=o=>({orderId:o.body.order.id,paymentKey:'return_key_'+o.body.order.id,amount:o.body.order.price});
 const confirm=(o,changes={},user='owner',opts)=>call('/api/gold/toss/confirm','POST',{...input(o),...changes},user,opts);
 const hook=(o,changes={},hookPath='/api/gold/toss/webhook',options={})=>{
  const body={eventType:'PAYMENT_STATUS_CHANGED',data:{...input(o),...changes}};
  const raw=JSON.stringify(body,null,2);
  const stamp=options.stamp??new Date().toISOString();
  const sig='v1:'+createHmac('sha256',options.wrong?'different_fixture_key':valid.TOSS_GOLD_WEBHOOK_SECURITY_KEY).update(raw+':'+stamp).digest('base64');
  return call(hookPath,'POST',body,null,{raw:options.tamper?JSON.stringify(body):raw,headers:options.unsigned?{}:{'tosspayments-webhook-transmission-time':stamp,'tosspayments-webhook-signature':options.rotate?'v1:'+Buffer.alloc(32).toString('base64')+', '+sig:sig}});
 };
 const wallet=async()=> (await call('/api/gold')).body.balance;
 return {...f,env,requests,payments,call,create,confirm,input,hook,wallet,modify:(fn)=>{transform=fn;},changeAfter:(fn)=>{afterApproval=fn;},lookup:(b)=>{lookupAllowed=b;}};
}
test('live only with complete isolated config, approved cards, production origin, signed-in consent and server packs',async t=>{
 const f=await setup(t),reqId=crypto.randomUUID();
 for(const [key,bad] of Object.entries({...Object.fromEntries(Object.keys(valid).map(k=>[k,''])),TOSS_GOLD_MID:'wrongmid',TOSS_GOLD_CLIENT_KEY:'test_ck_test_only'})){
  const original=f.env[key];f.env[key]=bad;assert.equal((await f.create()).status,409,key);f.env[key]=original;
 }
 const legacy={NICEPAY_CLIENT_ID:'legacy',NICEPAY_SECRET_KEY:'legacy',GOLD_CHECKOUT_ENABLED:'true',GOLD_WEB_FEE_BP:'350'};
 Object.assign(f.env,legacy,{TOSS_GOLD_SECRET_KEY:''});
 assert.equal((await f.create()).status,409,'incomplete selected Toss configuration must not silently switch merchant');
 const legacyOrder=await f.create({provider:null});
 assert.equal(legacyOrder.status,201);
 assert.equal(legacyOrder.body.payment.clientId,'legacy');
 f.env.TOSS_GOLD_SECRET_KEY=valid.TOSS_GOLD_SECRET_KEY;
 const status=(await f.call('/api/gold')).body;
 assert.equal(status.nice_checkout_available,true);
 assert.ok(status.toss_card_companies.length>0);
 assert.equal((await f.create({provider:'nicepay'})).body.payment.clientId,'legacy');
 assert.equal((await f.create({provider:'unrecognized'})).status,400);
 assert.equal((await f.create({},null)).status,401);
 assert.equal((await f.create({consent:false})).status,400);
 assert.equal((await f.create({},'owner',{origin:'https://aifect.test'})).status,409);
 assert.equal((await f.create({gold:10000})).status,400);
 const a=await f.create({request_id:reqId,price:1,total_gold:10000}),retry=await f.create({request_id:reqId});
 assert.equal(a.status,201);assert.equal(a.body.provider,'toss_payments');
 assert.deepEqual(a.body.payment.amount,{currency:'KRW',value:5500});
 assert.equal(a.body.order.gold,525);assert.equal(a.body.order.id,retry.body.order.id);
 assert.equal(a.body.payment.successUrl,origin+'/checkout/toss/gold-live/success');
 assert.equal(a.body.payment.card.cardCompany,'11');
 assert.equal(a.body.payment.card.flowMode,'DIRECT');
 assert.equal((await f.create({card_company:'51'})).status,400);
 assert.equal(a.body.payment.card.cardInstallmentPlan,0);
 assert.doesNotMatch(JSON.stringify(a.body),/live_sk|fixture_only_toss_signing_key/);
 assert.equal(await f.wallet(),0);assert.equal(f.requests.length,0);
});
test('rejects wrong user, amount and origin before gateway; confirms concurrent and repeated returns only once',async t=>{
 const f=await setup(t),o=await f.create();
 assert.equal((await f.confirm(o,{},'other')).status,404);
 assert.equal((await f.confirm(o,{amount:1})).status,409);
 assert.equal((await f.confirm(o,{},'owner',{headerOrigin:'https://other.test'})).status,403);
 assert.equal(f.requests.length,0);
 await Promise.all([f.confirm(o),f.confirm(o),f.confirm(o)]);
 const r=await f.confirm(o);assert.equal(r.body.order.state,'paid');
 assert.equal((await f.confirm(o,{paymentKey:'different'})).status,409);
 assert.equal(f.requests.filter(x=>x.options.method==='POST').length,1);
 assert.equal(await f.wallet(),525);
 const p=f.sql.prepare('SELECT channel,fee_krw,tax_krw FROM gold_purchases').get();
 assert.deepEqual({...p},{channel:'toss_payments',fee_krw:205,tax_krw:500});
 assert.equal(f.sql.prepare('SELECT count(*) n FROM billing_subscriptions').get().n,0);
 const h=await f.call('/api/account/payments?kind=gold');assert.equal(h.body.payments[0].source,'web');assert.equal(h.body.payments[0].amount,5500);
});
test('timeout after approval uses authenticated lookup; invalid provider metadata cannot credit',async t=>{
 const f=await setup(t),a=await f.create();
 f.changeAfter(()=>{throw Error('lost confirm response');});
 const r=await f.confirm(a);assert.equal(r.body.order.state,'paid');assert.equal(await f.wallet(),525);
 assert.equal(f.requests.filter(x=>x.options.method==='POST').length,1);
 assert.equal(f.requests.filter(x=>x.options.method==='GET').length,1);
 const b=await f.create();f.changeAfter(()=>{});f.modify(p=>({...p,mId:'unrelated'}));
 assert.equal((await f.confirm(b)).status,202);assert.equal(await f.wallet(),525);
 const c=await f.create();f.modify(p=>({...p,method:'가상계좌'}));
 assert.equal((await f.confirm(c)).status,202);assert.equal(await f.wallet(),525);
});
test('untrusted refund body cannot freeze lots without verified provider status; refund never resurrects',async t=>{
 const f=await setup(t),a=await f.create();await f.confirm(a);
 const p=f.payments.get(a.body.order.id);
 assert.equal((await f.hook(a,{},'/api/gold/toss/webhook/wrong')).status,404);
 await f.hook(a,{status:'CANCELED'});assert.equal(await f.wallet(),525);
 p.status='CANCELED';p.balanceAmount=0;
 assert.equal((await f.hook(a)).status,200);assert.equal(await f.wallet(),0);
 p.status='DONE';p.balanceAmount=p.totalAmount;await f.hook(a);assert.equal(await f.wallet(),0);
 const b=await f.create();await f.confirm(b);f.sql.prepare('UPDATE gold_purchases SET used=1 WHERE id=?').run(b.body.order.id);
 const qb=f.payments.get(b.body.order.id);qb.status='PARTIAL_CANCELED';qb.balanceAmount=4000;
 await f.hook(b);assert.equal(await f.wallet(),0);
 assert.equal(f.sql.prepare('SELECT state FROM gold_orders WHERE id=?').get(b.body.order.id).state,'refund_review');
 assert.throws(()=>f.sql.prepare('UPDATE gold_purchases SET used=2 WHERE id=?').run(b.body.order.id),/CHECK constraint/);
});
test('Toss orders never traverse NICE callback; reviewer and old test flows stay nonbillable',async t=>{
 const f=await setup(t,{BILLING_REVIEW_USER_IDS:'other',BILLING_REVIEW_UNTIL:'2000000000'}),o=await f.create();
 assert.equal((await f.create({},'other')).status,409);
 assert.equal((await f.confirm(o,{},'other')).status,403);
 assert.equal((await f.call('/api/gold/nicepay/callback','POST',{orderId:o.body.order.id})).status,403);
 assert.equal(f.requests.length,0);
 const r=await f.call('/checkout/toss/gold-live/success?paymentKey=never-reflect');assert.equal(r.status,200);assert.equal(r.headers.get('referrer-policy'),'no-referrer');assert.doesNotMatch(r.body,/never-reflect|tosspayments\.com/);
 assert.match((await f.call('/checkout/toss/gold')).body,/TEST ONLY/);
});

test('only signed fresh notices are accepted, and repeated return plus notices credit once',async t=>{
 const f=await setup(t),o=await f.create();
 let inFlight;f.changeAfter(async()=>{inFlight=await f.hook(o,{},undefined,{rotate:true});});
 assert.equal((await f.confirm(o)).body.order.state,'paid');
 assert.equal(inFlight.status,503);
 const n=f.requests.length;
 for(const options of [{unsigned:true},{wrong:true},{tamper:true},{stamp:new Date(Date.now()-301000).toISOString()}]){
  assert.equal((await f.hook(o,{},undefined,options)).status,404);
 }
 assert.equal(f.requests.length,n);
 for(let i=0;i<3;i++)assert.equal((await f.hook(o,{},undefined,{rotate:true})).status,200);
 assert.equal((await f.confirm(o)).body.order.state,'paid');
 assert.equal(await f.wallet(),525);
 assert.equal(f.requests.filter(x=>x.options.method==='POST').length,1);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM gold_purchases WHERE id=? AND status='paid'").get(o.body.order.id).n,1);
});

test('a ₩4,900 wallet top-up credits 467G only; a second confirmation is needed to spend the balance',async t=>{
 const f=await setup(t,{GOLD_MONTH_PASS_ENABLED:'true'});
 assert.equal((await f.call('/api/gold')).body.web_packs[0].total_gold,467);
 const order=await f.create({gold:445,amount:1});
 assert.equal(order.status,201);
 assert.equal(order.body.payment.amount.value,4900);
 assert.match(order.body.payment.orderName,/골드 467G$/);
 assert.doesNotMatch(order.body.payment.orderName,/프리미엄|1개월/);
 assert.equal((await f.confirm(order)).status,200);
 assert.equal(await f.wallet(),467);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM premium_gold_passes').get().n,0);
 const pass=await f.call('/api/premium/gold-pass','POST',{confirmed:true,gold:467,request_id:crypto.randomUUID()});
 assert.equal(pass.status,201);
 assert.equal(await f.wallet(),0);
 assert.equal(f.requests.filter(x=>x.path==='/v1/payments/confirm').length,1);
});
