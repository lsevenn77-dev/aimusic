import test from 'node:test';
import {practiceSession} from '../dist/crew-fishing/practice.js';
import assert from 'node:assert/strict';
import {fixture} from './fixture.mjs';
import {encounter,fishingRoute,fishingLimits,biteDelay} from '../server/crew-fishing.js';
import {FISH} from '../dist/crew-fishing/catalog.js';
import {fishValue,BASE_PRICES} from '../dist/crew-fishing/pricing.js';
import {TIERS,SIZES,weighted,season,progressAfter,formatLength} from '../dist/crew-fishing/rules.js';

const monday=Date.parse('2026-11-02T08:00:00+09:00');
test('length display splits metres at 100 cm and truncates residual centimetres to one decimal',()=>{
  for(const [units,expected] of [
    [0,'0cm'],[120000,'12cm'],[456789,'45.6cm'],[999999,'99.9cm'],
    [1000000,'1m'],[1000999,'1m'],[1001000,'1m 0.1cm'],[14309999,'14m 30.9cm'],
    [10000000,'10m'],[140300000,'140m 30cm'],[14300000,'14m 30cm']
  ])assert.equal(formatLength(units),expected);
});
async function setup(t,extraEnv={}){
  const f=await fixture(t);
  f.sql.exec("INSERT INTO crews(id,owner_id,name,created) VALUES('crew','owner','테스트 크루',0); INSERT INTO crew_members(crew_id,user_id,role,joined) VALUES('crew','owner','leader',0)");
  async function api(action,body,ms=monday,uid='owner'){
    const path='/api/crew-fishing/'+action;
    return (await fishingRoute(new Request('https://aifect.test'+path,{method:body?'POST':'GET',body:body?JSON.stringify(body):undefined}),{...extraEnv,DB:f.DB},path.split('?')[0],{id:uid},ms)).json();
  }
  return {...f,api};
}
test('27 species and exact probability intervals, all grade endpoints and species appraisals',()=>{
  const counts=Object.keys(TIERS).map(k=>FISH.filter(f=>f.tier===k).length);
  assert.deepEqual(counts,[10,8,5,3,1]);assert.equal(new Set(FISH.map(f=>f.id)).size,27);
  for(const [table,total] of [[TIERS,10000],[SIZES,100]]){
    const histogram={};
    for(let i=0;i<total;i++){const k=weighted(table,i);histogram[k]=(histogram[k]||0)+1}
    for(const [k,config] of Object.entries(table))assert.equal(histogram[k],config.weight);
  }
  let tierRoll=0;
  for(const [tier,cfg] of Object.entries(TIERS)){
    let gradeRoll=0;
    for(const [grade,size] of Object.entries(SIZES)){
      for(const delta of [size.min,size.max]){
        const draws=[tierRoll,0,gradeRoll,delta-size.min,0];
        const f=encounter(()=>draws.shift());
        const species=FISH.find(x=>x.id===f.fish);
        assert.equal(species.tier,tier);assert.equal(f.grade,grade);
        assert.equal(f.width,{common:30,rare:26,unique:22,legend:18,mythic:15}[tier]);
        assert.ok(f.target>=10&&f.target+f.width<=90);
        assert.equal(f.length,species.standardCm*(10000+delta));
        assert.equal(f.amount,fishValue(f.fish,grade));
      }
      gradeRoll+=size.weight;
    }
    tierRoll+=cfg.weight;
  }
});
test('touches queued behind a slow acknowledgement catch once, while a genuine three-second gap still escapes',async t=>{
  const {api,sql}=await setup(t);
  const c=(await api('cast',{requestId:crypto.randomUUID()})).cast;
  sql.prepare('UPDATE crew_fishing_casts SET target=30,width=30,cycle_ms=1600,goal=4 WHERE id=?').run(c.id);
  const first=await api('pull',{id:c.id,seq:1,elapsed:400},c.start+490);assert.equal(first.cast.progress,1);
  const packet={id:c.id,seq:2,sentElapsed:3500,batch:[{seq:2,elapsed:1200},{seq:3,elapsed:2000},{seq:4,elapsed:2800}]};
  await assert.rejects(api('pull',{...packet,sentElapsed:7000},c.start+3600),{status:409});
  await assert.rejects(api('pull',{...packet,batch:[{seq:2,elapsed:9000}]},c.start+3600),{status:409});
  assert.equal((await api('lobby',null,c.start+3450)).cast,null); // Read-only refresh while touches are in flight.
  const result=await api('pull',packet,c.start+3600);assert.equal(result.cast.status,'caught');assert.equal(result.cast.seq,4);
  assert.equal((await api('pull',packet,c.start+5900)).cast.value,result.cast.value);
  assert.equal((await api('lobby',null,c.start+6000)).remaining,9);
  const other=(await api('cast',{requestId:crypto.randomUUID()},c.start+6200)).cast;
  const late=await api('pull',{id:other.id,seq:1,sentElapsed:3400,batch:[{seq:1,elapsed:3300}]},other.start+3500);
  assert.equal(late.cast.notice,'idle');assert.equal(late.cast.status,'escaped');
});
test('warning survives recovery and starts only on a miss already at zero',()=>{
  let state={goal:3,progress:0,warnings:0};
  for(const [hit,p,w,end] of [[false,0,1,'active'],[true,1,1,'active'],[false,0,1,'active'],[false,0,2,'escaped']]){
    Object.assign(state,progressAfter(state,hit));
    assert.deepEqual([state.progress,state.warnings,state.status],[p,w,end]);
  }
});
test('KST calendar and Friday 22:00 boundary',()=>{
  for(const [iso,open,week] of [['2026-11-06T21:59:59',true,'2026-11-02'],['2026-11-06T22:00:00',true,'2026-11-02'],['2026-11-08T23:59:59',true,'2026-11-02'],['2026-11-09T00:00:00',true,'2026-11-09']]){
    const s=season(Date.parse(iso+'+09:00'));assert.deepEqual([s.open,s.week],[open,week]);
  }
});
test('crew auth, private roll, idempotent casts and pulls, same-pass mash and escaped result',async t=>{
  const {api,call}=await setup(t);
  assert.equal((await call('/api/crew-fishing/lobby','GET',null,null)).status,401);
  await assert.rejects(api('lobby',null,monday,'other'));
  const key=crypto.randomUUID();
  const draws=await Promise.all([key,key,crypto.randomUUID()].map(requestId=>api('cast',{requestId})));
  let c=draws[0].cast;assert.ok(draws.every(r=>r.cast.id===c.id));assert.equal(c.fish,undefined);
  assert.equal((await api('lobby')).remaining,9);
  const first={id:c.id,seq:1,hit:true,value:999999};
  const pulls=await Promise.all([api('pull',first,c.start),api('pull',first,c.start)]);
  assert.ok(pulls.every(r=>r.cast.warnings===1));
  c=(await api('pull',{id:c.id,seq:2},c.start+50)).cast;assert.equal(c.seq,2);assert.equal(c.warnings,1);
  c=(await api('pull',{id:c.id,seq:3},c.start+c.cycle)).cast;assert.equal(c.status,'escaped');assert.equal(c.value,0);
  assert.equal((await api('cast',{requestId:key})).cast.status,'escaped');
  assert.deepEqual((await api('book')).records,[]);assert.equal((await api('lobby')).ours,0);
});
test('all catches are reappraised without rewriting snapshots, length records and collection survive rollover',async t=>{
  const {api,sql}=await setup(t);
  const fish=FISH.find(f=>f.tier==='legend'), gradeCases=[['B',10000,25000,'new'],['D',8100,20000,null],['S',11500,30000,'best'],['S',11900,30000,'best'],['S',11700,30000,null]];
  for(const [grade,factor,amount,notice] of gradeCases){
    let c=(await api('cast',{requestId:crypto.randomUUID()})).cast;
    sql.prepare('UPDATE crew_fishing_casts SET fish=?,grade=?,length=?,amount=? WHERE id=?').run(fish.id,grade,fish.standardCm*factor,amount,c.id);
    for(let seq=1;seq<=c.goal;seq++){
      const phase=(c.target+c.width/2)/100;
      const ms=c.start+Math.round(c.cycle*((seq-1)+phase/2));
      c=(await api('pull',{id:c.id,seq},ms)).cast;
    }
    assert.equal(c.status,'caught');assert.equal(c.notice,notice);
    assert.equal((await api('pull',{id:c.id,seq:c.seq,value:999999999})).cast.value,fishValue(fish.id,grade));
    assert.equal(sql.prepare('SELECT amount FROM crew_fishing_casts WHERE id=?').get(c.id).amount,amount);
    if(gradeCases[2][3]===notice&&factor===11500)assert.equal((await api('lobby')).ours,BASE_PRICES[fish.id]*3);
  }
  const next=monday+7*86400000;
  const record=(await api('book',null,next)).records[0];
  assert.equal(record.length,fish.standardCm*11900);assert.equal(record.count,5);
  const total=gradeCases.reduce((sum,[grade])=>sum+fishValue(fish.id,grade),0);
  const lobby=await api('lobby');assert.equal(lobby.mine,total);assert.equal(lobby.crews[0].score,total);
  assert.equal(lobby.individual[0].score,total);
  assert.equal(lobby.individual[0].place,1);assert.equal((await api('lobby',null,next)).ours,0);
});
test('daily quotas last all seven days without a weekly cap; other users cannot score casts',async t=>{
  const {api,sql}=await setup(t);
  for(let day=0;day<7;day++){
    const ms=monday+day*86400000;
    for(let i=0;i<10;i++){
      const {cast}=await api('cast',{requestId:crypto.randomUUID()},ms);
      const pull={id:cast.id,seq:1};
      if(i===0)await assert.rejects(api('pull',pull,ms,'other'));
      sql.prepare("UPDATE crew_fishing_casts SET status='escaped' WHERE id=?").run(cast.id);
    }
    await assert.rejects(api('cast',{requestId:crypto.randomUUID()},ms));
  }
  assert.equal((await api('lobby',null,monday+6*86400000)).weeklyRemaining,null);
  assert.equal((await api('lobby',null,monday+7*86400000)).remaining,10);
});

