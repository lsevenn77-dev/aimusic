import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './fixture.mjs';

const addEmpty=f=>f.sql.exec("INSERT INTO artists(id,producer_id,name,created) VALUES('empty','producer','삭제 검증',0)");
const confirmation={confirmation:'empty',name:'삭제 검증'};

test('artist deletion requires ownership and confirmation of the current identity',async t=>{
 const f=await fixture(t);addEmpty(f);
 assert.equal((await f.call('/api/studio/artists/empty','DELETE',confirmation,null)).status,401);
 assert.equal((await f.call('/api/studio/artists/empty','DELETE',confirmation,'other')).status,404);
 for(const body of [{},{confirmation:'different',name:'삭제 검증'},{confirmation:'empty',name:'이전 이름'}])
  assert.equal((await f.call('/api/studio/artists/empty','DELETE',body)).status,409);
 assert.equal(f.sql.prepare("SELECT name FROM artists WHERE id='empty'").get().name,'삭제 검증');
});

test('retirement moves every track in one transaction, keeps works, history and gallery rows, and closes the old artist',async t=>{
 const f=await fixture(t);
 f.sql.exec(`INSERT INTO profile_artist_pins VALUES('producer','["artist"]');
  INSERT INTO follows VALUES('other','artist','artist',0);
  INSERT INTO artist_photos VALUES('portrait','artist','img','image/webp',0);
  INSERT INTO artist_fan_posts(id,artist_id,user_id,kind,body,request_id,created) VALUES('post','artist','other','lounge','hello','req',0);
  INSERT INTO likes(user_id,track_id,created) VALUES('other','one',0)`);
 const before=f.sql.prepare('SELECT id,user_id,producer_id,status,original_key,lyrics FROM tracks ORDER BY id').all();
 const p=(await f.call('/api/studio/artists/artist')).body.profile;
 assert.equal(p.track_count,4);
 const body={confirmation:p.id,name:p.name,expected_revision:p.revision,expected_track_count:4};
 const credits=()=>f.sql.prepare('SELECT DISTINCT artist_id FROM tracks').all().map(x=>x.artist_id);
 f.sql.exec("CREATE TRIGGER stop_retirement BEFORE UPDATE OF name ON artists WHEN old.id='artist' BEGIN SELECT RAISE(ABORT,'fixture conflict'); END");
 assert.notEqual((await f.call('/api/studio/artists/artist','DELETE',body)).status,200);
 assert.deepEqual(credits(),['artist']);assert.equal(f.sql.prepare('SELECT count(*) n FROM follows').get().n,1);
 f.sql.exec('DROP TRIGGER stop_retirement');
 assert.equal((await f.call('/api/studio/artists/artist','DELETE',body)).status,200);
 assert.equal(credits().length,1);assert.notEqual(credits()[0],'artist');
 assert.deepEqual(f.sql.prepare('SELECT id,user_id,producer_id,status,original_key,lyrics FROM tracks ORDER BY id').all(),before);
 assert.equal(f.sql.prepare("SELECT name FROM artists WHERE id='artist'").get().name,'');assert.equal(f.sql.prepare("SELECT count(*) n FROM likes").get().n,1);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM artist_photos").get().n,1);assert.equal(f.sql.prepare("SELECT count(*) n FROM artist_fan_posts").get().n,1);
 assert.equal(f.sql.prepare('SELECT ids_json FROM profile_artist_pins').get().ids_json,'[]');assert.equal(f.sql.prepare('SELECT count(*) n FROM follows').get().n,0);
 for(const path of ['/api/artists/artist','/api/artists/artist/fanpage/posts','/api/artists/artist/gallery','/api/artist-preview/artist','/api/studio/artists/artist'])
  assert.equal((await f.call(path)).status,404,path);
 assert.equal((await f.call('/api/tracks/one')).body.track.artist_id,null);
 const next=await f.call('/api/studio/artists','POST',{name:p.name,genre:'Rock'});
 assert.equal(next.status,201);assert.notEqual(next.body.id,p.id);
 assert.equal((await f.call('/api/studio/tracks/artists','PUT',{track_ids:['one','two'],artist_id:next.body.id})).status,200);
 assert.equal((await f.call('/api/tracks/one')).body.track.artist_id,next.body.id);
 assert.equal((await f.call('/api/tracks/three')).body.track.artist_id,null);
});

test('invalid bulk selections, stale edits and stale retirement counts have no partial effect',async t=>{
 const f=await fixture(t);
 const endpoint='/api/studio/tracks/artists',ids=()=>f.sql.prepare("SELECT count(*) n FROM tracks WHERE artist_id='artist'").get().n;
 for(const track_ids of [[],['one','missing'],['one','one']])assert.notEqual((await f.call(endpoint,'PUT',{track_ids,artist_id:'none'})).status,200);
 assert.equal(ids(),4);
 const p=(await f.call('/api/studio/artists/artist')).body.profile;
 assert.equal((await f.call('/api/studio/artists/artist','PUT',{name:'QA',genre:'Rock',introduction:'소개\\n두 줄',concept:'스타일',world:'세계관',expected_revision:p.revision,pins:['artist'],expected_pins:[]})).status,200);
 const updated=(await f.call('/api/studio/artists/artist')).body.profile;
 assert.equal(updated.world,'세계관');assert.equal(updated.introduction,'소개\\n두 줄');assert.equal(updated.bio,updated.introduction);
 assert.equal((await f.call('/api/studio/artists/artist','PUT',{name:'다른 이름',genre:'Rock',expected_revision:p.revision})).status,409);
 assert.equal((await f.call('/api/studio/artists/artist','DELETE',{confirmation:'artist',name:'QA',expected_track_count:0})).status,409);
 assert.equal(ids(),4);
});

test('legacy withdrawn owner cannot expose residual artist and profile media by old links',async t=>{
 const f=await fixture(t);
 f.sql.exec("UPDATE users SET provider='deleted' WHERE id='owner'; UPDATE producers SET image_version='old',banner_version='old' WHERE id='producer'; UPDATE artists SET image_version='old' WHERE id='artist'");
 for(const path of ['/api/artists/artist','/api/artists/artist/gallery','/api/artists/artist/fanpage','/media/artist/artist','/media/producer/producer','/media/banner/producer'])
  assert.equal((await f.call(path,'GET',undefined,'other')).status,404,path);
 assert.equal((await f.call('/api/catalog?section=artists&directory=1','GET',undefined,'other')).body.total,0);
});
