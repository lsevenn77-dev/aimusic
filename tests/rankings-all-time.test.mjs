import {nicknameContext} from './nickname-context.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {fixture} from './fixture.mjs';
import {communityPeriod} from '../server/community-rankings.js';
import {rankingAudit} from '../server/ranking-audit.js';

function cover(f,id,mode='solo',parent=null,open=0){
 f.sql.prepare(`INSERT INTO tracks(id,user_id,artist_id,producer_id,title,genre,ai_tool,rights_accepted,original_ext,original_bytes,created,status,kind,original_id,cover_mode,duet_parent_id,duet_open,duration)
 VALUES(?,'owner','artist','producer',?,'Rock','',1,'wav',128,0,'published','cover','one',?,?,?,100)`).run(id,id,mode,parent,open);
}
test('cover category ranks only published singing recordings from every source and publication date, including legacy links',async t=>{
 const f=await fixture(t);
 t.mock.method(Date,'now',()=>Date.parse('2026-11-18T03:00:00Z'));
 const week=communityPeriod('week'),month=communityPeriod('month');
 f.sql.exec("UPDATE tracks SET karaoke_at=1,duration=100");
 cover(f,'solo');cover(f,'invite','duet',null,1);cover(f,'duet','duet','invite');cover(f,'earlier');cover(f,'legacy-cover');
 f.sql.exec("UPDATE tracks SET original_id='two',created=1 WHERE id='earlier'; UPDATE tracks SET original_id=NULL WHERE id='legacy-cover'");
 for(const status of ['hidden','deleted','uploading']){
  cover(f,status+'-cover');
  f.sql.prepare('UPDATE tracks SET status=? WHERE id=?').run(status,status+'-cover');
 }
 const like=(id,at)=>f.sql.prepare("INSERT INTO likes(user_id,track_id,created) VALUES('other',?,?)").run(id,at);
 for(const id of ['solo','duet','invite','one','hidden-cover','deleted-cover','uploading-cover'])like(id,week.from);
 like('earlier',month.from-366*86400);like('legacy-cover',month.from-366*86400);
 const read=async query=>(await f.call('/api/community/rankings?'+query)).body;
 const all=await read('category=cover');
 assert.deepEqual(all.rows.map(r=>r.id),['duet','earlier','legacy-cover','solo']);
 assert.equal(all.period,'all');assert.equal(all.from,undefined);
 for(const filters of ['period=week','period=month','period=all&original_id=one','original_id=missing']){
  assert.deepEqual((await read('category=cover&'+filters)).rows,all.rows);
 }
 assert.ok(all.rows.every(r=>r.kind==='cover'&&r.producer_id==='producer'&&r.score===15));
 assert.deepEqual((await read('category=work&workKind=duet&period=month')).rows,(await read('category=cover&workKind=duet&period=month')).rows);
 assert.deepEqual((await read('category=work')).rows,all.rows);
 assert.deepEqual((await read('category=work&workKind=dubbing')).rows,(await read('category=dubbing')).rows);
 assert.equal((await f.call('/api/community/rankings?category=cover&workKind=dubbing')).status,400);
 f.sql.exec("UPDATE tracks SET status='hidden' WHERE id='invite'");
 assert.deepEqual((await read('category=cover')).rows.map(r=>r.id),['earlier','legacy-cover','solo']);
});
test('completed public solo/duet eligibility, boundary events, owner exclusions and raw audit agree without writes',async t=>{
 const f=await fixture(t);f.sql.exec("UPDATE tracks SET karaoke_at=1,duration=100");
 cover(f,'solo');cover(f,'invitation','duet',null,1);cover(f,'duet','duet','invitation');cover(f,'still-open','duet','invitation',1);
 const {from,until}=communityPeriod(),at=from+100;
 t.mock.method(Date,'now',()=>at*1000);
 for(const id of ['solo','invitation','duet','still-open'])f.sql.prepare("INSERT INTO listens(id,track_id,listener,user_id,started,seconds,day,qualified) VALUES(?,?,'other','other',?,100,'2026-11-02',1)").run(id,id,at);
 f.sql.prepare("INSERT INTO likes(user_id,track_id,created) VALUES('owner','solo',?)").run(at);
 f.sql.prepare("INSERT INTO likes(user_id,track_id,created) VALUES('other','solo',?)").run(until);
 const solo=(await f.call('/api/community/rankings?category=work&workKind=solo')).body;
 assert.deepEqual(solo.rows.map(r=>r.id),['solo']);assert.equal(solo.rows[0].listeners,1);assert.equal(solo.rows[0].reactions,0);
 assert.equal(solo.rows[0].image_url,'/assets/brand/20261117/aifect-icon-512.png');
 const duet=(await f.call('/api/community/rankings?category=work&workKind=duet')).body;assert.deepEqual(duet.rows.map(r=>r.id),['duet']);
 const before=f.sql.prepare('SELECT total_changes() n').get().n,audit=await rankingAudit({DB:f.DB},at);
 assert.equal(audit.published_cover_count,4);assert.equal(audit.periods[0].candidate_count,2);assert.equal(audit.periods[0].ranked_count,2);
 assert.equal(f.sql.prepare('SELECT total_changes() n').get().n,before);assert.doesNotMatch(JSON.stringify(audit),/user_id|listener"|email/);
 f.sql.exec("UPDATE listens SET user_id='owner'");
 assert.deepEqual((await f.call('/api/community/rankings?category=work')).body.rows,[]);
 const self=await rankingAudit({DB:f.DB},at);assert.equal(self.periods[0].works.find(r=>r.id==='solo').self_qualified_events,1);
 f.sql.exec("UPDATE tracks SET status='hidden' WHERE id='one'");
 assert.deepEqual((await f.call('/api/community/rankings?category=work&workKind=duet')).body.rows,[]);
});
test('all-time normalization and pagination preserve complete-population scores and deterministic ordering',async t=>{
 const f=await fixture(t),at=Math.floor(Date.now()/1000);f.sql.exec("UPDATE tracks SET karaoke_at=1");
 for(let i=0;i<43;i++){const id='cover-'+String(i).padStart(2,'0');cover(f,id);f.sql.prepare("INSERT INTO likes(user_id,track_id,created) VALUES('other',?,?)").run(id,at);}
 const path='/api/community/rankings?category=work&period=month',all=(await f.call(path)).body;
 assert.equal(all.period,'all');assert.equal(all.from,undefined);assert.equal(all.rows.length,43);
 const pages=[];let offset=0;
 do{const d=(await f.call(path+'&limit=20&offset='+offset)).body;assert.equal(d.total,43);pages.push(...d.rows);offset=d.next_offset;}while(offset!==null);
 assert.deepEqual(pages,all.rows);assert.equal((await f.call('/api/community/rankings')).body.rows.length,0);
 for(const invalid of ['limit=0','limit=101','offset=-1','limit=1.5'])assert.equal((await f.call(path+'&'+invalid)).status,400);
});
test('server artwork uses track cover/original fallback and never a performer portrait',async t=>{
 const f=await fixture(t);f.sql.exec("UPDATE tracks SET karaoke_at=1,has_cover=1,cover_version='original-art' WHERE id='one'");cover(f,'solo');
 f.sql.prepare("INSERT INTO likes(user_id,track_id,created) VALUES('other','solo',?)").run(Math.floor(Date.now()/1000));
 const get=async()=>(await f.call('/api/community/rankings?category=work')).body.rows[0];
 assert.equal((await get()).image_url,'/media/one/cover?artwork=track&v=original-art');
 f.sql.exec("UPDATE tracks SET has_cover=1,cover_version='own-art' WHERE id='solo'");assert.equal((await get()).image_url,'/media/solo/cover?artwork=track&v=own-art');
});
function ui(){
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const c=nicknameContext({URLSearchParams,esc,communityNavigation:()=>'<nav>unchanged navigation</nav>'});vm.runInContext(readFileSync(new URL('../dist/community-v3.js',import.meta.url),'utf8'),c);return c;
}
test('ranking UI canonical links, minimal content, podium counts and errors',async()=>{
 const c=ui(),rows=Array.from({length:21},(_,i)=>({id:String(i),name:'A very long <name>'+i,href:'#artist/'+i,image_url:'/assets/default-avatar.svg',score:987,listeners:456,detail:'secret detail'}));
 const calls=[],read=async path=>{calls.push(path);return {rows:rows.slice(0,20),next_offset:20,from:1,until:2,updated_at:3};};
 const v=await c.communityRankingV3('community/rankings?period=month',read);
 assert.equal(calls[0],'/api/community/rankings?category=aiArtist&workKind=solo&limit=20');assert.doesNotMatch(v.html,/987|456|secret detail|관계 랭킹|월간|<name>/);
 assert.equal((v.html.match(/class="ranking-place /g)||[]).length,3);assert.equal((v.html.match(/class="ranking-row"/g)||[]).length,17);
 assert.match(v.html,/data-ranking-more/);assert.doesNotMatch(v.html,/ranking-info|집계 정보 보기/);
 assert.equal(c.communityRankingOptions('community/rankings?category=relationship').category,'aiArtist');
 assert.equal(c.communityRankingOptions('community/rankings?category=work&workKind=dubbing').category,'dubbing');
 for(const n of [0,1,2]){const html=c.communityRankingResults(rows.slice(0,n));assert.equal((html.match(/class="ranking-place /g)||[]).length,n);if(n===0)assert.match(html,/아직 집계된 순위/);}
 for(const category of ['aiArtist','crew','dubbing'])assert.doesNotMatch((await c.communityRankingV3('community/rankings?category='+category,read)).html,/class="ranking-kinds"/);
 const work=await c.communityRankingV3('community/rankings?category=work',read);assert.match(work.html,/class="ranking-kinds"/);assert.doesNotMatch(work.html,/주간|월간|집계 기간|집계 정보 보기/);
 const error=await c.communityRankingV3('community/rankings',async()=>{throw new Error('offline');});assert.match(error.html,/data-ranking-retry/);assert.doesNotMatch(error.html,/아직 집계된/);
});

test('lifetime ranking reads newly qualified playback and likes without changing the treatment of comments',async t=>{
 const f=await fixture(t),at=Math.floor(Date.now()/1000);
 f.sql.exec("UPDATE tracks SET karaoke_at=1");
 cover(f,'lifetime');
 const rank=async()=>{const r=await f.call('/api/community/rankings?category=cover');assert.equal(r.status,200);return r.body.rows;};
 assert.deepEqual(await rank(),[]);
 assert.equal((await f.call('/api/tracks/lifetime/comments','POST',{body:'검증 댓글'},'other')).status,201);
 assert.equal((await f.call('/api/tracks/lifetime')).body.track.comments,1);
 assert.deepEqual(await rank(),[]);
 f.sql.prepare("INSERT INTO listens(id,track_id,listener,user_id,started,seconds,day,qualified) VALUES('long-ago','lifetime','other','other',?,50,'2025-01-01',1)").run(at-366*86400);
 const [played]=await rank();
 assert.deepEqual([played.listeners,played.completion,played.score],[1,.5,50]);
 assert.equal((await f.call('/api/tracks/lifetime/like','PUT',null,'other')).status,200);
 assert.deepEqual((await rank()).map(r=>[r.reactions,r.score]),[[1,65]]);
 assert.equal((await f.call('/api/tracks/lifetime/like','DELETE',null,'other')).status,200);
 assert.equal((await rank())[0].score,50);
});
