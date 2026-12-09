import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

test('resizing the Google button replaces only its rendering and keeps the original sign-in challenge',async()=>{
 const actions=readFileSync(new URL('../dist/actions.js',import.meta.url),'utf8');
 const sizes=[],requests=[],initializations=[];
 const host={isConnected:true,child:null,replaceChildren(){this.child=null;}};
 let resize,cleanup,disconnected=false;
 const google={accounts:{id:{
  initialize(options){initializations.push(options);},
  renderButton(target,options){
   assert.equal(target,host);assert.equal(target.child,null);
   target.child=options;sizes.push(options.width);
  }
 }}};
 const context=vm.createContext({
  $:()=>host,authConfig:{googleClientId:'test'},google,window:{google},saveResume(){},
  api:async path=>{requests.push(path);return {nonce:'test-nonce'};},
  ResizeObserver:class{
   constructor(callback){resize=width=>callback([{contentRect:{width}}]);}
   observe(target){assert.equal(target,host);}
   disconnect(){disconnected=true;}
  },
  registerRouteCleanup(fn){cleanup=fn;return fn;}
 });
 vm.runInContext(actions.slice(actions.indexOf('let googleScriptPromise;'),actions.indexOf('async function reloadComments')),context);
 await context.prepareGoogle();
 for(const width of [0,525,400,316.5,316.5,390])resize(width);
 assert.deepEqual(sizes,[400,316,390]);
 assert.deepEqual(requests,['/api/auth/google/nonce']);
 assert.equal(initializations.length,1);
 assert.equal(initializations[0].nonce,'test-nonce');
 assert.equal(host.child.theme,'outline_dark');
 assert.equal(host.child.click_listener,context.saveResume);
 cleanup();assert.ok(disconnected);
});
