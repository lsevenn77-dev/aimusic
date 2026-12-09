import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {fixture} from './fixture.mjs';
import * as links from '../shared/profile-links.js';

const artist='/api/studio/artists/artist',fan='/api/artists/artist/fanpage';
const sharedURL='https://www.instagram.com/aifect/';
const first='M7lc1UVf-VE',second='aqz-KE-bpKQ',third='jNQXAC9IVRw';
const readProfile=async(f,path=artist)=>(await f.call(path)).body.profile;
const draft=(id,title='')=>({id,display_title:title});
const input=(videos=[],featured='')=>({videos,social_links:{instagram:sharedURL},featured_type:featured?'video':'gallery',featured_video_id:featured});
const edit=async(f,showcase,path=artist)=>f.call(path,'PUT',{name:'QA',expected_revision:(await readProfile(f,path)).revision,showcase});
const metadata=(t)=>t.mock.method(globalThis,'fetch',async url=>{
 const id=new URL(new URL(url).searchParams.get('url')).searchParams.get('v');
 return id==='00000000000'?new Response('',{status:403}):Response.json({title:'YouTube '+id,thumbnail_url:'https://i.ytimg.com/vi/'+id+'/hqdefault.jpg'});
});

test('profile URLs restrict service hosts, credentials, redirectors and local sites, and Shorts share their canonical ID',()=>{
 for(const url of ['javascript:alert(1)','data:text/html,abc','http://aifect.co.kr','https://127.0.0.1','https://localhost','https://one.internal','https://[::1]/','https://user:pass@aifect.co.kr'])assert.equal(links.socialURL('website',url),null);
 for(const url of ['https://instagram.com.example.com/a','https://l.instagram.com/?u=wow','https://evil.example/@instagram.com'])assert.equal(links.socialURL('instagram',url),null);
 assert.equal(links.socialURL('facebook','https://www.facebook.com/l.php?u=x'),null);
 assert.equal(links.socialURL('website','https://artist.co.kr/music'),'https://artist.co.kr/music');
 assert.deepEqual(links.socialLinks({}),{});assert.throws(()=>links.socialLinks({tiktok:'https://www.youtube.com/'}));
 for(const url of ['https://www.youtube.com/watch?v='+first,'https://youtu.be/'+first,'https://www.youtube.com/shorts/'+first])assert.equal(links.parseLoungeVideo(url).id,first);
 assert.equal(links.referringService('https://l.instagram.com/w'), 'instagram');
});

test('ordinary member and two artists store independent links, preserve legacy and Android payloads, reject foreign writes',async t=>{
 const f=await fixture(t);
 f.sql.exec("UPDATE artists SET genre='기존 장르',bio='예전 소개';INSERT INTO artist_fan_settings(artist_id,concept,world) VALUES('artist','  기존 콘셉트','기존 세계관  ');INSERT INTO profile_artist_pins VALUES('producer','[\"artist\"]')");
 const saved=await f.call('/api/me/profile','PUT',{name:'제작자',bio:'소개',social_links:{instagram:sharedURL}});
 assert.equal(saved.status,200);
 assert.deepEqual((await f.call('/api/producers/producer','GET',null,'other')).body.profile.social_links,{instagram:sharedURL});
 assert.equal((await f.call('/api/me/profile','PUT',{name:'제작자',bio:'앱 수정'})).status,200);
 assert.deepEqual((await readProfile(f,'/api/me/profile')).social_links,{instagram:sharedURL});
 assert.equal((await edit(f,input())).status,200);
 const created=await f.call('/api/studio/artists','POST',{name:'두번째',introduction:'새 아티스트'});
 assert.equal(created.status,201);
 const secondPath='/api/studio/artists/'+created.body.id,secondInput=input();secondInput.social_links.x='https://x.com/artist';
 const before=await readProfile(f,secondPath);assert.equal(before.showcase.featured_type,'gallery');assert.deepEqual(before.showcase.social_links,{});
 assert.equal((await f.call(secondPath,'PUT',{name:before.name,expected_revision:before.revision,showcase:secondInput})).status,200);
 assert.deepEqual((await f.call(fan)).body.showcase.social_links,{instagram:sharedURL});
 assert.equal((await f.call(artist,'PUT',{name:'앱 이름',bio:'앱 소개',genre:'기존 장르'})).status,200);
 assert.equal((await f.call(artist,'PUT',{name:'새 이름',introduction:'소개 수정'})).status,200);
 const after=await readProfile(f);
 assert.deepEqual([after.genre,after.concept,after.world,after.bio,after.introduction],['기존 장르','  기존 콘셉트','기존 세계관  ','소개 수정','소개 수정']);
 assert.equal((await f.call('/api/producers/producer/pinned-artists')).body.ids[0],'artist');
 assert.equal((await f.call(artist,'PUT',{name:'다른 사용자',showcase:input()},'other')).status,404);
 assert.equal((await f.call(fan+'/youtube?id='+first,'GET',null,'other')).status,403);
 assert.equal((await f.call(fan+'/youtube?id='+first,'GET',null,null)).status,401);
 assert.equal((await f.call('/api/me/profile','PUT',{name:'익명',bio:'',social_links:{}},null)).status,401);
 assert.equal((await f.call('/api/me/profile','PUT',{name:'소유자',bio:'새 값',social_links:{x:'https://example.com/x'}})).status,400);
 assert.equal((await readProfile(f,'/api/me/profile')).name,'제작자');
 assert.equal((await f.call('/api/me/profile','PUT',{name:'제작자',bio:'',social_links:{website:'https://artist.co.kr'}})).status,200);
 assert.equal((await f.call('/api/me/profile','PUT',{name:'제작자',bio:'',social_links:{}})).status,200);
 assert.deepEqual((await readProfile(f,'/api/me/profile')).social_links,{});
 assert.deepEqual((await f.call(fan)).body.showcase.social_links,{instagram:sharedURL});
 assert.equal((await edit(f,{...input(),social_links:{}})).status,200);
 assert.deepEqual((await f.call(fan)).body.showcase.social_links,{});
 assert.deepEqual((await readProfile(f,secondPath)).showcase.social_links,secondInput.social_links);
});

