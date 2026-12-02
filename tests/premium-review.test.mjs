import test from 'node:test';
import assert from 'node:assert/strict';
import {digest} from '../server/nicepay.js';
import {premiumReviewRoute} from '../server/premium-review.js';
import {paymentPageRoute} from '../server/payment-page.js';

const origin='https://aifect.test',root='/checkout/toss-review',password='fixture-only-long-review-password';
const login=(pw=password,user='aifect-premium-review')=>'Basic '+btoa(user+':'+pw);
async function fixture(){
 const env={AIFECT_PREMIUM_REVIEW_PASSWORD_HASH:await digest(password),AIFECT_PREMIUM_REVIEW_UNTIL:String(Math.floor(Date.now()/1000)+86400),AUTH_PEPPER:'synthetic-fixture-auth-pepper',TOSS_TEST_CHECKOUT_ENABLED:'true',TOSS_TEST_CLIENT_KEY:'test_ck_fixture_billing',TOSS_TEST_MID:'bill_fixture'};
 for(const key of ['DB','TOSS_GOLD_SECRET_KEY','TOSS_TEST_SECRET_KEY'])Object.defineProperty(env,key,{get(){throw Error('Unexpected billing access');}});
 const go=(path= root+'/',auth,body,extra={})=>premiumReviewRoute(new Request(origin+path,{method:body?'POST':'GET',headers:{...(auth?{authorization:auth}:{}),...(body?{origin,'content-type':'application/json'}:{}),...extra},...(body?{body:JSON.stringify(body)}:{})}),env,path);
 return {env,go};
}
test('expiring reviewer credentials protect the complete Premium TEST flow, never a customer session',async()=>{
 const f=await fixture();assert.equal((await f.go(root)).headers.get('location'),root+'/');
 for(const path of [root+'/',root+'/success',root+'/fail',root+'/api/config',root+'/api/orders']){
  const r=await f.go(path);assert.equal(r.status,401,path);assert.match(r.headers.get('cache-control'),/no-store/);
 }
 assert.equal((await f.go(root+'/',login('bad-long-password-never-matches'))).status,401);
 assert.equal((await f.go(root+'/',login(password,'wrong-review-user'))).status,401);
 const r=await f.go(root+'/',login());assert.equal(r.status,200);assert.equal(r.headers.get('set-cookie'),null);
 assert.match(await r.text(),/4,900원/);
 assert.equal((await f.go(root+'/api/config',login())).status,200);
 const order=await f.go(root+'/api/orders',login(),{consent:true});assert.equal(order.status,201);
 const cookie=order.headers.get('set-cookie').split(';')[0];
 const data=await order.json();assert.equal(data.payment.successUrl,origin+root+'/success');
 assert.equal(data.payment.failUrl,origin+root+'/fail');
 const result=await f.go(root+'/api/auth-return',login(),{order_token:data.order_token,customerKey:data.payment.customerKey,authKey:'fixture-return'},{cookie});
 assert.equal(result.status,200);assert.equal((await result.json()).entitlements_granted,false);
 assert.equal((await f.go(root+'/api/confirm',login(),{})).status,404);
 assert.equal(await f.go('/api/gold/checkout',login()),null);
 f.env.AIFECT_PREMIUM_REVIEW_UNTIL='1000000000';assert.equal((await f.go(root+'/',login())).status,404);
 assert.equal(paymentPageRoute(new Request(origin+'/checkout/toss'),'/checkout/toss').status,302);
});
