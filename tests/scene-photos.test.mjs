import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import worker from '../server/index.js';
import {sceneAt,sceneEffects,listeningTemplates} from '../shared/listening.js';
import {castingFixture} from './dubbing-casting-fixtures.mjs';

const sample=name=>readFile(new URL('../dist/assets/listening/v1/'+name+(name==='turntable'?'-1024.webp':'-thumb.webp'),import.meta.url));
async function upload(env,user,name){
 const data=await sample(name);
 const response=await worker.fetch(new Request('https://aifect.test/api/listening/photos',{method:'PUT',
  headers:{origin:'https://aifect.test',cookie:'aifect_session='+user,'content-type':'image/webp','content-length':String(data.length)},body:data}),env,{waitUntil(p){p.catch(()=>{});}});
 assert.equal(response.status,201);
 return {...await response.json(),name:name+'.webp'};
}
test('scene clock is repeatable on seek, wraps the ordered stills and never repeats a consecutive effect',()=>{
 assert.deepEqual(listeningTemplates.map(t=>t.label),['기본','턴테이블','영사기','장면전환']);
 const starts=[0,5.1,9.5,15.3,20,25.4,29.6,35.2,40.3];
 const frames=starts.map(t=>sceneAt(t,3));
 assert.deepEqual(frames.map(f=>f.index),[0,1,2,0,1,2,0,1,2]);
 assert.equal(new Set(frames.slice(0,7).map(f=>f.effect)).size,sceneEffects.length);
 assert.ok(frames.slice(1).every((f,i)=>f.effect!==frames[i].effect));
 assert.equal(sceneAt(5.55,2).progress,.5);assert.equal(sceneAt(5.55,1).progress,1);
 assert.deepEqual(sceneAt(15.3,3),frames[3]);assert.equal(sceneAt(100,0).index,0);
});
test('scene photos save, load, reorder and inherit without sharing mutable work files',async t=>{
 const f=await castingFixture(t),{env,call,sql}=f;
 const a=await upload(env,'other','turntable'),b=await upload(env,'other','projector');
 const crop={x:.18,y:.72,zoom:2.4};a.crop=crop;
 assert.equal((await upload(env,'other','turntable')).id,a.id);
 sql.exec("UPDATE tracks SET karaoke_at=1,duration=20,lyrics='함께 부르는 가사' WHERE id='one'; INSERT INTO karaoke_jobs(track_id,id,state,mr_ready,words,words_state,created,updated) VALUES('one','scene-job','ready',1,'[]','ready',0,0)");
 const body={original_id:'one',extension:'wav',bytes:128,own_voice:true,rights:true};
 const duet={...body,cover_mode:'duet',collaboration_voice_consent:'collaboration-voice-v1',duet_consent:true,listening_template:'scene-v1',scene_photos:[a,b]};
 const create=await call('/api/covers','POST',duet,'other');assert.equal(create.status,201,JSON.stringify(create.body));
 const parent=create.body.id;
 const publish=id=>sql.prepare("UPDATE tracks SET status='published' WHERE id=?").run(id);
 const detail=async id=>(await call('/api/tracks/'+id)).body.track;
 const edit=(id,body,user='other')=>call('/api/studio/tracks/'+id,'PUT',body,user);
 publish(parent);
 const view=await detail(parent);assert.deepEqual(view.scene_photos.map(p=>p.id),[a.id,b.id]);
 const read=async (url,user='')=>worker.fetch(new Request('https://aifect.test'+url,{headers:{cookie:user?'aifect_session='+user:''}}),env,{waitUntil(){}});
 assert.equal((await read(view.scene_photos[0].url)).status,200);
 const inherited=(await call('/api/duets/'+parent)).body.duet.partner;assert.deepEqual(inherited.scene_photos,view.scene_photos);
 assert.deepEqual(inherited.scene_photos[0].crop,crop);
 const child=(await call('/api/covers','POST',{...body,cover_mode:'duet',collaboration_voice_consent:'collaboration-voice-v1',duet_parent_id:parent,duet_part:'female'})).body.id;publish(child);
 const changed=await edit(parent,{scene_photos:[b,a],description:'새 한마디'});assert.equal(changed.status,200);
 assert.deepEqual((await detail(child)).scene_photos.map(p=>p.id),[a.id,b.id]);
 assert.deepEqual((await detail(parent)).scene_photos.map(p=>p.id),[b.id,a.id]);
 assert.equal((await edit(parent,{scene_photos:[{id:a.id,name:a.name}]})).status,200);
 assert.deepEqual((await detail(parent)).scene_photos[0].crop,crop);
 assert.equal((await edit(parent,{scene_photos:[{...a,crop:null},a]})).status,200);
 assert.deepEqual((await detail(parent)).scene_photos.map(p=>p.crop??null),[null,crop]);
 assert.equal((await edit(parent,{scene_photos:[{...a,crop:{...crop,x:2}}]})).status,400);
 assert.deepEqual((await detail(child)).scene_photos[0].crop,crop);
 const otherPhoto=await upload(env,'owner','cover');
 assert.equal((await edit(parent,{scene_photos:[otherPhoto],description:'저장 실패'})).status,409);
 assert.equal((await detail(parent)).description,'새 한마디');
 assert.equal((await edit(parent,{scene_photos:Array(11).fill(a)})).status,400);
 await edit(parent,{scene_photos:[]});
 assert.equal((await read(view.scene_photos[0].url)).status,404);
 const childPhoto=(await detail(child)).scene_photos[0];assert.equal((await read(childPhoto.url)).status,200);
 assert.equal((await edit(parent,{scene_photos:[]},'owner')).status,404);
 const projectPath=id=>'/api/dubbing/projects/'+id;
 const project=async(id,user)=>(await call(projectPath(id),'GET',null,user)).body.project;
 const set=async(id,user,photos)=>{
  const before=await project(id,user);
  const response=await call(projectPath(id)+'/listening','PUT',{revision:before.revision,listening_template:'scene-v1',scene_photos:photos},user);
  assert.equal(response.status,200,JSON.stringify(response.body));return response.body.project;
 };
 await f.base();otherPhoto.crop=crop;await set(f.root,'owner',[otherPhoto]);
 const draft=await f.draft('role_2','actor2');
 const privateProject=await project(draft.pid,'actor2');
 assert.equal(privateProject.scene_photos[0].id,otherPhoto.id);
 assert.equal((await read(privateProject.scene_photos[0].url)).status,404);
 const invite=(await f.submit(draft.pid,'role_2','actor2',draft.rev)).body.casting.combinationId;
 const second=await f.draft('role_3','actor3',invite);
 await set(second.pid,'actor3',[{...otherPhoto,crop:{...crop,x:1}}]);
 const done=(await f.submit(second.pid,'role_3','actor3',second.rev)).body.casting.combinationId;
 assert.notEqual(done,invite);assert.deepEqual((await project(done,'actor3')).scene_photos[0].crop,{...crop,x:1});
 assert.deepEqual((await project(invite,'actor2')).scene_photos[0].crop,crop);
 assert.equal((await project(invite,'actor2')).scene_photos[0].id,otherPhoto.id);
});

