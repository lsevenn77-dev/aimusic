import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../server/index.js';
import {fixture} from './fixture.mjs';
import {hash} from '../server/auth.js';
import {loungeBody,loungeLimits,loungeTeam,loungeReplyOrder} from '../shared/lounge.js';
import {parseLoungeVideo} from '../shared/lounge-content.js';
import {dispatchPush} from '../server/push.js';
import {expireLoungeOriginals} from '../server/lounge-removal.js';
import {exportPKCS8,generateKeyPair} from 'jose';

const api='/api/lounge',support='/api/support/inquiries',admin='/api/admin/support/inquiries';
const creds={ADMIN_USER_IDS:'owner,operator'};
const picture='UklGRhYCAABXRUJQVlA4WAoAAAAgAAAAAwAAAwAASUNDUMgBAAAAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADZWUDggKAAAAHABAJ0BKgQABAABQCYloAJ0AUAAAP72gRFXq8yr/5Sv/jd/uy5hAAA=';
const key=()=>crypto.randomUUID();
const form=(fields={})=>({request_id:key(),title:'첫 음악 이야기',body:'프롬프트 줄바꿈',category:'free',...fields});
const mod=(version,actions,fields={})=>({request_id:key(),version,actions,confirm:true,...(actions.some(a=>['notice','unnotice','pin','unpin','flag','review','dismiss','memo'].includes(a))?{}:{reason:'spam'}),...fields});
const inquiry=(fields={})=>({request_id:key(),category:'suggestion',title:'라운지 제안',body:'내부 문의 본문',...fields});

async function extraMember(f,id){
 f.sql.prepare('INSERT INTO users(id,email,name,created) VALUES(?,?,?,0)').run(id,id+'@example.test',id);
 f.sql.prepare('INSERT INTO sessions(token,user_id,expires) VALUES(?,?,?)').run(await hash(id),id,Math.floor(Date.now()/1000)+600);
}
const get=(requests,path,user=null)=>requests.call(path,'GET',null,user);
async function response(f,path,user=null,method='GET',extraEnv={}){
 return worker.fetch(new Request('https://aifect.test'+path,{method,headers:user?{Cookie:'aifect_session='+user}:{}}),{...creds,DB:f.DB,...extraEnv});
}

test('public board search, paging, announcement authority and ordering',async t=>{
 const f=await fixture(t,creds);
 assert.equal((await f.call(api,'POST',form(),null)).status,401);
 assert.equal((await f.call(api,'POST',form({category:'notice'}),'other')).status,400);
 assert.equal((await f.call('/api/admin/lounge','POST',form(),'other')).status,403);
 const announcement=await f.call('/api/admin/lounge','POST',form({pinned:true,title:'공지 사항'}));
 assert.equal(announcement.status,201,JSON.stringify(announcement.body));
 const earlier=await f.call('/api/admin/lounge','POST',form({pinned:true,title:'이전 공지'}));
 assert.equal(earlier.status,201);
 f.sql.prepare('UPDATE lounge_posts SET created=1 WHERE id=?').run(earlier.body.id);
 const posted=await f.call(api,'POST',form({body:'뮤직 도구 노하우'}));assert.equal(posted.status,201);
 assert.equal((await f.call(api,'POST',form({title:'a'.repeat(121)}))).status,400);
 assert.equal((await f.call(api,'POST',form({body:'   '}))).status,400);
 const byTitle=await get(f,api+'?q='+encodeURIComponent('음악 이야기'));
 assert.deepEqual(byTitle.body.items.map(i=>i.id),[posted.body.id]);
 assert.equal((await get(f,api+'?q='+encodeURIComponent('도구 노하우'))).body.items[0].id,posted.body.id);
 assert.equal((await get(f,api+'?q=QA')).body.items[0].id,posted.body.id);
 for(const [scope,term] of [['title','음악 이야기'],['body','도구 노하우'],['author','QA']]){
  assert.deepEqual((await get(f,api+'?scope='+scope+'&q='+encodeURIComponent(term))).body.items.map(i=>i.id),[posted.body.id]);
 }
 assert.equal((await get(f,api+'?scope=title&q=QA')).body.items.length,0);
 assert.equal((await get(f,api+'?scope=unknown')).status,400);
 assert.deepEqual((await get(f,api+'?mine=1')).body.items,(await get(f,api)).body.items);
 const at=Math.floor(Date.now()/1000);
 for(let i=0;i<26;i++)f.sql.prepare("INSERT INTO lounge_posts(id,user_id,category,title,body,request_hash,created,updated) VALUES(?,'other','music','정렬 검증','내용','fixture',?,?)").run('item-'+i,at-i,at-i);
 const first=await get(f,api+'?sort=popular'),second=await get(f,api+'?sort=popular&page=2');
 const noticeIds=[announcement.body.id,earlier.body.id];
 assert.deepEqual(first.body.items.slice(0,2).map(item=>item.id),noticeIds);
 assert.equal(first.body.items[0].author,loungeTeam.name);
 assert.equal((await get(f,api+'/'+announcement.body.id)).body.post.author,loungeTeam.name);
 assert.equal((await get(f,'/api/admin/lounge?category=notice','owner')).body.items[0].author,loungeTeam.name);
 assert.deepEqual((await get(f,api+'?scope=author&q='+encodeURIComponent(loungeTeam.name))).body.items.map(item=>item.id),noticeIds);
 assert.deepEqual((await get(f,api+'?category=notice')).body.items.map(item=>item.id),noticeIds);
 assert.deepEqual((await get(f,api+'?category=notice&page=2')).body.items,[]);
 assert.equal(first.body.items[0].profile_id,null);
 assert.equal(first.body.items.length,loungeLimits.page+noticeIds.length);
 assert.equal(first.body.more,true);
 assert.equal(second.body.items.length,2);
 assert.equal(second.body.more,false);
 assert.ok(second.body.items.every(item=>item.category!=='notice'&&!first.body.items.some(firstItem=>firstItem.id===item.id)));
 assert.equal((await get(f,api+'?category=music')).body.items.length,25);
 await f.call(api+'/item-12/like','PUT',null,'owner');
 assert.equal((await get(f,api+'?sort=popular')).body.items[2].id,'item-12');
 const unpin=await f.call('/api/admin/lounge/lounge_post/'+announcement.body.id,'POST',mod(1,['unpin'],{note:'고정 종료'}));
 assert.equal(unpin.status,200);
 assert.deepEqual((await get(f,api+'?sort=popular')).body.items.slice(0,2).map(item=>item.id),[earlier.body.id,'item-12']);
 f.sql.exec("DELETE FROM lounge_posts WHERE id IN ('item-24','item-25')");
 const exactlyOnePage=(await get(f,api)).body;
 assert.equal(exactlyOnePage.items.length,loungeLimits.page+noticeIds.length);
 assert.equal(exactlyOnePage.more,false);
});

test('Lounge keeps cumulative views admin-only while counting guest and member visits',async t=>{
 const f=await fixture(t,creds);
 const {id}=(await f.call(api,'POST',form())).body,path=api+'/'+id,staff='/api/admin/lounge';
 const day=Math.floor(Date.now()/86400000);
 f.sql.prepare('INSERT INTO lounge_views(post_id,day,count) VALUES(?,?,?)').run(id,day-1,80);
 const count=user=>f.call(path+'/views','POST',{},user);
 assert.deepEqual((await count('owner')).body,{counted:false});
 for(const user of [null,'other']){
  assert.deepEqual((await count(user)).body,{counted:true});
  assert.deepEqual((await count(user)).body,{counted:false});
  assert.equal((await get(f,staff,user)).status,403);
 }
 await f.call(path+'/like','PUT',null,'other');
 await f.call(path+'/comments','POST',{request_id:key(),body:'검수 댓글'},'other');
 for(const user of [null,'other','owner']){
  const list=(await get(f,api,user)).body,detail=(await get(f,path,user)).body;
  for(const post of [list.items[0],detail.post]){
   assert.equal(Object.hasOwn(post,'views'),false);
   assert.equal(post.likes,1);
   assert.equal(post.comment_count,1);
  }
 }
 assert.equal((await get(f,staff,'owner')).body.items[0].views,82);
 assert.equal(Object.hasOwn((await get(f,staff+'?mode=comments','owner')).body.items[0],'views'),false);
});

