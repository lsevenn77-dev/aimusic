import {fail,id,query} from './db.js';
import {reportVisibleSQL} from './support-visibility.js';

export const CREW_JOIN_SUFFIX='님이 크루에 참여하였습니다.';
export const LEGACY_CREW_JOIN_SUFFIX='님이 크루에 참여했습니다. 인사를 나눠 보세요.';
const welcomeSeconds=24*60*60;
const requestKey="'welcome:'||notice.id";

function joinNameSQL(alias){
 const body=alias+'.body';
 return `CASE WHEN ${alias}.kind='system' AND (${alias}.request_id GLOB 'join:*' OR ${alias}.request_id GLOB 'system:*') THEN CASE
  WHEN substr(${body},-length('${CREW_JOIN_SUFFIX}'))='${CREW_JOIN_SUFFIX}' THEN substr(${body},1,length(${body})-length('${CREW_JOIN_SUFFIX}'))
  WHEN substr(${body},-length('${LEGACY_CREW_JOIN_SUFFIX}'))='${LEGACY_CREW_JOIN_SUFFIX}' THEN substr(${body},1,length(${body})-length('${LEGACY_CREW_JOIN_SUFFIX}'))
 END END`;
}

export const crewJoinDisplaySQL=alias=>`(${joinNameSQL(alias)})||'${CREW_JOIN_SUFFIX}'`;

// The first message at or after the member's boundary was inserted in the join
// transaction. Row IDs distinguish leave/rejoin even within the same second.
const eligibleWelcomeSQL=`FROM crew_members viewer
 JOIN crew_members newcomer ON newcomer.crew_id=viewer.crew_id AND newcomer.user_id!=viewer.user_id
 JOIN users u ON u.id=newcomer.user_id AND u.provider!='deleted'
 JOIN crew_messages notice ON notice.rowid=(
  SELECT first.rowid FROM crew_messages first
  WHERE first.crew_id=newcomer.crew_id AND first.rowid>=newcomer.joined_sequence
  ORDER BY first.rowid LIMIT 1
 ) AND notice.user_id=newcomer.user_id
 WHERE viewer.crew_id=? AND viewer.user_id=?
 AND newcomer.joined<=unixepoch() AND newcomer.joined>unixepoch()-${welcomeSeconds}
 AND notice.created>=newcomer.joined AND notice.rowid>=viewer.joined_sequence
 AND (${joinNameSQL('notice')})!=''
 AND ${reportVisibleSQL('crew_message','notice.id')}
 AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE
  (b.user_id=viewer.user_id AND b.blocked_id=newcomer.user_id)
  OR (b.blocked_id=viewer.user_id AND b.user_id=newcomer.user_id))
 AND NOT EXISTS(SELECT 1 FROM crew_messages sent WHERE sent.user_id=viewer.user_id AND sent.request_id=${requestKey})`;

// A cursor read updates buttons on already-rendered pages too.
export function crewWelcomeActions(env,crew,user){
 return query(env,`SELECT notice.id join_id,newcomer.joined+${welcomeSeconds} expires_at ${eligibleWelcomeSQL}`,crew,user);
}

export function crewWelcomeMessage(env,crew,user,joinId){
 if(typeof joinId!=='string'||!/^[-\w]{1,80}$/.test(joinId))fail(400,'가입 메시지를 확인해 주세요.');
 // The eligibility check and normal chat insert run in one statement. The
 // existing (user_id, request_id) unique index is the cross-device guard.
 return query(env,`INSERT INTO crew_messages(id,crew_id,user_id,body,request_id,created,author_role)
 SELECT ?,viewer.crew_id,viewer.user_id,(${joinNameSQL('notice')})||'님, 크루 가입을 환영합니다! 🎉',${requestKey},unixepoch(),viewer.role
 ${eligibleWelcomeSQL} AND notice.id=?
 ON CONFLICT(user_id,request_id) DO NOTHING RETURNING id`,id(),crew,user,joinId);
}
