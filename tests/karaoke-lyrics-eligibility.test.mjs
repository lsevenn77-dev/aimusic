import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {fixture} from './fixture.mjs';
import {liveFixture} from './live-karaoke-fixture.mjs';
import worker from '../server/index.js';
import {hasKaraokeLyrics,KARAOKE_LYRIC_WHITESPACE_CODES} from '../shared/karaoke.js';
import {hasKaraokeLyricsSQL} from '../server/karaoke-eligibility.js';
import {lyricsFields} from '../server/lyrics.js';
import {ORIGINAL_UPLOAD_TERMS_VERSION} from '../shared/site-info.js';

const lyric='[00:01]함께 부르는 가사\n[00:05]다음 소절';

test('SQL and shared eligibility agree on actual text, legacy modes and empty annotation/timestamp cases',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  const check=db.prepare(`SELECT ${hasKaraokeLyricsSQL()} eligible FROM (SELECT ? lyrics_mode,? lyrics) t`);
  const cases=[
   ['',false],[' \r\n\t',false],[String.fromCodePoint(...KARAOKE_LYRIC_WHITESPACE_CODES),false],
   ['[Intro]\n[Chorus]\n[간주 [기타]]',false],['[00:01]\n[00:02.500] [Verse]',false],
   ['[ar:Artist]\n[ti:Title]\n[00:01]',false],['[끝나지 않은 설명',false],
   ['00:01\n00:02.500',false],['[00:01]\n00:02.500',false],['(Intro)\n[00:02](후렴 2)',false],['(Verse 2: repeated) (제 2절)',false],['[00:02](사랑해)',true],['(Bridge) 실제 가사 (Outro)',true],['[x]'.repeat(4000),false],
   ['[]'.repeat(6000),false],[']'.repeat(12000),false],
   ['\0',false],['[00:01]\0',false],['\0숨은 본문',false],
   ['첫 줄\n다음 줄',true],[lyric,true],['[Intro] [00:00]Hello',true],
   ['[설명 [중첩]]\n실제 가사',true],['123',true],['가사\0',true],
   ['[Intro]'.repeat(30)+'뒤쪽 가사',true],['['+'숨은 설명'.repeat(50)+'] 실제 가사',true],
   ['['.repeat(200)+'숨은 설명'+']'.repeat(200),false],[']'.repeat(150)+'실제 가사',true],
   ['1'.repeat(128)+':01',false],['[00:01]'.repeat(30)+'123',true],
   ['[Intro]'.repeat(30)+'\0숨은 본문',false],['[Intro] \\"실제 가사\\"',true]
  ];
  for(const mode of ['none','synced','no_lyrics','later'])for(const [lyrics,actual] of cases){
   const expected=actual&&!['no_lyrics','later'].includes(mode),track={lyrics_mode:mode,lyrics};
   assert.equal(hasKaraokeLyrics(track),expected,JSON.stringify(track));
   assert.equal(Boolean(check.get(mode,lyrics).eligible),expected,'SQL '+JSON.stringify(track));
  }
  // Exercise independently implemented SQL nesting and the JS scanner across
  // escaped strings, unmatched brackets and the 128-character fast-path edge.
  const alphabet=['[',']','a','1',':','.',' ','\n','\0','가','\u200b','"','\\'];let seed=20261130;
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/2**32);
  for(let i=0;i<1000;i++){
   let lyrics='';for(let j=0;j<200;j++)lyrics+=alphabet[Math.floor(random()*alphabet.length)];
   assert.equal(Boolean(check.get('none',lyrics).eligible),hasKaraokeLyrics({lyrics_mode:'none',lyrics}),JSON.stringify(lyrics));
  }
 }finally{db.close();}
});

test('stored lyric input rejects annotation/timestamp-only LRC and canonicalizes real lyrics',()=>{
 for(const lyrics of [' \n\t','[Intro]\n[Chorus]','[00:01]\n[00:02] [간주]','[00:02] (Verse 2)','[00:02] 00:00.000'])
  assert.throws(()=>lyricsFields({lyrics_mode:'synced',lyrics},{duration:20}),e=>e.status===400);
 assert.equal(lyricsFields({lyrics_mode:'synced',lyrics:'[Intro]\n[00:01]함께 [설명]부르는 가사'},{duration:20}).lyrics,'[00:01.000]함께 부르는 가사');
 for(const mode of ['no_lyrics','later'])assert.deepEqual(lyricsFields({lyrics_mode:mode,lyrics:lyric}),{mode,lyrics:''});
});

