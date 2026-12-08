import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './fixture.mjs';
import {commercialSearchIntent} from '../shared/commercial-use.js';
import {ORIGINAL_UPLOAD_TERMS_VERSION} from '../shared/site-info.js';

const phrases=[
 '상업적 이용 가능','상업적 이용 허용','상업적 사용 가능','상업적 사용 허용',
 '상업용 무료 음악','무료 상업용 음원','무료 BGM','무료 배경음악',
 '영상 제작용 무료 음악','유튜브 무료 음악','광고용 무료 음악','게임용 무료 음악',
 'Free Music for Commercial Use','Free Commercial Music'
];

test('licensing search recognizes the full expressions, including Korean/English spacing and case variants',()=>{
 for(const phrase of phrases){
  for(const text of [phrase,phrase.toUpperCase().replaceAll(' ','')]){
   assert.deepEqual(commercialSearchIntent(text),{q:'',commercial:true},text);
   assert.deepEqual(commercialSearchIntent('  '+text+'   크리스마스 '),{q:'크리스마스',commercial:true},text);
  }
 }
 for(const text of ['무료','무료 발라드','상업적 이용 불가','상업적이용휴가','상업적 사용 금지','상업적 이용 가능 하지 않은 음악']){
  assert.deepEqual(commercialSearchIntent(text),{q:text,commercial:false},text);
 }
 assert.deepEqual(commercialSearchIntent('무료 BGM 크리스마스','0'),{q:'크리스마스',commercial:false});
});

test('upload and owner edit store per-track consent while omission from older apps preserves it',async t=>{
 const {call,sql,drain}=await fixture(t);
 const read=(id,viewer='owner')=>call('/api/studio/tracks/'+id,'GET',undefined,viewer);
 const detail=id=>call('/api/tracks/'+id,'GET',undefined,null);
 const snapshot=(table)=>sql.prepare('SELECT count(*) n FROM '+table).get().n;
 const sideEffects=['activity_notifications','push_outbox','direct_messages','promo_popup_accounts'];
 const initial=sideEffects.map(snapshot);
 const base={title:'새 곡',producer:'QA',artist_id:'artist',genre:'Rock',ai_tool:'AI 사용 안 함',is_ai:false,rights:true,karaoke:true,extension:'wav',bytes:128,lyrics_mode:'no_lyrics'};
 const licensed={...base,title:'새 이용허락 곡',request_id:crypto.randomUUID(),allow_commercial_use:true,upload_consent_version:ORIGINAL_UPLOAD_TERMS_VERSION,promo_consent:false};

 assert.equal((await read('one')).body.profile.allow_commercial_use,false);
 assert.equal((await detail('one')).body.track.allow_commercial_use,false);
 const off=await call('/api/uploads','POST',{...base,promo_consent:true});
 const on=await call('/api/uploads','POST',licensed);
 assert.equal(off.status,201);assert.equal(on.status,201);
 assert.equal((await read(off.body.id)).body.profile.allow_commercial_use,false);
 assert.equal((await read(on.body.id)).body.profile.allow_commercial_use,true);
 const legacyRetry={...licensed};delete legacyRetry.allow_commercial_use;
 assert.equal((await call('/api/uploads','POST',{...legacyRetry,resume:true,expected_revision:0})).status,200);
 assert.equal((await read(on.body.id)).body.profile.allow_commercial_use,true);
 assert.equal((await call('/api/uploads','POST',{...base,allow_commercial_use:'false'})).status,400);

 const path='/api/studio/tracks/one';
 assert.equal((await call(path,'PATCH',{allow_commercial_use:true,expected_revision:0},'other')).status,404);
 assert.equal((await call(path,'PATCH',{allow_commercial_use:1,expected_revision:0})).status,400);
 assert.equal((await call(path,'PATCH',{allow_commercial_use:true,expected_revision:0})).status,200);
 const publicTrack=(await detail('one')).body.track;
 assert.equal(publicTrack.allow_commercial_use,true);
 assert.equal(publicTrack.user_id,'owner');
 assert.equal(publicTrack.artist_id,'artist');
 const peer=await call('/api/dm/'+publicTrack.producer_id,'GET',undefined,'other');
 assert.equal(peer.body.peer.user_id,'owner');
 assert.equal((await read('two')).body.profile.allow_commercial_use,false);
 assert.equal((await call(path,'PUT',{title:'구버전 앱 수정',artist_id:'artist',genre:'Rock',ai_tool:'Suno'})).status,200);
 assert.equal((await read('one')).body.profile.allow_commercial_use,true);
 assert.equal((await call(path,'PUT',{title:'오래된 Android 전체 저장',artist_id:'artist',genre:'Rock',ai_tool:'Suno',allow_commercial_use:false})).status,200);
 assert.equal((await read('one')).body.profile.allow_commercial_use,true);
 assert.equal((await call(path,'PATCH',{title:'다른 편집',expected_revision:3})).status,200);
 assert.equal((await detail('one')).body.track.allow_commercial_use,true);
 assert.equal((await call(path,'PATCH',{allow_commercial_use:false,expected_revision:4})).status,200);
 const disabled=(await detail('one')).body.track;
 assert.equal(disabled.allow_commercial_use,false);
 assert.equal(disabled.karaoke_ready,publicTrack.karaoke_ready);
 assert.deepEqual(sql.prepare('SELECT track_id,promo_consent FROM track_promo_events').all().map(r=>[r.track_id,r.promo_consent]),[[off.body.id,1],[on.body.id,0]]);
 await drain();
 assert.deepEqual(sideEffects.map(snapshot),initial);
});

