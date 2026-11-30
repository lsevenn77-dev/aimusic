import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './fixture.mjs';
import {captureOwnerBackup,ownerBackupPage} from '../server/oneoff-support-backup.js';
import {authenticateMcp} from '../server/admin-mcp-auth.js';

test('only the verified Sites owner can capture one encrypted, verified private snapshot',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-11-30T06:00:00Z')});
 const {DB}=await fixture(t);
 DB.withSession=constraint=>{
  assert.equal(constraint,'first-primary');
  return {prepare:sql=>{
   assert.ok(sql.split(/\bUNION(?: ALL)?\b/i).length<=5,'D1 permits five terms per compound SELECT');
   assert.ok(Buffer.byteLength(sql)<=100000);
   return DB.prepare(sql).bind();
  },batch:q=>DB.batch(q),getBookmark:()=>'fixture-primary'};
 };
 const objects=new Map();let writes=0;
 const BUCKET={get:async key=>objects.get(key),head:async key=>objects.get(key),
  put:async(key,bytes,options)=>{
   assert.equal(options.onlyIf.etagDoesNotMatch,'*');assert.match(key,/^admin-backups\/database\//);
   if(objects.has(key))return null;
   writes++;objects.set(key,{customMetadata:options.customMetadata,get body(){return new Blob([bytes]).stream();},arrayBuffer:async()=>bytes.slice().buffer});return {};
  }};
 const env={DB,BUCKET,AIFECT_MCP_ENABLED:'true',AIFECT_MCP_OWNER_ID:'fixture-site-owner'};
 await assert.rejects(captureOwnerBackup(env,{id:'member'}),e=>e.status===403);
 const verified=authenticateMcp(new Request('https://example.test/mcp',{headers:{'oai-authenticated-user-id':'fixture-site-owner'}}),env);
 const receipt=await captureOwnerBackup(env,verified);
 assert.ok(receipt.application_tables>100&&receipt.rows>0);
 assert.equal(receipt.bookmark,'fixture-primary');assert.equal(receipt.r2_readback,'verified');
 const obj=objects.get(receipt.object_key),bytes=Buffer.from(await obj.arrayBuffer());
 assert.equal(bytes.includes(Buffer.from('owner@example.test')),false);
 assert.equal(JSON.stringify(receipt).includes('owner@example.test'),false);
 assert.deepEqual(await captureOwnerBackup(env,verified),receipt);
 const site='https://wavv-music-design-lseve.sassy-auk-0975.chatgpt.site', url=site+'/admin/oneoff-backup';
 assert.match((await ownerBackupPage(new Request(url),env)).headers.get('location'),/^\/signin-with-chatgpt\?return_to=/);
 const headers={'oai-authenticated-user-id':'fixture-site-owner'};
 const download=url+'?download=1';
 await assert.rejects(ownerBackupPage(new Request(download,{headers:{'oai-authenticated-user-id':'different-member'}}),env),e=>e.status===403);
 const attachment=await ownerBackupPage(new Request(download,{headers}),env);
 assert.match(attachment.headers.get('content-disposition'),/attachment/);
 assert.deepEqual(Buffer.from(await attachment.arrayBuffer()),bytes);
 const page=await ownerBackupPage(new Request(url,{headers}),env);
 assert.equal(page.status,200);const html=await page.text();assert.match(html,/백업 생성 및 검증/);
 const token=html.match(/name="csrf" value="([a-f0-9-]{36})"/)[1],cookie=page.headers.get('set-cookie').split(';')[0];
 const submit=(origin,csrf)=>new Request(url,{method:'POST',headers:{...headers,cookie,origin},body:new URLSearchParams({csrf})});
 await assert.rejects(ownerBackupPage(submit('https://other.test',token),env),e=>e.status===403);
 await assert.rejects(ownerBackupPage(submit(site,'mismatch'),env),e=>e.status===403);
 await assert.rejects(ownerBackupPage(new Request(url,{method:'POST',headers}),env),e=>e.status===403);
 const saved=await ownerBackupPage(submit('null',token),env);
 assert.equal((await saved.json()).archive_sha256,receipt.archive_sha256);assert.equal(writes,1);
 obj.arrayBuffer=async()=>Buffer.alloc(80).buffer;
 await assert.rejects(captureOwnerBackup(env,verified),/checksum/);
 t.mock.timers.setTime(new Date('2026-12-02T00:00:00Z').valueOf());
 await assert.rejects(captureOwnerBackup(env,verified),e=>e.status===410);
});
