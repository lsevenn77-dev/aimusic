import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fixture} from './fixture.mjs';
import {options,sampleScript,memoryBucket} from './dubbing-fixtures.mjs';

const migration=readFileSync(new URL('../drizzle/0139_retire_text_dubbing_catalog.sql',import.meta.url),'utf8');
const reviewed=migration.slice(0,migration.indexOf('INSERT INTO admin_audit'))+'SELECT * FROM reviewed';
const catalog='/api/dubbing/projects', video='/api/video/posts';

async function seed(t){
 const f=await fixture(t,{DUBBING_ENABLED:'true',BUCKET:memoryBucket()}),sql=f.sql;
 const targets=sql.prepare(reviewed).all(),roots=targets.filter(x=>!x.root_id),finals=targets.filter(x=>x.root_id);
 assert.equal(roots.length,8);
 assert.equal(finals.length,3);
 assert.ok(finals.every(x=>roots.some(root=>root.id===x.root_id)&&x.state==='complete'));
 for(const uid of new Set(targets.map(x=>x.owner_id))){
  sql.prepare('INSERT INTO users(id,email,name,created) VALUES(?,?,?,0)').run(uid,uid+'@example.test','actor');
 }
 function add(p,visibility='public'){
  sql.prepare(`INSERT INTO dubbing_projects(id,owner_id,title,options_json,script_json,script_key,creation_hash,state,visibility,
   root_id,role_count,duration,write_token,revision,created,updated)
   VALUES(?,?,'same title',?,?,?,'hash',?,?,?,2,30,'token',?,?,?)`).run(p.id,p.owner_id,JSON.stringify(options),
   JSON.stringify(sampleScript()),p.id,p.state,visibility,p.root_id,p.revision,p.created,p.updated);
  sql.prepare(`INSERT INTO dubbing_sound_jobs(id,project_id,script_key,mode,timeline_json,state,output_key,created,updated)
   VALUES(?,?,?,'basic','{}','ready','bg',0,0)`).run(p.id,p.id,p.id);
  if(p.state==='complete')sql.prepare(`INSERT INTO dubbing_final_jobs(id,project_id,script_key,state,manifest_json,output_key,created,updated)
   VALUES(?,?,?,'ready','{}','voice.m4a',0,0)`).run(p.id,p.id,p.id);
 }
 for(const p of targets)add(p);
 const other=crypto.randomUUID(),draft=crypto.randomUUID(),branch=crypto.randomUUID(),otherFinal=crypto.randomUUID();
 add({...roots[0],id:other});
 add({...finals[0],id:otherFinal,root_id:other});
 add({...roots[0],id:draft,root_id:roots[0].id,owner_id:'owner'},'private');
 add({...roots[0],id:branch,root_id:roots[0].id,owner_id:'other'});
 sql.prepare(`INSERT INTO dubbing_recordings(id,project_id,role_id,user_id,script_key,state,write_token,created,updated)
  VALUES('saved',?,'role_1','owner',?,'submitted','token',0,0)`).run(finals[0].id,finals[0].id);
 sql.exec(`INSERT INTO video_jobs(id,owner,fingerprint,options,state,info,created,updated)
  VALUES('job','owner','hash','{}','ready','{"ms":30000}',0,0)`);
 // The same IDs and titles in video_posts must not be affected.
 for(const [id,kind] of [[roots[0].id,'source'],[finals[0].id,'complete'],[branch,'open']])
  sql.prepare(`INSERT INTO video_posts(id,owner,family,version,job,kind,visibility,title,description,script,created)
   VALUES(?,'owner',?,?,'job',?,'public','same title','','{"roles":[],"lines":[]}',0)`).run(id,roots[0].id,roots[0].id,kind);
 return {...f,roots,finals,other,draft,branch,otherFinal};
}

test('retired scripts leave the room and recruitment lists, preserving recordings, drafts and video works',async t=>{
 const {sql,call,roots,finals,other,draft,branch,otherFinal}=await seed(t);
 const read=async (path,key='projects')=>{
  const r=await call(path);assert.equal(r.status,200,path);
  return r.body[key].map(x=>x.id);
 };
 const snapshot=()=>['video_posts','dubbing_recordings','dubbing_final_jobs','dubbing_sound_jobs']
  .map(table=>sql.prepare('SELECT * FROM '+table+' ORDER BY id').all());
 const preserved=snapshot(),room=id=>video+'/script_'+id,browse='/api/play/works?type=dubbing&tab=latest';
 assert.equal((await read(catalog+'?tab=open')).length,roots.length+1);
 assert.equal((await read(catalog+'?tab=complete')).length,4);
 assert.equal((await read(browse,'works')).length,5);
 assert.equal((await call(room(roots[0].id))).status,200);
 assert.ok((await read('/api/play/participate')).includes(branch));
 sql.exec(migration);
 sql.exec(migration);
 assert.deepEqual(await read(catalog+'?tab=open'),[other]);
 assert.deepEqual(await read('/api/play/participate'),[other]);
 assert.deepEqual(await read(catalog+'?tab=complete'),[otherFinal]);
 for(const p of roots)assert.equal((await call(room(p.id))).status,404);
 for(const p of finals)assert.equal((await call(catalog+'/'+p.id)).status,404);
 assert.equal((await call(room(other))).status,200);
 assert.equal((await call(catalog+'/'+draft)).status,200);
 assert.equal((await call(catalog+'/'+branch,'GET',undefined,'other')).status,200);
 assert.ok((await read(catalog+'?tab=mine')).includes(draft));
 assert.deepEqual((await read(browse,'works')).sort(),[otherFinal,finals[0].id].sort());
 assert.deepEqual(await read(video+'?kind=source','items'),[roots[0].id]);
 assert.deepEqual(await read(video+'?kind=open','items'),[branch]);
 assert.deepEqual(await read(video+'?kind=complete','items'),[finals[0].id]);
 assert.deepEqual(snapshot(),preserved);
 assert.equal(sql.prepare("SELECT count(*) n FROM admin_audit WHERE admin_id='migration:text-dubbing-0139'").get().n,roots.length+3);
 assert.equal(sql.prepare("SELECT count(*) n FROM dubbing_projects WHERE deleted_at>0 AND visibility='private' AND revision=3").get().n,3);
});

test('a changed, private, moved or previously retired project is never overwritten',async t=>{
 const {sql,roots,finals}=await seed(t);
 sql.prepare('UPDATE dubbing_projects SET revision=revision+1 WHERE id=?').run(roots[0].id);
 sql.prepare("UPDATE dubbing_projects SET owner_id='other' WHERE id=?").run(roots[1].id);
 sql.prepare("INSERT INTO admin_audit(id,admin_id,action,target,created) VALUES(?,'old','old','{}',1)").run(roots[2].id+':original-retired');
 sql.prepare("UPDATE dubbing_projects SET visibility='private' WHERE id=?").run(finals[0].id);
 sql.prepare('UPDATE dubbing_projects SET updated=updated+1 WHERE id=?').run(finals[1].id);
 sql.prepare('UPDATE dubbing_projects SET root_id=NULL WHERE id=?').run(finals[2].id);
 const all=()=>sql.prepare('SELECT * FROM dubbing_projects ORDER BY id').all(),before=all();
 sql.exec(migration);
 assert.deepEqual(all(),before);
 assert.equal(sql.prepare("SELECT count(*) n FROM admin_audit WHERE admin_id='migration:text-dubbing-0139'").get().n,roots.length-3);
 assert.equal(sql.prepare('SELECT action FROM admin_audit WHERE id=?').get(roots[2].id+':original-retired').action,'old');
});
