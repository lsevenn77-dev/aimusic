import {fail,json} from './db.js';
import {authenticateMcp,isMcpAdmin} from './admin-mcp-auth.js';
import policy from '../.openai/release-policy.json' with {type:'json'};

const objectKey='admin-backups/database/support-before-20261130-01.aifb';
const project='appgprj_6aa56aec3434819186f9a42d9a557520';
const expires=Date.parse('2026-12-01T06:00:00Z');
const publicKey='MIIBojANBgkqhkiG9w0BAQEFAAOCAY8AMIIBigKCAYEA2tHNUXPvCOB1tC4Df2o7HU2MnkOPi0iXMBOAvrrkw975KPpysMr3EItrx5P4cypvkvPklmNYdWxtc5wPiyovmy9VQCGkIOtmQXlEsoojTQqnNuM0kd4hlbxwwaUSvcFW0BQmYIyj42bkUEZU2GJ/fi4Q0ldntHvF7787xbKtiVYi1MvFtHRaKMfGgEtuD4oP4QLjoqu7M7hlyfXvesBrYaGQbMOwNzpPYfPmol68Ds2HN1tAwchWL0v/SF/MhLaXmbL0bp9GmOzhvo3NYnnCm1jdwQWPujhsJJgxWP8RtBqQTE3nA7DcfP/nS30TWMkwjNSSxgHJQbAkDSIuCAJF5wojVDCApeLGpbi0zzI1DAW4O1KweRImwbXDW+/tA/tleLgwjaUAvvdvl8O2p3pS00FFN/KMgPlzNpVs3r5EPYVBIXHjU+UdzA4RmFLDcJcKOfSdZRbWHZmy6dbxGAqKSPFEIv7xKb/1WgdQWtHT+K2i6C7WcpoI4DS05NgVr4m5AgMBAAE=';
const encoder=new TextEncoder();
const quote=name=>'"'+name.replaceAll('"','""')+'"';
const identifier=/^[A-Za-z_][A-Za-z0-9_]*$/;
const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
const sha=async bytes=>hex(await crypto.subtle.digest('SHA-256',bytes));
const as64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes)));
const catalog='SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY rowid';
const internalName=name=>name.startsWith('_cf_')||name.startsWith('sqlite_')&&name!=='sqlite_sequence';
async function schema(db) {
  const definitions=(await db.prepare(catalog).all()).results
    .filter(row=>!internalName(row.name)&&!internalName(row.tbl_name));
  const tableRows=definitions.filter(row=>row.type==='table');
  if(tableRows.some(row=>!identifier.test(row.name)||/^CREATE\s+VIRTUAL/i.test(row.sql)))throw Error('Unsupported table schema');
  const tableColumns=(await db.prepare("SELECT m.name tbl,p.name col,p.pk pk,p.hidden hidden FROM sqlite_schema m JOIN pragma_table_xinfo(m.name) p WHERE m.type='table' AND m.name NOT GLOB '_cf_*' AND (m.name NOT GLOB 'sqlite_*' OR m.name='sqlite_sequence') ORDER BY m.rowid,p.cid").all()).results;
  const tables=tableRows.map(({name,sql})=>{
    const columns=tableColumns.filter(c=>c.tbl===name&&!c.hidden);
    if(!columns.length)throw Error('No restorable columns');
    const names=columns.map(c=>c.col);
    const rowid=/\bWITHOUT\s+ROWID\b/i.test(sql)?null:['_rowid_','rowid','oid'].find(n=>!names.some(c=>c.toLowerCase()===n));
    if(!rowid&&!columns.some(c=>c.pk))throw Error('No stable row identity');
    return {name,columns:names,rowid:rowid||null,order:rowid?[rowid]:columns.filter(c=>c.pk).sort((a,b)=>a.pk-b.pk).map(c=>c.col)};
  });
  const digest=hex(await crypto.subtle.digest('SHA-256',encoder.encode(JSON.stringify(definitions))));
  return {definitions,tables,digest};
}

