import * as AifectMessages from '../shared/system-messages.js';
import {rows,json,fail} from './db.js';
import {namedArtistSQL} from './artist-identity.js';
import {requireUser} from './auth.js';

// Receipt IDs, not wallet debits or purchase rows: an inventory gift appears once.
export async function sentGifts(req,env,user){
 requireUser(user);
 if(req.method!=='GET')fail(405,AifectMessages.unsupportedRequest);
 const params=new URL(req.url).searchParams,offset=Number(params.get('offset')||0);
 if(!Number.isSafeInteger(offset)||offset<0||offset>100000)fail(400,'내역 위치를 확인해 주세요.');
 const items=await rows(env,`SELECT g.*,COALESCE(s.source_type,CASE WHEN g.track_id IS NOT NULL THEN 'work' ELSE 'profile' END) target_type,
  COALESCE(s.source_id,g.track_id,g.recipient_profile_id) target_id,s.work_kind,
  CASE WHEN s.source_type='artist' AND a.id IS NULL THEN '삭제된 아티스트'
   WHEN COALESCE(s.source_type,CASE WHEN t.id IS NULL THEN 'profile' END) IN ('profile','message','inventory') AND u.provider='deleted' THEN '탈퇴한 회원'
   WHEN s.source_type='artist' THEN a.name
   ELSE COALESCE(s.source_title,t.title,p.name,'삭제된 대상') END target_name,
  CASE WHEN u.provider='deleted' THEN '탈퇴한 회원' ELSE p.name END recipient_name,
  u.provider='deleted' withdrawn,(s.source_type='artist' AND a.id IS NULL) deleted_artist
  FROM (
   SELECT 'gold' currency,id,sender_id,track_id,COALESCE(singer_profile_id,creator_profile_id) recipient_profile_id,gift_name,quantity,gold value,created FROM gifts
   UNION ALL SELECT 'silver',id,sender_id,track_id,recipient_profile_id,gift_name,quantity,silver,created FROM free_gifts
  ) g LEFT JOIN gift_sources s ON s.currency=g.currency AND s.gift_id=g.id
  LEFT JOIN tracks t ON t.id=g.track_id LEFT JOIN producers p ON p.id=COALESCE(g.recipient_profile_id,t.producer_id)
  LEFT JOIN users u ON u.id=p.user_id
  LEFT JOIN artists a ON s.source_type='artist' AND a.id=s.source_id AND ${namedArtistSQL()} AND EXISTS(
   SELECT 1 FROM producers ap JOIN users au ON au.id=ap.user_id WHERE ap.id=a.producer_id AND au.provider!='deleted')
  WHERE g.sender_id=? ORDER BY g.created DESC,g.currency,g.id DESC LIMIT 51 OFFSET ?`,user.id,offset);
 return json({items:items.slice(0,50).map(g=>{if(g.withdrawn)g.recipient_profile_id=null;if(g.deleted_artist||g.withdrawn&&['profile','inventory','message'].includes(g.target_type))g.target_id=null;return g;}),offset,next_offset:items.length>50?offset+50:null});
}
