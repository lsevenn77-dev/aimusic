import {one,query,id} from './db.js';
import {crewGameCatalog} from './crew-game-catalog.js';
import {FISH_VALUE_SQL} from './crew-fishing-pricing.js';

const DAY=86400000,WEEK=7*DAY;
const first=Date.parse('2026-12-07T00:00:00+09:00');
// Give requests admitted before midnight a minute to commit their validated scores.
const firstDue=first+6*DAY+60000;
const scores={
 jump:'SELECT user_id,MAX(score) points FROM crew_jump_runs WHERE week=? AND score IS NOT NULL AND crew_id IS NOT NULL GROUP BY user_id',
 racing:'SELECT user_id,MAX(score) points FROM crew_racing_runs WHERE week=? AND score IS NOT NULL AND crew_id IS NOT NULL GROUP BY user_id',
 rhythm:"SELECT user_id,MAX(score) points FROM crew_rhythm_runs WHERE week=? AND status='finished' AND crew_id IS NOT NULL GROUP BY user_id",
 fishing:`SELECT user_id,SUM(${FISH_VALUE_SQL}) points FROM crew_fishing_casts WHERE week=? AND status='caught' GROUP BY user_id`
};
export async function settleCrewGames(env,ms=Date.now()){
 if(ms<firstDue)return;
 const latest=await one(env,'SELECT MAX(week) week FROM crew_game_settlements');
 const start=latest?.week?Date.parse(latest.week+'T00:00:00+09:00')+WEEK:first;
 for(let monday=start;monday+6*DAY+60000<=ms;monday+=WEEK){
  const {week,weekly_game_id:game}=await crewGameCatalog(env,'',monday);
  if(!scores[game])return;
  const token=id();
  // All three writes commit or roll back together. Only the winner of the
  // weekly insert can create receipts or increase wallet balances.
  await env.DB.batch([
   query(env,'INSERT INTO crew_game_settlements(week,game,batch_id,created) VALUES(?,?,?,?) ON CONFLICT(week) DO NOTHING',week,game,token,Math.floor(ms/1000)),
   query(env,`INSERT INTO crew_game_awards(week,user_id,place,points,amount)
     WITH best AS (${scores[game]}), ranked AS (
      SELECT user_id,points,RANK() OVER(ORDER BY points DESC) place FROM best
     ) SELECT ?,r.user_id,place,points,CASE WHEN place=1 THEN 100 WHEN place=2 THEN 70 WHEN place<=10 THEN 50 ELSE 10 END
     FROM ranked r JOIN users u ON u.id=r.user_id
     WHERE place<=100 AND u.provider!='deleted' AND u.account_type='human'
       AND EXISTS(SELECT 1 FROM crew_game_settlements WHERE week=? AND batch_id=?)`,week,week,week,token),
   query(env,`INSERT INTO free_gift_wallets(user_id,balance)
     SELECT a.user_id,a.amount FROM crew_game_awards a JOIN crew_game_settlements s ON s.week=a.week
     WHERE s.week=? AND s.batch_id=? ON CONFLICT(user_id) DO UPDATE SET balance=balance+excluded.balance`,week,token)
  ]);
 }
}
export function latestGameSettlement(env){
 return one(env,`SELECT s.week,s.game,s.created,COUNT(a.user_id) recipients,COALESCE(SUM(a.amount),0) silver
 FROM crew_game_settlements s LEFT JOIN crew_game_awards a ON a.week=s.week
 GROUP BY s.week ORDER BY s.week DESC LIMIT 1`);
}
export function receiptQuery(env,uid,menu){
 return query(env,`SELECT s.created,a.place,a.amount FROM crew_game_settlements s
  LEFT JOIN crew_game_awards a ON a.week=s.week AND a.user_id=? WHERE s.week=?`,uid,menu.week);
}
export function withReceipt(menu,receipt){
 if(menu.server_now<menu.banner_ends_at)return menu;
 return {...menu,settled:!!receipt,award:receipt?.amount?{place:receipt.place,amount:receipt.amount}:null};
}
export async function memberGameMenu(env,crew,uid){
 const menu=await crewGameCatalog(env,crew);
 if(menu.server_now<menu.banner_ends_at)return menu;
 return withReceipt(menu,await receiptQuery(env,uid,menu).first());
}
