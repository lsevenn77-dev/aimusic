import * as AifectMessages from '../shared/system-messages.js';
import {sentGifts} from './sent-gifts.js';
import {giftSettlement} from './gift-settlement.js';
import {assertDubbingGiftContext,giftBlockReason} from './gift-eligibility.js';
import {artistGiftSource,checkArtistGiftReplay,giftSourceEntry,giftTargetSource} from './gift-source.js';
import {producerNameSQL,publicNameSQL} from './identity.js';
import {assertArtistInteraction} from './follow-management.js';
import {walletHistory} from './wallet-history.js';
import {officialSupport} from './ai-bots.js';
import {assertUnblocked} from './account-safety.js';
import {one,rows,query,now,id,fail,json,rate} from './db.js';
import {requireUser} from './auth.js';
import {published} from './catalog.js';
import {GOLD_KRW,GOLD_PACKS,webGoldPacks,WEB_GOLD_BONUS_PERCENT,PREMIUM_MONTH_GOLD,GIFT_MIN_GOLD,GIFT_MAX_GOLD,MIN_PAYOUT_KRW,PAYOUT_DAY,EARNINGS_AVAILABLE_DAY,earningsSchedule,GIFT_SPLITS,allocateLots,splitGift,giftMonth,wonFromMw} from '../shared/gifts.js';
import {diamondWallet,partnerState} from './diamonds.js';
import {creatorPayouts} from './payouts.js';
import {freeGiftBalance,freeGiftState,claimFreeGift,sendFreeGift} from './free-gifts.js';
import {FREE_GIFT} from '../shared/gifts.js';
import {catalog,sold,productById,giftRuntime,assertProductAction,productWriteGuard} from './product-catalog.js';

// No payment channel sells gold yet: web card checkout needs the NICEPAY one-time payment contract and
// the apps need store billing. Purchases are credited by those integrations once they exist.
import {goldCheckoutStatus,createGoldCheckout} from './gold-checkout.js';

export async function goldBalance(env,userId){return (await one(env,"SELECT COALESCE(sum(gold-used),0) n FROM gold_purchases WHERE user_id=? AND status='paid' AND NOT EXISTS(SELECT 1 FROM gold_orders o WHERE o.id=gold_purchases.id AND o.state!='paid') AND NOT EXISTS(SELECT 1 FROM play_purchases pp WHERE 'play_'||pp.token_hash=gold_purchases.id AND pp.state='refunded')",userId)).n;}

const RANKING=`SELECT ${publicNameSQL()} name,u.provider='deleted' withdrawn,(SELECT id FROM producers WHERE user_id=u.id AND u.provider!='deleted') profile_id,(SELECT image_version FROM producers WHERE user_id=u.id AND u.provider!='deleted') image_version,sum(g.gold) gold,sum(g.stars) stars,sum(g.gold+g.stars) score,count(*) gifts,min(g.created) first FROM (SELECT sender_id,track_id,COALESCE(singer_profile_id,creator_profile_id) recipient_profile_id,gold,0 stars,created FROM gifts UNION ALL SELECT f.sender_id,f.track_id,COALESCE(f.recipient_profile_id,t.producer_id),0 gold,f.silver stars,f.created FROM free_gifts f LEFT JOIN tracks t ON t.id=f.track_id) g JOIN users u ON u.id=g.sender_id`;
const ranked=list=>list.map((r,i)=>({rank:i+1,name:r.name,profile_id:r.profile_id,image_version:r.image_version,...(r.withdrawn?{withdrawn:true}:{}),gold:r.gold,stars:r.stars,score:r.score,gifts:r.gifts}));
// Song support uses the same point units as personal support; paid/fan totals stay separate.
// Aggregate every receipt before ranking, not the bounded official-support history preview.
const TRACK_SUPPORT_RANKING=`SELECT ${publicNameSQL()} name,u.provider='deleted' withdrawn,CASE WHEN u.provider!='deleted' THEN p.id END profile_id,CASE WHEN u.provider!='deleted' THEN p.image_version ELSE '' END image_version,
 sum(g.gold) gold,sum(g.stars) stars,sum(g.official_stars) official_stars,
 sum(g.gold+g.stars+g.official_stars) score,count(*) gifts,min(g.created) first
 FROM (
  SELECT sender_id,gold,0 stars,0 official_stars,created FROM gifts WHERE track_id=?
  UNION ALL SELECT sender_id,0 gold,silver stars,0 official_stars,created FROM free_gifts WHERE track_id=?
  UNION ALL SELECT sender_id,0 gold,0 stars,quantity official_stars,created
   FROM ai_support_gifts WHERE target_type='track' AND target_id=?
 ) g JOIN users u ON u.id=g.sender_id LEFT JOIN producers p ON p.user_id=u.id
 WHERE (u.account_type='human' AND g.official_stars=0) OR (u.account_type='ai_bot' AND g.official_stars>0)
 GROUP BY g.sender_id ORDER BY score DESC,first ASC,g.sender_id ASC LIMIT 10`;