test('commercial search filters visibility before ranking and pagination and reads revocations immediately',async t=>{
 const {call,sql}=await fixture(t);
 const search=async (params,user=null)=>{
  const response=await call('/api/search?'+new URLSearchParams(params),'GET',undefined,user);
  assert.equal(response.status,200,JSON.stringify(response.body));return response.body;
 };
 const ids=r=>r.tracks.map(x=>x.id);
 sql.exec("UPDATE tracks SET title='크리스마스',karaoke_at=1,allow_commercial_use=CASE WHEN id='two' THEN 0 ELSE 1 END WHERE id IN ('one','two','hidden'); UPDATE tracks SET status='deleted',title='크리스마스',allow_commercial_use=1 WHERE id='three'");
 const insert=sql.prepare("INSERT INTO tracks(id,user_id,artist_id,producer_id,title,genre,genres_json,moods_json,tags,ai_tool,rights_accepted,original_ext,original_bytes,created,status,kind,original_id,allow_commercial_use) VALUES(?,'owner','artist','producer',?,'Rock',?,?,'별빛','Suno',1,'wav',128,?,?,?,?,1)");
 insert.run('cover','크리스마스','[]','[]',50,'published','cover','one');
 insert.run('restricted','크리스마스','[]','[]',60,'removed','original',null);
 for(let i=0;i<102;i++)insert.run('licensed-'+i,'별이 뜬 밤','["달빛 발라드"]','["새벽 산책"]',i+1,'published','original',null);
 const first=await search({type:'all',commercial:'1'});
 const next=await search({type:'all',commercial:'1',offset:100});
 assert.equal(first.tracks.length,100);
 assert.equal(first.has_more,true);assert.equal(next.has_more,false);
 assert.equal(first.counts.tracks,103);assert.equal(new Set([...ids(first),...ids(next)]).size,103);
 assert.deepEqual([first.artists,first.producers,first.playlists],[[],[],[]]);
 for(const alias of phrases)assert.deepEqual(ids(await search({q:alias+' 크리스마스'})),['one'],alias);
 assert.equal((await search({q:'상업적 이용 불가'})).counts.tracks,0);
 assert.equal((await search({q:'무료 BGM 새벽 산책'})).counts.tracks,102);
 assert.equal((await search({q:'Free Commercial Music 달빛 발라드'})).counts.tracks,102);
 assert.equal((await search({q:'무료 BGM 별빛'})).counts.tracks,102);
 assert.deepEqual(ids(await search({q:'무료 BGM 크리스마스',commercial:'0'})),['one','two']);
 assert.deepEqual(ids(await search({q:'크리스마스',type:'covers',commercial:'1'})),['cover']);
 assert.equal((await call('/api/studio/tracks/one','PATCH',{allow_commercial_use:false,expected_revision:0})).status,200);
 assert.deepEqual(ids(await search({q:'무료 BGM 크리스마스'})),[]);
 assert.equal((await search({commercial:'1'})).counts.tracks,102);
});
