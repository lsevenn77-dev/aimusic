import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './fixture.mjs';
import worker from '../server/index.js';

const metrics='/api/track-engagement';
test('legacy and new bot comments count once, independently of chart scoring and thread size',async t=>{
 const f=await fixture(t);
 f.sql.exec(`INSERT INTO users(id,email,name,provider,account_type,created) VALUES
  ('ai_000001','bot@service.invalid','Bot','ai_service','ai_bot',1),('retired','retired@example.test','Retired','deleted','human',1);
  INSERT INTO comments(id,track_id,user_id,parent_id,body,created,deleted_at,deleted_by) VALUES
  ('root','one','other',NULL,'member',unixepoch(),0,NULL),
  ('past-bot','one','ai_000001',NULL,'old',1,0,NULL),
  ('bot-reply','one','ai_000001','root','reply',unixepoch(),0,NULL),
  ('hidden','one','other',NULL,'hidden',2,3,'support:moderation'),
  ('deleted','one','ai_000001',NULL,'deleted',2,3,'owner'),
  ('placeholder','one','retired',NULL,'withdrawn',2,3,NULL),
  ('retained-reply','one','other','placeholder','kept',2,0,NULL)`);
 const clean=async path=>(await f.call(path,'GET',undefined,null)).body;
 const catalog=await clean('/api/catalog?section=tracks');
 const chart=await clean('/api/catalog?section=tracks&chart=top&period=all');
 const rank=chart.tracks.find(song=>song.id==='one');
 assert.equal(rank.chart_comments,1);
 assert.equal(rank.comments,4);
 assert.equal(catalog.tracks.find(song=>song.id==='one').comments,4);
 const detail=(await clean('/api/tracks/one')).track;
 assert.equal(detail.comments,4);
 assert.equal(detail.ai_comments,undefined);
 assert.equal((await clean('/api/tracks/one/comments')).comment_count,4);
 assert.deepEqual((await clean(metrics+'?ids=one,one,hidden')).tracks,[{id:'one',likes:0,comments:4}]);
 const insert=f.sql.prepare("INSERT INTO comments(id,track_id,user_id,body,created) VALUES(?,'one','ai_000001','old',1)");
 for(let i=0;i<501;i++)insert.run('old-bot-'+i);
 const thread=await clean('/api/tracks/one/comments');
 assert.equal(thread.comments.length,500);
 assert.equal(thread.comment_count,505);
 const post=await f.call('/api/tracks/one/comments','POST',{body:'new reply',parent_id:'root'},'other');
 assert.equal(post.body.comment_count,506);
 assert.equal((await f.call('/api/comments/'+post.body.id,'DELETE',undefined,'other')).body.comment_count,505);
});

test('SSE sends an initial snapshot then only changes, including bot writes and member reversals',async t=>{
 const f=await fixture(t);
 const response=await worker.fetch(new Request('https://aifect.test'+metrics+'/events?ids=one,two',{
  headers:{Cookie:'aifect_session=owner'}
 }),{DB:f.DB},{waitUntil(p){p.catch(()=>{});}});
 const reader=response.body.getReader(),decoder=new TextDecoder();
 t.after(()=>reader.cancel());
 async function update(){
  for(;;){
   const part=await reader.read();assert.equal(part.done,false);
   const message=decoder.decode(part.value);
   if(message.startsWith('event: change'))return JSON.parse(message.split('\n')[1].slice(6));
  }
 }
 assert.equal((await update()).tracks.length,2);
 await f.call('/api/tracks/one/like','PUT',undefined,'other');
 await f.call('/api/tracks/one/like','PUT',undefined,'other');
 f.sql.exec(`INSERT INTO users(id,email,name,provider,account_type,created) VALUES('ai_000001','bot@service.invalid','Bot','ai_service','ai_bot',1);
             INSERT INTO comments(id,track_id,user_id,body,created) VALUES('bot','one','ai_000001','hello',unixepoch());`);
 assert.deepEqual(await update(),{tracks:[{id:'one',likes:1,comments:1}],removed:[]});
 await f.call('/api/tracks/one/like','DELETE',undefined,'other');
 assert.equal((await f.call('/api/comments/bot','DELETE',undefined,'owner')).status,200);
 assert.deepEqual(await update(),{tracks:[{id:'one',likes:0,comments:0}],removed:[]});
});
