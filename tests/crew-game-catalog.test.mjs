import {nicknameContext} from './nickname-context.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {crewGameCatalog} from '../server/crew-game-catalog.js';
import {fixture} from './fixture.mjs';
import {DECORATIONS,frameDisplayAssets} from '../shared/decorations.js';
import {PLAYER_ITEMS} from '../shared/player.js';
const at=Date.parse('2026-11-05T09:00:00+09:00');
test('test catalog has all four; an explicit operator selection replaces it, including empty',async()=>{
 assert.deepEqual((await crewGameCatalog({CREW_GAME_MENU_MODE:'test'},'team',at)).games.map(g=>g.id),['rhythm','jump','racing','fishing']);
 assert.deepEqual((await crewGameCatalog({CREW_GAME_VISIBLE_IDS:'fishing,fishing,invalid'},'team',at)).games.map(g=>g.id),['fishing']);
 assert.equal((await crewGameCatalog({CREW_GAME_VISIBLE_IDS:''},'team',at)).games.length,0);
});
test('one game rotates at Monday midnight KST, with the end time supplied to clients',async()=>{
 const env={CREW_GAME_ROTATION_ANCHOR:'2026-11-02'};
 const before=await crewGameCatalog(env,'team',Date.parse('2026-11-08T23:59:59+09:00'));
 const after=await crewGameCatalog(env,'team',Date.parse('2026-11-09T00:00:00+09:00'));
 assert.equal(before.games[0].id,'rhythm');assert.equal(after.games[0].id,'jump');
 assert.equal(before.ends_at,Date.parse('2026-11-09T00:00:00+09:00')/1000);
 assert.equal((await crewGameCatalog(env,'team',Date.parse('2026-11-30T00:00:00+09:00'))).games[0].id,'rhythm');
 for(const anchor of ['garbage','2026-11-03','2026-02-30'])assert.equal((await crewGameCatalog({...env,CREW_GAME_ROTATION_ANCHOR:anchor},'team',at)).games.length,0);
});
test('crew detail, refresh endpoint and web render share the exact single selection; nonmembers cannot read it',async t=>{
 t.mock.timers.enable({apis:['Date'],now:at});
 const f=await fixture(t,{CREW_GAME_VISIBLE_IDS:'racing'});
 const created=await f.call('/api/crews','POST',{name:'Catalog Crew'});assert.equal(created.status,201);
 const cid=created.body.crew.id,menu=(await f.call('/api/crews/'+cid+'/games')).body;
 assert.deepEqual(menu.games,created.body.membership.game_catalog.games);
 assert.equal(menu.games.length,1);assert.equal(menu.games[0].id,'racing');
 assert.equal((await f.call('/api/crews/'+cid+'/games','GET',null,'other')).status,403);
 assert.equal((await f.call('/api/crews/'+cid+'/games','GET',null,null)).status,401);
 const context=nicknameContext({esc:String,icon:()=>'',number:String,catalog:menu,at});
 vm.runInContext(readFileSync(new URL('../dist/social-layouts.js',import.meta.url),'utf8'),context);
 const html=vm.runInContext('crewGameMenuHTML(catalog,at)',context);
 assert.equal((html.match(/class="crew-game-entry"/g)||[]).length,1);
 assert.match(html,/터보레이스/);assert.ok(html.includes(menu.games[0].href));
 assert.match(html,/crew_weekly_turbo_race\.webp/);assert.doesNotMatch(html,/비트콤보|점프러시|월척헌터/);
});
test('Saturday closes at midnight KST and Sunday previews next week without a play link',async()=>{
 const ctx=nicknameContext({esc:String});
 vm.runInContext(readFileSync(new URL('../dist/social-layouts.js',import.meta.url),'utf8'),ctx);
 const monday=Date.parse('2026-11-09T00:00:00+09:00'),saturday=monday+5*86400000,nextMonday=monday+7*86400000;
 for(const [when,expected] of [[monday,'racing'],[saturday-1,'racing'],[saturday,'racing'],[saturday+86400000-1,'racing'],[saturday+86400000,null],[nextMonday-1,null]]){
  for(const crew of ['a','b']){
   const menu=await crewGameCatalog({},crew,when);
   assert.equal(menu.active_game_id,expected);
   assert.equal(menu.weekly_game_id,'racing');
   assert.equal(menu.banner_ends_at,nextMonday/1000-86400);
   const html=ctx.crewGameMenuHTML(menu,when);
   if(expected){assert.match(html,/터보레이스/);assert.ok(html.includes('crew='+crew));}
   else {assert.match(html,/월척헌터/);assert.doesNotMatch(html,/<a |플레이/);}
  }
 }
 const friday=await crewGameCatalog({},'a',saturday-1);
 assert.match(ctx.crewGameMenuHTML(friday,saturday),/터보레이스/);
 assert.equal(ctx.crewGameMenuHTML(friday,monday-1),'');
 assert.equal(ctx.crewGameMenuHTML(friday,nextMonday),'');
 const next=await crewGameCatalog({},'a',nextMonday);
 assert.equal(next.week_start,'2026-11-16');
 assert.notEqual(next.weekly_game_id,friday.weekly_game_id);
 assert.ok(ctx.crewGameMenuHTML(next,nextMonday).includes(next.games.find(game=>game.id===next.weekly_game_id).banner_art));
 const empty=await crewGameCatalog({CREW_GAME_VISIBLE_IDS:''},'a',monday);
 assert.match(ctx.crewGameMenuHTML(empty,monday),/준비 중/);
 for(const id of ['jump','rhythm','racing','fishing']){
  const menu=await crewGameCatalog({CREW_GAME_VISIBLE_IDS:id},'team',monday);
  assert.equal(menu.active_game_id,id);
  const [game]=menu.games;
  const html=ctx.crewGameMenuHTML(menu,monday);
  assert.ok(html.includes(game.href));
  assert.ok(html.includes('aria-label="이번 주 크루 경쟁 게임: '+game.banner_title+'. 플레이"'));
  assert.doesNotMatch(html,/테스트 중/);
  const art=readFileSync(new URL('../dist'+game.banner_art,import.meta.url));assert.equal(art.toString('ascii',8,12),'WEBP');
 }
 const game={id:'next',banner_title:'다음 게임',banner_art:'/assets/registered.webp',href:'#registered'};
 const registered=ctx.crewGameMenuHTML({...friday,weekly_game_id:game.id,games:[game]},saturday);
 assert.ok(registered.includes('src="'+game.banner_art+'"'));assert.ok(registered.includes('href="'+game.href+'"'));
});
test('all registered frames have equipment metadata; future normalized artwork remains server-driven',()=>{
 for(const p of Object.values(DECORATIONS).filter(p=>p.kind==='PROFILE_FRAME')){
  assert.equal(PLAYER_ITEMS[p.sku].artwork,p.assetPaths.overlay);
  assert.deepEqual(PLAYER_ITEMS[p.sku].display,frameDisplayAssets(p.assetPaths.overlay,p.assetPaths.effect));
 }
 assert.deepEqual(frameDisplayAssets('/assets/new/next.png','/assets/new/next-fx.webp'),{overlay:'/assets/new/next.png',effect:'/assets/new/next-fx.webp',scale:1.5});
});
test('official rotation continues across the year boundary and rejects off-week starts',async t=>{
 const now=Date.parse('2026-12-12T23:59:59.999+09:00');
 t.mock.timers.enable({apis:['Date'],now});
 for(const [i,id] of ['racing','fishing','rhythm','jump','racing'].entries()){
  const menu=await crewGameCatalog({},'team',now+i*604800000);
  assert.deepEqual(menu.games.map(g=>g.id),[id]);
  assert.equal(menu.active_game_id,id);
  assert.equal(menu.banner_ends_at*1000,now+1+i*604800000);
 }
 const f=await fixture(t);
 for(const path of ['crew-fishing/cast','crew-rhythm/start','crews/abc/jump/start'])
  assert.equal((await f.call('/api/'+path,'POST',{})).status,409);
 t.mock.timers.tick(1);
 assert.equal((await f.call('/api/crew-racing/start','POST',{})).status,409);
});
test('Sunday shows the crew result and a non-interactive next game preview with no play artwork',async()=>{
 const ctx=nicknameContext({esc:String});
 vm.runInContext(readFileSync(new URL('../dist/social-layouts.js',import.meta.url),'utf8'),ctx);
 const ms=Date.parse('2026-12-13T10:00:00+09:00');
 const menu=await crewGameCatalog({},'c',ms);
 const html=ctx.crewGameMenuHTML({...menu,settled:true,crew_place:1,award:{amount:100}},ms);
 assert.doesNotMatch(html,/우리 크루|실버 보상/);
 assert.match(html,/월척헌터/);assert.match(html,/월요일 0시/);
 assert.doesNotMatch(html,/개인|플레이|crew_weekly_|<a /);
 assert.doesNotMatch(ctx.crewGameMenuHTML({...menu,settled:true,crew_place:1},ms),/우리 크루/);
});
test('result dialog escapes crew names, shows contribution and actual credits, distinguishes fishing amounts',()=>{
 const c=nicknameContext({esc:v=>String(v).replaceAll('<','&lt;')});
 vm.runInContext(readFileSync('dist/social-layouts.js','utf8'),c);
 const row={place:1,name:'<크루>',mine:true,points:1200};
 const html=c.crewResultHTML({week:'2026-12-14',end:'2026-12-19',game:'fishing',title:'월척헌터',settled:true,standing:row,teams:[row],contributors:[row],paid:100,reward_info:'기준'});
 assert.match(html,/우리 크루 1위/);assert.match(html,/100S 지급 완료/);
 assert.match(html,/1,200원/);assert.doesNotMatch(html,/<크루>/);
 assert.match(html,/기여도 상위 1명/);
});