export async function trackGifts(env,trackId){
 const [total,free,ranking,support]=await Promise.all([one(env,'SELECT COALESCE(sum(gold),0) gold,count(*) gifts FROM gifts WHERE track_id=?',trackId),one(env,'SELECT COALESCE(sum(silver),0) n FROM free_gifts WHERE track_id=?',trackId),rows(env,`${RANKING} WHERE g.track_id=? GROUP BY g.sender_id ORDER BY score DESC,first ASC,g.sender_id ASC LIMIT 10`,trackId),rows(env,TRACK_SUPPORT_RANKING,trackId,trackId,trackId)]);
 return {available:true,total_gold:total.gold,gift_count:total.gifts,free_count:free.n,official_ai:await officialSupport(env,'track',trackId),ranking:ranked(ranking),support_ranking:support.map((r,i)=>({rank:i+1,name:r.name,profile_id:r.profile_id,image_version:r.image_version,...(r.withdrawn?{withdrawn:true}:{}),gold:r.gold,stars:r.stars,official_stars:r.official_stars,score:r.score,gifts:r.gifts}))};
}
export async function dubbingGifts(env,project,user){
 const [recipient,support]=await Promise.all([
  one(env,`SELECT p.id FROM producers p JOIN users u ON u.id=p.user_id WHERE p.user_id=? AND u.provider!='deleted' AND u.account_type='human'`,project.owner_id),
  rows(env,`WITH support AS (
    SELECT g.sender_id,g.gold,0 stars,0 official_stars,g.created FROM gift_sources s JOIN gifts g ON g.id=s.gift_id
     WHERE s.currency='gold' AND s.source_type='work' AND s.work_kind='dubbing' AND s.source_id=?
    UNION ALL SELECT g.sender_id,0,g.silver,0,g.created FROM gift_sources s JOIN free_gifts g ON g.id=s.gift_id
     WHERE s.currency='silver' AND s.source_type='work' AND s.work_kind='dubbing' AND s.source_id=?
    UNION ALL SELECT sender_id,0,0,quantity,created FROM ai_support_gifts WHERE target_type='dubbing' AND target_id=?
   )
   SELECT ${publicNameSQL()} name,u.provider='deleted' withdrawn,CASE WHEN u.provider!='deleted' THEN p.id END profile_id,CASE WHEN u.provider!='deleted' THEN p.image_version ELSE '' END image_version,sum(g.gold) gold,sum(g.stars) stars,sum(g.official_stars) official_stars,
    sum(g.gold+g.stars+g.official_stars) score,count(*) gifts,min(g.created) first
   FROM support g JOIN users u ON u.id=g.sender_id LEFT JOIN producers p ON p.user_id=u.id
   WHERE (u.account_type='human' AND g.official_stars=0) OR (u.account_type='ai_bot' AND g.official_stars>0)
   GROUP BY g.sender_id ORDER BY score DESC,first ASC,g.sender_id ASC LIMIT 10`,project.id,project.id,project.id),
 ]);
 let gift_block_reason=!recipient?'선물을 받을 수 있는 제작자 프로필이 없습니다.':null;
 if(recipient&&user)try{await assertDubbingGiftContext(env,user.id,recipient.id,project.id);}
 catch(error){if(![400,404].includes(error.status))throw error;gift_block_reason=error.message;}
 return {recipient_profile_id:recipient?.id??null,gift_block_reason,support_ranking:support};
}
// A person's fans are the people who gifted what that person performs: their covers and their own originals.
// Gifts to other people's covers of their songs still pay them the creator share, but belong to the singer's fans.
// Personal support includes official AI cheers, but never replaces paid/fan ranking inputs.
// Aggregate before LIMIT: the last 100 official receipts are a history preview, not a total.
const PROFILE_SUPPORT_RANKING=`SELECT ${publicNameSQL()} name,u.provider='deleted' withdrawn,CASE WHEN u.provider!='deleted' THEN p.id END profile_id,CASE WHEN u.provider!='deleted' THEN p.image_version ELSE '' END image_version,u.account_type,
 (SELECT code FROM public_profile_ids WHERE user_id=u.id AND u.provider!='deleted') public_id,
 sum(g.gold) gold,sum(g.stars) stars,sum(g.official_stars) official_stars,
 sum(g.gold+g.stars+g.official_stars) score,count(*) gifts,min(g.created) first
 FROM (
  SELECT sender_id,gold,0 stars,0 official_stars,created FROM gifts
   WHERE singer_profile_id=? OR (singer_profile_id IS NULL AND creator_profile_id=?)
  UNION ALL SELECT f.sender_id,0 gold,f.silver stars,0 official_stars,f.created
   FROM free_gifts f LEFT JOIN tracks t ON t.id=f.track_id WHERE COALESCE(f.recipient_profile_id,t.producer_id)=?
  UNION ALL SELECT sender_id,0 gold,0 stars,quantity official_stars,created FROM ai_support_gifts WHERE owner_id=?
 ) g JOIN users u ON u.id=g.sender_id LEFT JOIN producers p ON p.user_id=u.id
 WHERE (u.account_type='human' AND g.official_stars=0) OR (u.account_type='ai_bot' AND g.official_stars>0)
 GROUP BY g.sender_id ORDER BY score DESC,first ASC,g.sender_id ASC LIMIT 50`;
