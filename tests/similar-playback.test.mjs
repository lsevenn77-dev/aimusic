import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './fixture.mjs';

test('recommendations exclude unavailable tracks, prefer fresh ones and create no listen before playback',async t=>{
 const bucket={head:async key=>key.includes('/three.')?null:{size:10}};
 const {sql,call}=await fixture(t,{BUCKET:bucket});
 sql.exec(`UPDATE tracks SET duration=50;
  UPDATE tracks SET tags='밤, 위로',moods_json='["comfort"]' WHERE id='one';
  UPDATE tracks SET tags='밤, 위로' WHERE id='two';
  UPDATE tracks SET genre='Pop' WHERE id='three';
  INSERT INTO tracks(id,user_id,artist_id,producer_id,title,genre,ai_tool,rights_accepted,original_ext,original_bytes,created,status,kind,duration,original_id)
  VALUES('cover','owner','artist','producer','Cover','Rock','QA',1,'wav',1,0,'published','cover',50,'one');
  UPDATE tracks SET karaoke_at=1 WHERE id='one';`);
 assert.deepEqual((await call('/api/playback/one/related')).body.next,{id:'two',src:'/media/two/stream'});
 assert.deepEqual((await call('/api/playback/one/related?recent=two','GET',undefined,null)).body.next,{id:'two',src:'/media/two/preview'});
 assert.equal((await call('/api/playback/one/related?exclude=two')).body.next,null);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM listens').get().n,0);
 assert.equal((await call('/api/playback/three?autoplay=1','POST')).status,404);
 assert.equal((await call('/api/playback/hidden?autoplay=1','POST')).status,404);
 assert.equal((await call('/api/playback/cover?autoplay=1','POST')).status,404);
 const live=await call('/api/playback/two?autoplay=1','POST');
 assert.equal(live.body.src,'/media/two/stream');
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM listens WHERE track_id=? AND qualified=0').get('two').n,1);
 sql.exec("INSERT INTO user_blocks(user_id,blocked_id,created) VALUES('other','owner',0)");
 assert.equal((await call('/api/playback/two?autoplay=1','POST',undefined,'other')).status,403);
 assert.equal((await call('/api/playback/two','POST',undefined,'other')).status,200);
});

test('the top twenty score candidates match genre before mood before tags',async t=>{
 const {sql,call}=await fixture(t,{BUCKET:{head:async()=>({size:1})}});
 sql.exec(`UPDATE tracks SET duration=45;
  UPDATE tracks SET moods_json='["comfort"]',tags='밤' WHERE id='one';
  UPDATE tracks SET genre='Pop',moods_json='["comfort"]' WHERE id='two';
  UPDATE tracks SET genre='Pop',tags='밤' WHERE id='three';`);
 const add=sql.prepare(`INSERT INTO tracks(id,user_id,artist_id,producer_id,title,genre,ai_tool,rights_accepted,original_ext,original_bytes,created,status,duration)
  VALUES(?,'owner','artist','producer','Ranked','Rock','QA',1,'wav',1,0,'published',45)`);
 for(let i=0;i<20;i++)add.run('rock-'+i);
 for(let i=0;i<8;i++)assert.match((await call('/api/playback/one/related')).body.next.id,/^rock-/);
 const recent=Array.from({length:20},(_,i)=>'rock-'+i).join(',');
 assert.ok(['two','three'].includes((await call('/api/playback/one/related?recent='+recent)).body.next.id));
});