test('Lounge closes notice threads and restores stored comments after removing notice status',async t=>{
 const f=await fixture(t,creds);
 await extraMember(f,'operator');
 const notices='/api/admin/lounge',created=await f.call(notices,'POST',form({pinned:true}));
 assert.equal(created.status,201);
 const closed={items:[],more:false,comment_count:0},newNotice=api+'/'+created.body.id;
 for(const user of ['other','operator']){
  assert.equal((await f.call(newNotice+'/comments','POST',{request_id:key(),body:'새 댓글'},user)).status,403);
  assert.deepEqual((await get(f,newNotice+'/comments?manage=1',user)).body,closed);
 }
 assert.equal((await f.call(newNotice+'/like','PUT',null,'other')).body.likes,1);
 assert.equal((await f.call(newNotice+'/like','DELETE',null,'other')).body.likes,0);

 const {id}=(await f.call(api,'POST',form({category:'music'}),'other')).body;
 const path=api+'/'+id,thread=path+'/comments',manage=notices+'/lounge_post/'+id;
 const draft={request_id:key(),body:'기존 회원 댓글'};
 const root=(await f.call(thread,'POST',draft,'owner')).body.id;
 const replies=thread+'?parent='+root,replyInput={request_id:key(),parent_id:root,body:'기존 회원 답글'};
 const reply=(await f.call(thread,'POST',replyInput,'other')).body.id;
 assert.equal((await get(f,thread)).body.items[0].reply_count,1);
 assert.equal((await get(f,replies)).body.items[0].id,reply);
 const inbox=async()=>(await get(f,'/api/notifications?filter=comments','owner')).body.items.find(n=>n.entity_id===reply);
 assert.ok((await inbox()).href.endsWith('?comment='+reply));
 const moderate=(version,action)=>f.call(manage,'POST',mod(version,[action]),'operator');
 assert.equal((await moderate(1,'notice')).status,200);
 assert.equal((await moderate(2,'pin')).status,200);
 assert.equal((await moderate(3,'unpin')).status,200);
 assert.equal((await get(f,manage,'operator')).body.item.notice_from,'music');
 assert.equal((await get(f,path)).body.post.comment_count,0);
 assert.equal((await get(f,api)).body.items.find(p=>p.id===id).comment_count,0);
 for(const user of [null,'other','operator'])for(const url of [thread,replies+'&manage=1']){
  assert.deepEqual((await get(f,url,user)).body,closed);
 }
 assert.equal((await f.call(thread,'POST',draft,'owner')).status,403);
 assert.equal((await f.call(thread,'POST',{...replyInput,request_id:key()},'other')).status,403);
 assert.equal((await f.call(thread+'/'+root,'PATCH',{body:'변경 시도',version:1},'owner')).status,403);
 assert.equal(await inbox(),undefined);
 assert.equal((await get(f,notices+'/lounge_comment/'+root,'operator')).body.item.body,draft.body);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM lounge_comments WHERE post_id=?').get(id).n,2);

 assert.equal((await moderate(4,'unnotice')).status,200);
 assert.equal((await get(f,path)).body.post.category,'music');
 assert.equal((await get(f,thread)).body.comment_count,2);
 assert.equal((await get(f,thread)).body.items[0].body,draft.body);
 assert.equal((await get(f,replies)).body.items[0].body,replyInput.body);
 assert.ok((await inbox()).href.endsWith('?comment='+reply));
 assert.equal((await f.call(thread,'POST',{...replyInput,request_id:key()},'other')).status,201);
 assert.equal((await get(f,thread)).body.comment_count,3);
});

test('Lounge rechecks notice status inside the comment write',async t=>{
 const f=await fixture(t);
 const {id}=(await f.call(api,'POST',form())).body;
 const path=api+'/'+id+'/comments',batch=f.DB.batch;
 f.DB.batch=async statements=>{
  f.sql.prepare("UPDATE lounge_posts SET category='notice' WHERE id=?").run(id);
  return batch(statements);
 };
 assert.equal((await f.call(path,'POST',{request_id:key(),body:'등록 직전 공지 전환'},'other')).status,403);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM lounge_comments WHERE post_id=?').get(id).n,0);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM activity_notifications WHERE target=? AND target_kind='lounge'").get(id).n,0);
});

