import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './fixture.mjs';
import {sha256} from '../shared/product-asset-contract.js';

const root='/api/admin/products',dispatch='/api/admin/gift-dispatch';
const key=()=>crypto.randomUUID();
async function setup(t){
 const objects=new Map(),BUCKET={
  async get(k){return objects.has(k)?{body:objects.get(k)}:null;},
  async head(k){return objects.has(k)?{size:objects.get(k).length}:null;}
 };
 const f=await fixture(t,{BUCKET,ADMIN_USER_IDS:'owner,other',AIFECT_PRODUCT_EDITOR_IDS:'owner,other',
  AIFECT_GIFT_DISPATCH_OPERATOR_IDS:'owner'});
 const definition={type:'frame',name:'등록 검수',description:'',eventOnly:false,currency:'G',
  options:{P7D:0,P1M:0,P3M:0},distribution:'grant'};
 const draft=await f.call(root,'POST',{...definition,action:'create',request_id:key()});
 assert.equal(draft.status,201);
 const sku=draft.body.id,id=key(),path=root+'/'+sku,version=path+'/versions/'+id;
 // Isolate the post-upload lifecycle. The separate ZIP suite exercises the image decoder.
 async function stored(role){
  const bytes=new TextEncoder().encode('fixture-'+role);
  objects.set(role,bytes);
  return {key:role,size:bytes.length,sha256:await sha256(bytes)};
 }
 const zip=await stored('package'),files={},manifest={productType:'frame',assetVersion:'1.0.1',
  packageKind:'author',originals:['originals/source.png'],renderMode:'animated',
  renderer:{id:'frame-overlay',version:1},files:[],assets:{}};
 for(const role of ['base','fallback','thumbnail']){
  const file=files[role]={...await stored(role),extension:'webp',width:512,height:512,alpha:true,frames:role==='base'?40:1};
  manifest.assets[role]='assets/'+role+'.webp';
  manifest.files.push({...file,path:manifest.assets[role],bytes:file.size});
 }
 const add=(vid,label,created)=>f.sql.prepare(`INSERT INTO product_asset_versions
  (product_id,id,label,mode,renderer,files,originals,hash,created,package_metadata,upload_sha256,registered_by)
  VALUES(?,?,?,'animated','frame-overlay',?,?,?,?,?,?,?)`).run(sku,vid,label,JSON.stringify(files),
   JSON.stringify({package:zip}),files.base.sha256,created,JSON.stringify({manifest,animation:{layers:['base']}}),
   vid===id?zip.sha256:vid,'owner');
 add(id,'1.0.1',1);
 const {registration,review}=(await f.call(version)).body;
 assert.equal(review.ready,false);
 assert.equal(registration.version_id,id);
 const request={...registration,action:'register_frame',revision:1,profile_checked:true,request_id:key()};
 const send=(overrides={},user)=>f.call(path,'POST',{...request,...overrides},user);
 const detail=async()=>(await f.call(path)).body.product;
 return {...f,path,sku,version,id,send,detail,objects,add,definition};
}

test('registration publishes only the approved free frame, with one audit and no automatic grant or sale',async t=>{
 const f=await setup(t);
 assert.equal((await f.detail()).dispatch_available,false);
 assert.equal((await f.send({action:'activate'})).status,409);
 const approved=await f.send();
 assert.equal(approved.status,200,JSON.stringify(approved.body));
 assert.equal((await f.send()).body.replayed,true);
 assert.equal((await f.send({request_id:key()})).status,409);
 const p=await f.detail();
 assert.equal(p.activeVersion,f.id);
 assert.ok(p.dispatch_available&&!p.sale);
 assert.equal((await f.call('/api/decorations')).body.products.some(v=>v.sku===f.sku),false);
 assert.equal((await f.call(dispatch+'/catalog?id='+f.sku)).body.products[0].grant,true);
 assert.equal((await f.call(f.version)).body.review.ready,false);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM admin_audit WHERE action='product_register_frame'").get().n,1);
 for(const table of ['product_asset_reviews','gift_dispatches','player_inventory'])
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM '+table).get().n,0);
 const draft=await f.call(dispatch+'/preview','POST',{audience:{type:'specific',ids:['other']},origin:'admin',reason:'QA',
  products:[{product_id:f.sku,quantity:1,option:'P7D',revision:p.revision}]});
 assert.equal(draft.status,201,JSON.stringify(draft.body));
 assert.equal((await f.send({action:'edit',...f.definition,distribution:'shop',options:{P7D:100},revision:2,request_id:key()})).status,200);
 assert.equal((await f.detail()).dispatch_available,false);
 assert.equal((await f.call(dispatch+'/'+draft.body.id+'/confirm','POST',{})).status,409);
 assert.equal((await f.send({action:'status',sale:true,grant:false,revision:3,request_id:key()})).status,409);
});

test('a failed check, changed upload, missing image, stale build or editor-only role cannot approve registration',async t=>{
 const f=await setup(t);
 assert.equal((await f.send({},'other')).status,403);
 for(const override of [{version_id:key()},{upload_sha256:'bad'},{profile_checked:false},{build:'old'},{revision:2}]){
  assert.ok([404,409].includes((await f.send(override)).status));
 }
 for(const role of ['base','thumbnail','fallback','package']){
  const saved=f.objects.get(role);
  f.objects.set(role,new Uint8Array(saved.length));
  assert.equal((await f.send()).status,409);f.objects.set(role,saved);
 }
 f.sql.prepare("INSERT INTO product_asset_reviews VALUES(?,?,'desktop','profile','old','{}',0,1)").run(f.sku,f.id);
 assert.equal((await f.send()).status,409);
 assert.equal((await f.detail()).activeVersion,null);
});

test('newer candidates and preview-only ZIPs cannot inherit or race a registration approval',async t=>{
 const f=await setup(t);
 f.add(key(),'1.0.2',2);
 assert.equal((await f.send()).status,409);
 assert.equal((await f.detail()).activeVersion,null);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM product_asset_versions WHERE published_at IS NOT NULL').get().n,0);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM admin_audit WHERE action='product_register_frame'").get().n,0);
 f.sql.prepare("UPDATE product_asset_versions SET package_metadata=json_set(package_metadata,'$.reviewOnly',1) WHERE id=?").run(f.id);
 assert.equal((await f.call(f.version)).body.registration,null);
});