test('a Sunday cast stays playable across midnight without charging the new day or week',async t=>{
  const {api,sql}=await setup(t), roll=Date.parse('2026-11-09T00:00:00+09:00');
  const {cast}=await api('cast',{requestId:crypto.randomUUID()},roll-1);
  const fresh=await api('lobby',null,roll);
  assert.equal(fresh.cast.id,cast.id);assert.equal(fresh.remaining,10);
  assert.equal((await api('cast',{requestId:crypto.randomUUID()},roll)).cast.id,cast.id);
  let caught;
  for(let seq=1;seq<=cast.goal;seq++){
    const hit=cast.start+Math.round(cast.cycle*(seq-1+(cast.target+cast.width/2)/200));
    caught=(await api('pull',{id:cast.id,seq},hit)).cast;
  }
  assert.equal(caught.status,'caught');assert.equal((await api('lobby',null,roll+60000)).mine,0);
  assert.equal(sql.prepare('SELECT week FROM crew_fishing_casts WHERE id=?').get(cast.id).week,'2026-11-02');
});

test('practice replays keep only one fish and one award', async () => {
  let ms = 0;
  const session = practiceSession({scope:'member'}, async () => ({fish:FISH[0].id,grade:'B',goal:1,cycle:2000,target:40,width:30,amount:100,length:100000}), () => ms);
  const {cast} = await session.request('cast',{});
  ms = 500;
  assert.equal((await session.request('pull',{id:cast.id,seq:1})).cast.status,'caught');
  await session.request('pull',{id:cast.id,seq:1});
  assert.equal(session.lobby().mine,100);
  assert.equal((await session.request('book')).records[0].count,1);
});

