import * as AifectCommercialUse from '../shared/commercial-use.js';
import * as AifectProductionCredits from '../shared/production-credits.js';
import * as AifectGenres from '../shared/genres.js';
import {nicknameContext} from './nickname-context.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../dist/views.js',import.meta.url),'utf8');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function context(){const c=nicknameContext({AifectCommercialUse,AifectProductionCredits,me:{id:'viewer'},esc,number:n=>String(n??0),icon:()=>'',avatarImage:r=>'<img src="/media/producer/'+esc(r.profile_id)+'?v='+esc(r.image_version)+'" alt="">',AifectGenres});vm.runInContext(source.split('\n')[0],c);vm.runInContext(source.slice(source.indexOf('function songCreditCardHTML('),source.indexOf('function trackModerationToolsHTML(')),c);return c;}
test('song support shows five DB-ranked names and gift details with existing profile and gift links',()=>{const c=context(),g={ranking:Array.from({length:7},(_,i)=>({name:i===0?'<Fan>':'Fan '+i,profile_id:'p'+i,image_version:'v1',gold:1,stars:6-i,score:7-i}))};const html=c.giftsPanelHTML(g,'응원',{track:{id:'song',user_id:'owner'}});assert.equal((html.match(/song-support-position/g)||[]).length,5);assert.match(html,/&lt;Fan&gt;/);assert.match(html,/aria-label="실버 6".*?aria-label="골드 1"/);assert.match(html,/#producer\/p0/);assert.match(html,/href="#gifts"/);assert.match(html,/#rewards/);assert.doesNotMatch(html,/gift-total|gift-quick-grid|Fan 5|Fan 6|song-support-avatar|7점/);});
test('sidebar cards keep accessible gift-hub and reward links for visitors and owners',()=>{
 const c=context();
 for(const viewer of [null,{id:'viewer'},{id:'owner'}]){
  c.me=viewer;const html=c.giftsPanelHTML({ranking:[]},'응원',{track:{id:'own',user_id:'owner'}});
  assert.match(html,/아직 받은 선물이 없습니다/);
  assert.match(html,/<a\b[^>]*href="#gifts"[^>]*>[\s\S]*?<strong>선물로 마음 전하기<\/strong>[\s\S]*?상점 둘러보기[\s\S]*?<\/a>/);
  assert.match(html,/<a\b[^>]*href="#rewards"[^>]*>[\s\S]*?<strong>무료 실버 받기<\/strong>[\s\S]*?출석·활동으로 실버를 모읍니다\.[\s\S]*?<\/a>/);
  assert.equal((html.match(/href="#gifts"/g)||[]).length,1);assert.equal((html.match(/href="#rewards"/g)||[]).length,1);
  assert.doesNotMatch(html,/disabled|data-gift=|song-gift-heart-banner|song-silver-button/);
 }
 assert.equal(c.giftsPanelHTML(null,'응원',{track:{}}),'');
});
test('credits escape actual metadata, translate moods and provide all five missing values',()=>{const c=context();const html=c.songCreditCardHTML({ai_tool:'<suno>',genres:['K-POP','Synth Pop','Dance'],moods:['night'],tags:['태그','태그2']});assert.match(html,/&lt;suno&gt;/);assert.match(html,/K-POP · Synth Pop · Dance/);assert.match(html,/>밤 · 새벽</);assert.match(html,/<h3>곡 정보<\/h3>/);assert.match(html,/<dt>제작 참여<\/dt>/);assert.match(html,/태그 · 태그2/);assert.equal((c.songCreditCardHTML({}).match(/<dd>—<\/dd>/g)||[]).length,5);});

test('song support combines ranked senders without separate account labels or zero currencies',()=>{
 const c=context(),html=c.giftsPanelHTML({ranking:[{profile_id:'human',name:'팬',stars:1,gold:0,score:1}],support_ranking:[{profile_id:'ai_000001',name:'임혜원',official_stars:2,stars:0,gold:0,score:2},{profile_id:'human',name:'팬',official_stars:0,stars:1,gold:0,score:1}],official_ai:{quantity:2,gifts:[{profile_id:'ai_000001',name:'임혜원',quantity:2}]}},'응원',{track:{id:'song',user_id:'owner'}});
 assert.equal((html.match(/song-support-position/g)||[]).length,2);
 assert.match(html,/#producer\/ai_000001/);assert.match(html,/응원별 ×2/);assert.match(html,/aria-label="실버 1"/);
 assert.ok(html.indexOf('임혜원')<html.indexOf('title="팬"'));
 assert.equal((html.match(/href="#producer\/ai_000001"/g)||[]).length,1);
 assert.doesNotMatch(html,/공식|ai-account-badge|official-ai-support|실제 회원|aria-label="골드 0"|aria-label="실버 0"|응원별 ×0|2점/);
});

test('song credits keep licensing and promotion independent in ordinary rows',()=>{
 const c=context();
 for(const license of [undefined,false,true])for(const promo of [undefined,false,true]){
  const track={user_id:'owner',producer_id:'p/1',allow_commercial_use:license,promo_consent:promo};
  const html=c.songCreditCardHTML(track);
  assert.deepEqual([...html.matchAll(/<dt>(.*?)<\/dt>/g)].map(m=>m[1]),['AI 도구','제작 참여','장르','기분 · 활동','태그',...(license?['음원 이용허락']:[]),'홍보 동의']);
  assert.ok(html.endsWith('<dt>홍보 동의</dt><dd>'+(promo?'동의':'미동의')+'</dd></dl></section>'));
  assert.doesNotMatch(html,/사용 전 제작자|<strong|<svg|small-button/);
  if(license)assert.match(html,/<dd class="song-license-value">제작자 허락 후 무료 상업적 이용 가능<a [^>]*href="#dm\/p%2F1">제작자에게 문의하기<\/a><\/dd>/);
  else assert.doesNotMatch(html,/상업적 이용|문의하기|#dm/);
  assert.doesNotMatch(c.songCreditCardHTML({...track,user_id:'viewer'}),/문의하기/);
  assert.equal(c.songCreditCardHTML({...track,kind:'cover'}),'');
 }
});