async function readyFixture(t){
 const files=new Map([['karaoke/one/mr.m4a',new Uint8Array([1,2,3])],['stream/one.m4a',new Uint8Array([4,5,6])]]);
 let reads=0;
 const BUCKET={
  async head(key){return files.has(key)?{size:files.get(key).length}:null;},
  async get(key){reads++;const body=files.get(key);return body?{body,size:body.length}:null;},
  async put(key,body){files.set(key,new Uint8Array(await new Response(body).arrayBuffer()));},
  async delete(){assert.fail('Eligibility must not delete stored media');}
 };
 const f=await fixture(t,{BUCKET}),env={DB:f.DB,BUCKET,TRANSCODER_TOKEN:'local-eligibility-test'};
 f.sql.prepare("UPDATE tracks SET duration=20,karaoke_at=1,lyrics_mode='synced',lyrics=? WHERE id='one'").run(lyric);
 f.sql.exec("INSERT INTO karaoke_jobs(track_id,id,state,mr_ready,words_state,words,created,updated) VALUES('one','ready-job','ready',1,'attention','[]',0,0); UPDATE users SET premium_until=unixepoch()+3600 WHERE id='owner'");
 const setLyrics=(mode,text='')=>f.sql.prepare("UPDATE tracks SET lyrics_mode=?,lyrics=? WHERE id='one'").run(mode,text);
 const raw=(path,{method='GET',body,user='owner',internal=false}={})=>worker.fetch(new Request('https://aifect.test'+path,{
  method,headers:{Origin:'https://aifect.test',...(internal?{Authorization:'Bearer local-eligibility-test'}:user?{Cookie:'aifect_session='+user}:{}),...(body?{'content-length':String(body.length)}:{})},body
 }),env,{waitUntil(){}});
 return {...f,env,files,raw,setLyrics,reads:()=>reads};
}

test('missing lyrics stay listenable but are excluded from karaoke lists, detail, edits and public MR',async t=>{
 const f=await readyFixture(t);
 for(const [mode,text] of [['no_lyrics',lyric],['later',lyric],['none',''],['synced','[00:01] [간주]\n[00:02]'],['synced',' \n\t']]){
  f.setLyrics(mode,text);
  const detail=await f.call('/api/tracks/one');assert.equal(detail.status,200);
  assert.equal(detail.body.track.karaoke_ready,false);assert.equal(Boolean(detail.body.track.accepts_covers),true);
  for(const path of ['/api/karaoke','/api/karaoke?q=one','/api/play/songs','/api/play/songs?q=one','/api/play/latest']){
   const result=await f.call(path);assert.equal(result.status,200,JSON.stringify(result));assert.deepEqual(result.body.tracks,[],path);
  }
  for(const path of ['/api/karaoke/one','/api/karaoke/one/crop','/api/karaoke/one/rerecord'])assert.equal((await f.call(path)).status,404,path);
  const before=f.reads();
  for(const method of ['GET','HEAD'])assert.equal((await f.raw('/media/one/mr?version=legacy',{method})).status,404);
  assert.equal(f.reads(),before,'the public MR gate runs before reading the object');
  assert.equal((await f.raw('/api/studio/tracks/one/karaoke/mr')).status,200,'owner can retain and preview the prepared MR');
  assert.equal((await f.raw('/media/one/stream')).status,200,'ordinary listening remains available');
 }
 assert.equal(f.sql.prepare("SELECT mr_ready FROM karaoke_jobs WHERE track_id='one'").get().mr_ready,1);
 assert.deepEqual([...f.files.keys()],['karaoke/one/mr.m4a','stream/one.m4a']);
});

test('legacy readable lyrics remain singable and later registration restores the retained MR immediately',async t=>{
 const f=await readyFixture(t),mr=f.files.get('karaoke/one/mr.m4a');
 f.setLyrics('none','예전에 저장한 일반 가사');
 assert.equal((await f.call('/api/karaoke/one')).status,200);
 for(const mode of ['later','no_lyrics']){
  f.setLyrics(mode);assert.equal((await f.call('/api/karaoke/one')).status,404);
  const profile=(await f.call('/api/studio/tracks/one')).body.profile;
  const save=await f.call('/api/studio/tracks/one','PUT',{...profile,lyrics_mode:'synced',lyrics:lyric});
  assert.equal(save.status,200,JSON.stringify(save.body));
  assert.equal((await f.call('/api/tracks/one')).body.track.karaoke_ready,true);
  assert.equal((await f.call('/api/karaoke/one')).status,200);
  assert.equal((await f.raw('/media/one/mr')).status,200);
  assert.equal(f.files.get('karaoke/one/mr.m4a'),mr,'the same MR is reused without deleting or replacing it');
 }
 f.sql.exec("UPDATE karaoke_jobs SET mr_ready=0 WHERE track_id='one'");
 assert.equal((await f.call('/api/karaoke/one')).status,404,'valid lyrics alone do not bypass MR readiness');
});

