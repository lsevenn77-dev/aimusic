import {publicNameSQL} from './identity.js';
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
const teamScores={
 jump:'SELECT crew_id,user_id,MAX(score) points FROM crew_jump_runs WHERE week=? AND score IS NOT NULL AND crew_id IS NOT NULL GROUP BY crew_id,user_id',
 racing:'SELECT crew_id,user_id,MAX(score) points FROM crew_racing_runs WHERE week=? AND score IS NOT NULL AND crew_id IS NOT NULL GROUP BY crew_id,user_id',
 rhythm:"SELECT crew_id,user_id,MAX(score) points FROM crew_rhythm_runs WHERE week=? AND status='finished' AND crew_id IS NOT NULL GROUP BY crew_id,user_id",
 fishing:`SELECT crew_id,user_id,SUM(${FISH_VALUE_SQL}) points FROM crew_fishing_casts WHERE week=? AND status='caught' GROUP BY crew_id,user_id`
};
// Same scoring as the game leaderboards. Only ten scores contribute even at a tie.
export function teamRankingSQL(game){
 if(!Object.hasOwn(teamScores,game))throw new Error('Unknown crew game');
 return `WITH best AS (${teamScores[game]}), members AS (
   SELECT *,ROW_NUMBER() OVER(PARTITION BY crew_id ORDER BY points DESC,user_id) member_place FROM best
 ), totals AS (
   SELECT crew_id,SUM(points) points FROM members WHERE member_place<=10 GROUP BY crew_id
 ), ranked AS (
   SELECT crew_id,points,RANK() OVER(ORDER BY points DESC) place FROM totals
 )`;
}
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
export function receiptQuery(env,uid,menu,crew){
 if(!Object.hasOwn(teamScores,menu.weekly_game_id))return query(env,'SELECT NULL WHERE 0');

 return query(env,`${teamRankingSQL(menu.weekly_game_id)}
  SELECT s.created,a.place,a.amount,(SELECT place FROM ranked WHERE crew_id=?) crew_place FROM crew_game_settlements s
  LEFT JOIN crew_game_awards a ON a.week=s.week AND a.user_id=? WHERE s.week=?`,menu.week,crew,uid,menu.week);
}
export function withReceipt(menu,receipt){
 if(menu.server_now<menu.banner_ends_at)return menu;
 return {...menu,settled:!!receipt,crew_place:receipt?.crew_place??null,award:receipt?.amount?{place:receipt.place,amount:receipt.amount}:null};
}
export async function memberGameMenu(env,crew,uid){
 const menu=await crewGameCatalog(env,crew);
 if(menu.server_now<menu.banner_ends_at)return menu;
 return withReceipt(menu,await receiptQuery(env,uid,menu,crew).first());
}

export async function crewGameResults(env,crew,uid,live=false,ms=Date.now()){
 const current=await crewGameCatalog(env,crew,ms);
 const closed=ms>=current.banner_ends_at*1000;
 if(live&&closed)return {week:current.week,standing:null};
 const menu=live||closed?current:await crewGameCatalog(env,crew,ms-WEEK);
 const week=menu.week;
 const settled=live?null:await one(env,'SELECT game,created FROM crew_game_settlements WHERE week=?',week);
 const game=settled?.game??menu.weekly_game_id;
 const title=menu.games.find(g=>g.id===game)?.banner_title||'크루 챌린지';
 const info={week,game,title,end:new Date(Date.parse(week)+5*DAY).toISOString().slice(0,10),settled:!!settled};
 if(!Object.hasOwn(teamScores,game)||(!live&&!settled))return info;
 const prefix=teamRankingSQL(game);
 const summary=`${prefix} SELECT r.crew_id,c.name,r.place,r.points,
   (SELECT COUNT(*) FROM best b WHERE b.crew_id=r.crew_id) participants
   FROM ranked r JOIN crews c ON c.id=r.crew_id`;
 if(live)return {...info,standing:await one(env,summary+' WHERE r.crew_id=?',week,crew)};
 const [teams,contributors,receipt]=await env.DB.batch([
  query(env,summary+' WHERE r.place<=100 OR r.crew_id=? ORDER BY r.place,c.name,r.crew_id',week,crew),
  query(env,`${prefix} SELECT m.points,${publicNameSQL()} name FROM members m JOIN users u ON u.id=m.user_id
    WHERE m.crew_id=? AND m.member_place<=10 ORDER BY m.member_place`,week,crew),
  query(env,'SELECT amount FROM crew_game_awards WHERE week=? AND user_id=?',week,uid)
 ]);
 const list=teams.results.map(({crew_id,...row})=>({...row,mine:crew_id===crew}));
 return {...info,standing:list.find(t=>t.mine)||null,teams:list.filter(t=>t.place<=100),
  legacy:true,reward_info:'기존 지급 기준',contributors:contributors.results,paid:receipt.results[0]?.amount||0};
}
