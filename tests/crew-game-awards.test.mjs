import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './fixture.mjs';
import {settleCrewGames,latestGameSettlement,memberGameMenu} from '../server/crew-game-awards.js';
import {fishValue} from '../dist/crew-fishing/pricing.js';
const sunday=Date.parse('2026-12-13T00:00:00+09:00'),week=604800000;
async function setup(t){
 const f=await fixture(t);
 f.sql.exec("INSERT INTO crews(id,owner_id,name,created) VALUES('c','owner','게임',0); INSERT INTO crew_members(crew_id,user_id,role,joined) VALUES('c','owner','leader',0)");
 const race=f.sql.prepare("INSERT INTO crew_racing_runs(id,user_id,crew_id,week,course,starts,score) VALUES(?,?,'c','2026-12-07','a',1,?)");
 race.run('a','owner',999);race.run('b','owner',1);race.run('c','other',998);
 return {...f,race,env:{DB:f.DB}};
}
test('Sunday settlement has one receipt per human, ties share rank, 101st excluded, concurrent retries safe',async t=>{
 t.mock.timers.enable({apis:['Date'],now:sunday+60000});
 const {sql,env,race,call}=await setup(t);
 sql.exec("INSERT INTO free_gift_wallets VALUES('owner',12)");
 for(let i=3;i<=101;i++){
  const uid='u'+i;
  sql.prepare('INSERT INTO users(id,email,name,created) VALUES(?,?,?,0)').run(uid,uid+'@example.test',uid);
  race.run(uid,uid,1000-(i===10?9:i));
 }
 await settleCrewGames(env,sunday-1);
 assert.equal(await latestGameSettlement(env),null);
 await Promise.all([settleCrewGames(env),settleCrewGames(env)]);
 await settleCrewGames(env);
 const latest=await latestGameSettlement(env);
 assert.equal(latest.recipients,100);assert.equal(latest.silver,1470);
 const balance=uid=>sql.prepare('SELECT balance FROM free_gift_wallets WHERE user_id=?').get(uid)?.balance;
 assert.deepEqual(['owner','other','u3','u10','u11','u100','u101'].map(balance),[112,70,50,50,10,10,undefined]);
 const menu=await memberGameMenu(env,'c','owner');
 assert.equal(menu.settled,true);assert.deepEqual(menu.award,{place:1,amount:100});
 assert.equal(menu.next_game.id,'fishing');
 const h=await call('/api/gold/history?currency=silver');
 assert.equal(h.body.earned[0].title,'크루 챌린지 개인 1위');
 assert.equal(h.body.earned[0].amount,100);
});
test('wallet failure rolls back receipts and week, retry catches up all four games',async t=>{
 const {sql,env}=await setup(t);
 sql.exec("CREATE TRIGGER stop_award BEFORE INSERT ON free_gift_wallets BEGIN SELECT RAISE(ABORT,'stop'); END");
 await assert.rejects(settleCrewGames(env,sunday+60000),/stop/);
 assert.equal(await latestGameSettlement(env),null);
 assert.equal(sql.prepare('SELECT count(*) n FROM crew_game_awards').get().n,0);
 sql.exec(`DROP TRIGGER stop_award;
 INSERT INTO crew_rhythm_runs(id,user_id,crew_id,week,day,request_id,difficulty,version,starts,status,score) VALUES('r','owner','c','2026-12-21','2026-12-21','r','normal','a',0,'finished',50);
 INSERT INTO crew_jump_runs(id,user_id,crew_id,week,day,request_id,seed,version,starts,score) VALUES('j','owner','c','2026-12-28','2026-12-28','j','s','v',0,30);`);
 const fish=sql.prepare("INSERT INTO crew_fishing_casts(id,user_id,crew_id,nickname,request_id,day,week,fish,grade,length,amount,start_ms,cycle_ms,goal,target,width,status) VALUES(?,'owner','c','QA',?,'2026-12-14','2026-12-14','stripe-perch','B',1,1,0,1600,3,20,30,'caught')");
 fish.run('a','a');fish.run('b','b');
 await settleCrewGames(env,sunday+3*week+60000);
 const awards=sql.prepare("SELECT points FROM crew_game_awards WHERE user_id='owner' ORDER BY week").all();
 assert.deepEqual(awards.map(x=>x.points),[999,2*fishValue('stripe-perch','B'),50,30]);
 assert.equal(sql.prepare("SELECT balance FROM free_gift_wallets WHERE user_id='owner'").get().balance,400);
});
test('Sunday blocks all official starts and results and refresh triggers automatic settlement',async t=>{
 t.mock.timers.enable({apis:['Date'],now:sunday+60000});
 const {call,drain,env}=await setup(t);
 for(const path of ['crew-fishing/cast','crew-fishing/pull','crew-racing/start','crew-racing/finish','crew-rhythm/start','crew-rhythm/finish','crews/c/jump/start','crews/c/jump/finish'])
  assert.equal((await call('/api/'+path,'POST',{})).status,409,path);
 assert.equal((await call('/api/crews/c/games')).status,200);
 await drain();
 assert.equal((await latestGameSettlement(env)).silver,170);
});
test('crew podium uses weekly member bests, ten contributors and shared ranks for tied crews',async t=>{
 const {sql,race}=await setup(t);
 const {teamRankingSQL}=await import('../server/crew-game-awards.js');
 const crew=sql.prepare("INSERT INTO crews(id,owner_id,name,created) VALUES(?,?,?,0)");
 const player=sql.prepare('INSERT INTO users(id,email,name,created) VALUES(?,?,?,0)');
 const run=sql.prepare("INSERT INTO crew_racing_runs(id,user_id,crew_id,week,course,starts,score) VALUES(?,?,?,'2026-12-07','a',1,?)");
 for(let i=0;i<11;i++){
  const uid='m'+i;
  player.run(uid,uid+'@example.test',uid);
  if(i<9)race.run(uid,uid,100);
  else {crew.run(uid,uid,uid);run.run(uid,uid,uid,2797);}
 }
 const results=sql.prepare(teamRankingSQL('racing')+' SELECT * FROM ranked ORDER BY crew_id').all('2026-12-07');
 assert.deepEqual(results.map(x=>[x.points,x.place]),[[2797,1],[2797,1],[2797,1]]);
});
test('Sunday crew result is visible to a non-playing member and not copied from a personal rank',async t=>{
 t.mock.timers.enable({apis:['Date'],now:sunday+60000});
 const {sql,env}=await setup(t);
 sql.exec("INSERT INTO users(id,email,name,created) VALUES('watch','watch@example.test','watch',0); INSERT INTO crew_members(crew_id,user_id,role,joined) VALUES('c','watch','member',0)");
 await settleCrewGames(env);
 const participant=await memberGameMenu(env,'c','other');
 const spectator=await memberGameMenu(env,'c','watch');
 assert.equal(participant.crew_place,1);
 assert.equal(spectator.crew_place,1);
});
test('only members read Sunday results, previous week remains available on Monday',async t=>{
 t.mock.timers.enable({apis:['Date'],now:sunday+60000});
 const {env,call,drain,sql}=await setup(t);
 await settleCrewGames(env);
 const path='/api/crews/c/games/results';
 assert.equal((await call(path,'GET',null,null)).status,401);
 assert.equal((await call(path,'GET',null,'other')).status,403);
 const {body}=await call(path);
 assert.equal(body.standing.place,1);assert.equal(body.standing.points,1997);
 assert.equal(body.contributors.length,2);assert.equal(body.teams.length,1);
 assert.equal(body.paid,100);
 assert.equal(body.week,'2026-12-07');assert.equal(body.end,'2026-12-12');
 t.mock.timers.tick(86400000);
 sql.exec("UPDATE sessions SET expires=expires+86400");
 assert.equal((await call(path)).body.week,'2026-12-07');
 assert.equal((await call('/api/crews/c/games/standing')).body.game,'fishing');
 await drain();
});
