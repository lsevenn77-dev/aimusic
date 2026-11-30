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
  return {prepare:sql=>DB.prepare(sql).bind(),batch:q=>DB.batch(q),getBookmark:()=>'fixture-primary'};
 };
 const objects=new Map();let writes=0;
 const BUCKET={get:async key=>objects.get(key),head:async key=>objects.get(key),
  put:async(key,bytes,options)=>{
   assert.equal(options.onlyIf.etagDoesNotMatch,'*');assert.match(key,/^admin-backups\/database\//);
   if(objects.has(key))return null;
   writes++;objects.set(key,{customMetadata:options.customMetadata,arrayBuffer:async()=>bytes.slice().buffer});return {};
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
 await assert.rejects(ownerBackupPage(new Request(url),env),e=>e.status===401);
 const headers={'oai-authenticated-user-id':'fixture-site-owner'};
 const page=await ownerBackupPage(new Request(url,{headers}),env);
 assert.equal(page.status,200);assert.match(await page.text(),/백업 생성 및 검증/);
 await assert.rejects(ownerBackupPage(new Request(url,{method:'POST',headers}),env),e=>e.status===403);
 const saved=await ownerBackupPage(new Request(url,{method:'POST',headers:{...headers,origin:site}}),env);
 assert.equal((await saved.json()).archive_sha256,receipt.archive_sha256);assert.equal(writes,1);
 obj.arrayBuffer=async()=>Buffer.alloc(80).buffer;
 await assert.rejects(captureOwnerBackup(env,verified),/checksum/);
 t.mock.timers.setTime(new Date('2026-12-02T00:00:00Z').valueOf());
 await assert.rejects(captureOwnerBackup(env,verified),e=>e.status===410);
});