export async function profileGifts(env,profileId){
 const where='(g.singer_profile_id=? OR (g.singer_profile_id IS NULL AND g.creator_profile_id=?))';
 const owner=(await one(env,'SELECT user_id FROM producers WHERE id=?',profileId))?.user_id;
 const [total,free,ranking,support,official]=await Promise.all([
  one(env,`SELECT COALESCE(sum(g.gold),0) gold,count(*) gifts FROM gifts g WHERE ${where}`,profileId,profileId),
  one(env,'SELECT COALESCE(sum(f.silver),0) n FROM free_gifts f LEFT JOIN tracks t ON t.id=f.track_id WHERE COALESCE(f.recipient_profile_id,t.producer_id)=?',profileId),
  rows(env,`${RANKING} WHERE g.recipient_profile_id=? GROUP BY g.sender_id ORDER BY score DESC,first ASC,g.sender_id ASC LIMIT 50`,profileId),
  rows(env,PROFILE_SUPPORT_RANKING,profileId,profileId,profileId,owner||''),
  officialSupport(env,'producer',owner,true)
 ]);
 return {available:true,total_gold:total.gold,gift_count:total.gifts,free_count:free.n,official_ai:official,ranking:ranked(ranking),support_ranking:support.map((r,i)=>({rank:i+1,name:r.name,profile_id:r.profile_id,image_version:r.image_version,...(r.withdrawn?{withdrawn:true}:{}),account_type:r.account_type,public_id:r.public_id,gold:r.gold,stars:r.stars,official_stars:r.official_stars,score:r.score,gifts:r.gifts}))};
}

