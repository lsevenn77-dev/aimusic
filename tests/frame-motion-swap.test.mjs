import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../dist/decoration-display.js',import.meta.url),'utf8');
const dir='/api/product-assets/test/12345678-1234-1234-1234-123456789012/';
const still=dir+'fallback.webp',motion=dir+'base.webp';
function fixture(){
 const listeners={},loads=[],visible=[];
 const base={isConnected:true,src:still,getAttribute(k){return this[k];},closest(){return null;},
  after(node){visible.push(node);},addEventListener(k,fn){listeners[k]=fn;},removeEventListener(k){delete listeners[k];}};
 const document={hidden:false,documentElement:{dataset:{}},addEventListener(){},
  createElement(){const node={remove(){visible.splice(visible.indexOf(this),1);},setAttribute(){}};loads.push(node);return node;}};
 let notify;
 const effects=vm.runInNewContext(source.slice(0,source.indexOf('// Shared normalized canvas'))+'\nframeEffects',
  {document,IntersectionObserver:class{constructor(fn){notify=fn;}observe(){}unobserve(){}}});
 return {base,document,loads,visible,effects,listeners,show(on){notify([{target:base,isIntersecting:on}]);}};
}
test('full animations never paint on top of an equipped fallback, even while loading or resizing',()=>{
 const f=fixture();
 f.effects.set(f.base,motion,still);f.show(true);
 assert.equal(f.base.src,still);assert.equal(f.visible.length,0);
 f.loads[0].onload();assert.equal(f.base.src,motion);
 f.effects.set(f.base,motion,still);f.effects.sweep();
 assert.equal(f.loads.length,1);assert.equal(f.base.src,motion);assert.equal(f.visible.length,0);
 f.show(false);assert.equal(f.base.src,still);
 f.show(true);f.loads.at(-1).onload();assert.equal(f.base.src,motion);
 f.document.documentElement.dataset.previewQuality='static';f.effects.sweep();
 assert.equal(f.base.src,still);assert.equal(f.visible.length,0);
});
test('late, failed and blocked motion loads leave the correct single still in place',()=>{
 const f=fixture();
 f.effects.set(f.base,motion);f.show(true);const stale=f.loads[0].onload;
 f.effects.set(f.base,null,'/assets/new.png');stale();assert.equal(f.base.src,'/assets/new.png');
 f.effects.set(f.base,motion,still);f.show(true);f.loads.at(-1).onerror();f.effects.sweep();
 assert.equal(f.base.src,still);assert.equal(f.loads.length,2);
 f.effects.set(f.base,null);f.effects.set(f.base,motion,still);f.show(true);
 f.loads.at(-1).onload();f.listeners.error();
 assert.equal(f.base.src,still);assert.equal(f.visible.length,0);
});
test('true layered effects retain the static artwork and only one transparent effect',()=>{
 const f=fixture();const fx=dir+'effect.webp';
 f.effects.set(f.base,fx,motion);f.show(true);f.effects.sweep();
 assert.equal(f.base.src,motion);assert.equal(f.visible.length,1);assert.equal(f.visible[0].src,fx);
 f.show(false);assert.equal(f.visible.length,0);assert.equal(f.base.src,motion);
});
