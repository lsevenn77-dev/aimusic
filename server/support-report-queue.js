import {one,rows,fail} from './db.js';
import {publicNameSQL} from './identity.js';
import {reportReasons,loungeReportReasons} from '../shared/support-cases.js';
import {loungeTarget} from '../shared/lounge.js';

const legacyTrackKind="CASE WHEN t.kind='cover' THEN CASE WHEN t.cover_mode='duet' THEN CASE WHEN t.duet_parent_id IS NULL THEN 'duet_wait' ELSE 'duet_cover' END ELSE 'solo_cover' END ELSE 'original' END";
export const reportRows=`SELECT id,target_kind,target_id,owner_id,reporter_id,reason,title,body,snapshot,status,decision,version,created,resolved FROM support_reports
 UNION ALL SELECT 'track:'||r.id,CASE WHEN r.dubbing_id IS NOT NULL THEN 'dub_legacy' ELSE ${legacyTrackKind} END,
 COALESCE(r.dubbing_id,r.track_id),COALESCE(d.owner_id,t.user_id,''),r.user_id,r.reason,COALESCE(d.title,t.title,'삭제된 작품'),r.details,'{}',r.status,r.decision,r.version,r.created,r.resolved_at
 FROM track_reports r LEFT JOIN tracks t ON t.id=r.track_id LEFT JOIN dubbing_projects d ON d.id=r.dubbing_id WHERE NOT EXISTS(SELECT 1 FROM support_reports s WHERE s.id='track:'||r.id)
 UNION ALL SELECT 'comment:'||r.id,'comment',r.comment_id,COALESCE(c.user_id,''),r.user_id,r.reason,'댓글',r.details,json_object('excerpt',r.body_snapshot),r.status,'',1,r.created,r.resolved_at
 FROM comment_reports r LEFT JOIN comments c ON c.id=r.comment_id WHERE NOT EXISTS(SELECT 1 FROM support_reports s WHERE s.id='comment:'||r.id)
 UNION ALL SELECT 'fan:'||r.id,'fan_post',r.post_id,COALESCE(f.user_id,''),r.user_id,'other',COALESCE(NULLIF(f.title,''),'팬 게시물'),r.reason,'{}',r.status,'',1,r.created,0
 FROM artist_fan_reports r LEFT JOIN artist_fan_posts f ON f.id=r.post_id WHERE NOT EXISTS(SELECT 1 FROM support_reports s WHERE s.id='fan:'||r.id)`;
const metrics="COUNT(*) total,COUNT(DISTINCT reporter_id) reporters,SUM(status='pending') pending,COUNT(DISTINCT CASE WHEN status='pending' THEN reporter_id END) pending_reporters,SUM(status NOT IN ('pending','appealed')) completed,MAX(created) latest,MAX(CASE WHEN status='pending' AND reason IN ('copyright','privacy','sexual') THEN 1 ELSE 0 END) priority";
export async function reportQueue(env,params){
 const kind=params.get('kind')||'',reason=params.get('reason')||'',state=params.get('status')||'',term=(params.get('q')||'').slice(0,120);
 const sort=params.get('sort')||'latest',offset=Number(params.get('offset')||0);
 if(reason&&!Object.hasOwn(reportReasons,reason)&&!Object.hasOwn(loungeReportReasons,reason)||!['latest','pending','total','priority'].includes(sort)||!Number.isSafeInteger(offset)||offset<0)fail(400,'신고 필터를 확인해 주세요.');
 const where=[],args=[];
 if(kind){where.push('target_kind=?');args.push(kind);}
 if(reason){where.push('reason=?');args.push(reason);}
 if(term){where.push(`(instr(lower(title),lower(?))>0 OR instr(lower(COALESCE(owner_id,'')),lower(?))>0 OR EXISTS(SELECT 1 FROM users u WHERE u.id=c.owner_id AND instr(lower(${publicNameSQL('u')}),lower(?))>0))`);args.push(term,term,term);}
 const selection='WITH cases AS ('+reportRows+'), selected AS (SELECT * FROM cases c'+(where.length?' WHERE '+where.join(' AND '):'')+')';
 const having=state?' HAVING SUM(status=?)>0':'';
 const items=await rows(env,selection+
  ` SELECT target_kind,target_id,MAX(title) title,MAX(owner_id) owner_id,${metrics},SUM(status='appealed') appeals FROM selected GROUP BY target_kind,target_id${having} ORDER BY ${sort} DESC,latest DESC,target_kind,target_id LIMIT 31 OFFSET ?`,
  ...args,...(state?[state]:[]),offset);
 const page=items.slice(0,30);
 if(page.length){
  const selected=JSON.stringify(page.map(x=>[x.target_kind,x.target_id]));
  const reasons=await rows(env,selection+` SELECT target_kind,target_id,reason,COUNT(*) total,SUM(status='pending') pending FROM selected WHERE (target_kind,target_id) IN (SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?)) GROUP BY target_kind,target_id,reason`,...args,selected);
  for(const item of page)item.reasons=reasons.filter(r=>r.target_kind===item.target_kind&&r.target_id===item.target_id);
 }
 return {items:page,more:items.length>30};
}
export async function reportGroup(env,kind,target,offset=0){
 const lounge=loungeTarget(kind),limit=lounge?' LIMIT 31 OFFSET ?':'';
 if(!Number.isSafeInteger(offset)||offset<0)fail(400,'신고 목록 위치를 확인해 주세요.');
 const list=await rows(env,`WITH cases AS (${reportRows}) SELECT c.*,${publicNameSQL('u')} reporter_name FROM cases c LEFT JOIN users u ON u.id=c.reporter_id
  WHERE target_kind=? AND target_id=? ORDER BY created DESC,id${limit}`,kind,target,...(lounge?[offset]:[]));
 if(!list.length)fail(404,'신고 대상을 찾을 수 없습니다.');
 const reports=lounge?list.slice(0,30):list;
 const history=lounge?await rows(env,`SELECT * FROM support_report_events WHERE report_id IN (SELECT value FROM json_each(?))
  ORDER BY created DESC,id DESC LIMIT 90`,JSON.stringify(reports.map(r=>r.id))):
  await rows(env,`WITH cases AS (${reportRows}) SELECT e.* FROM support_report_events e JOIN cases c ON c.id=e.report_id WHERE c.target_kind=? AND c.target_id=? ORDER BY e.created,e.id`,kind,target);
 const tally=lounge?await rows(env,"SELECT reason,count(*) total,sum(status='pending') pending FROM support_reports WHERE target_kind=? AND target_id=? GROUP BY reason",kind,target):null;
 return {reports,history,...(lounge?{tally,more:list.length>30,offset}:{})};
}
export const findReport=(env,id)=>one(env,'WITH cases AS ('+reportRows+') SELECT * FROM cases WHERE id=?',id);
