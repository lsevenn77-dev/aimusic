 let youtubeAPI;
 function loadYouTube(){
  if(window.YT?.Player)return Promise.resolve(window.YT);
  return youtubeAPI??=new Promise((resolve,reject)=>{
   const script=document.createElement('script'),previous=window.onYouTubeIframeAPIReady;
   function finish(){
    clearTimeout(timer);
    if(window.onYouTubeIframeAPIReady===ready)window.onYouTubeIframeAPIReady=previous;
    if(window.YT?.Player){resolve(window.YT);return;}
    script.remove();reject(Error('유튜브 플레이어를 불러오지 못했습니다.'));
   }
   const ready=()=>{try{previous?.();}finally{finish();}};
   const timer=setTimeout(finish,10000);
   window.onYouTubeIframeAPIReady=ready;
   script.src='https://www.youtube.com/iframe_api';script.async=true;script.onerror=finish;
   document.head.append(script);
  }).catch(error=>{youtubeAPI=null;throw error;});
 }
 // The official controls expose mute state through isMuted(), without a volume-change event.
 function observeFeaturedYouTube(screen){
  let player,ratio=0,mayAutoplay=true,autoPending=false,wasMuted=false,poll;
  const syncSound=()=>{
   if(!player||document.hidden)return;
   const muted=player.isMuted();
   if(wasMuted&&!muted&&!audio.paused&&!window.AifectAudioAds?.active)audio.pause();
   wasMuted=muted;
  };
  const mute=()=>{if(player){player.mute();wasMuted=player.isMuted();}};
  const tryAutoplay=()=>{
   if(!player||!mayAutoplay||document.hidden||ratio<=0.5||window.AifectAudioAds?.active)return;
   mayAutoplay=false;autoPending=true;mute();player.playVideo();
  };
  const pause=()=>{mayAutoplay=false;player?.pauseVideo();};
  const visibility=()=>{
   if(document.hidden||observer&&ratio===0){if(autoPending||[1,3].includes(player?.getPlayerState()))player.pauseVideo();}
   else tryAutoplay();
  };
  const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
   ratio=entries[entries.length-1].intersectionRatio;visibility();
  },{threshold:[0,0.5,0.500001]}):null;
  observer?.observe(screen);
  return {
   ready(target){player=target;mute();tryAutoplay();poll=setInterval(syncSound,200);},
   playing(){
    mayAutoplay=false;
    if(document.hidden||observer&&ratio===0||autoPending&&ratio<=0.5||window.AifectAudioAds?.active){player.pauseVideo();return;}
    const mode=autoPending?'auto':'manual';autoPending=false;syncSound();return mode;
   },
   blocked(){mayAutoplay=false;autoPending=false;},
   visibility,mute,pause,
   clear(){observer?.disconnect();clearInterval(poll);}
  };
 }
 function bindYouTubePlayer({onStart,onError,onLeave,stopOutside=false,featured=false,signal}={}){
  let active;
  const pause=()=>{if(active?.playback)active.playback.pause();else active?.player?.pauseVideo?.();};
  const musicStarted=()=>{if(featured)active?.playback?.mute();else pause();};
  function clear(){
   if(!active)return;
   const {player,frame,button,status,timer,observer}=active;
   observer?.disconnect();active.playback?.clear();
   active=null;clearTimeout(timer);player?.destroy?.();frame?.remove();
   button.hidden=false;button.disabled=false;status.textContent='';
  }
  const leave=()=>{if(active){clear();onLeave?.();}};
  const onVisibility=()=>{if(featured)active?.playback?.visibility();else if(document.hidden)leave();};
  document.addEventListener('visibilitychange',onVisibility);
  audio.addEventListener('play',musicStarted);
  window.addEventListener('aifect-ad-start',pause);
  const dispose=()=>{
   document.removeEventListener('visibilitychange',onVisibility);audio.removeEventListener('play',musicStarted);window.removeEventListener('aifect-ad-start',pause);clear();
  };
  if(signal)signal.addEventListener('abort',dispose,{once:true});else registerRouteCleanup(dispose);
  const open=async button=>{
   clear();
   const card=button.closest('[data-youtube-id]'),status=card.querySelector('[data-youtube-status]');
   const entry={button,status};
   if(featured)entry.playback=observeFeaturedYouTube(button.parentElement);
   active=entry;button.disabled=true;status.textContent='유튜브 플레이어를 불러오고 있습니다.';
   function fail(message,code){
    if(active!==entry)return;
    clear();status.textContent=message;onError?.(card,code,message);
   }
   if(stopOutside && typeof IntersectionObserver!=='undefined'){
    entry.observer=new IntersectionObserver(([record])=>{if(active===entry&&!record.isIntersecting)leave();});
    entry.observer.observe(card);
   }
   try{
    const youtube=await loadYouTube();
    if(active!==entry||!card.isConnected)return;
    const frame=entry.frame=document.createElement('iframe');
    const playerParams=new URLSearchParams({autoplay:'0',playsinline:'1',enablejsapi:'1',origin:location.origin});
    frame.src='https://www.youtube.com/embed/'+encodeURIComponent(card.dataset.youtubeId)+'?'+playerParams;
    frame.title=card.querySelector('[data-youtube-title]').textContent;
    frame.referrerPolicy='strict-origin-when-cross-origin';frame.allow=(featured?'autoplay; ':'')+'encrypted-media; picture-in-picture; fullscreen';
    frame.allowFullscreen=true;
    button.after(frame);button.hidden=true;
    entry.timer=setTimeout(()=>fail('유튜브 플레이어를 불러오지 못했습니다.'),15000);
    entry.player=new youtube.Player(frame,{events:{
     onReady:({target})=>{clearTimeout(entry.timer);if(active===entry){status.textContent='';if(featured)entry.playback.ready(target);else frame.focus({preventScroll:true});}},
     onAutoplayBlocked:()=>{if(active===entry)entry.playback?.blocked();},
     onStateChange:({data,target})=>{
      if(active!==entry)return;
      if(data===youtube.PlayerState.ENDED||data===youtube.PlayerState.PAUSED){
       entry.playback?.blocked();
       if(data===youtube.PlayerState.ENDED||entry.started==='auto')entry.started=false;
      }
      if(data!==youtube.PlayerState.PLAYING)return;
      if(featured){
       const mode=entry.playback.playing();
       if(mode&&!entry.started){entry.started=mode;onStart?.(card,mode);}
       return;
      }
      if(window.AifectAudioAds?.active){target.pauseVideo();return;}
      audio.pause();
      if(!entry.started){entry.started=true;onStart?.(card);}
     },
     onError:({data})=>fail(data===100?'삭제되었거나 비공개된 영상입니다.':
      [101,150].includes(data)?'이 영상은 YouTube에서 감상할 수 있습니다.':'영상을 재생할 수 없습니다.',data)
    }});
   }catch(error){fail(error.message);}
  };
  return {open,clear,pause};
 }
