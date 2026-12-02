import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../server/index.js';
import {fixture} from './fixture.mjs';
import {memoryBucket} from './dubbing-fixtures.mjs';

test('member media retry works without cookies only for the authorized session, client and rendition',async t=>{
 const f=await fixture(t),bucket=memoryBucket();
 const env={DB:f.DB,BUCKET:bucket,AUTH_PEPPER:'isolated-playback-transport'};
 await bucket.put('stream/one.m4a',new Uint8Array([1,2,3,4,5,6]));
 const origin='https://aifect.test',ip='192.0.2.1';
 const send=(path,{method='GET',user,body,client=ip,range}={})=>worker.fetch(new Request(origin+path,{method,headers:{
  Origin:origin,'cf-connecting-ip':client,...(user?{Cookie:'aifect_session='+user}:{}),...(range?{Range:range}:{}),
  ...(body?{'Content-Type':'application/json'}:{})
 },body:body&&JSON.stringify(body)}),env,{waitUntil(p){p.catch(()=>{});}});
 const start=await send('/api/playback/one',{method:'POST',user:'other'});
 assert.equal(start.status,200);
 const listen=await start.json(),path='/api/playback/one/transport',body={listen_id:listen.id,rendition:'stream'};
 assert.equal(listen.src,'/media/one/stream');
 assert.equal((await send(listen.src)).status,401);
 assert.equal((await send(path,{method:'POST',body})).status,401);
 assert.equal((await send(path,{method:'POST',body,user:'owner'})).status,404);
 assert.equal((await send(path,{method:'POST',body:{...body,rendition:'premium'},user:'other'})).status,403);
 const grant=await send(path,{method:'POST',body,user:'other'});
 assert.equal(grant.status,200);
 assert.match(grant.headers.get('cache-control'),/no-store/);
 const {src}=await grant.json();
 assert.match(src,/^\/media\/one\/stream\?transport=/);
 const range=await send(src,{range:'bytes=2-4'});
 assert.equal(range.status,206);
 assert.equal(range.headers.get('Content-Range'),'bytes 2-4/6');
 assert.deepEqual([...new Uint8Array(await range.arrayBuffer())],[3,4,5]);
 assert.match(range.headers.get('cache-control'),/no-store/);
 assert.equal((await send(src.replace('/one/','/two/'))).status,401);
 assert.equal((await send(src.replace('/stream?','/premium?'))).status,401);
 assert.equal((await send(src,{client:'192.0.2.2'})).status,401);
 assert.equal((await send(src+'invalid')).status,401);
 assert.equal(f.sql.prepare('SELECT count(*) count FROM listens').get().count,1);
 const deleted=await send('/api/auth/logout',{method:'POST',user:'other'});
 assert.equal(deleted.status,200);
 assert.equal((await send(src,{range:'bytes=2-4'})).status,401);
});