function encoded(name) {
  const c=quote(name);
  return `CASE typeof(${c}) WHEN 'null' THEN 'n' WHEN 'text' THEN 't'||${c} WHEN 'integer' THEN 'i'||CAST(${c} AS TEXT) WHEN 'real' THEN 'r'||printf('%!.17g',${c}) ELSE 'b'||hex(${c}) END`;
}
function rowExpression(t){
  const cells=[...(t.rowid?[t.rowid]:[]),...t.columns].map(encoded),arrays=[];
  for(let i=0;i<cells.length;i+=16)arrays.push('json_array('+cells.slice(i,i+16).join(',')+')');
  return arrays.reduce((a,b)=>"rtrim("+a+",']')||','||substr("+b+",2)");
}


async function capture(db){
 const model=await schema(db);
 if(!['users','tracks','track_reports','admin_email_bugs'].every(name=>model.tables.some(t=>t.name===name)))throw Error('Unexpected primary application schema');
 const counts=model.tables.map(t=>'SELECT count(*) AS n FROM '+quote(t.name));
 const data=model.tables.map(t=>'SELECT '+rowExpression(t)+' AS record FROM '+quote(t.name)+' ORDER BY '+t.order.map(quote).join(','));
 // Separate statements stay within D1's compound-SELECT limit, in one read transaction.
 const [definitions,...results]=await db.batch([catalog,...counts,...data].map(sql=>db.prepare(sql)));
 const current=definitions.results.filter(row=>!internalName(row.name)&&!internalName(row.tbl_name));
 if(JSON.stringify(current)!==JSON.stringify(model.definitions))throw Error('Schema changed during backup');
 const records=model.tables.flatMap((t,i)=>{
  const rows=results[model.tables.length+i].results;
  if(rows.length!==results[i].results[0].n)throw Error('Incomplete table capture');
  return rows.map(row=>({t:t.name,record:row.record}));
 });
 const bookmark=db.getBookmark();if(typeof bookmark!=='string'||!bookmark)throw Error('Primary session bookmark unavailable');
 return {captured_at:new Date().toISOString(),model,records,bookmark};
}

const magic=encoder.encode('AIFECTD1');
async function verifyObject(object,key,expectedCompressed){
 const bytes=new Uint8Array(await object.arrayBuffer());
 if(await sha(bytes)!==object.customMetadata?.archive_sha256||bytes.length<13||magic.some((v,i)=>v!==bytes[i]))throw Error('Private archive checksum mismatch');
 const length=new DataView(bytes.buffer).getUint32(8);
 if(length<20||length>8192||bytes.length<=12+length)throw Error('Invalid private archive');
 const headerBytes=bytes.subarray(12,12+length),header=JSON.parse(new TextDecoder().decode(headerBytes));
 if(header.project_id!==project||header.object_key!==objectKey||header.format!==1)throw Error('Private archive identity mismatch');
 if(key){
  const iv=Uint8Array.from(atob(header.iv),c=>c.charCodeAt(0));
  const opened=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:headerBytes},key,bytes.subarray(12+length));
  if(await sha(opened)!==expectedCompressed)throw Error('Private archive decrypt verification failed');
 }
 return {object_key:objectKey,project_id:project,captured_at:header.captured_at,bookmark:header.bookmark,application_tables:header.tables,rows:header.rows,
  archive_bytes:bytes.length,archive_sha256:object.customMetadata.archive_sha256,schema_sha256:header.schema_sha256,compressed_sha256:header.compressed_sha256,
  consistent_read:'single D1 transaction',r2_readback:'verified',cipher:'AES-256-GCM / RSA-OAEP-SHA256'};
}

export async function captureOwnerBackup(env,actor){
 if(!isMcpAdmin(actor))fail(403,'운영 소유자 인증이 필요합니다.');
 return fixedSnapshot(env);
}