test('no-lyrics uploads and external cover permission remain available, while duet entry is unavailable',async t=>{
 const f=await readyFixture(t);f.setLyrics('no_lyrics');
 const upload=await f.call('/api/uploads','POST',{title:'감상용 연주곡',artist_id:'none',producer:'QA',genre:'Rock',ai_tool:'QA',is_ai:true,extension:'wav',bytes:128,rights:true,karaoke:true,upload_consent_version:ORIGINAL_UPLOAD_TERMS_VERSION,lyrics_mode:'no_lyrics'});
 assert.equal(upload.status,201,JSON.stringify(upload.body));
 const base={original_id:'one',extension:'wav',bytes:128,own_voice:true,rights:true};
 const complete=await f.call('/api/covers','POST',{...base,cover_mode:'solo'},'other');assert.equal(complete.status,201);
 const invite=await f.call('/api/covers','POST',{...base,cover_mode:'duet',collaboration_voice_consent:'collaboration-voice-v1',duet_slot:'first',duet_consent:true},'other');assert.equal(invite.status,201);
 for(const id of [complete.body.id,invite.body.id])f.sql.prepare("UPDATE tracks SET status='published' WHERE id=?").run(id);
 const before=f.sql.prepare("SELECT * FROM tracks WHERE kind='cover' ORDER BY id").all();
 assert.equal((await f.call('/api/tracks/'+complete.body.id)).status,200);
 assert.deepEqual((await f.call('/api/play/works?type=solo')).body.works.map(x=>x.id),[complete.body.id]);
 assert.deepEqual((await f.call('/api/tracks/one/covers?view=all')).body.covers.map(x=>x.id),[complete.body.id]);
 assert.deepEqual((await f.call('/api/tracks/one/covers?view=duet')).body.covers,[]);
 assert.equal((await f.call('/api/tracks/'+invite.body.id)).body.track.duet_joinable,false);
 assert.deepEqual((await f.call('/api/duets')).body.tracks,[]);
 for(const suffix of ['','/instrument','/partner'])assert.equal((await f.raw('/api/duets/'+invite.body.id+suffix)).status,404);
 assert.equal((await f.call('/api/covers','POST',{...base,cover_mode:'duet',collaboration_voice_consent:'collaboration-voice-v1',duet_slot:'second',duet_parent_id:invite.body.id})).status,404);
 assert.deepEqual(f.sql.prepare("SELECT * FROM tracks WHERE kind='cover' ORDER BY id").all(),before);
});

test('owner MR uploads and generation are blocked without lyrics, while catalog audit sees the preserved file',async t=>{
 globalThis.FixedLengthStream??=class{constructor(){const stream=new TransformStream();this.readable=stream.readable;this.writable=stream.writable;}};
 const f=await readyFixture(t);f.setLyrics('no_lyrics');
 const audit=await f.raw('/internal/karaoke/catalog-audit?track_id=one',{internal:true});
 assert.equal(audit.status,200);const track=(await audit.json()).tracks[0];
 assert.equal(track.listed,false);assert.equal(track.action,'no_synced_lyrics');
 assert.equal(track.mr_ready,1);assert.equal(track.mr_bytes,3);
 const upload=await f.raw('/api/studio/tracks/one/karaoke/mr?ext=wav&version=ready-job',{method:'PUT',body:new Uint8Array([7,8,9])});
 assert.equal(upload.status,409,await upload.text());
 assert.deepEqual([...f.files.keys()],['karaoke/one/mr.m4a','stream/one.m4a']);
 assert.equal((await f.call('/api/karaoke/one')).status,404);
 f.sql.exec("UPDATE tracks SET karaoke_at=1,duration=20,lyrics_mode='later' WHERE id='two'");
 assert.equal((await f.call('/api/studio/tracks/two/karaoke','POST',{})).status,409);
 assert.equal(f.sql.prepare("SELECT state FROM karaoke_jobs WHERE track_id='two'").get(),undefined);
});

test('live search and reservations exclude missing lyrics and start rechecks lyrics after a valid reservation',async t=>{
 const f=await liveFixture(t),r=await f.create();
 f.addSong('no-lyrics',{lyrics_mode:'no_lyrics'});f.addSong('later',{lyrics_mode:'later'});
 f.addSong('empty',{lyrics:''});f.addSong('annotations',{lyrics_mode:'synced',lyrics:'[Intro]\n[00:01]'});
 const result=await f.search(r,r.state);assert.equal(result.status,200);
 assert.deepEqual(result.body.tracks.map(x=>x.id),['one']);
 for(const id of ['no-lyrics','later','empty','annotations'])assert.equal((await f.command(r,r.state,'request',{track_id:id})).status,404,id);
 assert.equal((await f.command(r,r.state,'request',{track_id:'one'})).status,200);
 await f.command(r,r.state,'call');await f.command(r,r.state,'accept',{invitation_id:r.room.data.karaoke.active.invitation_id});
 r.room.data.members.owner.pub={ready:true};r.room.data.members.owner.muted=false;
 for(const [mode,text] of [['none',''],['no_lyrics','stale lyric'],['later','stale lyric'],['synced','[00:01] [Intro]']]){
  f.sql.prepare("UPDATE tracks SET lyrics_mode=?,lyrics=? WHERE id='one'").run(mode,text);
  assert.equal((await f.command(r,r.state,'start')).status,409);
  assert.equal(r.room.data.karaoke.phase,'ready');
 }
 f.sql.prepare("UPDATE tracks SET lyrics_mode='synced',lyrics=? WHERE id='one'").run(lyric);
 assert.equal((await f.command(r,r.state,'start')).status,200);
});
