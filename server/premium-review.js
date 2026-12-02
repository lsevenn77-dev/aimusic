import {equalSecret,digest} from './nicepay.js';
import {paymentPageRoute} from './payment-page.js';
import {tossTestCheckoutRoute} from './toss-test-checkout.js';

const ROOT='/checkout/toss-review',REVIEW_USER='aifect-premium-review';
const pages=new Set([ROOT+'/',ROOT+'/success',ROOT+'/fail']);
const steps=new Set(['config','orders','auth-return']);
const headers={'cache-control':'private, no-store, max-age=0','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow','x-content-type-options':'nosniff'};

export async function premiumReviewRoute(req,env,path){
 if(path!==ROOT&&!path.startsWith(ROOT+'/'))return null;
 if(!/^[a-f0-9]{64}$/.test(env.AIFECT_PREMIUM_REVIEW_PASSWORD_HASH||'')||
    !/^\d{10}$/.test(env.AIFECT_PREMIUM_REVIEW_UNTIL||'')||
    Number(env.AIFECT_PREMIUM_REVIEW_UNTIL)*1000<=Date.now())return new Response(null,{status:404,headers});
 if(path===ROOT&&['GET','HEAD'].includes(req.method))return new Response(null,{status:308,headers:{...headers,location:ROOT+'/'}});
 const step=path.startsWith(ROOT+'/api/')?path.slice((ROOT+'/api/').length):'';
 if(!pages.has(path)&&!steps.has(step))return new Response(null,{status:404,headers});
 const auth=req.headers.get('authorization')||'';
 let credential='';
 if(/^Basic [A-Za-z0-9+/=]{20,200}$/.test(auth)){try{credential=atob(auth.slice(6));}catch{}}
 const marker=credential.indexOf(':'),name=credential.slice(0,marker),password=credential.slice(marker+1);
 if(name!==REVIEW_USER||!/^[\w-]{24,96}$/.test(password)||!equalSecret(await digest(password),env.AIFECT_PREMIUM_REVIEW_PASSWORD_HASH)){
  return new Response(req.method==='HEAD'?null:'AIFECT Premium test reviewer access only.',{status:401,headers:{...headers,'www-authenticate':'Basic realm="AIFECT Premium Review"','content-type':'text/plain; charset=utf-8'}});
 }
 if(pages.has(path))return paymentPageRoute(req,path,ROOT+'/')??new Response(null,{status:405,headers});
 const result=await tossTestCheckoutRoute(req,env,'/api/payments/toss-test/'+step,ROOT);
 const out=new Headers(result.headers);Object.entries(headers).forEach(([k,v])=>out.set(k,v));
 return new Response(result.body,{status:result.status,headers:out});
}
