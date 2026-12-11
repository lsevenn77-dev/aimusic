// Lock screen, notification and headset controls for the player.
// Inside the Android/iOS app the native MediaSession plugin also keeps playback alive in the background;
// in browsers the standard Media Session API gives the same controls where supported.
(()=>{
 const native=window.Capacitor?.isNativePlatform?.()&&window.Capacitor.Plugins?.MediaSession;
 const web=!native&&'mediaSession' in navigator?navigator.mediaSession:null;
 if(!native&&!web)return;
 const call=(method,...args)=>{try{const r=native?native[method](...args):null;r?.catch?.(()=>{});}catch{}};
 const absolute=path=>new URL(path,location.origin).href;
 function artwork(t){
  const src=trackArtworkPath(t);
  return [{src:absolute(src||'/assets/brand/20261117/aifect-icon-512.png'),sizes:'512x512',...(src && src!=='/assets/brand/20261117/aifect-icon-512.png'?{}:{type:'image/png'})}];
 }
 let shownId=null,lastPosition=0;
 window.addEventListener('aifect-ad-start',()=>{if(web){web.metadata=new MediaMetadata({title:'음성광고',artist:'AIFECT',album:'무료 음악 감상'});try{web.setPositionState();}catch{}web.playbackState='playing';}});
 window.addEventListener('aifect-ad-end',()=>{shownId=null;metadata();state('paused');});
 function metadata(){
  if(!current)return;const key=JSON.stringify([current.id,current.title,current.artist,trackArtworkPath(current)]);if(key===shownId)return;shownId=key;
  const data={title:current.title,artist:current.artist||'',album:'AIFECT',artwork:artwork(current)};
  if(native)call('setMetadata',data);else web.metadata=new MediaMetadata(data);
 }
 window.addEventListener('aifect-artwork-change',metadata);
 function state(value){if(native)call('setPlaybackState',{playbackState:value});else web.playbackState=value;}
 function position(force=false){
  if(window.AifectAudioAds?.active)return;
  const duration=audio.duration,now=Date.now();
  if(!Number.isFinite(duration)||duration<=0||(!force&&now-lastPosition<5000))return;lastPosition=now;
  const data={duration,playbackRate:audio.playbackRate||1,position:Math.min(audio.currentTime,duration)};
  if(native)call('setPositionState',data);else try{web.setPositionState(data);}catch{}
 }
 audio.addEventListener('play',()=>{if(window.AifectAudioAds?.active)return;metadata();state('playing');position(true);});
 audio.addEventListener('pause',()=>{if(window.AifectAudioAds?.active)return;state('paused');position(true);});
 audio.addEventListener('emptied',()=>{if(!audio.src){shownId=null;state('none');}});
 audio.addEventListener('seeked',()=>position(true));
 audio.addEventListener('timeupdate',()=>position());
 const seek=seconds=>{if(Number.isFinite(seconds))audio.currentTime=Math.max(0,Math.min(seconds,audio.duration||seconds));};
 const handlers={
  play:()=>audio.play().catch(()=>{}),
  pause:()=>audio.pause(),
  previoustrack:()=>nextTrack(-1),
  nexttrack:()=>nextTrack(1),
  seekto:d=>seek(d?.seekTime),
  seekbackward:()=>seek(audio.currentTime-10),
  seekforward:()=>seek(audio.currentTime+10),
  stop:()=>audio.pause(),
 };
 const guarded=handler=>(...args)=>{if(window.AifectAudioAds?.active)return;return handler(...args);};
 for(const action of ['previoustrack','nexttrack','seekto','seekbackward','seekforward'])handlers[action]=guarded(handlers[action]);
 handlers.play=()=>$('#play-toggle').click();
 handlers.pause=()=>{if(window.AifectAudioAds?.active)window.AifectAudioAds.pause();else{interruptSimilarPlayback();audio.pause();}};
 handlers.stop=closePlayer;
 for(const [action,handler] of Object.entries(handlers)){
  if(native)call('setActionHandler',{action},details=>{try{handler(details);}catch{}});
  else try{web.setActionHandler(action,handler);}catch{}
 }
})();
