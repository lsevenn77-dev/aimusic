import {fail,one,rows} from './db.js';
import {loungeScopes} from '../shared/lounge.js';

export function loungeVersion(b){
 if(!Number.isSafeInteger(b?.version)||b.version<1)fail(400,'대상의 최신 상태를 확인해 주세요.');
 return b.version;
}

export const canRestrictService=(env,user)=>Boolean(user&&(env.LOUNGE_SERVICE_ADMIN_IDS||'').split(',').map(s=>s.trim()).includes(user.id));

export const activeRestriction=(a='m')=>`(${a}.ends_at=0 OR ${a}.ends_at>unixepoch())
 AND NOT EXISTS (SELECT 1 FROM lounge_moderation lift WHERE lift.releases_id=${a}.id)`;
export const guidanceCancelled=(id)=>`EXISTS(SELECT 1 FROM lounge_moderation reversal WHERE reversal.cancels_id=${id})`;
export const restrictionExists=(id,scope)=>`EXISTS(SELECT 1 FROM lounge_moderation active
 WHERE active.member_id=${id} AND active.scope IN (${scope}) AND ${activeRestriction('active')})`;
const writeScopes={post:"'post','both','service'",comment:"'comment','both','service'"};
export const loungeWriteSQL=(id,kind)=>'NOT '+restrictionExists(id,writeScopes[kind]);

export async function loungePermissions(env,id){
 if(!id)return {};
 const restrictions=await rows(env,`SELECT id,scope,reason,public_note,created,ends_at FROM lounge_moderation m
  WHERE member_id=? AND scope IS NOT NULL AND ${activeRestriction()} ORDER BY created DESC,id DESC`,id);
 return {
  post:restrictions.find(r=>['post','both','service'].includes(r.scope))||null,
  comment:restrictions.find(r=>['comment','both','service'].includes(r.scope))||null,
  restrictions
 };
}

export async function requireLoungeWrite(env,id,kind){
 if(await one(env,'SELECT 1 WHERE NOT ('+loungeWriteSQL('?',kind)+')',id)){
  fail(403,`운영정책에 따라 ${loungeScopes[kind]} 중입니다. 알림에서 사유와 기간을 확인해 주세요.`);
 }
}

export function serviceRestrictionAllowed(path,method){
 if(path.startsWith('/api/auth/')||/^\/api\/support\/inquiries(?:\/|$)/.test(path)||
   /^\/api\/notifications(?:\/(?:read|summary|[^/]+\/open))?$/.test(path)||
   path.startsWith('/api/push/')||path==='/api/me'||path==='/api/me/account'||path==='/api/account/delete')return true;
 if(['/api/billing/status','/api/billing/cancel','/api/billing/sync','/api/account/summary','/api/account/payments','/api/gold/toss/confirm'].includes(path))return true;
 return /^\/api\/lounge(?:\/|$)/.test(path)&&['GET','HEAD','DELETE'].includes(method);
}
