import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../server/index.js';
import {fixture} from './fixture.mjs';
import {hash} from '../server/auth.js';
import {loungeBody,loungeLimits,loungeTeam} from '../shared/lounge.js';

const api='/api/lounge',support='/api/support/inquiries',admin='/api/admin/support/inquiries';
const creds={ADMIN_USER_IDS:'owner,operator'};
const picture='UklGRhYCAABXRUJQVlA4WAoAAAAgAAAAAwAAAwAASUNDUMgBAAAAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADZWUDggKAAAAHABAJ0BKgQABAABQCYloAJ0AUAAAP72gRFXq8yr/5Sv/jd/uy5hAAA=';
const key=()=>crypto.randomUUID();
const form=(fields={})=>({request_id:key(),title:'첫 음악 이야기',body:'프롬프트 줄바꿈',category:'free',...fields});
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
 const unpin=await f.call('/api/admin/lounge/lounge_post/'+announcement.body.id,'POST',{action:'unpin',version:1,note:'고정 종료',request_id:key()});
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

test('Lounge identifies official notice replies without changing member bylines',async t=>{
 const f=await fixture(t,creds);
 await extraMember(f,'operator');
 const notice=await f.call('/api/admin/lounge','POST',form());
 const thread=api+'/'+notice.body.id+'/comments';
 const root=await f.call(thread,'POST',{request_id:key(),body:'회원 댓글'},'other');
 const reply=await f.call(thread,'POST',{request_id:key(),parent_id:root.body.id,body:'운영 답글'},'operator');
 const member=(await get(f,thread)).body.items[0];
 const official=(await get(f,thread+'?parent='+root.body.id)).body.items[0];
 assert.equal(member.author,'other');
 assert.equal(member.official,undefined);
 assert.equal(official.author,loungeTeam.name);
 assert.equal(official.official,true);
 assert.equal(official.public_id,null);
 assert.equal(official.user_id,undefined);
 const inbox=(await get(f,'/api/notifications?filter=comments','other')).body.items;
 const alert=inbox.find(item=>item.entity_id===reply.body.id);
 assert.equal(alert.actor_name,loungeTeam.name);
 assert.equal(alert.actor_avatar,loungeTeam.avatar);
 assert.equal(alert.actor_user_id,null);
 const post=await f.call(api,'POST',form(),'other');
 const memberThread=api+'/'+post.body.id+'/comments';
 await f.call(memberThread,'POST',{request_id:key(),body:'일반 게시글 댓글'},'operator');
 const regular=(await get(f,memberThread)).body.items[0];
 assert.equal(regular.author,'operator');
 assert.equal(regular.official,undefined);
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
 assert.equal((await f.call(path+'/comments','POST',{request_id:key(),body:'기존 댓글'},'other')).status,201);
 assert.equal((await f.call(path+'/like','PUT',null,'other')).body.likes,1);
 assert.equal((await f.call(path+'/views','POST',{},null)).body.counted,true);
 const views=async()=>(await get(f,notices,'operator')).body.items.find(item=>item.id===id).views;
 assert.equal(await views(),1);
 const {post:before}=(await get(f,path,'other')).body;
 const comments=(await get(f,path+'/comments','other')).body;
 assert.deepEqual([before.likes,before.comment_count,before.images.length,before.track.id],[1,1,1,'one']);
 const update={request_id:key(),action:'edit',version:before.version,title:'수정된 이용 안내',body:'첫 줄\n\n**둘째 줄**'};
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
 const ASSETS={fetch:async()=>new Response('<html><head><title>App</title><link rel="canonical" href="/"></head><body><main id="main"></main></body></html>')};
 const page=await response(f,'/lounge/'+id,null,'GET',{ASSETS});
 assert.equal(page.status,200);
 const html=await page.text();
 assert.ok(html.includes('https://aifect.co.kr/lounge/'+id));
 assert.match(html,/<strong>둘째 줄<\/strong>/);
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
 const published=(await get(f,path)).body.post;
 assert.equal(published.images.length,1);
 assert.equal((await response(f,path+'/images/'+published.images[0])).headers.get('content-type'),'image/webp');
 assert.equal((await f.call(path,'PATCH',{...form(),version:1},'other')).status,403);
 const edit={...form({images:[picture],keep_images:published.images}),version:1};
 assert.deepEqual((await Promise.all([f.call(path,'PATCH',edit),f.call(path,'PATCH',edit)])).map(r=>r.status),[200,200]);
 const revised=(await get(f,path)).body.post;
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
 assert.equal(result.status,200);assert.equal((await get(f,p)).status,404);
 assert.equal((await f.call('/api/admin/lounge/lounge_post/'+id,'POST',{request_id:key(),version:1,action:'restore',note:'검토 후 복구'})).status,200);
 assert.equal((await get(f,p)).status,200);
 assert.deepEqual((await get(f,'/api/notifications','other')).body.items.map(n=>n.kind),['report_received']);
 assert.ok((await get(f,'/api/admin/lounge?mode=posts','operator')).body.items.some(row=>row.id===id));
 assert.equal((await get(f,'/api/admin/lounge','other')).status,403);
 assert.equal((await f.call('/api/admin/lounge/lounge_post/'+id,'POST',{request_id:key(),version:2,action:'hide',note:'신고 외 콘텐츠 검토'})).status,200);
 assert.equal((await get(f,p)).status,404);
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
 assert.equal((await f.call('/api/admin/lounge/lounge_post/'+hidden,'POST',{version:1,action:'hide',request_id:key(),note:'운영 검토 기록'})).status,200);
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
 const hid=await f.call('/api/admin/lounge/lounge_post/'+id,'POST',{version:1,action:'hide',note:'정책 검토',request_id:key()});
 assert.equal(hid.status,200);
 const hidden=await response(f,path,null,'GET',{ASSETS});
 assert.equal(hidden.status,404);assert.doesNotMatch(await hidden.text(),/라운지 글/);
 assert.ok(!(await sitemap()).includes(path));
});