test('metadata is server-sourced and cached; drafts reorder, rename, remove and restore gallery atomically',async t=>{
 const f=await fixture(t),lookup=metadata(t),original=await readProfile(f);
 assert.equal((await f.call(fan+'/youtube?id='+first)).body.video.original_title,'YouTube '+first);
 assert.equal((await f.call(fan+'/youtube?id='+first)).status,200);assert.equal(lookup.mock.callCount(),1);
 assert.equal((await edit(f,input([draft(first),draft(second)],first))).status,200);
 let saved=(await f.call(fan)).body.showcase;assert.equal(saved.videos.length,2);assert.equal(lookup.mock.callCount(),2);
 const registered=saved.videos[0].registered_at;
 assert.equal((await f.call(artist,'PUT',{name:'오래된 설정',expected_revision:original.revision,showcase:input()})).status,409);
 const renamed=[{...draft(second,'새 제목'),original_title:'스푸핑'},draft(first)];
 assert.equal((await edit(f,input(renamed,first))).status,200);
 saved=(await f.call(fan)).body.showcase;
 assert.deepEqual(saved.videos.map(v=>v.id),[second,first]);
 assert.equal(saved.videos[0].display_title,'새 제목');assert.equal(saved.videos[0].original_title,'YouTube '+second);
 assert.equal(saved.videos[1].registered_at,registered);
 assert.equal((await edit(f,input([draft(first),draft(first)]))).status,409);
 assert.equal((await edit(f,input([draft('00000000000')]))).status,422);
 assert.equal((await edit(f,input([draft(first)],third))).status,400);
 assert.deepEqual((await f.call(fan)).body.showcase,saved);
 assert.equal((await edit(f,{...input(renamed,first),featured_type:'gallery'})).status,200);
 assert.equal((await f.call(fan)).body.showcase.featured_video_id,first);
 assert.equal((await edit(f,input([draft(second)],first))).status,200);
 saved=(await f.call(fan)).body.showcase;assert.equal(saved.featured_type,'gallery');assert.equal(saved.featured_video_id,'');
 assert.deepEqual(saved.videos.map(v=>v.id),[second]);
});

test('scoped profile event counts use their own table and leave listening and settlement rows intact',async t=>{
 const f=await fixture(t);metadata(t);assert.equal((await edit(f,input([draft(third)],third))).status,200);
 const count=table=>f.sql.prepare('SELECT count(*) n FROM '+table).get().n;
 const tables=['listens','stream_settlements','payout_statements'],before=tables.map(count);
 const event=(name,detail,viewer=null,kind='artist',id='artist')=>f.call('/api/profile-events','POST',{kind,id,event:name,detail},viewer);
 for(const [name,detail] of [['sns_entry','threads'],['sns_click','instagram'],['featured_video_start',third],['featured_video_autoplay',third],['video_start',third],['music_play','one']])assert.equal((await event(name,detail)).status,200);
 assert.equal((await event('featured_video_autoplay',first)).status,400);
 assert.equal((await event('featured_video_start',first)).status,400);assert.equal((await event('sns_click','x')).status,400);
 assert.equal((await event('follow','','other')).status,400);
 await f.call('/api/artists/artist/follow','PUT',{},'other');assert.equal((await event('follow','','other')).status,200);
 f.sql.exec("UPDATE tracks SET kind='cover',original_id='one' WHERE id='two'");
 assert.equal((await event('cover','two','owner')).status,200);assert.equal((await event('cover','two','other')).status,400);
 assert.equal((await f.call('/api/me/profile','PUT',{name:'제작자',bio:'',social_links:{instagram:sharedURL}})).status,200);
 assert.equal((await event('sns_click','instagram',null,'producer','producer')).status,200);
 assert.equal((await event('video_start',third)).status,200);
 assert.equal(count('profile_event_days'),9);
 for(const name of ['featured_video_start','featured_video_autoplay'])assert.equal(f.sql.prepare('SELECT count FROM profile_event_days WHERE event=?').get(name).count,1);
 assert.equal(f.sql.prepare("SELECT count FROM profile_event_days WHERE event='video_start'").get().count,2);
 assert.deepEqual(tables.map(count),before);
});