test('account allowance grants 30 remaining after 10 casts, enforces the last cast and expires next day',async t=>{
  const env={CREW_FISHING_QUOTA_OVERRIDES:JSON.stringify({owner:{day:'2026-11-02',dayLimit:40,weekLimit:50}})};
  const {api,sql}=await setup(t,env);
  sql.exec("INSERT INTO crew_members(crew_id,user_id,role,joined) VALUES('crew','other','member',0)");
  for(let i=0;i<10;i++){
    const {cast}=await api('cast',{requestId:crypto.randomUUID()});
    sql.prepare("UPDATE crew_fishing_casts SET status='escaped' WHERE id=?").run(cast.id);
  }
  assert.equal((await api('lobby')).remaining,30);
  assert.equal((await api('lobby')).dailyLimit,40);
  assert.equal((await api('lobby')).weeklyLimit,null);
  assert.equal((await api('lobby',null,monday,'other')).remaining,10);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM crew_fishing_casts').get().n,10);
  for(let i=0;i<30;i++){
    const attempts=await Promise.all([api('cast',{requestId:crypto.randomUUID()}),api('cast',{requestId:crypto.randomUUID()})]);
    assert.equal(attempts[0].cast.id,attempts[1].cast.id);
    sql.prepare("UPDATE crew_fishing_casts SET status='escaped' WHERE id=?").run(attempts[0].cast.id);
  }
  assert.equal((await api('lobby')).remaining,0);
  await assert.rejects(api('cast',{requestId:crypto.randomUUID()}));
  assert.equal((await api('lobby',null,monday+86400000)).remaining,10);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM crew_fishing_casts').get().n,40);
});

