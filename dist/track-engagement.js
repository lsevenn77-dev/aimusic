(() => {
 const endpoint='/api/track-engagement';
 const format=new Intl.NumberFormat('ko-KR');
 const selector='[data-engagement-track], [data-stat-track], [data-like]';
 const keyFor=node=>node.dataset.engagementTrack||node.dataset.statTrack||node.dataset.like;
 const nodes=new Set(),visible=new Set(),counts=new Map();
 let ids=[],key='',generation=0,source,request,timer,scanTimer,timeout,frame;

 function paint(node,row){
  if(!row)return;
  for(const [part,label,kind] of [
   ['[data-engagement-likes], [data-like-count], [data-stat-likes] span','좋아요','likes'],
   ['[data-engagement-comments], [data-stat-comments] span','댓글','comments']
  ]) for(const value of node.matches(part)?[node]:node.querySelectorAll(part)){
   const formatted=format.format(row[kind]);
   if(value.textContent!==formatted)value.textContent=formatted;
   const metric=value.closest('[aria-label]');
   const current=metric?.getAttribute('aria-label');
   if(current&&new RegExp(label+' [\\d,]+개').test(current))
    metric.setAttribute('aria-label',current.replace(new RegExp(label+' [\\d,]+개'),label+' '+formatted+'개'));
  }
 }
 function apply(data){
  for(const id of data.removed||[])counts.delete(id);
  const changed=new Set();
  for(const row of data.tracks){
   const prev=counts.get(row.id);
   if(!prev||prev.likes!==row.likes||prev.comments!==row.comments){
    counts.set(row.id,row);changed.add(row.id);
   }
  }
  for(const node of nodes)if(changed.has(keyFor(node)))paint(node,counts.get(keyFor(node)));
  while(counts.size>160)counts.delete(counts.keys().next().value);
 }
 function stop(){
  generation++;source?.close();source=null;request?.abort();request=null;
  clearTimeout(timer);clearTimeout(timeout);
 }
 const query=()=>'?ids='+ids.join(',');
 async function fallback(version){
  if(version!==generation)return;
  request=new AbortController();
  try{
   const response=await fetch(endpoint+query(),{cache:'no-store',signal:request.signal});
   if(response.ok){const data=await response.json();if(version===generation)apply(data);}
  }catch{}
  if(version===generation)timer=setTimeout(()=>connect(!window.EventSource),8000);
 }
 function connect(pollFirst=false){
  stop();
  if(document.hidden||!ids.length)return;
  const version=generation;
  const retry=()=>{if(version!==generation||!source)return;source.close();source=null;clearTimeout(timeout);void fallback(version);};
  if(pollFirst||!window.EventSource){
   void fallback(version).then(()=>{if(pollFirst&&version===generation&&window.EventSource){clearTimeout(timer);timer=setTimeout(connect,250);}});
   return;
  }
  source=new EventSource(endpoint+'/events'+query());
  const watch=()=>{clearTimeout(timeout);timeout=setTimeout(retry,6500);};
  watch();
  source.addEventListener('heartbeat',watch);
  source.addEventListener('change',event=>{
   if(version!==generation)return;
   watch();apply(JSON.parse(event.data));
  });
  source.addEventListener('rotate',()=>{if(version===generation)connect();});
  source.addEventListener('retry',retry);
  source.onerror=retry;
 }
 function subscribe(){
  const next=[...new Set([...visible].filter(node=>node.isConnected).map(keyFor))].filter(id=>/^[\w-]{1,100}$/.test(id)).slice(0,48).sort();
  if(next.join(',')===key)return;
  ids=next;key=ids.join(',');connect();
 }
 const observer=new IntersectionObserver(entries=>{
  for(const entry of entries){
   if(entry.isIntersecting)visible.add(entry.target);else visible.delete(entry.target);
  }
  clearTimeout(scanTimer);scanTimer=setTimeout(subscribe,100);
 });
 function scan(){
  for(const old of nodes)if(!old.isConnected){observer.unobserve(old);nodes.delete(old);visible.delete(old);}
  for(const node of document.querySelectorAll(selector))if(!nodes.has(node)){
   if(!node.matches('[data-engagement-track], [data-stat-track]')&&!node.querySelector('[data-like-count]'))continue;
   nodes.add(node);paint(node,counts.get(keyFor(node)));observer.observe(node);
  }
  subscribe();
 }
 const mutations=new MutationObserver(records=>{
  if(!frame&&records.some(record=>[...record.addedNodes,...record.removedNodes].some(node=>node.nodeType===1)))
   frame=requestAnimationFrame(()=>{frame=null;scan();});
 });
 document.addEventListener('visibilitychange',()=>connect());
 window.addEventListener('pagehide',stop);
 window.addEventListener('pageshow',()=>connect());
 window.AifectTrackEngagement={
  read:(id,metric,fallback)=>counts.get(id)?.[metric]??fallback,
  refresh:id=>{if(ids.includes(id))connect(true);}
 };
 mutations.observe(document.body,{childList:true,subtree:true});scan();
})();
