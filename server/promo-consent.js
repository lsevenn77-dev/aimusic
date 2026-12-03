import {fail,json,now,query} from './db.js';
import {requireUser} from './auth.js';
import {reportVisibleSQL} from './support-visibility.js';

const version='sns-promo-v1';
const columns='track_id,user_id,promo_consent,promo_consent_at,promo_consent_revoked_at,promo_consent_source,promo_consent_version,changed_at';
export const latestPromoJoin=`LEFT JOIN track_promo_events promo ON promo.id=(
 SELECT e.id FROM track_promo_events e WHERE e.track_id=t.id AND e.user_id=t.user_id ORDER BY e.id DESC LIMIT 1)`;
export const promoStatusSQL=`CASE WHEN t.kind!='original' THEN 'excluded' WHEN promo.id IS NULL THEN 'unanswered'
 WHEN promo.promo_consent=1 THEN 'agreed' WHEN promo.promo_consent_revoked_at IS NOT NULL THEN 'revoked' ELSE 'declined' END`;
export const promoCandidateSQL=`(t.kind='original' AND t.status='published' AND promo.promo_consent=1 AND ${reportVisibleSQL('original','t.id')})`;
const legacyTracks=`FROM promo_popup_tracks cohort JOIN tracks t ON t.id=cohort.track_id AND t.user_id=cohort.user_id
 WHERE cohort.user_id=? AND t.kind='original' AND t.status NOT IN ('uploading','deleted')`;
const popupStateSQL=`SELECT popup_shown_at,popup_decision,EXISTS(SELECT 1 ${legacyTracks}) has_original
 FROM promo_popup_accounts WHERE user_id=?`;
const popupState=(row,userId)=>({user_id:userId,eligible:!!row?.has_original&&!row.popup_decision,popup_decision:row?.popup_decision??null,popup_shown_at:row?.popup_shown_at??null});

function requireChoice(value){
 if(typeof value!=='boolean')fail(400,'홍보 동의 여부를 확인해 주세요.');
}

// Use the previous event inside the write. Repeated requests with the same value leave one event.
function trackChoice(env,userId,trackId,value,source,expectedRevision=null){
 const at=now(),choice=Number(value);
 return query(env,`INSERT INTO track_promo_events(${columns})
 SELECT t.id,t.user_id,?,CASE WHEN ?=1 THEN ? ELSE promo.promo_consent_at END,
 CASE WHEN ?=0 AND promo.promo_consent=1 THEN ? END,?,?,?
 FROM tracks t ${latestPromoJoin} WHERE t.id=? AND t.user_id=? AND t.kind='original' AND t.status!='deleted'
 AND promo.promo_consent IS NOT ? AND (? IS NULL OR COALESCE(promo.id,0)=?)`,
 choice,choice,at,choice,at,source,version,at,trackId,userId,choice,expectedRevision,expectedRevision);
}
export function uploadPromoWrites(env,userId,trackId,body){
 if(!Object.hasOwn(body,'promo_consent'))return [];
 requireChoice(body.promo_consent);
 return [trackChoice(env,userId,trackId,body.promo_consent,'upload_form')];
}

export async function promoConsentRoute(req,env,path,user){
 const popup='/api/me/promo-consent';
 const studio=path.match(/^\/api\/studio\/tracks\/([\w-]+)\/promo-consent$/);
 if(path!==popup&&path!==popup+'/shown'&&!studio)return null;
 requireUser(user);
 if(studio){
  if(req.method!=='PUT')fail(405,'지원하지 않는 요청입니다.');
  const body=await req.json(),choice=body?.promo_consent,revision=body?.expected_revision;
  requireChoice(choice);
  if(!Number.isSafeInteger(revision)||revision<0)fail(400,'곡의 동의 상태를 다시 확인해 주세요.');
  const [,read]=await env.DB.batch([trackChoice(env,user.id,studio[1],choice,'studio_edit',revision),
   query(env,`SELECT promo.promo_consent,COALESCE(promo.id,0) promo_revision FROM tracks t ${latestPromoJoin}
    WHERE t.id=? AND t.user_id=? AND t.kind='original' AND t.status!='deleted'`,studio[1],user.id)]);
  const row=read.results[0];
  if(!row)fail(404,'내 제작곡을 찾을 수 없습니다.');
  if(row.promo_consent!==Number(choice))fail(409,'다른 화면에서 동의 상태가 변경되었습니다. 현재 상태를 다시 확인해 주세요.');
  return json(row);
 }
 const stateQuery=()=>query(env,popupStateSQL,user.id,user.id);
 if(path===popup&&req.method==='GET')return json(popupState(await stateQuery().first(),user.id));
 if(req.method!=='POST')fail(405,'지원하지 않는 요청입니다.');
 const b=await req.json();
 if(b?.user_id!==undefined&&b.user_id!==user.id)fail(409,'로그인 계정이 변경되었습니다. 화면을 새로 열어 주세요.');
 const at=now(),pending=`user_id=? AND popup_decision IS NULL AND EXISTS(SELECT 1 ${legacyTracks})`;
 let writes;
 if(path.endsWith('/shown')){
  writes=[query(env,`UPDATE promo_popup_accounts SET popup_shown_at=? WHERE popup_shown_at IS NULL AND ${pending}`,at,user.id,user.id)];
 }else{
  const decision=b?.decision;
  if(!['agree','later'].includes(decision))fail(400,'홍보 동의 여부를 선택해 주세요.');
  const choice=Number(decision==='agree');
  writes=[query(env,`INSERT INTO track_promo_events(${columns})
   SELECT t.id,t.user_id,?,?,NULL,'existing_popup',?,? ${legacyTracks}
   AND EXISTS(SELECT 1 FROM promo_popup_accounts WHERE user_id=t.user_id AND popup_decision IS NULL)
   AND (NOT EXISTS(SELECT 1 FROM track_promo_events e WHERE e.track_id=t.id AND e.user_id=t.user_id)
    OR (?=1 AND (SELECT e.promo_consent FROM track_promo_events e WHERE e.track_id=t.id AND e.user_id=t.user_id ORDER BY id DESC LIMIT 1)=0))`,
   choice,choice?at:null,version,at,user.id,choice),
   query(env,`UPDATE promo_popup_accounts SET popup_shown_at=COALESCE(popup_shown_at,?),popup_decision=?,decided_at=? WHERE ${pending}`,
    at,decision,at,user.id,user.id)];
 }
 const results=await env.DB.batch([...writes,stateQuery()]);
 return json(popupState(results.at(-1).results[0],user.id));
}