test('staff edits a Lounge notice in place, preserving public order and engagement',async t=>{
 const f=await fixture(t,creds);
 await extraMember(f,'operator');
 const notices='/api/admin/lounge';
 const original=await f.call(notices,'POST',form({title:'이용 안내',pinned:true,images:[picture],track_id:'one'}));
 const newer=await f.call(notices,'POST',form({title:'새 공지',pinned:true}));
 const regular=await f.call(api,'POST',form({title:'새 일반 글'}),'other');
 for(const result of [original,newer,regular])assert.equal(result.status,201,JSON.stringify(result.body));
 const {id}=original.body,path=api+'/'+id,edit=notices+'/lounge_post/'+id;
 const ids=[id,newer.body.id,regular.body.id];
 for(const [index,postId] of ids.entries())f.sql.prepare('UPDATE lounge_posts SET created=?,updated=? WHERE id=?').run(index+1,index+1,postId);
 f.sql.prepare("INSERT INTO lounge_comments(id,post_id,user_id,body,request_hash,created) VALUES('old-notice-comment',?,'other','기존 댓글','fixture',1)").run(id);
 assert.equal((await f.call(path+'/like','PUT',null,'other')).body.likes,1);
 assert.equal((await f.call(path+'/views','POST',{},null)).body.counted,true);
 const views=async()=>(await get(f,notices,'operator')).body.items.find(item=>item.id===id).views;
 assert.equal(await views(),1);
 const {post:before}=(await get(f,path,'other')).body;
 const comments=(await get(f,path+'/comments','other')).body;
 assert.deepEqual([before.likes,before.comment_count,before.images.length,before.track.id],[1,0,1,'one']);
 const update={request_id:key(),action:'edit',version:before.version,title:'수정된 이용 안내',body:[
  '## [mint] 👋 첫 줄','', '**둘째 줄**','', '- [말머리:music] — 음악과 아티스트',
  '', '## [coral] <b>이용 수칙</b>','', '---','', '## [purple] 음악 소개'
 ].join('\n')};
 assert.equal((await f.call(edit,'POST',update,'other')).status,403);
 assert.equal((await f.call(notices+'/lounge_post/'+regular.body.id,'POST',update,'operator')).status,400);
 assert.equal((await f.call(edit,'POST',{...update,body:' '},'operator')).status,400);
 const attempts=await Promise.all([f.call(edit,'POST',update,'operator'),f.call(edit,'POST',update,'operator')]);
 assert.deepEqual(attempts.map(item=>item.status),[200,200]);
 assert.equal(attempts.filter(item=>item.body.replayed).length,1);
 assert.equal((await f.call(edit,'POST',{...update,request_id:key(),title:'오래된 편집'},'operator')).status,409);
 const {post:after}=(await get(f,path,'other')).body;
 assert.ok(after.updated>before.updated);
 assert.deepEqual(after,{...before,title:update.title,body:update.body,updated:after.updated,version:before.version+1});
 assert.equal(await views(),1);
 assert.deepEqual((await get(f,path+'/comments','other')).body,comments);
 for(const sort of ['new','popular']){
  const listing=await get(f,api+'?sort='+sort);
  assert.deepEqual(listing.body.items.map(item=>item.id),[newer.body.id,id,regular.body.id]);
 }
 const {history}=(await get(f,edit,'operator')).body;
 assert.deepEqual(history.filter(entry=>entry.action==='edit').map(entry=>entry.actor_id),['operator']);
 const regularManage=notices+'/lounge_post/'+regular.body.id;
 assert.equal((await get(f,regularManage,'operator')).body.item.post_number,1);
 assert.equal((await f.call(regularManage,'POST',mod(1,['notice']),'operator')).status,200);
 assert.equal((await f.call(regularManage,'POST',{...update,version:2,request_id:key()},'operator')).status,400);
 assert.equal((await get(f,api+'/'+regular.body.id)).body.post.title,'새 일반 글');
 assert.equal((await f.call(api+'/'+regular.body.id+'/comments','POST',{request_id:key(),body:'회원의 댓글'},'other')).status,403);
 assert.deepEqual((await get(f,api+'/'+regular.body.id+'/comments')).body.items,[]);
 const ASSETS={fetch:async()=>new Response('<html><head><title>App</title><link rel="canonical" href="/"></head><body><main id="main"></main></body></html>')};
 const page=await response(f,'/lounge/'+id,null,'GET',{ASSETS});
 assert.equal(page.status,200);
 const html=await page.text();
 assert.ok(html.includes('https://aifect.co.kr/lounge/'+id));
 assert.match(html,/<strong>둘째 줄<\/strong>/);
 assert.match(html,/<h2 class="lounge-notice-heading" data-tone="mint">👋 첫 줄<\/h2>/);
 assert.match(html,/<h2[^>]* data-tone="coral">&lt;b&gt;이용 수칙&lt;\/b&gt;<\/h2>/);
 assert.match(html,/<h2[^>]* data-tone="purple">음악 소개<\/h2>/);
 assert.match(html,/<span class="lounge-notice-label" data-lounge-category="music">음악 이야기<\/span> — 음악과 아티스트/);
 assert.match(html,/<hr class="lounge-notice-rule">/);
 assert.doesNotMatch(html,/## \[|\[말머리:|<b>이용 수칙/);
 const member=loungeBody(update.body);
 assert.match(member,/## \[mint\]/);
 assert.doesNotMatch(member,/lounge-notice-|<h2|<hr/);
 const unmatched=loungeBody('## [red] 제목\n\n- [말머리:constructor] 설명',{notice:true});
 assert.doesNotMatch(unmatched,/data-tone|data-lounge-category/);
});

test('Lounge follows session validity and scoped crew restrictions',async t=>{
 const f=await fixture(t,creds);
 const post=await f.call(api,'POST',form({images:[picture]})),path=api+'/'+post.body.id;
 assert.equal(post.status,201);
 const image=(await get(f,path)).body.post.images[0];
 f.sql.exec("INSERT INTO crews(id,owner_id,name,created) VALUES('crew','owner','테스트 크루',0); INSERT INTO crew_bans(crew_id,user_id,created) VALUES('crew','other',1)");
 const own=await f.call(api,'POST',form(),'other');
 assert.equal(own.status,201);
 const ownPath=api+'/'+own.body.id,token=await hash('other');
 const operations=[
  [api,'POST',form()], [ownPath,'PATCH',{...form(),version:1}], [ownPath,'DELETE',{version:1}],
  [path+'/comments','POST',{request_id:key(),body:'인증 확인'}], [path+'/like','PUT',null], [path+'/like','DELETE',null],
  ['/api/support/reports','POST',{type:'lounge_post',target_id:post.body.id,reason:'spam',request_id:key()}]
 ];
 for(const endSession of ['UPDATE sessions SET expires=1 WHERE token=?','DELETE FROM sessions WHERE token=?']){
  f.sql.prepare(endSession).run(token);
  assert.equal((await get(f,api,'other')).status,200);
  assert.equal((await get(f,path,'other')).status,200);
  assert.equal((await response(f,path+'/images/'+image,'other','HEAD')).status,200);
  for(const [url,method,body] of operations)assert.equal((await f.call(url,method,body,'other')).status,401,url);
 }
});

test('post, comment and attachment ownership, idempotence, likes and parent visibility',async t=>{
 const f=await fixture(t,creds);
 await extraMember(f,'third');
 assert.equal((await f.call(api,'POST',form({images:['not-a-webp']}))).status,400);
 const post=form({images:[picture]});
 const requests=await Promise.all([f.call(api,'POST',post),f.call(api,'POST',post)]);
 assert.deepEqual(requests.map(x=>x.status).sort(),[200,201]);
 const pid=requests[0].body.id,path=api+'/'+pid;
 assert.equal(requests[1].body.id,pid);
 const separate=await f.call(api,'POST',{...post,request_id:key()});
 assert.equal(separate.status,201);
 assert.notEqual(separate.body.id,pid);
 const published=(await get(f,path)).body.post;
 assert.equal(published.images.length,1);
 assert.equal((await response(f,path+'/images/'+published.images[0])).headers.get('content-type'),'image/webp');
 assert.equal((await f.call(path,'PATCH',{...form(),version:1},'other')).status,403);
 const edit={...form({images:[picture],keep_images:published.images}),version:1};
 assert.deepEqual((await Promise.all([f.call(path,'PATCH',edit),f.call(path,'PATCH',edit)])).map(r=>r.status),[200,200]);
 const revised=(await get(f,path)).body.post;
 assert.equal(revised.id,pid);
 assert.equal(revised.images.length,2);
 assert.equal(revised.version,2);
 assert.equal((await f.call(path+'/like','PUT',null,null)).status,401);
 for(let i=0;i<3;i++)assert.deepEqual((await f.call(path+'/like','PUT',null,'other')).body,{liked:true,likes:1});
 assert.equal((await f.call(path+'/like','DELETE',null,'other')).body.likes,0);
 const comment={request_id:key(),body:'좋은 곡입니다'};
 const pending=await Promise.all([f.call(path+'/comments','POST',comment,'other'),f.call(path+'/comments','POST',comment,'other')]);
 assert.deepEqual(pending.map(r=>r.status).sort(),[200,201]);
 const cid=pending[0].body.id;
 const reply=await f.call(path+'/comments','POST',{request_id:key(),body:'고맙습니다',parent_id:cid},'third');assert.equal(reply.status,201);
 assert.equal((await f.call(path+'/comments','POST',{request_id:key(),body:'깊이 제한',parent_id:reply.body.id},'third')).status,404);
 assert.equal((await f.call(path+'/comments/'+cid,'PATCH',{version:1,body:'수정 권한'})).status,403);
 assert.equal((await f.call(path+'/comments/'+cid,'PATCH',{version:1,body:'수정된 댓글'},'other')).status,200);
 assert.equal((await f.call(path+'/comments/'+cid,'DELETE',{version:2},'other')).status,200);
 const {items}= (await get(f,path+'/comments')).body;
 assert.equal(items[0].deleted,true);
 assert.equal(items[0].body,undefined);
 assert.equal((await get(f,path+'/comments?parent='+cid)).body.items[0].id,reply.body.id);
 f.sql.exec("INSERT INTO user_blocks(user_id,blocked_id,created) VALUES('third','other',1)");
 assert.equal((await get(f,path+'/comments','third')).body.items.length,0);
 assert.equal((await get(f,path+'/comments?parent='+cid,'third')).status,404);
 assert.equal((await f.call(path,'DELETE',{version:2},'other')).status,403);
 assert.equal((await f.call(path,'DELETE',{version:2})).status,200);
 assert.equal((await get(f,path)).status,410);
 assert.equal((await response(f,path+'/images/'+published.images[0])).status,410);
});

test('public originals and completed covers revalidate catalog and block rules before attachment playback',async t=>{
 const f=await fixture(t,creds);
 f.sql.exec("UPDATE tracks SET karaoke_at=1 WHERE id='one'; UPDATE tracks SET kind='cover',original_id='one',cover_mode='solo' WHERE id='two'; UPDATE artists SET name='테스트 앨범 아티스트' WHERE id='artist'");
 const covers=await get(f,api+'/music?kind=cover&q=QA','other');
 assert.deepEqual(covers.body.items.map(x=>x.id),['two']);
 assert.equal((await get(f,api+'/music?q='+encodeURIComponent('앨범 아티스트'),'other')).body.items.some(x=>x.id==='one'),true);
 assert.equal((await f.call(api,'POST',form({track_id:'hidden'}),'other')).status,400);
 const {id}= (await f.call(api,'POST',form({track_id:'two'}),'other')).body;
 assert.equal((await get(f,api+'/'+id+'/music')).body.track.id,'two');
 for(const status of ['hidden','removed','deleted']){
  f.sql.prepare('UPDATE tracks SET status=? WHERE id=?').run(status,'one');
  const post=(await get(f,api+'/'+id)).body.post;
  assert.equal(post.has_music,1);assert.equal(post.track,null);assert.equal(post.track_id,undefined);
  assert.equal((await get(f,api+'/'+id+'/music')).status,404);
 }
 f.sql.exec("UPDATE tracks SET status='published' WHERE id='one'; INSERT INTO user_blocks(user_id,blocked_id,created) VALUES('owner','other',1)");
 assert.equal((await get(f,api+'/'+id,'owner')).status,404);
 assert.equal((await get(f,api+'/music?id=two','other')).status,404);
 f.sql.exec("DELETE FROM user_blocks; UPDATE users SET provider='deleted',name='탈퇴한 회원' WHERE id='other'");
 assert.equal((await get(f,api+'/'+id)).status,404);
 assert.equal((await f.call(api,'POST',form(),'other')).status,401);
});

test('YouTube attachments normalize supported video links to an ID and layout',()=>{
 const id='M7lc1UVf-VE',start='https://www.youtube.com';
 for(const url of [start+'/watch?v='+id+'&t=12s',start+'/embed/'+id,'https://youtu.be/'+id+'?si=shared',
  'https://www.youtube-nocookie.com/embed/'+id,'https://m.youtube.com/watch?v='+id]){
  assert.deepEqual(parseLoungeVideo(url),{id,short:false});
 }
 assert.deepEqual(parseLoungeVideo(start+'/shorts/'+id+'?feature=share'),{id,short:true});
 for(const url of ['https://example.com/watch?v='+id,start+'/playlist?list='+id,start+'/watch?v=invalid',
  'https://www.youtube.com.example.com/watch?v='+id,start+'/watch?v='+id+'&v=aqz-KE-bpKQ']){
  assert.equal(parseLoungeVideo(url),null);
 }
});

test('Lounge video metadata uses only the official endpoint and ignores redirects',async t=>{
 const f=await fixture(t,creds),id='M7lc1UVf-VE',lookup=api+'/youtube?id=';
 const request=t.mock.method(globalThis,'fetch',async (endpoint,options)=>{
  assert.equal(options.redirect,'manual');
  const url=new URL(endpoint);
  assert.equal(url.origin+url.pathname,'https://www.youtube.com/oembed');
  assert.equal(url.searchParams.get('url'),'https://www.youtube.com/watch?v='+id);
  return Response.json({title:'공식 영상 제목',html:'본문에 삽입할 수 없는 메타데이터'});
 });
 assert.equal((await get(f,lookup+'invalid')).status,400);
 assert.equal(request.mock.callCount(),0);
 assert.deepEqual((await get(f,lookup+id)).body,{title:'공식 영상 제목'});
 request.mock.mockImplementationOnce(async()=>new Response(null,{status:302,headers:{location:'https://example.org/metadata'}}));
 assert.deepEqual((await get(f,lookup+id)).body,{title:null});
});

test('rich Lounge posts validate and round-trip ordered blocks, attachments, search and plain text',async t=>{
 const f=await fixture(t,creds);
 f.sql.exec("UPDATE tracks SET karaoke_at=1 WHERE id='one'; UPDATE tracks SET kind='cover',original_id='one',cover_mode='solo' WHERE id='two'");
 const paragraph={type:'paragraph',content:[{type:'text',text:'우리 음악의 <첫 이야기>',marks:[{type:'strong'},{type:'size',attrs:{value:21}},{type:'color',attrs:{value:'#8EDDD2'}}]}]};
 const code={type:'text_block',content:[{type:'text',text:'  가사 첫 줄\n두 번째 줄  '}]};
 const doc=(...content)=>({type:'doc',content});
 const photo=(id,layout)=>({type:'image',attrs:{id,...layout}});
 const music={type:'music',attrs:{id:'one'}},cover={type:'music',attrs:{id:'two'}};
 const video={type:'youtube',attrs:{id:'M7lc1UVf-VE',short:false}};
 const raw={category:'tips',title:'문서 등록',request_id:key(),images:[picture],
  document:doc(paragraph,photo('new:0',{width:62.5,align:'center'}),video,code,music,cover)};
 const submitted=await f.call(api,'POST',raw,'other');
 assert.equal(submitted.status,201,JSON.stringify(submitted.body));
 const {id}=submitted.body,path=api+'/'+id;
 assert.equal((await f.call(api,'POST',raw,'other')).body.replayed,true);
 const {post}= (await get(f,path,'other')).body;
 assert.deepEqual(post.document.content.map(n=>n.type),['paragraph','image','youtube','text_block','music','music']);
 assert.deepEqual(post.document.content[1].attrs,{id:post.images[0],width:62.5,align:'center'});
 assert.equal(post.track.id,'one');
 assert.deepEqual(post.tracks.map(track=>track.id).sort(),['one','two']);
 assert.equal((await get(f,path+'/music/two')).body.track.id,'two');
 assert.equal((await get(f,path+'/music/unattached')).status,404);
 assert.equal(post.body,'우리 음악의 <첫 이야기>\n  가사 첫 줄\n두 번째 줄  ');
 assert.equal((await get(f,api+'?scope=body&q='+encodeURIComponent('가사 첫 줄'))).body.items[0].id,id);
 assert.equal((await get(f,api+'?scope=body&q=text_block')).body.items.length,0);
 assert.equal((await get(f,'/api/admin/lounge?q='+encodeURIComponent('가사 첫 줄'),'owner')).body.items[0].excerpt,post.body);
 assert.equal((await get(f,'/api/admin/lounge/lounge_post/'+id,'owner')).body.item.body,post.body);
 assert.equal((await f.call('/api/support/reports','POST',{request_id:key(),type:'lounge_post',target_id:id,reason:'hate'},'owner')).status,201);
 assert.equal((await get(f,'/api/admin/support/reports/group?kind=lounge_post&target='+id,'owner')).body.original.body,post.body);
 const ASSETS={fetch:async()=>new Response('<html><head><title>앱</title></head><body><main id="main"></main></body></html>')};
 const html=await (await response(f,'/lounge/'+id,null,'GET',{ASSETS})).text();
 assert.match(html,/<strong><span style="font-size:21px"><span style="color:#8EDDD2">우리 음악의 &lt;첫 이야기&gt;<\/span><\/span><\/strong>/);
 assert.match(html,/https:\/\/www.youtube.com\/watch\?v=M7lc1UVf-VE/);
 assert.match(html,/<code>  가사 첫 줄\n두 번째 줄  <\/code>/);
 assert.match(html,/<figure class="lounge-inline-image lounge-sized-image" style="--lounge-image-width:62.5%" data-lounge-align="center">/);
 assert.ok(html.includes('/images/'+post.images[0]));

 f.sql.prepare("UPDATE tracks SET status='hidden' WHERE id='two'").run();
 const unavailable=(await get(f,path,'other')).body.post.document.content[5];
 assert.deepEqual(unavailable.attrs,{id:'',unavailable:1});
 const update={...raw,request_id:key(),version:1,keep_images:post.images,
  document:doc(paragraph,photo('new:0'),unavailable,video,music,code,photo(post.images[0],{width:25,align:'right'}))};
 const edit=await f.call(path,'PATCH',update,'other');
 assert.equal(edit.status,200,JSON.stringify(edit.body));
 const edited=(await get(f,path)).body.post;
 assert.equal(edited.images.length,2);
 assert.equal(edited.images[1],post.images[0]);
 assert.deepEqual(edited.document.content[1].attrs,{id:edited.images[0]});
 assert.deepEqual(edited.document.content.at(-1).attrs,{id:post.images[0],width:25,align:'right'});
 assert.equal(edited.track,null);assert.equal(edited.has_music,1);assert.equal(edited.document.content[2].attrs.id,'');
 assert.equal(edited.document.content[2].attrs.unavailable,0);
 assert.equal((await f.call(path,'PATCH',update,'other')).body.replayed,true);
 assert.equal((await get(f,path+'/music/two')).status,404);
 assert.equal((await get(f,path+'/music/one')).body.track.id,'one');
 assert.equal((await f.call(path,'PATCH',form({version:2}),'other')).status,409);

 f.sql.prepare("UPDATE tracks SET status='published' WHERE id='two'").run();
 const forbidden=[
  doc({type:'blockquote',content:[{type:'paragraph'}]},music),
  doc({...paragraph,content:[{type:'text',text:' \u200b '}]},photo('new:0'),music),
  doc(paragraph,{type:'html',content:[{type:'text',text:'허용하지 않는 블록'}]},photo('new:0'),music),
  doc({type:'paragraph',content:[{type:'text',text:'본문',marks:[{type:'link',attrs:{href:'data:text/plain,link'}}]}]},photo('new:0'),music),
  doc({...paragraph,content:[{type:'text',text:'본문',marks:[{type:'size',attrs:{value:20}}]}]},photo('new:0'),music),
  doc({...paragraph,content:[{type:'text',text:'본문',marks:[{type:'color',attrs:{value:'#000000'}}]}]},photo('new:0'),music),
  doc(paragraph,photo('new:0'),{type:'youtube',attrs:{id:'not-a-real-video',short:true}}),
  doc(paragraph,photo('new:0'),unavailable),
  doc(paragraph,photo('new:0'),photo('new:0'),music),
  doc(paragraph,photo('unknown-photo'),music),
  ...[{width:0},{width:101},{width:'50%'},{align:'justify'},{align:'right" onclick="'}]
   .map(layout=>doc(paragraph,photo('new:0',layout),music)),
  doc(paragraph,photo('new:0'),music,music)
 ];
 for(const document of forbidden){
  const rejected=await f.call(api,'POST',{...raw,document,request_id:key()},'other');
  assert.equal(rejected.status,400,JSON.stringify(document));
 }
 assert.equal(f.sql.prepare('SELECT count(*) n FROM lounge_posts').get().n,1);
});

test('lounge moderation groups unique reporters and suppresses decision notifications',async t=>{
 const f=await fixture(t,creds);
 await extraMember(f,'operator');await extraMember(f,'third');
 const {id}= (await f.call(api,'POST',form())).body;
 const p=api+'/'+id,report='/api/support/reports',reports='/api/admin/support/reports';
 const first={request_id:key(),type:'lounge_post',target_id:id,reason:'hate'};
 const filed=await f.call(report,'POST',first,'other');
 assert.equal(filed.status,201);
 assert.equal((await f.call(report,'POST',{...first,reason:'spam',request_id:key()},'other')).body.duplicate,true);
 assert.equal((await f.call(report,'POST',{...first,reason:'privacy',request_id:key()},'third')).status,201);
 assert.equal((await get(f,p)).status,200);
 const group=(await get(f,reports+'?kind=lounge_post','owner')).body.items[0];
 assert.equal(group.total,2);assert.equal(group.reasons.length,2);
 assert.equal((await get(f,reports+'?kind=lounge_post&reason=hate','owner')).body.items[0].total,1);
 assert.equal((await get(f,reports+'/group?kind=lounge_post&target='+id,'owner')).body.original.body,form().body);
 const result=await f.call(reports+'/decision','POST',{request_id:key(),action:'removed',reports:[{id:filed.body.id,version:1}],note:'운영 검토',confirm:true});
 assert.equal(result.status,409);assert.equal((await get(f,p)).status,200);
 const manage='/api/admin/lounge/lounge_post/'+id;
 const before=(await get(f,'/api/admin/lounge/summary','owner')).body;
 assert.equal(before.pending_reports,2);assert.equal(before.review,1);
 const done=await f.call(manage,'POST',mod(1,['review'],{note:'원문과 문맥 확인'}));
 assert.equal(done.status,200,JSON.stringify(done.body));
 assert.equal((await get(f,p)).status,200);
 const after=(await get(f,'/api/admin/lounge/summary','owner')).body;
 assert.equal(after.pending_reports,0);assert.equal(after.review,0);
 const linked=(await get(f,reports+'/group?kind=lounge_post&target='+id,'owner')).body;
 assert.equal(linked.reports.filter(r=>r.status==='reviewed').length,2);
 assert.ok(linked.history.every(e=>e.moderation_id===done.body.moderation_id));
 assert.deepEqual((await get(f,'/api/notifications','other')).body.items.map(n=>n.kind),['report_received']);
 assert.deepEqual((await get(f,'/api/notifications','owner')).body.items,[]);
 assert.ok((await get(f,'/api/admin/lounge?mode=posts','operator')).body.items.some(row=>row.id===id));
 assert.equal((await get(f,'/api/admin/lounge','other')).status,403);
 assert.equal((await f.call(manage,'POST',mod(2,['hide'],{note:'신고 외 콘텐츠 검토'}))).status,200);
 assert.equal((await get(f,p)).status,404);
 assert.equal((await get(f,report+'/'+filed.body.id,'owner')).status,404);
 assert.equal((await f.call(manage,'POST',mod(3,['restore']))).status,200);
 assert.equal((await get(f,p)).status,200);
 assert.deepEqual(new Set((await get(f,'/api/notifications','owner')).body.items.map(n=>n.kind)),new Set(['lounge_sanction']));
 const another=(await f.call(api,'POST',form(),'other')).body.id;
 await f.call(report,'POST',{...first,target_id:another,request_id:key()},'third');
 assert.equal((await f.call('/api/admin/lounge/lounge_post/'+another,'POST',mod(1,['dismiss']))).status,200);
 assert.equal((await get(f,api+'/'+another)).status,200);
 assert.deepEqual((await get(f,'/api/notifications','other')).body.items.map(n=>n.kind),['report_received']);
});

test('moderation monitoring searches every row, shows review signals and leaves music and creative writing public',async t=>{
 const f=await fixture(t,{...creds,LOUNGE_REVIEW_TERMS:'검토표현',LOUNGE_REVIEW_HOSTS:'review.example'});
 await extraMember(f,'third');
 const insert=async(title,body,user='other')=>(await f.call(api,'POST',form({title,body}),user)).body.id;
 const song=await insert('제작곡 소식','이번 주에 만든 음원과 가사를 소개합니다. [감상](https://music.youtube.com/watch?v=fixture)');
 const prompt=await insert('창작 프롬프트','아래와 같은 문장으로 운율이 살아나는 가사를 써 주세요.','third');
 const risk=await insert('맥락을 확인할 글','검토표현이 있는 문장과 [링크](https://review.example/demo)');
 const a=await insert('반복 후보 원본','두 글에서 반복되는 문장은 운영자가 비교할 수 있습니다.');
 const older=Math.floor(Date.now()/1000)-2;
 f.sql.prepare('UPDATE lounge_posts SET created=?,updated=? WHERE id=?').run(older,older,a);
 const repeat=await insert('반복 후보','두 글에서 반복되는 문장은 운영자가 비교할 수 있습니다.');
 const comment=(await f.call(api+'/'+song+'/comments','POST',{request_id:key(),body:'고유한 댓글 검색 문장'},'other')).body.id;
 const list=(q)=>get(f,'/api/admin/lounge?'+q,'owner');
 const signals=await list('mode=review');
 assert.equal(signals.status,200,JSON.stringify(signals.body));
 const found=signals.body.items.find(x=>x.id===risk);
 assert.ok(found.review_reasons.includes('외부 링크 확인 필요'));
 assert.ok(found.review_reasons.includes('운영 검토 표현 포함'));
 assert.ok(signals.body.items.find(x=>x.id===repeat)?.review_reasons.includes('유사한 내용 반복'));
 for(const id of [song,prompt,risk,repeat])assert.equal((await get(f,api+'/'+id)).status,200);
 assert.ok(!signals.body.items.some(x=>x.id===song||x.id===prompt));
 const search=new URLSearchParams({mode:'comments',search:'comment',q:'고유한 댓글',post:song,reported:'no',state:'public'});
 assert.deepEqual((await list(search)).body.items.map(x=>x.id),[comment]);
 assert.deepEqual((await list('search=post&q='+song)).body.items.map(x=>x.post_id),[song]);
 assert.deepEqual((await list('q='+song)).body.items.map(x=>x.post_id),[song]);
 assert.deepEqual((await list('mode=comments&search=post&q='+song)).body.items.map(x=>x.id),[comment]);
 assert.ok((await list('search=member&q=other')).body.items.some(x=>x.id===song));
 assert.ok((await list('search=author&q=other')).body.items.some(x=>x.id===song));
 assert.deepEqual((await list('from=2026-02-30')).status,400);
 for(let i=0;i<26;i++)f.sql.prepare("INSERT INTO lounge_posts(id,user_id,category,title,body,request_hash,created,updated) VALUES(?,'other','tracks','페이지 테스트','본문','seed',?,?)").run('monitor-'+i,older-i,older-i);
 const pageOne=await list('category=tracks'),pageTwo=await list('category=tracks&offset=25');
 assert.equal(pageOne.body.items.length,25);assert.equal(pageOne.body.more,true);
 assert.equal(pageTwo.body.items.length,1);assert.ok(!pageOne.body.items.some(x=>x.id===pageTwo.body.items[0].id));
 const manage='/api/admin/lounge/lounge_post/'+prompt;
 assert.equal((await f.call(manage,'POST',mod(1,['flag'],{note:'수동으로 원문 검토 요청'}))).status,200);
 assert.ok((await list('review=needed')).body.items.find(x=>x.id===prompt).review_reasons.includes('운영자 검토 지정'));
 assert.equal((await f.call(manage,'POST',mod(2,['review']))).status,200);
 assert.equal((await list('review=reviewed')).body.items[0].id,prompt);
 assert.deepEqual((await get(f,'/api/notifications','other')).body.items,[]);
});

test('combined sanctions roll back with notifications, deduplicate concurrent decisions and protect soft-deleted originals',async t=>{
 const f=await fixture(t,creds);await extraMember(f,'operator');await extraMember(f,'third');
 const {id}=(await f.call(api,'POST',form({title:'보존할 제목',body:'공개 원문 비밀 표식',images:[picture],track_id:'one'}),'other')).body;
 const path=api+'/'+id,manage='/api/admin/lounge/lounge_post/'+id,report='/api/support/reports';
 const img=(await get(f,path)).body.post.images[0],asset=path+'/images/'+img;
 const reply=(await f.call(path+'/comments','POST',{request_id:key(),body:'댓글 원문'},'third')).body.id;
 const complaint=(await f.call(report,'POST',{request_id:key(),type:'lounge_post',target_id:id,reason:'spam',details:'신고 본문 비밀 표식'},'third')).body.id;
 await f.call(path+'/like','PUT',null,'third');await f.call(path+'/views','POST',{},'third');
 assert.equal((await f.call(manage,'POST',mod(1,['delete'],{reason: undefined}))).status,400);
 assert.equal((await f.call(manage,'POST',mod(1,['delete'],{confirm:false}))).status,400);
 assert.equal((await f.call(manage,'POST',mod(1,['delete']),'third')).status,403);
 f.sql.exec("CREATE TRIGGER fail_notice BEFORE INSERT ON activity_notifications WHEN new.kind='lounge_sanction' BEGIN SELECT RAISE(ABORT,'test notification insert failure'); END");
 const command=mod(1,['delete','restrict'],{scope:'both',ends_at:Math.floor(Date.now()/1000)+86400,public_note:'회원용 상세 안내',note:'운영자 내부 메모 비밀 표식'});
 assert.equal((await f.call(manage,'POST',command)).status,500);
 assert.equal((await get(f,path)).status,200);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM lounge_moderation').get().n,0);
 f.sql.exec('DROP TRIGGER fail_notice');
 const competing={...command,request_id:key()};
 const applied=await Promise.all([f.call(manage,'POST',command),f.call(manage,'POST',competing,'operator')]);
 assert.deepEqual(applied.map(r=>r.status).sort(),[200,409]);
 const appliedIndex=applied.findIndex(r=>r.status===200),moderationId=applied[appliedIndex].body.moderation_id;
 assert.equal((await f.call(manage,'POST',appliedIndex?competing:command,appliedIndex?'operator':'owner')).body.replayed,true);
 assert.equal((await get(f,path)).status,410);
 assert.equal((await get(f,path,'other')).status,410);
 assert.equal((await response(f,asset,'third','HEAD')).status,410);
 assert.equal((await get(f,path+'/comments')).status,410);
 assert.equal((await get(f,api+'?q='+encodeURIComponent('보존할 제목'))).body.items.length,0);
 const staffImage=await response(f,manage+'/images/'+img,'operator','HEAD');
 assert.equal(staffImage.status,200);assert.match(staffImage.headers.get('cache-control'),/no-store/);
 const staff=await get(f,manage,'operator');assert.equal(staff.body.item.body,'공개 원문 비밀 표식');assert.equal(staff.body.track.id,'one');
 assert.equal(staff.body.history[0].note,'운영자 내부 메모 비밀 표식');
 assert.equal((await get(f,report+'/'+complaint,'other')).status,404);
 assert.equal((await get(f,report+'/'+complaint,'third')).body.report.status,'processed');
 const notices=(await get(f,'/api/notifications','other')).body.items.filter(n=>n.target_kind==='lounge_sanction');
 assert.equal(notices.length,1);assert.equal(notices[0].target,moderationId);assert.match(notices[0].href,/sanction=/);
 const information=api+'/sanctions/'+moderationId;
 assert.equal((await get(f,information,'third')).status,404);
 assert.equal((await get(f,information)).status,401);
 const record=await get(f,information,'other');
 assert.deepEqual(record.body.actions,['delete','restrict']);assert.equal(record.body.title,'보존할 제목');assert.equal(record.body.content_status,'deleted');
 assert.equal(record.body.restriction_status,'active');
 assert.doesNotMatch(JSON.stringify([record.body,notices]),/비밀 표식|reporter|actor_id|request_hash/);
 assert.equal((await f.call(api,'POST',form(),'other')).status,403);
 assert.equal((await f.call(path,'PATCH',form({version:2}),'other')).status,410);
 assert.equal((await f.call(manage,'POST',mod(2,['restore']))).status,200);
 assert.equal((await get(f,path)).body.post.track.id,'one');
 assert.equal((await get(f,path)).body.post.likes,1);
 assert.equal((await get(f,'/api/admin/lounge','operator')).body.items.find(item=>item.id===id).views,1);
 assert.equal((await get(f,path+'/comments')).body.items[0].id,reply);
 assert.equal((await f.call(path,'PATCH',form({version:3}),'other')).status,403);
 assert.equal((await f.call(path+'/comments','POST',{request_id:key(),body:'제한 확인',parent_id:reply},'other')).status,403);
 const member='/api/admin/lounge/member/other';
 assert.equal((await get(f,member,'third')).status,403);
 assert.equal((await get(f,member,'operator')).body.counts.deleted,1);
 assert.equal((await f.call(member,'POST',mod(undefined,['release'],{release_id:moderationId}))).status,200);
 assert.equal((await get(f,information,'other')).body.restriction_status,'released');
 assert.equal((await f.call(path,'PATCH',form({version:3}),'other')).status,200);
 assert.equal((await f.call(path+'/comments','POST',{request_id:key(),body:'해제된 답글',parent_id:reply},'other')).status,201);
 assert.equal((await f.call(member,'POST',mod(undefined,['release'],{release_id:moderationId}))).status,409);
});

test('cancelling guidance preserves the original record and any paired writing restriction',async t=>{
 const f=await fixture(t,creds);await extraMember(f,'operator');await extraMember(f,'third');
 const post=(await f.call(api,'POST',form(),'other')).body.id;
 const manage='/api/admin/lounge/lounge_post/'+post,member='/api/admin/lounge/member/other';
 const combined=await f.call(manage,'POST',mod(1,['warn','advise','restrict'],{scope:'post',ends_at:0}));
 assert.equal(combined.status,200);
 const id=combined.body.moderation_id,details=api+'/sanctions/'+id;
 const cancel=mod(undefined,['cancel'],{cancel_id:id,reason:'correction',note:'검토 오류 정정'});
 assert.equal((await f.call(member,'POST',cancel,'third')).status,403);
 assert.equal((await f.call('/api/admin/lounge/member/third','POST',cancel)).status,409);
 const competing={...cancel,request_id:key()};
 const results=await Promise.all([f.call(member,'POST',cancel),f.call(member,'POST',competing,'operator')]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 const first=results[0].status===200,record=results.find(r=>r.status===200).body.moderation_id;
 assert.equal((await f.call(member,'POST',first?cancel:competing,first?'owner':'operator')).body.replayed,true);
 const history=(await get(f,member,'owner')).body;
 assert.equal(history.counts.warnings,0);assert.equal(history.counts.advice,0);
 assert.deepEqual(history.items.find(x=>x.id===record).before_state.guidance,['advise','warn']);
 assert.deepEqual(history.items.find(x=>x.id===id).actions,['advise','restrict','warn']);
 const memberView=(await get(f,details,'other')).body;
 assert.equal(memberView.guidance_cancelled,1);assert.equal(memberView.restriction_status,'active');
 assert.equal((await get(f,api+'/sanctions/'+record,'third')).status,404);
 assert.doesNotMatch(JSON.stringify((await get(f,api+'/sanctions/'+record,'other')).body),/검토 오류 정정/);
 assert.deepEqual((await get(f,'/api/notifications','other')).body.items.map(n=>n.target).sort(),[id,record].sort());
 assert.equal((await f.call(api,'POST',form(),'other')).status,403);
 assert.equal((await f.call(member,'POST',mod(undefined,['release'],{release_id:id}))).status,200);
 assert.equal((await f.call(manage,'POST',mod(2,['warn']))).status,200);
});

test('comment and post restrictions expire independently, and whole-service restrictions require a separate grant',async t=>{
 const f=await fixture(t,{...creds,LOUNGE_SERVICE_ADMIN_IDS:'operator'});await extraMember(f,'operator');await extraMember(f,'third');
 const {id}=(await f.call(api,'POST',form(),'other')).body,path=api+'/'+id,member='/api/admin/lounge/member/other';
 const parent=(await f.call(path+'/comments','POST',{request_id:key(),body:'댓글 원문'},'owner')).body.id;
 const child=(await f.call(path+'/comments','POST',{request_id:key(),body:'답글 원문',parent_id:parent},'other')).body.id;
 const add=(body,parent_id)=>f.call(path+'/comments','POST',{request_id:key(),body,parent_id},'other');
 const manage='/api/admin/lounge/lounge_comment/'+child;
 assert.equal((await f.call(manage,'POST',mod(1,['warn']))).status,200);
 assert.equal((await f.call(manage,'POST',mod(2,['warn']))).status,409);
 assert.equal((await f.call(manage,'POST',mod(2,['hide']))).status,200);
 const replies=path+'/comments?parent='+parent;
 assert.equal((await get(f,replies)).body.items.length,0);
 assert.equal((await get(f,replies,'other')).body.items[0].state,'hidden');
 assert.equal((await f.call(manage,'POST',mod(3,['delete']))).status,200);
 assert.equal((await get(f,manage,'owner')).body.item.body,'답글 원문');
 assert.equal((await f.call(manage,'POST',mod(4,['restore']))).status,200);
 assert.equal((await get(f,replies)).body.items[0].body,'답글 원문');
 const hold=await f.call(member,'POST',mod(undefined,['restrict'],{scope:'comment',ends_at:Math.floor(Date.now()/1000)+400*86400}));
 assert.equal(hold.status,200,JSON.stringify(hold.body));
 assert.equal((await add('새 댓글')).status,403);
 assert.equal((await add('새 답글',parent)).status,403);
 assert.equal((await f.call(path+'/comments/'+child,'PATCH',{version:5,body:'제한 중 수정'},'other')).status,403);
 assert.equal((await f.call(path+'/comments/'+child,'DELETE',{version:5},'other')).status,200);
 assert.equal((await f.call(api,'POST',form(),'other')).status,201);
 f.sql.prepare('UPDATE lounge_moderation SET ends_at=1 WHERE id=?').run(hold.body.moderation_id);
 assert.equal((await get(f,api+'/sanctions/'+hold.body.moderation_id,'other')).body.restriction_status,'expired');
 assert.equal((await add('기간 만료 후 작성')).status,201);
 const edit=await f.call('/api/admin/lounge/lounge_post/'+id,'POST',mod(1,['advise'],{public_note:'제작곡 설명을 보완해 주세요.'}));
 assert.equal(edit.status,200);
 assert.ok((await get(f,api+'/sanctions/'+edit.body.moderation_id,'other')).body.actions.includes('advise'));
 const global=mod(undefined,['restrict'],{scope:'service',ends_at:0});
 assert.equal((await f.call(member,'POST',global)).status,403);
 const applied=await f.call(member,'POST',global,'operator');assert.equal(applied.status,200,JSON.stringify(applied.body));
 assert.equal((await get(f,'/api/library','other')).status,403);
 assert.equal((await add('서비스 제한 중 댓글')).status,403);
 assert.equal((await get(f,'/api/notifications','other')).status,200);
 assert.equal((await f.call(support,'POST',inquiry(),'other')).status,201);
 assert.equal((await f.call(member,'POST',mod(undefined,['release'],{release_id:applied.body.moderation_id}))).status,403);
 assert.equal((await f.call(member,'POST',mod(undefined,['release'],{release_id:applied.body.moderation_id}),'operator')).status,200);
 assert.equal((await add('서비스 제한 해제 후 작성')).status,201);
});

test('sanction push delivery follows existing preference and keeps sensitive details in the private inbox',async t=>{
 const f=await fixture(t,creds);
 const {privateKey}=await generateKeyPair('RS256',{extractable:true});
 const env={...creds,DB:f.DB,FCM_SERVICE_ACCOUNT:JSON.stringify({project_id:'aifect-test',client_email:'test@example.test',private_key:await exportPKCS8(privateKey)})};
 const original=globalThis.fetch,delivered=[];
 t.after(()=>globalThis.fetch=original);
 globalThis.fetch=async(url,options)=>{
  if(url.startsWith('https://oauth2.googleapis.com/'))return Response.json({access_token:'fixture',expires_in:3600});
  assert.ok(url.startsWith('https://fcm.googleapis.com/'));delivered.push(JSON.parse(options.body).message);
  return Response.json({});
 };
 await f.call('/api/push/device','PUT',{token:'a'.repeat(40),platform:'android',account_id:'other'},'other');
 await f.call('/api/push/preferences','PUT',{work_status:false},'other');
 const {id}=(await f.call(api,'POST',form({title:'개인적인 제목'}),'other')).body;
 const change=(version,action)=>worker.fetch(new Request('https://aifect.test/api/admin/lounge/lounge_post/'+id,{method:'POST',
  headers:{Origin:'https://aifect.test',Cookie:'aifect_session=owner','Content-Type':'application/json'},
  body:JSON.stringify(mod(version,[action],{public_note:'개인 공개 사유',note:'감사 전용 메모'}))}),env);
 assert.equal((await change(1,'warn')).status,200);
 await dispatchPush(env);
 assert.equal(delivered.length,0);
 assert.equal(f.sql.prepare("SELECT push_result FROM lounge_moderation WHERE action='warn'").get().push_result,'disabled');
 assert.equal((await get(f,'/api/notifications','other')).body.items.length,1);
 await f.call('/api/push/preferences','PUT',{work_status:true},'other');
 assert.equal((await change(2,'hide')).status,200);
 await dispatchPush(env);await dispatchPush(env);
 assert.equal(delivered.length,1);assert.match(delivered[0].data.route,/^#notifications\?sanction=/);
 assert.ok(delivered[0].apns.headers['apns-collapse-id'].length<=64);
 assert.doesNotMatch(JSON.stringify(delivered[0]),/개인적인 제목|개인 공개 사유|감사 전용 메모/);
 assert.equal(f.sql.prepare("SELECT push_result FROM lounge_moderation WHERE action='hide'").get().push_result,'sent');
});

test('soft-deleted originals expire only under an enabled retention policy and after related inquiries close',async t=>{
 const f=await fixture(t,creds);
 const post=(await f.call(api,'POST',form({images:[picture],track_id:'one'}),'other')).body.id;
 const manage='/api/admin/lounge/lounge_post/'+post;
 const removed=await f.call(manage,'POST',mod(1,['delete']));
 assert.equal(removed.status,200);
 f.sql.prepare('UPDATE lounge_posts SET deleted=1 WHERE id=?').run(post);
 const context={page:'lounge',sanction_id:removed.body.moderation_id};
 assert.equal((await f.call(support,'POST',inquiry({context}),'owner')).status,404);
 const ticket=await f.call(support,'POST',inquiry({context}),'other');
 assert.equal(ticket.status,201);
 const original=()=>f.sql.prepare('SELECT body,admin_deleted FROM lounge_posts WHERE id=?').get(post);
 await expireLoungeOriginals({DB:f.DB,LOUNGE_SOFT_DELETE_RETENTION_DAYS:'7'});
 assert.ok(original().body);
 await f.call(admin+'/'+ticket.body.id+'/messages','POST',{version:1,action:'close',body:'문의 처리 완료',request_id:key()});
 await expireLoungeOriginals({DB:f.DB});assert.ok(original().body);
 await expireLoungeOriginals({DB:f.DB,LOUNGE_SOFT_DELETE_RETENTION_DAYS:'7'});
 await expireLoungeOriginals({DB:f.DB,LOUNGE_SOFT_DELETE_RETENTION_DAYS:'7'});
 assert.equal(original().body,'');assert.equal(original().admin_deleted,0);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM lounge_images WHERE post_id=?').get(post).n,0);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM lounge_moderation WHERE target_id=? AND action='retention'").get(post).n,1);
 assert.equal(f.sql.prepare("SELECT status FROM tracks WHERE id='one'").get().status,'published');
 assert.equal((await f.call(manage,'POST',mod(3,['restore']))).status,409);
});

test('author removal and withdrawal erase Lounge originals while keeping other members and report evidence',async t=>{
 const f=await fixture(t,creds);await extraMember(f,'third');
 const report='/api/support/reports',reports='/api/admin/support/reports';
 const remaining=(await f.call(api,'POST',form())).body.id;
 const own=(await f.call(api,'POST',form({title:'삭제 대상 제목',body:'삭제 대상 원문',images:[picture],track_id:'one'}),'other')).body.id;
 const hidden=(await f.call(api,'POST',form({images:[picture]}),'other')).body.id;
 const gone=(await f.call(api,'POST',form({title:'직접 지운 글',images:[picture]}),'other')).body.id;
 const add=(id,user,body,parent_id)=>f.call(api+'/'+id+'/comments','POST',{request_id:key(),body,parent_id},user);
 const root=(await add(remaining,'other','작성자 댓글 원문')).body.id;
 const reply=(await add(remaining,'third','다른 회원의 답글',root)).body.id;
 const preserved=(await add(own,'owner','다른 회원의 댓글')).body.id;
 const file=async(kind,id)=>{
  const result=await f.call(report,'POST',{request_id:key(),type:kind,target_id:id,reason:'spam',details:'신고자가 별도로 적은 자료',evidence:null});
  assert.equal(result.status,201,JSON.stringify(result.body));return result.body.id;
 };
 const caseId=await file('lounge_post',own),commentCase=await file('lounge_comment',root),deletedCase=await file('lounge_post',gone);
 const thread=await f.call(reports+'/'+caseId+'/request-evidence','POST',{version:1,note:'필요한 자료를 보내 주세요.',request_id:key()});
 assert.equal(thread.status,201);
 assert.doesNotMatch((await get(f,admin+'/'+thread.body.id,'owner')).body.inquiry.title,/삭제 대상 제목/);
 f.sql.prepare("UPDATE support_inquiries SET title='신고 추가 자료 요청 · 삭제 대상 제목' WHERE id=?").run(thread.body.id);
 assert.equal((await f.call('/api/admin/lounge/lounge_post/'+hidden,'POST',mod(1,['hide'],{note:'운영 검토 기록'}))).status,200);
 assert.equal((await get(f,api+'/'+hidden)).status,404);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM lounge_images WHERE post_id=?').get(hidden).n,1);
 const assets=f.sql.prepare('SELECT id,post_id FROM lounge_images ORDER BY post_id').all();
 const gonePath=api+'/'+gone;
 assert.equal((await f.call(gonePath,'DELETE',{version:2},'other')).status,409);
 assert.equal((await get(f,gonePath)).status,200);
 assert.equal((await f.call(gonePath,'DELETE',{version:1},'other')).status,200);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM lounge_images WHERE post_id=?').get(gone).n,0);
 assert.equal(f.sql.prepare('SELECT title FROM support_reports WHERE id=?').get(deletedCase).title,'라운지 게시글');
 const withdrawal=await f.call('/api/account/delete','POST',{confirmation:'DELETE'},'other');
 assert.equal(withdrawal.status,200,JSON.stringify(withdrawal.body));
 for(const {id,post_id} of assets){
  assert.equal((await get(f,api+'/'+post_id)).status,410);
  assert.equal((await response(f,api+'/'+post_id+'/images/'+id,null,'HEAD')).status,410);
  assert.deepEqual({...f.sql.prepare('SELECT title,body,track_id FROM lounge_posts WHERE id=?').get(post_id)},{title:'',body:'',track_id:null});
 }
 assert.equal(f.sql.prepare('SELECT count(*) n FROM lounge_images').get().n,0);
 assert.equal((await get(f,api+'?q=삭제')).body.items.length,0);
 assert.equal((await f.call(api,'POST',form(),'other')).status,401);
 const source=f.sql.prepare('SELECT body FROM lounge_comments WHERE id=?');
 assert.equal(source.get(root).body,'');
 assert.equal(source.get(preserved).body,'다른 회원의 댓글');
 assert.equal((await get(f,api+'/'+remaining+'/comments?parent='+root)).body.items[0].id,reply);
 for(const id of [caseId,commentCase,deletedCase]){
  const record=f.sql.prepare('SELECT title,body,snapshot,status FROM support_reports WHERE id=?').get(id);
  assert.match(record.title,/^라운지 (게시글|댓글)$/);
  assert.deepEqual(JSON.parse(record.snapshot),{post_id:id===caseId?own:id===commentCase?remaining:gone});
  assert.equal(record.body,'신고자가 별도로 적은 자료');assert.equal(record.status,'pending');
 }
 const staffThread=(await get(f,admin+'/'+thread.body.id,'owner')).body;
 assert.equal(staffThread.inquiry.title,'신고 추가 자료 요청 · 라운지 게시글');
 assert.equal(staffThread.messages[0].body,'필요한 자료를 보내 주세요.');
 assert.equal((await get(f,'/api/admin/lounge/lounge_post/'+hidden,'owner')).body.history[0].note,'운영 검토 기록');
 assert.equal(f.sql.prepare("SELECT count(*) n FROM activity_notifications WHERE target=? AND source_title!=''").get(own).n,0);
});

test('a report cannot recreate an excerpt after its source is erased',async t=>{
 const f=await fixture(t,creds);
 const {id}=(await f.call(api,'POST',form(),'other')).body;
 const batch=f.DB.batch.bind(f.DB);
 let removed;
 f.DB.batch=async statements=>{
  f.DB.batch=batch;
  removed=await f.call(api+'/'+id,'DELETE',{version:1},'other');
  return batch(statements);
 };
 const result=await f.call('/api/support/reports','POST',{request_id:key(),type:'lounge_post',target_id:id,reason:'spam'});
 assert.equal(removed?.status,200);
 assert.equal(result.status,404);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM support_reports WHERE target_id=?').get(id).n,0);
});

test('comment notifications group, open the latest comment, and handle deletion without leaking titles',async t=>{
 const f=await fixture(t,creds);await extraMember(f,'third');
 const {id}= (await f.call(api,'POST',form())).body;
 const path=api+'/'+id;
 const add=(user,body,parent_id)=>f.call(path+'/comments','POST',{request_id:key(),body,parent_id},user);
 await add('owner','내 글에 남긴 댓글');
 assert.equal((await get(f,'/api/notifications','owner')).body.items.length,0);
 await add('other','첫 의견');
 const second=await add('other','두 번째 의견'),cid=second.body.id;
 let notices=(await get(f,'/api/notifications?filter=comments','owner')).body.items;
 assert.equal(notices.length,1);
 assert.equal(notices[0].href,'#lounge/'+id+'?comment='+cid);
 for(const agent of ['AIFECT-Android/1.0','AIFECT-iOS/1.0']){
  const native=await worker.fetch(new Request('https://aifect.test/api/notifications',{headers:{Cookie:'aifect_session=owner','User-Agent':agent}}),{DB:f.DB});
  const privateFeed=await native.json();
  assert.deepEqual(privateFeed.items,[]);assert.equal(privateFeed.unread,0);
 }
 const nested=await add('third','댓글 답글',cid);
 notices=(await get(f,'/api/notifications','other')).body.items;
 assert.ok(notices.some(n=>n.kind==='lounge_reply'&&n.href.endsWith(nested.body.id)));
 assert.equal((await f.call(path,'DELETE',{version:1})).status,200);
 notices=(await get(f,'/api/notifications','other')).body.items;
 assert.ok(notices.every(n=>!n.available&&!n.source_title));
 assert.equal(f.sql.prepare('SELECT count(*) n FROM push_outbox').get().n,0);
});

test('private inquiry images, filters, unread state, history and concurrent staff replies',async t=>{
 const f=await fixture(t,creds);await extraMember(f,'operator');
 const bad=await f.call(support,'POST',inquiry({images:Array(6).fill(picture)}),'other');assert.equal(bad.status,400);
 const badImage=await f.call(support,'POST',inquiry({images:['AAECAw==']}),'other');assert.equal(badImage.status,400);
 const body=inquiry({category:'billing',images:Array(5).fill(picture)});
 const results=await Promise.all([f.call(support,'POST',body,'other'),f.call(support,'POST',body,'other')]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,201]);
 const id=results[0].body.id,own=support+'/'+id,ops=admin+'/'+id;
 assert.equal((await get(f,own)).status,401);
 assert.equal((await get(f,own,'owner')).status,404);
 const {messages}= (await get(f,own,'other')).body;
 assert.deepEqual(messages[0].images,[0,1,2,3,4]);
 const src=own+'/image/'+messages[0].id+'/4';
 assert.equal((await response(f,src,'owner')).status,404);
 assert.equal((await response(f,src)).status,401);
 const image=await response(f,src,'other');assert.equal(image.status,200);assert.equal(image.headers.get('cache-control'),'private, no-store');
 assert.ok((await response(f,ops+'/image/'+messages[0].id+'/4','owner')).ok);
 assert.equal((await get(f,ops+'/payments','other')).status,403);
 assert.equal((await get(f,ops+'/payments','owner')).status,200);
 assert.equal((await get(f,admin+'?q='+encodeURIComponent('내부 문의 본문')+'&category=billing&status=pending','owner')).body.items.length,1);
 assert.deepEqual((await get(f,admin+'?summary=1','owner')).body.summary,{total:1,open:1,waiting:0,answered:0});
 const manage=(action,v,fields={})=>f.call(ops+'/manage','POST',{request_id:key(),version:v,action,...fields});
 assert.equal((await manage('status',1,{status:'waiting'})).status,200);
 assert.equal((await manage('note',2,{body:'운영 메모는 비공개'})).status,200);
 const answer={action:'answer',version:3,body:'결제 내역을 확인했습니다.'};
 const replies=await Promise.all(['owner','operator'].map(user=>f.call(ops+'/messages','POST',{...answer,request_id:key()},user)));
 assert.deepEqual(replies.map(r=>r.status).sort(),[201,409]);
 const staff=await get(f,ops,'owner'),member=await get(f,own,'other');
 assert.equal(staff.body.history.length,2);assert.equal(member.body.history,undefined);
 assert.equal(member.body.messages[1].actor_id,undefined);
 assert.equal((await manage('edit',4,{message_id:staff.body.messages[1].id,body:'결제 내역과 영수증을 확인했습니다.'})).status,200);
 const edited=await get(f,ops,'owner');assert.ok(edited.body.history.some(h=>h.action==='edit'&&h.body===answer.body));
 assert.equal((await get(f,support+'?status=answered','other')).body.items[0].unread,1);
 assert.equal((await get(f,support+'?status=pending','other')).body.items.length,0);
 assert.equal((await f.call(own+'/read','POST',{sequence:5},'other')).status,200);
 assert.equal((await get(f,support,'other')).body.items[0].unread,0);
 assert.equal((await f.call(own+'/messages','POST',{version:5,body:'추가 문의',request_id:key()},'other')).status,201);
 assert.equal((await get(f,support+'?status=pending','other')).body.items[0].status,'followup');
 assert.deepEqual((await get(f,admin+'?summary=1','owner')).body.summary,{total:1,open:1,waiting:0,answered:0});
 assert.doesNotMatch(JSON.stringify((await get(f,own,'other')).body),/운영 메모|수정 전 답변/);
});

test('staff can purge one confirmed inquiry attachment and keep the private thread and audit',async t=>{
 const f=await fixture(t,creds);await extraMember(f,'operator');
 const open=async()=>f.call(support,'POST',inquiry({images:[picture,picture]}),'other');
 const first=await open(),second=await open();assert.equal(first.status,201);assert.equal(second.status,201);
 const id=first.body.id,own=support+'/'+id,staff=admin+'/'+id;
 const message=(await get(f,own,'other')).body.messages[0].id;
 const foreign=(await get(f,support+'/'+second.body.id,'other')).body.messages[0].id;
 const asset=own+'/image/'+message,payload={action:'purge_image',version:1,message_id:message,position:0,request_id:key(),confirmation:true};
 const manage=(body,user='owner')=>f.call(staff+'/manage','POST',body,user);
 assert.equal((await manage(payload,'other')).status,403);
 assert.equal((await manage({...payload,confirmation:false})).status,400);
 assert.equal((await manage({...payload,message_id:foreign})).status,404);
 assert.equal((await manage({...payload,position:9})).status,400);
 const done=await Promise.all([manage(payload),manage(payload)]);
 assert.ok(done.every(r=>r.status===200));
 assert.ok(done.some(r=>r.body.replayed));
 assert.equal((await manage({...payload,position:1,request_id:key()},'operator')).status,409);
 for(const method of ['GET','HEAD'])assert.equal((await response(f,asset+'/0','other',method)).status,404);
 assert.equal((await response(f,asset+'/1','other')).status,200);
 const legacy=Uint8Array.from([137,80,78,71,13,10,26,10]);
 f.sql.prepare('UPDATE support_inquiry_messages SET image=? WHERE id=?').run(legacy,message);
 assert.equal((await response(f,asset,'other')).status,200);
 assert.equal((await manage({...payload,position:null,version:2,request_id:key()})).status,200);
 assert.equal((await response(f,asset,'other','HEAD')).status,404);
 assert.equal((await response(f,support+'/'+second.body.id+'/image/'+foreign+'/0','other')).status,200);
 const detail=(await get(f,staff,'owner')).body;
 assert.equal(detail.inquiry.status,'open');assert.equal(detail.messages[0].body,inquiry().body);
 assert.deepEqual(detail.messages[0].images,[1]);assert.equal(detail.messages[0].has_image,0);
 assert.deepEqual(detail.history.map(row=>JSON.parse(row.target).position),[0,null]);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM admin_audit WHERE action='support:purge_image'").get().n,2);
 assert.equal((await get(f,own,'other')).body.history,undefined);
});

test('server HTML, canonical address, sitemap and noindex follow current visibility',async t=>{
 const f=await fixture(t,creds);
 const {id}= (await f.call(api,'POST',form({title:'<라운지 글> $&',body:'본문 **음악** \n[링크](https://example.com/)'}))).body;
 const ASSETS={fetch:async()=>new Response('<html><head><title>App</title><meta name="description" content=""><meta property="og:title" content=""><link rel="canonical" href="/"></head><body><main id="main"></main></body></html>')};
 const path='/lounge/'+id,page=await response(f,path,null,'GET',{ASSETS});
 const html=await page.text();assert.equal(page.status,200);
 assert.ok(html.includes('&lt;라운지 글&gt; $&amp;'));
 assert.match(html,/<strong>음악<\/strong>/);
 assert.ok(html.includes('https://aifect.co.kr'+path));
 assert.match(html,/rel="noopener noreferrer ugc nofollow"/);
 assert.doesNotMatch(loungeBody('<script>글자</script> [텍스트](data:plain)'),/<script>|href=/);
 const fence=String.fromCharCode(96).repeat(3),source=' 원문\n  가사  ';
 assert.ok(loungeBody(fence+'\n'+source+'\n'+fence,{copy:true}).includes('<code>'+source+'</code>'));
 const sitemap=async()=>(await response(f,'/lounge-sitemap-1.xml')).text();
 assert.ok((await sitemap()).includes(path));
 assert.equal((await response(f,'/support/inquiries',null,'GET',{ASSETS})).headers.get('x-robots-tag'),'noindex, nofollow');
 const filtered=await response(f,'/lounge?scope=title&q='+encodeURIComponent('라운지 글'),null,'GET',{ASSETS});
 assert.equal(filtered.headers.get('x-robots-tag'),'noindex, nofollow');
 assert.match(await filtered.text(),/href="\/lounge\/lp_/);
 const hid=await f.call('/api/admin/lounge/lounge_post/'+id,'POST',mod(1,['hide'],{note:'정책 검토'}));
 assert.equal(hid.status,200);
 const hidden=await response(f,path,null,'GET',{ASSETS});
 assert.equal(hidden.status,404);assert.doesNotMatch(await hidden.text(),/라운지 글/);
 assert.ok(!(await sitemap()).includes(path));
});

test('lounge preserves insertion order on time ties and nests replies under the intended author',async t=>{
 const f=await fixture(t,creds);
 await extraMember(f,'third');
 const {id}=(await f.call(api,'POST',form(),'owner')).body;
 const path=api+'/'+id+'/comments';
 const add=async(user,body,parent_id=null,reply_to_id=null)=>{
  const result=await f.call(path,'POST',{request_id:key(),body,parent_id,reply_to_id},user);
  assert.equal(result.status,201,JSON.stringify(result.body));
  return result.body.id;
 };
 const root=await add('other','첫 댓글'),second=await add('third','둘째 댓글');
 const a=await add('third','첫 답글',root),b=await add('other','다음 답글',root);
 const c=await add('owner','첫 답글에 대한 답',root,a);
 const d=await add('other','이어진 대화',root,c),e=await add('owner','첫 답글에 추가 답',root,a);
 f.sql.prepare('UPDATE lounge_comments SET created=10 WHERE post_id=?').run(id);
 const roots=(await get(f,path+'?comment='+second)).body;
 assert.deepEqual(roots.items.map(r=>r.id),[root,second]);
 assert.equal(roots.targetThread,second);
 assert.equal((await get(f,path+'?comment='+c)).body.targetThread,root);
 const replies=(await get(f,path+'?parent='+root+'&comment='+c)).body.items;
 assert.deepEqual(replies.map(r=>r.id),[a,b,c,d,e]);
 assert.deepEqual(loungeReplyOrder(replies).map(r=>r.id),[a,c,d,e,b]);
 assert.deepEqual(loungeReplyOrder(replies.slice(1)).map(r=>r.id),[b,c,d,e]);
 const notices=(await get(f,'/api/notifications?filter=comments','third')).body.items;
 assert.ok(notices.some(n=>n.kind==='lounge_reply'&&n.entity_id===e));
 const invalid=parent_id=>f.call(path,'POST',{request_id:key(),body:'대상 확인',parent_id,reply_to_id:a},'owner');
 assert.equal((await invalid(second)).status,404);
 f.sql.prepare('UPDATE lounge_comments SET hidden=1 WHERE id=?').run(a);
 assert.equal((await invalid(root)).status,404);
 const visible=(await get(f,path+'?parent='+root)).body.items;
 assert.equal(visible.find(r=>r.id===c).reply_to_id,null);
 assert.equal(visible.find(r=>r.id===d).reply_to_id,c);

});
