import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';

const source=readFileSync(new URL('../dist/gold-checkout.js',import.meta.url),'utf8');
function createFixture({room=false,afterSDK=async()=>{},both=false}={}){
 const timeline=[],calls=[];
 let current='',other=null;
 const modal={open:true,classList:{contains:()=>room},close(){this.open=false;timeline.push('close');},showModal(){this.open=true;timeline.push('reopened');}};
 const fieldset={hidden:false,disabled:false},picker={value:'toss_payments',addEventListener(_name,fn){this.change=fn;}};
 const form={isConnected:true,closest:()=>modal,querySelector:()=>fieldset,elements:{namedItem:()=>picker}};
 const ctx=vm.createContext({document:{addEventListener(){},querySelector(){return other;}},
  me:{id:'fixture-account'},renderId:1,inApp:false,crypto:{randomUUID:()=>'fixed-request-id'},number:String,esc:String,shopPrice:n=>String(n),
  dialog:html=>{current=html;},$:()=>form,busyForm:(_f,fn)=>fn,
  voiceController:{joined:true,closed:false,host:{isConnected:true},adoptRoomPopup(m){assert.equal(m,modal);m.open=true;timeline.push('room-reopened');}},
  api:async(path,method,body)=>{calls.push({path,method,body});if(!method)return {checkout_available:true,nice_checkout_available:both,web_packs:[{gold:500,total_gold:525,bonus_gold:25,price:5500}],toss_card_companies:[{code:'41',label:'신한'},{code:'11',label:'국민'}]};return {provider:'toss_payments',payment:{clientKey:'fixture',customerKey:'fixture',orderId:'fixture-order'}};},
  window:{TossPayments:()=>({payment:()=>({requestPayment:async params=>{assert.equal(modal.open,false,'native modal must leave the top layer before the SDK opens');assert.equal(params.orderId,'fixture-order');timeline.push('sdk');await afterSDK(ctx,form,()=>{other={};});}})})}});
 vm.runInContext(source,ctx);
 return {ctx,modal,form,calls,timeline,fieldset,picker,markup:()=>current,submit:(card='41')=>form.onsubmit({get:k=>k==='card_company'?card:picker.value,has:k=>k==='consent'})};
}

test('readable card choices use labeled native radios and retain the consent and price',async()=>{
 const f=createFixture();await f.ctx.openGoldCheckout(500);
 assert.match(f.markup(),/<fieldset[^>]*data-toss-card-company><legend>결제할 카드사<\/legend>/);
 assert.match(f.markup(),/type="radio" name="card_company" value="41" required><span>신한/);
 assert.match(f.markup(),/name="consent" required/);
 assert.match(f.markup(),/5500원 결제/);
 await f.submit();
 assert.deepEqual(f.timeline,['close','sdk']);
 assert.equal(f.calls.at(-1).body.card_company,'41');
 assert.equal(f.calls.at(-1).body.consent,true);
});

test('closing the issuer window restores selection UI and reuses the same order request',async()=>{
 const f=createFixture({afterSDK:async()=>{throw Object.assign(Error('hidden detail'),{code:'USER_CANCEL'});}});
 await f.ctx.openGoldCheckout(500);
 await assert.rejects(f.submit(),/카드사 결제창을 닫았습니다/);
 assert.equal(f.modal.open,true);
 await assert.rejects(f.submit('11'),/카드사 결제창을 닫았습니다/);
 assert.deepEqual(f.timeline,['close','sdk','reopened','close','sdk','reopened']);
 assert.deepEqual(f.calls.filter(x=>x.method==='POST').map(x=>x.body.request_id),['fixed-request-id','fixed-request-id']);
 assert.equal(f.calls.at(-1).body.card_company,'11');
});

test('navigation or a newer open dialog prevents the original popup from reappearing',async()=>{
 for(const change of [ctx=>{ctx.renderId++;},(_ctx,_form,openOther)=>openOther(),(_ctx,form)=>{form.isConnected=false;}]){
  const f=createFixture({afterSDK:async(...a)=>{change(...a);throw Error('late failure');}});
  await f.ctx.openGoldCheckout(500);await f.submit();
  assert.deepEqual(f.timeline,['close','sdk']);
 }
});

test('room checkout restores its existing surface; NICEPAY selection disables the Toss card form',async()=>{
 const f=createFixture({room:true,both:true,afterSDK:async()=>{throw Error('unavailable');}});
 await f.ctx.openGoldCheckout(500);
 f.picker.value='nicepay';f.picker.change();assert.equal(f.fieldset.disabled,true);assert.equal(f.fieldset.hidden,true);
 f.picker.value='toss_payments';f.picker.change();assert.equal(f.fieldset.disabled,false);assert.equal(f.fieldset.hidden,false);
 await assert.rejects(f.submit(),/열지 못했습니다/);
 assert.deepEqual(f.timeline,['close','sdk','room-reopened']);
});
