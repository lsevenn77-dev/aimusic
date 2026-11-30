import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './fixture.mjs';
import {publicDiscoveryRoute} from '../server/public-discovery.js';
import {publicMusicRoute} from '../server/public-music.js';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const read=(env,query='',partial=false,method='GET')=>publicDiscoveryRoute(new Request('https://aifect.test/music'+query,{
 method,headers:partial?{'X-AIFECT-Results':'1'}:{}
}),env,'/music');

test('guides show the same current instructions and real guide images at both public renderers',async()=>{
 const guides=[
  ['listening',['차트 전체 담기','내 플레이리스트로 편집','다시 공유하려면 직접 공개'],4],
  ['recording',['음색 보정·구간 재녹음·구간 크롭','더빙참여','10분 이하','내 초안 → 이어하기'],4],
  ['community',['대표 활동 1개','추가 활동 최대 2개','예약 순서','신고하기'],1]
 ];
 for(const [name,labels,count] of guides){
  const path='/guide/'+name,req=new Request('https://aifect.test'+path);
  for(const render of [publicDiscoveryRoute,publicMusicRoute]){
   const response=await render(req,{},path);
   assert.equal(response.status,200);
   const page=await response.text();
   for(const label of labels)assert.ok(page.includes(label),path+' '+label);
   assert.doesNotMatch(page,/내 커버·듀엣·더빙 작품은 담기 대상에서 제외|마이박스/);
   const images=[...page.matchAll(/<img src="(\/assets\/public-guides\/[\w-]+\.webp)\?[^"]+" alt="[^"]+" width="(\d+)" height="(\d+)"/g)];
   assert.equal(images.length,count);
   for(const [,src] of images)assert.equal(readFileSync(new URL('../dist'+src,import.meta.url)).toString('ascii',8,12),'WEBP');
  }
 }
});

test('a queued guide image close does not steal focus from the next control',()=>{
 const handlers={},body={},image={alt:'안내 화면'},nextControl={};
 let restored=0;
 const link={href:'/guide.webp',querySelector:()=>image,focus:()=>restored++};
 const dialog={
  open:false,querySelector:()=>({}),showModal(){this.open=true;},
  contains:()=>false,addEventListener:(name,fn)=>{handlers['dialog:'+name]=fn;}
 };
 const document={body,activeElement:body,querySelector:s=>s==='.guide-dialog'?dialog:null,
  addEventListener:(name,fn)=>{handlers[name]=fn;}};
 runInNewContext(readFileSync(new URL('../dist/public-discovery.js',import.meta.url),'utf8'),{document});
 handlers.click({target:{closest:()=>link},preventDefault(){}});
 dialog.open=false;
 document.activeElement=nextControl;handlers['dialog:close']();assert.equal(restored,0);
 document.activeElement=body;handlers['dialog:close']();assert.equal(restored,1);
});

test('catalogue uses public credits, honours legacy cover links and excludes hidden duet chains',async t=>{
 const {DB,sql}=await fixture(t);
 sql.exec("UPDATE tracks SET karaoke_at=1 WHERE id='one'; UPDATE users SET provider='google',name='private OAuth name' WHERE id='other'; INSERT INTO producers(id,user_id,name,nickname_confirmed,created) VALUES('singer','other','private OAuth name',0,0)");
 const cover=sql.prepare(`INSERT INTO tracks(id,user_id,artist_id,producer_id,title,genre,ai_tool,rights_accepted,original_ext,original_bytes,created,status,kind,original_id,cover_mode,duet_parent_id)
 VALUES(?,'other','artist','singer',?,'Rock','QA',1,'wav',42,2,'published','cover','one',?,?)`);
 cover.run('solo','솔로 검색','solo',null);
 cover.run('first','듀엣 모집','duet',null);
 cover.run('second','듀엣 완성','duet','first');
 const result=async query=>(await (await read({DB},query,true)).json()).html;
 assert.match(await result('?kind=solo'),/href="\/music\/solo"/);
 assert.doesNotMatch(await result('?kind=solo'),/href="\/music\/first"/);
 const duet=await result('?kind=duet');
 assert.match(duet,/완성 듀엣/);assert.doesNotMatch(duet,/href="\/music\/solo"|리스너 other|private OAuth name/);
 assert.match(await result('?kind=cover'),/href="\/music\/solo"/);
 assert.match(await result('?q=private'),/조건에 맞는 공개 음악이 없습니다/);
 sql.exec("UPDATE producers SET name='리스너 other',nickname_confirmed=1 WHERE id='singer'");
 assert.doesNotMatch(await result('?kind=solo'),/리스너 other/);
 assert.match(await result('?q=other'),/조건에 맞는 공개 음악이 없습니다/);
 sql.exec("UPDATE producers SET name='리스너 abcdef12' WHERE id='singer'");
 assert.match(await result('?kind=solo'),/리스너 abcdef12/);
 sql.exec("UPDATE tracks SET status='hidden' WHERE id='first'");
 assert.match(await result('?kind=duet'),/조건에 맞는 공개 음악이 없습니다/);
 sql.exec("UPDATE tracks SET status='hidden' WHERE id='one'");
 assert.match(await result('?kind=cover'),/조건에 맞는 공개 음악이 없습니다/);
});

test('popular order counts qualified listeners per day and full and partial pages agree',async t=>{
 const {DB,sql}=await fixture(t),env={DB};
 const listen=sql.prepare('INSERT INTO listens(id,track_id,listener,started,day,qualified) VALUES(?,?,?,0,1,?)');
 for(let i=0;i<4;i++)listen.run('one'+i,'one','same',1);
 for(let i=0;i<2;i++)listen.run('two'+i,'two','unique'+i,1);
 for(let i=0;i<5;i++)listen.run('three'+i,'three','unique'+i,0);
 const query='?sort=popular',data=await (await read(env,query,true)).json();
 assert.equal([...data.html.matchAll(/class="track-link" href="\/music\/([^"]+)"/g)].map(x=>x[1]).join(','),'two,one,three');
 const full=await read(env,query);
 assert.match(full.headers.get('vary'),/X-AIFECT-Results/);
 assert.ok((await full.text()).includes(data.html));
 assert.ok(data.noindex);
 const head=await read(env,query,true,'HEAD');
 assert.equal(head.status,200);assert.equal(await head.text(),'');
});

test('an unavailable catalogue can be retried and never looks like an empty successful search',async()=>{
 const DB={prepare(){throw Error('test storage unavailable');}};
 for(const partial of [false,true]){
  const response=await read({DB},'?q=hello',partial);
  assert.equal(response.status,503);
  assert.match(await response.text(),/다시 시도/);
 }
});