test('home renders the latest two, the list uses saved order and the empty profile hides both social and recent video regions',()=>{
 const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
 const c=vm.createContext({esc,AifectProfileLinks:links,location:{hash:''},window:{addEventListener(){}},document:{addEventListener(){}},audio:{addEventListener(){}},artistMusicList:()=>'',icon:()=>'',number:String,portrait:()=>'',followed:()=>false});
 for(const file of ['profile-social','artist-showcase','artist-fanpage'])vm.runInContext(readFileSync('dist/'+file+'.js','utf8'),c);
 const data={profile:{name:'A'},tracks:[],fanpage:{showcase:{social_links:{},videos:[],featured_type:'gallery'}}};
 let html=c.artistFanpageHTML(data,'artist');
 assert.doesNotMatch(html,/최신 영상|class="profile-social-links"|<iframe/);
 assert.match(c.artistFanpageHTML(data,'artist','videos'),/아직 등록된 영상이 없습니다/);
 const list=[first,third,second].map((id,i)=>({id,original_title:id,display_title:'',url:'https://youtu.be/'+id,thumbnail_url:'https://i.ytimg.com/vi/'+id+'/hqdefault.jpg',registered_at:[1,3,2][i]}));
 data.fanpage.showcase={social_links:{instagram:sharedURL},videos:list,featured_type:'video',featured_video_id:first};
 html=c.artistFanpageHTML(data,'artist');assert.doesNotMatch(html,/<iframe/);assert.match(html,/data-gallery-stage hidden/);
 assert.deepEqual([...html.matchAll(/data-youtube-id="([^"]+)" data-video-placement="home"/g)].map(x=>x[1]),[third,second]);
 assert.deepEqual([...c.artistFanpageHTML(data,'artist','videos').matchAll(/data-youtube-id="([^"]+)" data-video-placement="list"/g)].map(x=>x[1]),[first,third,second]);
 assert.doesNotMatch(c.artistFanpageHTML(data,'artist','videos'),/data-manage-artist-videos/);
 assert.match(c.artistFanpageHTML({...data,can_manage:true},'artist','videos'),/data-manage-artist-videos="artist"[^>]*>영상 관리</);
 data.fanpage.showcase.videos=[];
 assert.match(c.artistFanpageHTML({...data,can_manage:true},'artist','videos'),/data-manage-artist-videos="artist"[^>]*>\+ 영상 등록</);
 assert.equal((html.match(/data-social-service=/g)||[]).length,1);
});

test('artist settings show three tabs, two local layout previews and a prefilled URL only in video mode',()=>{
 const c=vm.createContext({esc:s=>String(s??''),icon:()=>'',profileSocialFields:()=>''});
 vm.runInContext(readFileSync('dist/artist-showcase.js','utf8'),c);
 assert.deepEqual([...c.artistSettingsTabList().matchAll(/role="tab"[^>]+>([^<]+)/g)].map(m=>m[1]),['기본 정보','대표 콘텐츠','SNS 링크']);
 const url='https://www.youtube.com/watch?v='+first;
 const stored={featured_video_id:first,videos:[{id:first,url}],social_links:{}};
 for(const mode of ['gallery','video']){
  const html=c.artistMediaEditorHTML({...stored,featured_type:mode});
  assert.equal((html.match(/class="artist-mode-preview" viewBox="0 0 208 116"/g)||[]).length,2);
  assert.match(html,new RegExp('data-feature-mode="'+mode+'" aria-pressed="true"'));
  assert.equal(/data-video-fields hidden/.test(html),mode==='gallery');
  assert.ok(html.includes('data-video-url value="'+url+'"'));
  assert.doesNotMatch(html,/<img|<iframe|영상 등록하기|등록된 영상이 없습니다|data-video-list/);
 }
});
