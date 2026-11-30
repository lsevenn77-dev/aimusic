import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
const origin='http://127.0.0.1:'+Number(process.env.SCENE_PORT||4764);
const {root}=await (await fetch(origin+'/_test-state')).json();
async function call(user,path,method='GET',body,type='application/json'){
 const payload=type==='application/json'?JSON.stringify(body):body;
 const res=await fetch(origin+path,{method,headers:{origin,cookie:'qa_user='+user,'content-type':type},body:payload});
 const data=await res.json();
 assert.ok(res.ok,method+' '+path+' '+res.status+' '+JSON.stringify(data));return data;
}
const files=['rain-street.jpg','summer-road.webp','sea-at-dusk.png'];
const initialCrop={x:.22,y:.7,zoom:1.8}, participantCrop={x:.84,y:.13,zoom:2.4};
const framing=photos=>photos.map(p=>p.crop??null);
async function stage(user){
 return Promise.all(files.map(async name=>{
  const contents=await readFile('sample-small/'+name+'.webp');
  const {id}=await call(user,'/api/listening/photos','PUT',contents,'image/webp');
  return name===files[0]?{id,name,crop:initialCrop}:{id,name};
 }));
}
const images=await stage('other');
const pictureSettings={listening_template:'scene-v1',scene_photos:images};
await call('other','/api/studio/tracks/invitation','PUT',pictureSettings);
const inv=(await call('owner','/api/duets/invitation')).duet.partner;
assert.deepEqual(inv.scene_photos.map(x=>x.name),files);assert.equal(inv.listening_template,'scene-v1');
assert.deepEqual(framing(inv.scene_photos),[initialCrop,null,null]);
const created=await call('owner','/api/covers','POST',{own_voice:true,rights:true,bytes:128,extension:'wav',original_id:'one',publish_as:'duet_complete',cover_mode:'duet',duet_parent_id:'invitation',duet_slot:'second'});
const own=await call('owner','/api/studio/tracks/'+created.id);
assert.equal(own.profile.listening_template,'scene-v1');assert.deepEqual(own.profile.scene_photos.map(x=>x.id),images.map(x=>x.id));
assert.deepEqual(framing(own.profile.scene_photos),[initialCrop,null,null]);
await call('owner','/api/studio/tracks/'+created.id,'PUT',{scene_photos:[images[2],{...images[0],crop:participantCrop}],listening_template:'scene-v1'});
const participant=(await call('owner','/api/studio/tracks/'+created.id)).profile;
assert.deepEqual(participant.scene_photos.map(x=>x.name),[files[2],files[0]]);
assert.deepEqual(framing(participant.scene_photos),[null,participantCrop]);
assert.deepEqual((await call('owner','/api/duets/invitation')).duet.partner.scene_photos.map(x=>x.name),files);
assert.deepEqual(framing((await call('owner','/api/duets/invitation')).duet.partner.scene_photos),[initialCrop,null,null]);
const rootPhotos=await stage('owner');
const project=async(uid,pid)=>(await call(uid,'/api/dubbing/projects/'+pid)).project;
const save=async(uid,pid,photos)=>{const p=await project(uid,pid);return (await call(uid,'/api/dubbing/projects/'+pid+'/listening','PUT',{revision:p.revision,listening_template:'scene-v1',scene_photos:photos})).project;};
await save('owner',root,rootPhotos);
const wav=Buffer.alloc(44+96000);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(48000,24);wav.writeUInt32LE(96000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(wav.length-44,40);
for(let i=0;i<48000;i++)wav.writeInt16LE(Math.round(400*Math.sin(i*.03)),44+2*i);
async function start(actor,role,target){
 const d=await call(actor,'/api/dubbing/casting/'+root+'/start','POST',{id:crypto.randomUUID(),roleId:role,targetId:target});
 return project(actor,d.projectId);
}
async function submit(actor,p,role){
 const url='/api/dubbing/projects/'+p.id+'/recording/'+role;
 await call(actor,url+'/start','POST',{soundId:p.sound.id});
 let rev=1;
 for(const line of p.script.lines.filter(l=>l.roleId===role)){
  await call(actor,url+'/lines/'+line.id+'?revision='+rev+'&take='+crypto.randomUUID(),'PUT',wav,'audio/wav');rev++;
 }
 const result=await call(actor,url+'/submit','POST',{revision:rev,visibility:'public',rightsAccepted:true,licenseVersion:'casting-2026-11-01'});
 return project(actor,result.casting.combinationId);
}
const first=await start('actor2','role_2');assert.equal(first.listening_template,'scene-v1');assert.deepEqual(first.scene_photos.map(x=>x.name),files);
const mid=await submit('actor2',first,'role_2');assert.deepEqual(mid.scene_photos.map(x=>x.name),files);
const second=await start('actor3','role_3',mid.id);assert.deepEqual(second.scene_photos.map(x=>x.name),files);
for(const p of [first,mid,second]) assert.deepEqual(framing(p.scene_photos),[initialCrop,null,null]);
const custom=await save('actor3',second.id,[{...rootPhotos[0],crop:participantCrop},...rootPhotos.slice(1)]);
const complete=await submit('actor3',custom,'role_3');
assert.equal(complete.state,'complete');assert.notEqual(complete.id,mid.id);assert.deepEqual(complete.scene_photos.map(x=>x.name),files);
assert.deepEqual(framing(complete.scene_photos),[participantCrop,null,null]);
for(const [actor,id] of [['owner',root],['actor2',mid.id]])assert.deepEqual(framing((await project(actor,id)).scene_photos),[initialCrop,null,null]);
assert.deepEqual((await project('owner',root)).scene_photos.map(x=>x.name),files);
assert.deepEqual((await project('actor2',mid.id)).scene_photos.map(x=>x.name),files);
for(const x of complete.scene_photos){const media=await fetch(origin+x.url,{headers:{cookie:'qa_user=actor3'}});assert.equal(media.status,200);assert.equal(media.headers.get('content-type'),'image/webp');}
await writeFile('candidate/participation-final.json',JSON.stringify({dubbing:{root,middle:mid.id}}));