test('one dated top-up adds ten usable casts even with fifty previous casts; keeps prior grants and other users unchanged',async t=>{
  const today=monday+2*86400000,day='2026-11-04',env={CREW_FISHING_BONUS_OWNER:JSON.stringify({day,extra:10}),
    CREW_FISHING_QUOTA_OVERRIDES:JSON.stringify({owner:{day,dayLimit:12,weekLimit:50}})};
  const {api,sql}=await setup(t,env);
  sql.exec("INSERT INTO crew_members(crew_id,user_id,role,joined) VALUES('crew','other','member',0)");
  const insert=sql.prepare("INSERT INTO crew_fishing_casts(id,user_id,crew_id,nickname,request_id,day,week,fish,grade,length,amount,start_ms,cycle_ms,goal,target,width,status) VALUES(?,'owner','crew','QA',?,'2026-11-03','2026-11-02','stripe-perch','B',1,1,0,1600,3,10,30,'escaped')");
  for(let n=0;n<50;n++)insert.run('seed'+n,'seed'+n);
  const info=await api('lobby',null,today);assert.deepEqual([info.remaining,info.dailyLimit,info.weeklyLimit],[22,22,null]);
  assert.equal((await api('lobby',null,today,'other')).weeklyLimit,null);
  for(let n=0;n<22;n++){
    const {cast}=await api('cast',{requestId:crypto.randomUUID()},today);
    sql.prepare("UPDATE crew_fishing_casts SET status='escaped' WHERE id=?").run(cast.id);
  }
  assert.equal((await api('lobby',null,today)).remaining,0);await assert.rejects(api('cast',{requestId:crypto.randomUUID()},today),{status:409});
  assert.equal((await api('lobby',null,today+86400000)).weeklyLimit,null);
});

test('allowances reject malformed, lowering, mismatched and excessive settings',()=>{
  const day='2026-11-02',entry={day,dayLimit:40,weekLimit:50};
  for(const raw of [undefined,'{','null','[]','"text"',JSON.stringify({other:entry}),
    ...[{day:'2026-11-03'},{dayLimit:9},{dayLimit:40.5},{dayLimit:1001}]
      .map(patch=>JSON.stringify({owner:{...entry,...patch}}))]){
    const limit=fishingLimits({CREW_FISHING_QUOTA_OVERRIDES:raw},'owner',day);
    assert.equal(limit.day,10);
  }
  const limit=fishingLimits({CREW_FISHING_QUOTA_OVERRIDES:JSON.stringify({owner:entry})},'owner',day);
  assert.equal(limit.day,40);
});

test('official lobby is the default and practice leaves the official quota intact', async t => {
  const {api,sql} = await setup(t);
  assert.equal((await api('lobby')).remaining, 10);
  assert.equal((await api('lobby?mode=practice')).practice, true);
  assert.ok((await api('practice-cast', {})).draw.fish);
  assert.equal((await api('lobby')).remaining, 10);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM crew_fishing_casts').get().n, 0);
});

