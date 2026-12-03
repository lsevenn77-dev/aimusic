import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as currency from '../shared/currency.js';
import {PREMIUM} from '../shared/site-info.js';

const source=readFileSync(new URL('../dist/decorations.js',import.meta.url),'utf8');
async function shop(inApp,category,active=false){
 const events={addEventListener(){}},calls=[];
 const context=vm.createContext({window:events,document:events,inApp,me:null,AifectSite:{PREMIUM},AifectGifts:currency,number:n=>n.toLocaleString('ko-KR'),esc:s=>String(s).replaceAll('&','&amp;').replaceAll('"','&quot;'),icon:()=>'<svg></svg>'});
 vm.runInContext(source,context);
 const html=await context.finalGiftShopView(category,async path=>{
  calls.push(path);
  if(path==='/api/decorations')return {products:[],periods:{}};
  if(path==='/api/gifts/catalog')return {gifts:[],silver_gifts:[],premium_gold_pass:active?{available:true,gold:467}:null};
  throw Error(path);
 });
 return {html,calls};
}

test('web shop renders a separate ₩4,900 nonrenewing month pass without exposing a payment action',async()=>{
 for(const category of ['gifts','frames','themes']){
  const {html,calls}=await shop(false,category);
  const section=html.match(/<section class="shop-month-pass"[^>]*>[\s\S]*?<\/section>/)?.[0];
  assert.match(section,/프리미엄 1개월권/);
  assert.match(section,/4,900원/);
  assert.match(section,/자동갱신 없음/);
  assert.match(section,/판매 준비 중/);
  assert.doesNotMatch(section,/<a\b|<button\b|<form\b|data-gift-buy|data-decoration/);
  assert.ok(html.indexOf(section)<html.indexOf('class="shop-toolbar"'));
  assert.equal((html.match(/role="tab"/g)||[]).length,3);
  assert.deepEqual(calls,['/api/decorations','/api/gifts/catalog']);
 }
});

test('web one-month product is not shown in the native WebView',async()=>{
 assert.doesNotMatch((await shop(true,'gifts')).html,/shop-month-pass|프리미엄 1개월권/);
});

test('enabled web shop presents only a wallet redemption button, never a simultaneous card payment',async()=>{
 const {html}=await shop(false,'gifts',true);
 assert.match(html,/467G/);
 assert.match(html,/data-gold-pass>교환하기/);
 assert.doesNotMatch(html,/4,900원|판매 준비 중|data-buy-gold/);
});