const ownerOrigin=new URL(policy.mcp_url).origin;
export function requireBackupSite(req){
 if(new URL(req.url).origin!==ownerOrigin)fail(404,'페이지를 찾을 수 없습니다.');
}
export async function ownerBackupPage(req,env){
 requireBackupSite(req);
 if(req.method==='GET'&&!req.headers.get('oai-authenticated-user-id')){
  return new Response(null,{status:302,headers:{location:'/signin-with-chatgpt?return_to=%2Fadmin%2Foneoff-backup','cache-control':'private, no-store'}});
 }
 const owner=authenticateMcp(req,env);
 if(Date.now()>=expires)fail(410,'일회성 백업 기간이 종료되었습니다.');
 if(req.method==='GET'&&new URL(req.url).searchParams.get('download')==='1'){
  const archive=await env.BUCKET.get(objectKey);
  if(!archive)fail(404,'검증된 백업이 아직 없습니다.');
  return new Response(archive.body,{headers:{'content-type':'application/octet-stream','content-disposition':'attachment; filename="AIFECT-DB-20261130.aifb"','cache-control':'private, no-store','x-content-type-options':'nosniff'}});
 }
 if(req.method==='GET'){
  const nonce=crypto.randomUUID();
  const headers={'set-cookie':'__Host-aifect-backup-csrf='+nonce+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=600','content-type':'text/html; charset=utf-8','cache-control':'private, no-store','referrer-policy':'same-origin','x-robots-tag':'noindex, nofollow','content-security-policy':"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"};
  return new Response('<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AIFECT 운영 DB 백업</title><main><h1>운영 DB 일회성 백업</h1><p>현재 운영 DB의 암호화된 사본을 AIFECT 비공개 저장소에 저장합니다. 완료되면 검증 결과를 확인할 수 있습니다.</p><form method="post"><input type="hidden" name="csrf" value="'+nonce+'"><button type="submit">백업 생성 및 검증</button></form></main></html>',{headers});
 }
 if(req.method!=='POST')fail(405,'지원하지 않는 요청입니다.');
 const origin=req.headers.get('origin');
 const cookie=req.headers.get('cookie')?.match(/(?:^|;\s*)__Host-aifect-backup-csrf=([a-f0-9-]{36})(?:;|$)/)?.[1];
 if((origin&&origin!=='null'&&origin!==ownerOrigin)||!cookie||!req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))fail(403,'AIFECT 소유자 화면에서 실행해 주세요.');
 if(Number(req.headers.get('content-length')||0)>150)fail(400,'백업 화면을 다시 열어 주세요.');
 const input=new URLSearchParams(await req.text());
 if(input.size!==1||input.get('csrf')!==cookie)fail(403,'백업 화면을 다시 열어 주세요.');
 return json(await captureOwnerBackup(env,owner),200,{'set-cookie':'__Host-aifect-backup-csrf=; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'});
}
async function fixedSnapshot(env){
 if(Date.now()>=expires)fail(410,'일회성 백업 기간이 종료되었습니다.');
 if(!env.DB?.withSession||!env.BUCKET)fail(503,'운영 데이터베이스와 비공개 저장소 연결을 확인해 주세요.');
 const existing=await env.BUCKET.get(objectKey);
 if(existing)return verifyObject(existing);
 const payload=await capture(env.DB.withSession('first-primary'));
 const compressed=await new Response(new Blob([JSON.stringify(payload)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
 const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']);
 const recipient=await crypto.subtle.importKey('spki',Uint8Array.from(atob(publicKey),c=>c.charCodeAt(0)),{name:'RSA-OAEP',hash:'SHA-256'},false,['wrapKey']);
 const wrapped=await crypto.subtle.wrapKey('raw',key,recipient,'RSA-OAEP'),iv=crypto.getRandomValues(new Uint8Array(12));
 const compressedHash=await sha(compressed);
 const header=encoder.encode(JSON.stringify({format:1,project_id:project,object_key:objectKey,captured_at:payload.captured_at,bookmark:payload.bookmark,
  tables:payload.model.tables.length,rows:payload.records.length,schema_sha256:payload.model.digest,compressed_sha256:compressedHash,wrapped_key:as64(wrapped),iv:as64(iv)}));
 const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:header},key,compressed);
 const archive=new Uint8Array(12+header.length+encrypted.byteLength);
 archive.set(magic);new DataView(archive.buffer).setUint32(8,header.length);archive.set(header,12);archive.set(new Uint8Array(encrypted),12+header.length);
 const digest=await sha(archive);
 const saved=await env.BUCKET.put(objectKey,archive,{onlyIf:{etagDoesNotMatch:'*'},sha256:digest,
  httpMetadata:{contentType:'application/octet-stream',cacheControl:'private, no-store'},customMetadata:{archive_sha256:digest}});
 const stored=await env.BUCKET.get(objectKey);if(!stored)throw Error('Private object missing after write');
 return verifyObject(stored,saved?key:null,compressedHash);
}
