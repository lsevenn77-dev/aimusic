import {fail,json} from './db.js';
import {equalSecret} from './nicepay.js';

const API='https://api.tosspayments.com';
const PRODUCTION_ORIGIN='https://aifect.co.kr';
const MID='aifect8u3v';
export const TOSS_GOLD_CHANNEL='toss_payments';
export const tossFeeBasis=env=>/^\d{1,4}$/.test(env.TOSS_GOLD_FEE_BP||'')?Number(env.TOSS_GOLD_FEE_BP):null;
export const tossGoldCredentials=env=>env.TOSS_GOLD_MID===MID&&/^live_ck_[\w-]{1,200}$/.test(env.TOSS_GOLD_CLIENT_KEY||'')&&/^live_sk_[\w-]{1,200}$/.test(env.TOSS_GOLD_SECRET_KEY||'');
const CARD_LABELS=Object.freeze({'11':'국민','21':'하나','31':'BC','41':'신한','51':'삼성','61':'현대','71':'롯데','91':'농협','33':'우리'});
export function tossApprovedCards(env){
 const codes=(env.TOSS_GOLD_CARD_COMPANIES||'').split(',');
 if(codes.length>9||new Set(codes).size!==codes.length||codes.some(code=>!Object.hasOwn(CARD_LABELS,code)))return [];
 return codes.map(code=>({code,label:CARD_LABELS[code]}));
}
export const tossGoldEnabled=env=>env.TOSS_GOLD_ENABLED==='true'&&tossGoldCredentials(env)&&tossFeeBasis(env)!==null&&tossApprovedCards(env).length>0&&/^[\w-]{43,100}$/.test(env.TOSS_GOLD_WEBHOOK_TOKEN||'');
export const isTossOrigin=req=>new URL(req.url).origin===PRODUCTION_ORIGIN;
export const isTossKey=k=>typeof k==='string'&&k.length>0&&k.length<=200&&/^[!-~]+$/.test(k);

async function tossRequest(env,path,payload){
 if(!tossGoldCredentials(env))fail(503,'토스 결제 서비스 연결을 확인하고 있습니다.');
 const headers={authorization:'Basic '+btoa(env.TOSS_GOLD_SECRET_KEY+':'),accept:'application/json'};
 if(payload){headers['content-type']='application/json';headers['Idempotency-Key']='aifect-gold-v1-'+payload.orderId;}
 let response;
 try{
  response=await (env.TOSS_GOLD_HTTP||fetch)(API+path,{method:payload?'POST':'GET',headers,...(payload?{body:JSON.stringify(payload)}:{}),redirect:'error',signal:AbortSignal.timeout(12000)});
 }catch{fail(502,'토스 결제 결과를 확인하고 있습니다.');}
 const data=await response.json().catch(()=>null);
 if(!response.ok){
  if(!payload&&response.status===404&&data?.code==='NOT_FOUND_PAYMENT')return null;
  fail(502,'토스 결제 결과를 확인하고 있습니다.');
 }
 if(!data||typeof data!=='object')fail(502,'토스 결제 결과를 확인하고 있습니다.');
 return data;
}
export const tossConfirm=(env,order,key)=>tossRequest(env,'/v1/payments/confirm',{orderId:order.id,paymentKey:key,amount:order.price_krw});
export const tossLookup=(env,order)=>tossRequest(env,'/v1/payments/orders/'+encodeURIComponent(order.id));
export function checkedTossPayment(env,o,p,key=o.tid){
 if(!p||p.mId!==env.TOSS_GOLD_MID||p.orderId!==o.id||!isTossKey(p.paymentKey)||(key&&p.paymentKey!==key)||p.currency!=='KRW'||p.totalAmount!==o.price_krw||p.type!=='NORMAL'||p.method!=='카드'||!Number.isSafeInteger(p.balanceAmount)||p.balanceAmount<0||p.balanceAmount>p.totalAmount)fail(502,'토스 결제 정보가 일치하지 않습니다. 고객센터로 문의해 주세요.');
 return p;
}
export async function smallJson(req,limit=4096){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||''))fail(415,'JSON 요청이 필요합니다.');
 const reader=req.body?.getReader(),chunks=[];let length=0;
 if(!reader)fail(400,'결제 정보가 필요합니다.');
 for(;;){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>limit){await reader.cancel();fail(413,'결제 정보가 너무 큽니다.');}chunks.push(value);}
 const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 let b;try{b=JSON.parse(new TextDecoder().decode(bytes));}catch{fail(400,'결제 정보를 확인할 수 없습니다.');}
 if(!b||Array.isArray(b)||typeof b!=='object')fail(400,'결제 정보를 확인할 수 없습니다.');return b;
}
export const tossHookAuthorized=(req,env)=>{
 const token=env.TOSS_GOLD_WEBHOOK_TOKEN||'',candidate=new URL(req.url).pathname.split('/').at(-1);
 return isTossOrigin(req)&&/^[\w-]{43,100}$/.test(token)&&candidate.length===token.length&&equalSecret(token,candidate);
};
export const tossPaymentResult=()=>json({ok:true},200,{'referrer-policy':'no-referrer'});
