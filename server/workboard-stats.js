import {dashboardAggregates,dashboardDays} from './admin-dashboard.js';
import {now} from './db.js';

async function matchesToken(header,secret){
 const match=/^Bearer ([^\s,]+)$/i.exec(header||'');
 if(!match||!secret||match[1].length!==secret.length)return false;
 const encoder=new TextEncoder();
 const digests=await Promise.all([match[1],secret].map(value=>crypto.subtle.digest('SHA-256',encoder.encode(value))));
 const [a,b]=digests.map(buffer=>new Uint8Array(buffer));
 let difference=0;
 for(let i=0;i<a.length;i++)difference|=a[i]^b[i];
 return difference===0;
}

export async function workboardStats(req,env,params){
 const reply=(body,status=200,extra={})=>Response.json(body,{status,headers:{'Cache-Control':'no-store',...extra}});
 if(req.method!=='GET')return reply({error:'method_not_allowed'},405,{Allow:'GET'});
 if(!await matchesToken(req.headers.get('Authorization'),env.WORKBOARD_STATS_TOKEN))
  return reply({error:'unauthorized'},401,{'WWW-Authenticate':'Bearer'});
 try{
  const at=now(),days=dashboardDays(params);
  const {summary,revenue,today}=await dashboardAggregates(env,days,at);
  return reply({generated_at:at,timezone:'Asia/Seoul',days,summary,
   visitors:{today:{...today,total:today.web+today.android+today.ios}},
   revenue:{...revenue,total_krw:revenue.subscription_krw+revenue.gold_gross_krw}});
 }catch{
  return reply({error:'stats_unavailable'},503);
 }
}
