import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

function playback(){
 const screen={},document={hidden:false},audio={paused:false,pause(){this.paused=true;}};
 let intersect,poll,disconnected=false;
 class Observer{
  constructor(callback){intersect=ratio=>callback([{intersectionRatio:ratio}]);}
  observe(element){assert.equal(element,screen);}
  disconnect(){disconnected=true;}
 }
 const view=vm.createContext({audio,document,window:{},IntersectionObserver:Observer,
  setInterval(callback){poll=callback;return 1;},clearInterval(){poll=null;}});
 vm.runInContext(readFileSync(new URL('../dist/youtube-player.js',import.meta.url),'utf8'),view);
 const watch=view.observeFeaturedYouTube(screen);
 const player={state:-1,starts:0,muted:false,
  mute(){this.muted=true;},isMuted(){return this.muted;},getPlayerState(){return this.state;},
  playVideo(){this.starts++;this.state=1;},pauseVideo(){this.state=2;}};
 return {watch,player,audio,document,intersect,checkSound:()=>poll(),released:()=>disconnected&&poll===null};
}

test('featured playback requires more than half the screen and keeps music playing until unmute',()=>{
 const {watch,player,document,audio,intersect,checkSound,released}=playback();
 intersect(0.5);watch.ready(player);assert.equal(player.starts,0);
 document.hidden=true;intersect(0.51);assert.equal(player.starts,0);
 document.hidden=false;watch.visibility();assert.equal(player.starts,1);assert.ok(player.muted);
 assert.equal(watch.playing(),'auto');assert.equal(audio.paused,false);
 player.muted=false;checkSound();assert.ok(audio.paused);
 audio.paused=false;watch.mute();checkSound();assert.ok(player.muted);assert.equal(audio.paused,false);
 intersect(0.2);assert.equal(player.state,1);intersect(0);assert.equal(player.state,2);
 intersect(0.8);assert.equal(player.starts,1);
 player.state=1;assert.equal(watch.playing(),'manual');
 document.hidden=true;watch.visibility();assert.equal(player.state,2);
 document.hidden=false;watch.visibility();assert.equal(player.starts,1);
 watch.clear();assert.ok(released());
});

test('a competing video before readiness, or blocked autoplay, leaves the official player available for manual play',()=>{
 for(const outcome of ['competing','blocked']){
  const {watch,player,intersect}=playback();
  if(outcome==='competing')watch.pause();
  intersect(1);watch.ready(player);
  const attempts=outcome==='competing'?0:1;
  assert.equal(player.starts,attempts);
  watch.blocked();intersect(0);intersect(1);
  assert.equal(player.starts,attempts);
  player.state=1;assert.equal(watch.playing(),'manual');
  watch.clear();
 }
});
