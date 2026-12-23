import {CREW_LEVELS} from '../shared/crews.js';
import {PLAYER_ITEMS} from '../shared/player.js';
import {activeDecorationSQL} from './product-rights.js';

export const sqlString=value=>"'"+String(value).replaceAll("'","''")+"'";
const crewMaturity=item=>CREW_LEVELS.find(l=>l.level===item.min_crew_level)?.min_days??0;
const crewThreshold=item=>CREW_LEVELS.find(l=>l.level===item.min_crew_level)?.xp??0;
const crewQualifiedSQL=(uid,item)=>`EXISTS(SELECT 1 FROM crew_members reward_member WHERE reward_member.user_id=${uid} AND ((SELECT highest_level FROM crews WHERE id=reward_member.crew_id)>=${item.min_crew_level||1} OR ((SELECT growth_started FROM crews WHERE id=reward_member.crew_id)+${crewMaturity(item)}*86400<=unixepoch() AND COALESCE((SELECT sum(reward_xp.amount) FROM crew_xp reward_xp WHERE reward_xp.crew_id=reward_member.crew_id),0)>=${crewThreshold(item)})))`;
export const eligibleSQL=(uid,item)=>item.min_level?`COALESCE((SELECT sum(reward_xp.amount) FROM player_xp reward_xp WHERE reward_xp.user_id=${uid}),0)>=${50*item.min_level*(item.min_level-1)}`:crewQualifiedSQL(uid,item);
export const managedFrame=(alias,select='1')=>`(SELECT ${select} FROM product_catalog pc JOIN product_asset_versions pav
 ON pav.product_id=pc.product_id AND pav.id=pc.active_version WHERE pc.product_id=${alias}.item_key AND json_extract(pc.definition,'$.type')='frame')`;

const items=Object.entries(PLAYER_ITEMS);
export const rewardFrames=new Map(items.filter(([,item])=>!item.paid));
const paidKeys=items.filter(([,item])=>item.paid).map(([key])=>sqlString(key)).join(',');

// Equipment changes, profile reads and batched public avatars must agree.
// Level rewards are permanent after grant. Crew rewards require current membership.
export function usableFrameSQL(alias){
 const rewards=[...rewardFrames].map(([key,item])=>
  `(${alias}.item_key=${sqlString(key)}${item.membership?' AND '+crewQualifiedSQL(alias+'.user_id',item):''})`);
 return `${alias}.revoked=0 AND (${alias}.expires_at=0 OR ${alias}.expires_at>unixepoch())
  AND ((${rewards.join(' OR ')}) OR
   ((${activeDecorationSQL(alias)}) AND (${alias}.item_key IN (${paidKeys}) OR ${managedFrame(alias)})))`;
}