const nextMonthDay=(month,day)=>{const [y,m]=month.split('-').map(Number),d=new Date(Date.UTC(y,m,day));return d.toISOString().slice(0,10);};
// Earnings of each calendar month are paid on the 25th of the next month once the unpaid total reaches the minimum;
// smaller amounts carry over to the following month.
export function settlementMonths(months,current){
 let carry=0;
 return months.map(m=>{
  const total=wonFromMw(m.singer_mw+m.creator_mw),base={month:m.month,gifts:m.gifts,singer_krw:wonFromMw(m.singer_mw),creator_krw:wonFromMw(m.creator_mw),total_krw:total};
  if(m.month>=current)return {...base,status:'accruing',payout_on:nextMonthDay(m.month,PAYOUT_DAY)};
  carry+=total;
  if(carry>=MIN_PAYOUT_KRW){const due=carry;carry=0;return {...base,status:'pending_review',payable_krw:due};}
  return {...base,status:'pending_review',carried_krw:carry};
 });
}

async function shopGifts(env){
 const gifts=[...(await catalog(env)).values()].filter(sold).map(giftRuntime).filter(Boolean);
 return {gifts:gifts.filter(g=>!g.free),silver_gifts:gifts.filter(g=>g.free)};
}

export async function giftRoute(req,env,path,user,verifiedSource){
 if(path==='/api/gifts/sent')return sentGifts(req,env,user);
 if(path==='/api/gold/history')return walletHistory(req,env,user);
 const method=req.method;
 if(path==='/api/gifts/catalog'&&method==='GET'){
  return json({...await shopGifts(env),
   free_gift:FREE_GIFT,gold_krw:GOLD_KRW,premium_gold_pass:env.GOLD_MONTH_PASS_ENABLED==='true'?{available:true,gold:PREMIUM_MONTH_GOLD}:null,...goldCheckoutStatus(env,user)});
 }
 if(path==='/api/gifts/free'&&method==='GET'){requireUser(user);return json(await freeGiftState(env,user.id));}
 if(path==='/api/gifts/free/claim'&&method==='POST'){requireUser(user);return claimFreeGift(req,env,user);}
 if(path==='/api/gold/balance'&&method==='GET'){
  requireUser(user);
  const [balance,silver_balance]=await Promise.all([goldBalance(env,user.id),freeGiftBalance(env,user.id)]);
  return json({balance,silver_balance});
 }
 if(path==='/api/gold'&&method==='GET'){
  requireUser(user);
  const [diamonds,balance,purchases,orders,free,free_sent,sent]=await Promise.all([
   diamondWallet(env,user.id),
   goldBalance(env,user.id),
   rows(env,"SELECT id,channel,gold,used,price_krw,status,created,paid_at FROM gold_purchases WHERE user_id=? AND status!='pending' ORDER BY created DESC LIMIT 20",user.id),
   rows(env,'SELECT o.id,o.state,o.review_only,o.created,p.gold,p.price_krw FROM gold_orders o JOIN gold_purchases p ON p.id=o.id WHERE o.user_id=? ORDER BY o.created DESC LIMIT 20',user.id),
   freeGiftState(env,user.id),
   rows(env,'SELECT g.id,g.created,g.gift_type,g.gift_name,g.silver,g.quantity,t.id track_id,COALESCE(t.title,p.name) title,g.recipient_profile_id FROM free_gifts g LEFT JOIN tracks t ON t.id=g.track_id LEFT JOIN producers p ON p.id=g.recipient_profile_id WHERE g.sender_id=? ORDER BY g.created DESC LIMIT 20',user.id),
   rows(env,'SELECT g.id,g.gold,g.quantity,g.gift_type,g.gift_name,g.created,t.id track_id,COALESCE(t.title,p.name) title,COALESCE(t.kind,\'person\') kind,CASE WHEN g.track_id IS NULL THEN g.creator_profile_id END recipient_profile_id FROM gifts g LEFT JOIN tracks t ON t.id=g.track_id LEFT JOIN producers p ON p.id=g.creator_profile_id WHERE g.sender_id=? ORDER BY g.created DESC LIMIT 20',user.id)]);
  const checkout=goldCheckoutStatus(env,user);
  return json({diamonds,balance,gold_krw:GOLD_KRW,packs:GOLD_PACKS,web_packs:webGoldPacks(env.GOLD_MONTH_PASS_ENABLED==='true'&&!!checkout.toss_card_companies),web_bonus_percent:WEB_GOLD_BONUS_PERCENT,...checkout,official_received:await officialSupport(env,'producer',user.id,true),purchases,orders,...await shopGifts(env),free,free_sent,sent});
 }
 if(path==='/api/gold/checkout'&&method==='POST'){requireUser(user);return createGoldCheckout(req,env,user);}
 if(path==='/api/studio/earnings'&&method==='GET'){
  requireUser(user);
  const profile=await one(env,'SELECT id FROM producers WHERE user_id=?',user.id),current=giftMonth(now());
  const [months,summary,streams,payout,diamonds]=await Promise.all([
   profile?rows(env,`SELECT month,SUM(CASE WHEN singer_profile_id=? THEN singer_mw ELSE 0 END) singer_mw,SUM(CASE WHEN creator_profile_id=? THEN creator_mw ELSE 0 END) creator_mw,count(*) gifts
    FROM gifts WHERE (singer_profile_id=? AND singer_mw>0) OR (creator_profile_id=? AND creator_mw>0) GROUP BY month ORDER BY month`,profile.id,profile.id,profile.id,profile.id):[],
   profile?one(env,`SELECT COALESCE(sum(g.gold),0) received_gold,COALESCE(sum(g.net_mw),0) net_mw,COALESCE(sum((SELECT sum(ROUND(gl.gold*p.price_krw*1000.0/p.gold)) FROM gift_lots gl JOIN gold_purchases p ON p.id=gl.purchase_id WHERE gl.gift_id=g.id)),0) gross_mw,COALESCE(sum((SELECT sum(ROUND(gl.gold*p.tax_krw*1000.0/p.gold)) FROM gift_lots gl JOIN gold_purchases p ON p.id=gl.purchase_id WHERE gl.gift_id=g.id)),0) tax_mw,COALESCE(sum(CASE WHEN g.singer_profile_id=? THEN g.singer_mw ELSE 0 END)+sum(CASE WHEN g.creator_profile_id=? THEN g.creator_mw ELSE 0 END),0) earned_mw FROM gifts g WHERE g.singer_profile_id=? OR g.creator_profile_id=?`,profile.id,profile.id,profile.id,profile.id):{received_gold:0,net_mw:0,gross_mw:0,tax_mw:0,earned_mw:0},
   one(env,`SELECT COALESCE(sum(kind='original'),0) original_streams,COALESCE(sum(kind='cover'),0) cover_streams,count(*) total_streams FROM (SELECT t.kind FROM listens l JOIN tracks t ON t.id=l.track_id WHERE t.user_id=? AND l.qualified=1 GROUP BY t.id,l.listener,l.day)`,user.id),
   creatorPayouts(env,user.id),diamondWallet(env,user.id)]);
  const activity={received_gold:summary.received_gold,...streams};
  const breakdown={received_gold:summary.received_gold,purchase_value_krw:wonFromMw(summary.gross_mw),tax_krw:wonFromMw(summary.tax_mw),payment_fee_krw:wonFromMw(summary.gross_mw-summary.tax_mw-summary.net_mw),after_fee_krw:wonFromMw(summary.net_mw),other_shares_krw:wonFromMw(summary.net_mw-summary.earned_mw),estimated_earnings_krw:wonFromMw(summary.earned_mw)};
  // Months up to the latest statement are settled; later months show the projected carry-over.
  const through=payout.last_period;
  const settled=months.filter(m=>through&&m.month<=through).map(m=>({month:m.month,gifts:m.gifts,singer_krw:wonFromMw(m.singer_mw),creator_krw:wonFromMw(m.creator_mw),total_krw:wonFromMw(m.singer_mw+m.creator_mw),status:'settled'}));
  return json({diamonds,activity,breakdown,current_month:current,current_schedule:earningsSchedule(current,now()),min_payout_krw:MIN_PAYOUT_KRW,payout_day:PAYOUT_DAY,earnings_available_day:EARNINGS_AVAILABLE_DAY,splits:GIFT_SPLITS,months:[...settled,...settlementMonths(months.filter(m=>!through||m.month>through),current)].map(m=>({...m,...earningsSchedule(m.month,now()),...(m.status==='settled'?{earnings_available:true}:{})})).reverse(),payout});
 }
 const m=path.match(/^\/api\/(tracks|producers)\/([\w-]+)\/gifts$/);if(!m)return null;
 const personal=m[1]==='producers';
 let track;
 if(personal){const p=await one(env,`SELECT p.id,p.user_id,${producerNameSQL()} name FROM producers p JOIN users u ON u.id=p.user_id WHERE p.id=? AND u.provider!='deleted'`,m[2]);if(!p)fail(404,'프로필을 찾을 수 없습니다.');track={id:null,user_id:p.user_id,producer_id:p.id,title:p.name,kind:'original',personal:true};}
 else track=await published(env,m[2]);
 if(method==='GET')return json(personal?await profileGifts(env,track.producer_id):await trackGifts(env,track.id));
 if((await one(env,'SELECT account_type FROM users WHERE id=?',track.user_id))?.account_type==='ai_bot')fail(400,'공식 AI 응원 계정에는 유료·실버 선물을 보낼 수 없습니다.');
 if(method!=='POST')fail(405,AifectMessages.unsupportedRequest);
 requireUser(user);assertUnblocked(env,track.user_id);if(track.kind==='original')await assertArtistInteraction(env,track.artist_id,user.id);
 const reason=await giftBlockReason(env,user.id,track);if(reason)fail(400,reason);
 await rate(env,'gift:'+user.id,60,3600);
 const b=await req.json(),dubbing=await assertDubbingGiftContext(env,user.id,track.producer_id,b.dubbing_id);
 if(b.artist_id!=null&&(!personal||dubbing||verifiedSource))fail(400,'아티스트 프로필에서 다시 선택해 주세요.');
 const artistSource=await artistGiftSource(env,b.artist_id,track.producer_id,user.id);
 const source=artistSource||verifiedSource||(personal&&!dubbing&&b.from_message===true?{type:'message',id:track.producer_id,title:track.title}:giftTargetSource(track,dubbing));
 const product=b.gift_type===undefined?null:await productById(env,b.gift_type);
 const selected=giftRuntime(product);
 if(selected?.free)return sendFreeGift(env,user,track,b,source,product);
 if(b.gift_type!==undefined&&!selected)fail(400,'선물 종류를 다시 선택해 주세요.');
 const quantity=b.quantity===undefined?1:b.quantity;if(!Number.isInteger(quantity)||quantity<1||quantity>100||(!selected&&quantity!==1))fail(400,'수량은 1개부터 100개까지 선택해 주세요.');
 const gold=selected?selected.gold*quantity:b.gold,requestId=b.request_id??null;
 if((selected&&!requestId)||(requestId!==null&&(typeof requestId!=='string'||!/^[a-zA-Z0-9-]{16,64}$/.test(requestId))))fail(400,'선물 요청을 새로 시작해 주세요.');

 const replay=async()=>{if(!requestId)return null;const old=await one(env,'SELECT id,track_id,creator_profile_id,gold,gift_type,gift_name,quantity FROM gifts WHERE sender_id=? AND request_id=?',user.id,requestId);if(!old)return null;if(selected&&b.gold!==undefined&&b.gold!==old.gold&&b.gold!==gold)fail(400,'선물 가격이 일치하지 않습니다. 다시 선택해 주세요.');await checkArtistGiftReplay(env,'gold',old.id,source);if(old.track_id!==track.id||(personal&&old.creator_profile_id!==track.producer_id)||(selected?(b.gold!==undefined&&old.gold!==b.gold):old.gold!==b.gold)||old.quantity!==quantity||old.gift_type!==(selected?.id??null))fail(409,'이미 사용된 선물 요청입니다. 새로 선택해 주세요.');return json({gift:{id:old.id,gold:old.gold,type:old.gift_type,name:old.gift_name,quantity:old.quantity},balance:await goldBalance(env,user.id)});};
 const previous=await replay();if(previous)return previous;
 if(selected){
  assertProductAction(product,'sale');
  if(b.gold!==undefined&&b.gold!==gold)fail(400,'선물 가격이 일치하지 않습니다. 다시 선택해 주세요.');
 }
 // Catalog gifts use their server-owned price; legacy amount-only clients retain their minimum.
 if(!Number.isInteger(gold)||gold<(selected?1:GIFT_MIN_GOLD)||gold>GIFT_MAX_GOLD)fail(400,`선물은 ${GIFT_MIN_GOLD}골드부터 ${GIFT_MAX_GOLD.toLocaleString('ko-KR')}골드까지 보낼 수 있습니다.`);
 const lots=await rows(env,"SELECT id,gold,used,price_krw,fee_krw,tax_krw FROM gold_purchases WHERE user_id=? AND status='paid' AND used<gold AND NOT EXISTS(SELECT 1 FROM gold_orders o WHERE o.id=gold_purchases.id AND o.state!='paid') AND NOT EXISTS(SELECT 1 FROM play_purchases pp WHERE 'play_'||pp.token_hash=gold_purchases.id AND pp.state='refunded') ORDER BY paid_at,id",user.id);
 let spent;try{spent=allocateLots(lots,gold);}catch{fail(409,'골드가 부족합니다. 충전한 뒤 다시 선물해 주세요.');}
 const net=spent.reduce((sum,l)=>sum+l.net_mw,0),share=await giftSettlement(env,track,net),gid=id(),at=now();
 const amount=productWriteGuard(product,gold);
 try{
  // The lot check constraint rejects overspending or spending a refunded lot, which rolls the whole batch back.
  await env.DB.batch([
   ...spent.map(l=>query(env,'UPDATE gold_purchases SET used=used+? WHERE id=?',l.gold,l.purchase_id)),
   query(env,`INSERT INTO gifts(id,sender_id,track_id,gold,net_mw,singer_profile_id,creator_profile_id,singer_mw,creator_mw,platform_mw,month,created,gift_type,gift_name,request_id,quantity) VALUES(?,?,?,${amount.sql},?,?,?,?,?,?,?,?,?,?,?,?)`,
    gid,user.id,track.id,...amount.args,net,share.singerProfile,share.creatorProfile,share.singer,share.creator,share.platform,giftMonth(at),at,selected?.id??null,selected?.name??null,requestId,quantity),
   giftSourceEntry(env,'gold',gid,source),
   ...spent.map(l=>query(env,'INSERT INTO gift_lots(gift_id,purchase_id,gold,net_mw) VALUES(?,?,?,?)',gid,l.purchase_id,l.gold,l.net_mw)),
  ]);
 }catch(e){if(/constraint/i.test(String(e?.message))){const duplicate=await replay();if(duplicate)return duplicate;}if(source.type==='artist'&&/gift_sources\.source_id/i.test(String(e?.message)))fail(409,'이미 다른 선물에 사용한 요청입니다.');if(/CHECK constraint|gifts\.gold/i.test(String(e?.message)))fail(409,'상품 가격, 판매 상태 또는 골드 잔액이 바뀌었습니다. 다시 시도해 주세요.');throw e;}
 return json({gift:{id:gid,gold,type:selected?.id??null,name:selected?.name??null,quantity},balance:await goldBalance(env,user.id)},201);
}