test('official pulls judge the touched frame despite server delay, reject stale input, and never double count',async t=>{
  const {api,sql}=await setup(t);
  let c=(await api('cast',{requestId:crypto.randomUUID()})).cast;
  const start=c.start;
  sql.prepare('UPDATE crew_fishing_casts SET target=40,width=30,cycle_ms=1600,goal=3 WHERE id=?').run(c.id);
  const first={id:c.id,seq:1,elapsed:400};
  const result=await api('pull',first,start+1400);
  assert.equal(result.cast.progress,1);assert.equal(result.cast.warnings,0);
  assert.ok(result.serverTime>=result.receivedTime);
  assert.equal((await api('pull',first,start+1600)).cast.progress,1);
  c=(await api('pull',{id:c.id,seq:2,elapsed:450},start+1450)).cast;
  assert.equal(c.seq,2);assert.equal(c.progress,1); // Same pass only resets inactivity.
  for(const elapsed of [-1,400,10000,'2000'])
    await assert.rejects(api('pull',{id:c.id,seq:3,elapsed},start+3000));
  c=(await api('pull',{id:c.id,seq:3,elapsed:2000},start+3000)).cast;
  assert.equal(c.progress,2);
  c=(await api('pull',{id:c.id,seq:4,elapsed:3600},start+4600)).cast;
  assert.equal(c.status,'caught');
  assert.equal((await api('lobby')).remaining,9);
});

test('bite waits cover 1–15 seconds and every tier moves exactly twice as fast',()=>{
  assert.deepEqual(Array.from({length:15},(_,i)=>biteDelay(limit=>{assert.equal(limit,15);return i})),Array.from({length:15},(_,i)=>(i+1)*1000));
  assert.deepEqual(Object.values(TIERS).map(t=>t.cycle),[1600,1400,1250,1100,1000]);
});

test('official wait persists across resume, blocks early input and expires at the exact 3-second boundary',async t=>{
  const {api,sql}=await setup(t),requestId=crypto.randomUUID();
  const {cast:c}=await api('cast',{requestId});
  assert.ok(c.start-monday>=1000&&c.start-monday<=15000);
  assert.equal((await api('cast',{requestId},monday+500)).cast.start,c.start);
  assert.equal((await api('lobby',null,c.start-1)).cast.start,c.start);
  assert.equal((await api('pull',{id:c.id,seq:1},c.start-1)).cast.seq,0);
  assert.equal((await api('pull',{id:c.id,seq:1,timeout:true},c.start+2999)).cast.status,'active');
  const expired=(await api('pull',{id:c.id,seq:1,timeout:true},c.start+3000)).cast;
  assert.equal(expired.status,'escaped');assert.equal(expired.value,0);assert.equal(expired.notice,'idle');
  assert.equal((await api('cast',{requestId},c.start+4000)).cast.status,'escaped');
  assert.equal((await api('lobby',null,c.start+4000)).remaining,9);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM crew_fishing_casts').get().n,1);
});

test('touches reset idle time without repeated scoring; duplicates cannot extend it and late input cannot revive a fish',async t=>{
  const {api,sql}=await setup(t);
  let c=(await api('cast',{requestId:crypto.randomUUID()})).cast;
  sql.prepare('UPDATE crew_fishing_casts SET target=0,width=100,cycle_ms=1600,goal=7 WHERE id=?').run(c.id);
  const touch={id:c.id,seq:1,elapsed:400};
  c=(await api('pull',touch,c.start+1400)).cast;
  assert.equal(c.expiresAt,c.start+3400);assert.equal(c.progress,1);
  c=(await api('pull',{id:c.id,seq:2,elapsed:600},c.start+1600)).cast;
  assert.equal(c.expiresAt,c.start+3600);assert.equal(c.progress,1);
  c=(await api('pull',{id:c.id,seq:2,elapsed:2000},c.start+2000)).cast;
  assert.equal(c.expiresAt,c.start+3600);
  // A touch at 3599 ms remains valid even when its request arrives after the old deadline.
  c=(await api('pull',{id:c.id,seq:3,elapsed:3599},c.start+4599)).cast;
  assert.equal(c.status,'active');assert.equal(c.progress,2);assert.equal(c.expiresAt,c.start+6599);
  c=(await api('pull',{id:c.id,seq:4,elapsed:6599},c.start+6599)).cast;
  assert.equal(c.status,'escaped');assert.equal(c.value,0);
});

test('leaving and reopening the official lobby does not pause inactivity',async t=>{
  const {api}=await setup(t),requestId=crypto.randomUUID();
  const {cast:c}=await api('cast',{requestId});
  assert.equal((await api('lobby',null,c.start+2999)).cast.id,c.id);
  assert.equal((await api('lobby',null,c.start+3000)).cast,null);
  assert.equal((await api('cast',{requestId},c.start+3000)).cast.status,'escaped');
});

test('practice honors the same waiting, same-pass activity and idle boundary without rewards',async()=>{
  let ms=0;
  const session=practiceSession({scope:'qa'},async()=>({fish:FISH[0].id,waitMs:15000,cycle:1600,goal:3,target:0,width:100}),()=>ms);
  let c=(await session.request('cast',{})).cast;
  ms=14000;assert.equal(session.lobby().cast.id,c.id);
  assert.equal((await session.request('pull',{id:c.id,seq:1})).cast.seq,0);
  ms=15400;c=(await session.request('pull',{id:c.id,seq:1})).cast;
  ms=15600;c=(await session.request('pull',{id:c.id,seq:2})).cast;
  assert.equal(c.progress,1);assert.equal(c.expiresAt,18600);
  ms=18599;assert.equal(session.lobby().cast.status,'active');
  ms=18600;c=(await session.request('pull',{id:c.id,seq:3,timeout:true})).cast;
  assert.equal(c.status,'escaped');assert.equal(session.lobby().mine,0);
  assert.deepEqual((await session.request('book')).records,[]);
});

test('collection attributes each species to its largest catcher, with earliest catch winning equal-length ties',async t=>{
  const {api,sql}=await setup(t);
  sql.exec("INSERT INTO crew_members(crew_id,user_id,role,joined) VALUES('crew','other','member',0)");
  const insert=sql.prepare("INSERT INTO crew_fishing_casts(id,user_id,crew_id,nickname,request_id,day,week,fish,grade,length,amount,start_ms,end_ms,cycle_ms,goal,target,width,status) VALUES(?,?,'crew',?,?,'2026-11-02','2026-11-02','stripe-perch','B',?,100,0,?,1600,3,20,30,'caught')");
  insert.run('small','owner','작은 물고기','small-request',220000,1);
  insert.run('big','other','최고 기록자','big-request',240000,2);
  insert.run('tie','owner','동률 기록자','tie-request',240000,3);
  const records=(await api('book')).records;
  assert.equal(records.length,1);assert.equal(records[0].nickname,'최고 기록자');assert.equal(records[0].length,240000);
});
test('crew total counts ten members including multiple catches per member and resolves cutoff ties',async t=>{
 const {sql,api}=await setup(t);
 const insert=sql.prepare("INSERT INTO crew_fishing_casts(id,user_id,crew_id,nickname,request_id,day,week,fish,grade,length,amount,start_ms,end_ms,cycle_ms,goal,target,width,status) VALUES(?,?,'crew','QA',?,'2026-11-02','2026-11-02','stripe-perch','B',1,100,0,1,1600,3,20,30,'caught')");
 for(let i=0;i<11;i++){
  const uid=i?'member'+i:'owner';
  if(i)sql.prepare('INSERT INTO users(id,email,name,created) VALUES(?,?,?,0)').run(uid,uid+'@example.test',uid);
  insert.run(uid,uid,uid);
 }
 insert.run('second','owner','second');
 const lobby=await api('lobby'),value=fishValue('stripe-perch','B');
 assert.equal(lobby.individual.length,11);
 assert.equal(lobby.mine,2*value);
 assert.equal(lobby.ours,11*value);
 assert.equal(lobby.crews[0].score,lobby.ours);
});
