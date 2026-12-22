// Integrated into the existing Play, Studio, profile and room routes.
const VideoDubbing=(()=>{
 const posts='/api/video/posts',jobs='/api/video/jobs',url=id=>posts+'/'+id,media=(p,key)=>url(p.id)+'/media/'+key;
 const tag=(id,label,extra='')=>`<button type="button" data-v="${id}" ${extra}>${label}</button>`;
 const link=(id,label,cls='')=>`<a class="${cls}" href="#video-dubbing/${id}">${label}</a>`;
 const one=(el,s)=>el.querySelector(s),all=(el,s)=>Array.from(el.querySelectorAll(s));
 const fmt=ms=>String(Math.floor(ms/60000)).padStart(2,'0')+':'+(ms/1000%60).toFixed(1).padStart(4,'0');
 const note=(el,s)=>{const n=one(el,'.vd-note');if(n)n.textContent=s;};
 const kind=p=>p.kind==='source'?'원본 영상':p.kind==='open'?(p.sourceRemoved?'모집 종료':'배역 모집'):'완성작';
 const checked=(name,label,on=false)=>`<label class="vd-check"><input type="checkbox" name="${name}" ${on?'checked':''}>${label}</label>`;
 const range=(name,label,n=1,max=1,min=0,step=.05)=>`<label class="vd-level">${label}<output>${max===1000?n+' ms':Math.round(n*100)+'%'}</output><input type="range" name="${name}" min="${min}" max="${max}" step="${step}" value="${n}"></label>`;
 const slider=e=>{if(e.target.type==='range')e.target.previousElementSibling.textContent=e.target.max==='1000'?e.target.value+' ms':Math.round(e.target.value*100)+'%';};
 const input=(el,k)=>one(el,`[name="${k}"]`);
 const text=(el,k)=>input(el,k).value;
 const run=async(el,fn)=>{try{await fn();}catch(e){if(e.name!=='AbortError'){note(el,e.message);toast(e.message);}}};
 async function request(path,method='GET',data,signal){
  const file=data instanceof Blob||data instanceof Uint8Array;
  const r=await fetch(path,{method,signal,cache:'no-store',credentials:'same-origin',headers:data?{'content-type':file?data.type||'audio/wav':'application/json'}:{},body:file?data:JSON.stringify(data)});
  const body=await r.json();if(!r.ok)throw Object.assign(Error(body.error||'다시 시도해 주세요.'),{status:r.status});
  if(method!=='GET'&&path.startsWith(posts)&&!file)invalidateVideoBrowse();
  return body;
 }
 function video(p){
  if(p.isScript)return '<video playsinline hidden></video>';
  return `<video class="${p.width>p.height*2.5?'vd-wide':''}" playsinline controls preload="metadata" src="${media(p,'movie')}" poster="${media(p,'poster')}"></video>`;}
 // A speech-only round uses a local, silent timeline. No media job or
 // placeholder video is uploaded. Only the approved recordings leave the device.
 function readingTimeline(v,p){
  const pcm=AifectKaraoke.encodeWav([new Float32Array(p.ms*8)],8000);
  const src=URL.createObjectURL(new Blob([pcm],{type:'audio/wav'}));
  v.src=src;v.style.display='none';v.load();return ()=>URL.revokeObjectURL(src);
 }
 function readingPanel(el,p,chosen){
  const section=document.createElement('section');section.className='vd-reading';
  section.innerHTML=`<label>장면 이동<select>${p.lines.map((l,i)=>l.scene!==p.lines[i-1]?.scene?`<option value="${i}">${esc(l.scene)}</option>`:'').join('')}</select></label>
   <div class="vd-reading-lines" tabindex="0">${p.lines.map(l=>`<p class="${chosen.has(l.role)?'vd-lit':''}"><b>${esc(p.roles.find(r=>r.id===l.role).name)}</b>　${esc(l.text)}</p>`).join('')}</div>`;
  const scene=one(section,'select'),list=one(section,'.vd-reading-lines'),caption=one(el,'.vd-caption');
  scene.onchange=()=>{list.scrollTop=list.children[+scene.value].offsetTop;};
  if(caption)section.append(caption);
  one(el,'.vd-screen').prepend(section);
  let current;
  return line=>{
   if(line===current)return;
   current=line;
   one(list,'[aria-current]')?.removeAttribute('aria-current');
   if(!line)return;
   const index=p.lines.indexOf(line),row=list.children[index];
   if(!row)return;
   row.setAttribute('aria-current','true');
   for(let i=scene.options.length-1;i>=0;i--)if(+scene.options[i].value<=index){scene.selectedIndex=i;break;}
   // Scroll the script only, leaving the stage, chat and room controls in place.
   list.scrollTop=row.offsetTop-Math.max(0,(list.clientHeight-row.offsetHeight)/3);
  };
 }
 function card(p){
  const lang=languages[p.language]||'';
  const details=[p.visibility==='private'?'비공개':'',p.genre,lang,p.roleCount+'인'].filter(Boolean).map(esc).join(' · ');
  return link(p.id,`<div class="vd-art"><img alt="" loading="lazy" src="${media(p,'poster')}"><span>${fmt(p.ms).split('.')[0]}</span></div>
    <div class="vd-meta"><small>${details}</small><b>${esc(p.title)}</b>
    <div><span>${esc(p.name)}</span><small>${p.kind==='source'?'완성작 '+p.works:kind(p)}</small><small aria-label="좋아요 ${p.likes}">${icon('heart')} ${p.likes}</small></div></div>`,'vd-card');
 }
 const alerts='<p class="vd-note" role="status"></p>';
 const title=(text,back='home')=>`<div class="vd-heading">${link(back,icon('chevron-left')+'<span>뒤로</span>','vd-back')}<h1>${esc(text)}</h1></div>`;
 const languages={ko:'한국어',ja:'일본어',en:'영어',zh:'중국어',other:'기타'};
 const options=m=>Object.entries(m).map(([k,v])=>`<option value="${esc(k)}">${esc(v)}</option>`).join('');
 const mark=kind=>{
  const paths={
   clap:'M5 10l3 4 M3 12c-1 1 0 3 1 4l4 5c4 3 9 1 11-3l3-7c.2-2-2-2-3 0l-1 2-3-8c-1-2-3-1-3 1l1 5-4-6c-1-1-3 0-2.2 2l3.2 6-4-5c-2-1-3 1-2 2l3 5-2-3c-1-1-2-1-2 0 M18 5l2-2 M4 3l1 1',
   heart:'M12 21L3 12C-3 4 7 0 12 6C17 0 27 4 21 12Z',
   fire:'M12 22c-6 0-10-6-6-13l2 3q4-4 3-10c12 8 11 19 1 20z M12 22q-5-3 1-8q4 5-1 8',
   laugh:'M21 12a9 9 0 1 0-18 0 9 9 0 1 0 18 0 M7 10q1-3 3 0 M14 10q2-3 3 0 M8 14h8q-4 6-8 0z',
   wow:'M12 3L14.4 9.5 21 12 14.4 14.5 12 21 9.6 14.5 3 12 9.6 9.5Z M19 2v5 M16.5 4.5h5',
   prev:'M15 6l-6 6 6 6',next:'M9 6l6 6-6 6',
   redo:'M4 10a8 8 0 1 1 1 7 M4 4v6h6',
   clips:'M4 4h16v16H4z M4 9h16 M8 4l3 5 M14 4l3 5 M10 13l4 2-4 2z',
   rooms:'M15 20v-2a6 6 0 0 0-12 0v2 M9 4a3 3 0 1 0 .1 0 M16 5a3 3 0 0 1 0 6 M17 14q4 1 4 6',
   mine:'M12 3l3 6 6 1-4.5 4.5 1 6-5.5-3-5.5 3 1-6L3 10l6-1z',
   open:'M3 9v6 M7 5v14 M12 2v20 M17 7v10 M21 10v4',
   complete:'M21 12a9 9 0 1 0-18 0 9 9 0 1 0 18 0 M10 8l6 4-6 4z',
   right:'M6 12h12 M13 6l6 6-6 6',
   grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
   list:'M3 5h2 M9 5h12 M3 12h2 M9 12h12 M3 19h2 M9 19h12',
   filters:'M3 6h7 M14 6h7 M3 12h12 M19 12h2 M3 18h2 M9 18h12 M10 4v4 M19 10v4 M9 16v4'
  };
  return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.8" aria-hidden="true"><path d="${paths[kind]}"/></svg>`;
 };
 const menus={home:'더빙 홈',clips:'장면 찾기',open:'배역 모집',rooms:'더빙룸',mine:'내 작업',saved:'보관함'};
 const nav=key=>`<nav class="vd-tabs" aria-label="영상 더빙 메뉴">${Object.entries(menus).map(([k,v])=>`<a href="#video-dubbing/${k}" ${k===key?'class="active" aria-current="page"':''}>${v}</a>`).join('')}<a href="#karaoke/dubbing?tab=discover">대본 작업</a></nav>`;
 function centerTab(el){
  const strip=one(el,'.vd-tabs'),item=one(strip,'[aria-current]');
  if(!item)return;
  // The app attaches the new route before its final layout is visible.
  const center=()=>{
   if(strip.clientWidth&&strip.scrollWidth>strip.clientWidth){
    strip.scrollLeft=item.offsetLeft-(strip.clientWidth-item.offsetWidth)/2;
   }
  };
  center();
  const observer=new ResizeObserver(center);
  observer.observe(strip);
  registerRouteCleanup(()=>observer.disconnect());
 }
 function bindShelves(el){
  const resize=new ResizeObserver(items=>{for(const {target} of items)target.onscroll?.();});
  for(const row of all(el,'.vd-strip')){
   const title=one(row.parentElement,'h2');
   const arrows=document.createElement('div');arrows.className='vd-scroll-buttons';
   arrows.innerHTML=tag('earlier',mark('prev'),'aria-label="이전 작품"')+tag('later',mark('next'),'aria-label="다음 작품"');
   title.after(arrows);
   const [left,right]=arrows.children;
   row.onscroll=()=>{
    arrows.hidden=row.scrollWidth<=row.clientWidth+2;
    left.disabled=row.scrollLeft<2;right.disabled=row.scrollLeft+row.clientWidth>=row.scrollWidth-2;
   };
   arrows.onclick=e=>{
    const b=e.target.closest('button');if(!b)return;
    const step=row.children[1]?.offsetLeft-row.children[0]?.offsetLeft;
    if(step)row.scrollBy({left:b===left?-step:step,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
   };
   row.onscroll();resize.observe(row);
  }
  registerRouteCleanup(()=>resize.disconnect());
 }
 const catalog=(kind,extra={},signal)=>request(posts+'?'+new URLSearchParams({kind,stats:1,...extra}),'GET',undefined,signal);
 const roomMode='함께 더빙';
 const roomEntry=r=>`<a class="vd-room-link" href="#voice/${esc(r.id)}"><span class="vd-mode-icon vd-private-mic">${icon('headphones')}</span><span><b>${esc(r.title)}</b><small>${roomMode} · ${r.member_count}명 참여 중</small></span>${mark('right')}</a>`;
 function sceneRow(p){
  return link(p.id,`<img alt="" loading="lazy" src="${media(p,'poster')}"><span><b>${esc(p.title)}</b><small>${esc(p.name)} · ${fmt(p.ms).split('.')[0]} · 배역 ${p.roleCount}개</small></span>${mark('right')}`,'vd-work-link');
 }
 async function portal(el){
  const [library,open,rooms]=await Promise.all([catalog('source',{sort:'popular'}),catalog('open'),voiceRequest('rooms').catch(()=>null)]);
  if(!el.isConnected)return;
  const available=library.items.filter(x=>x.enabled);
  const playing=rooms?.rooms.filter(r=>r.videoMode);
  const head=(label,k,n)=>`<div class="vd-heading"><h2>${label}${Number.isInteger(n)?` <span>${n}</span>`:''}</h2>${link(k,'전체 보기 '+mark('right'),k==='clips'?'vd-all-scenes':'')}</div>`;
  el.innerHTML=`<div class="vd-heading vd-top"><h1>영상 더빙</h1><div class="vd-row">${tag('micCheck',icon('mic')+'<span>마이크 확인</span>','aria-label="마이크 확인" aria-expanded="false" aria-controls="vd-mic-box"')}${link('new','+ 영상 등록','vd-main')}</div></div>${nav('home')}
   <div class="vd-mic-box" id="vd-mic-box" hidden>${window.AifectMicrophoneCheck?.html()||''}</div>
   <section class="vd-shelf vd-scenes">${head('더빙할 장면','clips',library.total)}
    ${available.length?`<div class="vd-strip" aria-label="녹음 가능한 영상">${available.slice(0,6).map(card).join('')}</div>`:
    `<div class="vd-empty">아직 녹음할 장면이 없습니다. ${link('new','첫 영상 등록')}</div>`}
   </section>
   <div class="vd-community">
    <section class="vd-shelf">${head('열린 더빙룸','rooms',playing?.length)}<div class="vd-rows">
     ${playing?.length?playing.slice(0,3).map(roomEntry).join(''):`<div class="vd-empty">${playing?'지금 열린 방이 없습니다.':'방 목록을 불러오지 못했습니다.'}${link('rooms',playing?'방 만들기':'다시 확인')}</div>`}
    </div></section>
    <section class="vd-shelf">${head('배역 모집','open',open.total)}<div class="vd-rows">
     ${open.items.length?open.items.slice(0,3).map(sceneRow).join(''):`<div class="vd-empty">일부 배역을 녹음하고 함께할 사람을 모집해 보세요.${link('clips','장면 찾기')}</div>`}
    </div></section>
   </div>
   ${alerts}`;
  bindShelves(el);
  const mic=one(el,'.vd-mic-box'),toggle=one(el,'[data-v=micCheck]');let tools;
  toggle.onclick=()=>{
   mic.hidden=!mic.hidden;toggle.setAttribute('aria-expanded',!mic.hidden);
   if(!mic.hidden){if(!tools)tools=window.AifectMicrophoneCheck?.bind(one(mic,'.microphone-check'));mic.scrollIntoView({block:'nearest'});}
   else{tools?.destroy();tools=null;mic.innerHTML=window.AifectMicrophoneCheck?.html()||'';}
  };
  registerRouteCleanup(()=>tools?.destroy());
 }
 function workCard(p){
  const title=esc(p.title+' · '+kind(p)+' 관리');
  return `<div class="vd-work-card">${card(p)}${tag('manage','<span aria-hidden="true">⋮</span>',
   `data-id="${esc(p.id)}" title="작품 관리" aria-haspopup="dialog" aria-label="${title}"`)}</div>`;
 }
 const publishScope=p=>p.kind==='source'?'rights':p.kind==='open'?'reuse':'public';
 const publicPrompt=p=>p.kind==='source'?'영상과 가이드 이용 권한을 확인하고 다시 공개할까요?':
  p.kind==='open'?'내 녹음 공개와 합작·파생 작품 재사용에 동의하나요?':'완성작과 내 목소리를 공개할까요?';
 function retakePath(target,roles){
  return 'video-dubbing/'+target+(roles.length?'?retake='+encodeURIComponent(roles.join(',')):'');
 }
 function workWarning(p,action){
  const source=p.kind==='source',linked=p.linked?`연결된 공개 작품이 ${p.linked}개 있습니다. `:'';
  if(action==='publish')return publicPrompt(p);
  if(action==='private')return linked+'이 작품은 나만 볼 수 있게 됩니다. '+
   (p.familyRoot?'다른 버전과 연결된 더빙 작품도 재생할 수 없게 됩니다.':
    source||p.kind==='open'?'연결된 더빙 작품도 재생할 수 없게 됩니다.':'')+
   (p.otherAuthors?'여러 명이 함께 녹음해 혼자 다시 공개할 수 없습니다.':'');
  const effect=source?'이 원본으로 새 녹음과 합작을 시작할 수 없게 됩니다.':
   (p.shared?'이 작품은 다른 참여자도 볼 수 없게 됩니다. ':'')+'원본 영상은 유지됩니다.';
  return linked+effect+' 목록에서 삭제하면 복구할 수 없습니다. '+
   (source?'영상 파일은 보관되며 기존 더빙 작품은 유지됩니다.':'녹음 파일은 보관되며 이 녹음을 사용한 다른 합작은 유지됩니다.');
 }
 async function manageWork(el,button,reload){
  const path=url(button.dataset.id);
  const modal=document.getElementById('dialog');
  dialog('<section class="vd-manage"><h2>작품 관리</h2><p role="status">작품 정보를 확인하고 있습니다.</p></section>');
  const box=one(modal,'.vd-manage'),active=()=>modal.open&&box.isConnected&&el.isConnected;
  const outside=e=>{
   if(!active()||e.target!==modal)return;
   const r=modal.getBoundingClientRect();
   if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)modal.close();
  };
  modal.addEventListener('click',outside);
  modal.addEventListener('close',()=>modal.removeEventListener('click',outside),{once:true});
  let p;
  try{p=await request(path+'/manage');}
  catch(e){if(active())one(box,'p').textContent=e.message;return;}
  if(!active())return;
  const source=p.kind==='source',published=p.visibility==='public';
  const remove=source?'원본 영상 삭제':'녹음 삭제';
  const change=published?'비공개 전환':'공개로 전환';
  const item=(key,label,symbol)=>tag(key,symbol+'<span>'+label+'</span>');
  const info=!p.owner?'참여한 합작입니다. 삭제와 공개 설정은 게시자만 변경할 수 있습니다.':
   p.sourceRemoved?'원본이 삭제되어 새로 녹음할 수 없습니다.':
   source&&!published?'원본을 공개하면 녹음을 시작할 수 있습니다.':
   !published&&p.otherAuthors?'여러 명이 함께 녹음해 혼자 다시 공개할 수 없습니다.':'';
  box.innerHTML=`<small>${kind(p)} · ${published?'공개':'비공개'}</small><h2>${esc(p.title)}</h2>
   <div class="vd-manage-options">
    ${item('view','작품 보기',mark('clips'))}
    ${p.target?item('retake',source?'녹음하기':'다시 녹음',icon('mic')):''}
    ${p.owner&&(published||!p.otherAuthors)?item(published?'private':'publish',change,icon(published?'lock':'share')):''}
    ${p.owner?item('remove',remove,icon('trash')):''}
   </div>${info?`<p>${info}</p>`:''}`;
  box.onclick=e=>{
   const action=e.target.closest('button')?.dataset.v;if(!action)return;
   if(action==='view'||action==='retake'){
    modal.close();
    location.hash=action==='view'?'video-dubbing/'+p.id:retakePath(p.target,p.roles);
    return;
   }
   if(!p.owner||!['remove','publish','private'].includes(action))return;
   const deleting=action==='remove',label=deleting?remove:change;
   box.onclick=null;
   box.innerHTML=`<h2>${label}</h2><b>${esc(p.title)}</b><p>${workWarning(p,action)}</p>
    <div class="inline-actions"><button type="button" class="small-button" data-close-dialog>취소</button>
     <button type="button" class="primary-button${deleting?' danger-button':''}" data-apply>${label}</button></div>
    <p class="form-error" role="alert"></p>`;
   one(box,'[data-close-dialog]').focus();
   const submit=one(box,'[data-apply]');
   submit.onclick=async()=>{
    if(submit.disabled)return;
    submit.disabled=true;submit.textContent='처리 중…';
    try{
     if(deleting)await request(path+'/remove?'+new URLSearchParams({kind:p.kind,visibility:p.visibility}),'DELETE');
     else await request(path+'/'+action,'POST',published?{}:{consent:publishScope(p)});
    }catch(e){
     if(active()){one(box,'.form-error').textContent=e.message;submit.disabled=false;submit.textContent=label;}
     return;
    }
    if(active())modal.close();
    if(!el.isConnected)return;
    toast(label+' 완료','success');
    await run(el,()=>reload(true));
   };
  };
 }
 async function browse(el,key){

  const filter=(k,label,values)=>`<label>${label}<select name="${k}"><option value="">전체</option>${options(values)}</select></label>`;
  const roleNames=Object.fromEntries(Array.from({length:8},(_,i)=>[i+1,i+1+'명']));
  el.innerHTML=title(menus[key])+nav(key)+`<form class="vd-library">
   <div class="vd-find"><div class="vd-row vd-search"><input aria-label="작품 검색" name="q" placeholder="제목, 등록자, 태그 검색"><button>검색</button></div>
    <div class="vd-row vd-tools">${tag('filters',mark('filters')+'<span>조건</span>','aria-expanded="false" aria-controls="vd-options"')}<select aria-label="정렬" name="sort">${options({latest:'최신순',popular:'좋아요순',shortest:'짧은 순'})}</select>
    ${tag('grid',mark('grid'),'aria-label="격자 보기" aria-pressed="true"')}${tag('list',mark('list'),'aria-label="목록 보기" aria-pressed="false"')}</div></div>
   <aside id="vd-options" hidden>
    <div class="vd-filters">${filter('genre','장르',{})}${filter('language','언어',languages)}${filter('roles','배역 수',roleNames)}
    ${filter('length','길이',{short:'30초 이하',mid:'30초 초과~90초',long:'90초 초과'})}</div>
    <div class="vd-options">${checked('guide','원본 음성 있음')}${checked('bg','배경음 있음')}${key!=='saved'?checked('favorite','보관한 작품만'):''}${tag('clear','조건 초기화')}</div>
   </aside>
   <div class="vd-matches"><b aria-live="polite"></b><span></span></div>
   ${alerts}<div class="vd-grid"></div>${tag('more','더 보기','hidden')}</form>`;
  centerTab(el);
  const list=one(el,'.vd-grid'),form=one(el,'form'),more=one(el,'[data-v=more]');let page=0;
  async function load(reset){
   const n=++page;more.hidden=true;
   const q=Object.fromEntries(new FormData(form));
   for(const k of ['guide','bg','favorite'])if(q[k])q[k]='1';
   const data=await catalog(key==='clips'?'source':key,{...q,offset:reset?0:list.children.length,facets:n===1?1:0});if(n!==page)return;
   if(data.genres)input(el,'genre').insertAdjacentHTML('beforeend',data.genres.map(x=>`<option>${esc(x)}</option>`).join(''));
   if(reset)list.replaceChildren();list.insertAdjacentHTML('beforeend',data.items.map(key==='mine'?workCard:card).join(''));more.hidden=!data.more;
   one(el,'.vd-matches b').textContent=menus[key]+' '+data.total+'개';
   const chips=all(form,'aside select,aside input:checked').filter(f=>f.value).map(f=>f.type==='checkbox'?f.parentElement.textContent:f.selectedOptions[0].textContent);
   one(el,'.vd-matches span').textContent=chips.join(' · ');
   one(el,'[data-v=filters] span').textContent=chips.length?'조건 '+chips.length:'조건';
   note(el,list.children.length?'':'조건에 맞는 결과가 없습니다.');
  }
  form.onsubmit=e=>{e.preventDefault();run(el,()=>load(true));};
  form.onchange=e=>{if(e.target.name!=='q')run(el,()=>load(true));};
  form.onclick=e=>{
   const k=e.target.closest('[data-v]')?.dataset.v;
   if(k==='manage'&&key==='mine')return run(el,()=>manageWork(el,e.target.closest('button'),load));
   if(k==='more')run(el,()=>load(false));
   if(k==='clear'){form.reset();run(el,()=>load(true));}
   if(k==='filters'){const panel=one(form,'aside');panel.hidden=!panel.hidden;one(form,'[data-v=filters]').setAttribute('aria-expanded',!panel.hidden);}
   if(['grid','list'].includes(k)){list.classList.toggle('vd-as-list',k==='list');for(const v of ['grid','list'])one(form,'[data-v='+v+']').setAttribute('aria-pressed',k===v);}
  };
  if(key==='mine')registerRouteCleanup(()=>document.querySelector('#dialog .vd-manage')?.closest('dialog')?.close());
  await load(true);
 }
 // Round a range instead of showing an exact countdown for a variable server workload.
 const timeLabel=n=>[n>=60?Math.floor(n/60)+'분':'',n%60?n%60+'초':''].filter(Boolean).join(' ')||'0초';
 function timeRange(seconds,measured=false){
  if(!Number.isFinite(seconds)||seconds<=0)return '';
  if(seconds<=6)return '약 5초';
  const unit=seconds>300?30:seconds>60?10:5;
  const low=Math.max(unit,Math.floor(seconds*(measured ? .8 : .7)/unit)*unit);
  const high=Math.max(low+unit,Math.ceil(seconds*(measured?1.3:1.6)/unit)*unit);
  return '약 '+timeLabel(low)+'~'+timeLabel(high);
 }
 function sendVideo(path,file,onProgress){
  if(typeof XMLHttpRequest==='undefined')return request(path,'PUT',file);
  return new Promise((resolve,reject)=>{
   const xhr=new XMLHttpRequest();
   xhr.open('PUT',path);
   xhr.setRequestHeader('Content-Type',file.type||'application/octet-stream');
   xhr.responseType='json';
   const start=performance.now();
   xhr.upload.onprogress=e=>onProgress(e.loaded,e.lengthComputable?e.total:file.size,(performance.now()-start)/1000);
   xhr.onerror=xhr.onabort=()=>reject(Error('파일 전송이 중단되었습니다. 연결을 확인하고 다시 시도해 주세요.'));
   xhr.onload=()=>xhr.status>=200&&xhr.status<300&&xhr.response?.id?resolve(xhr.response):
    reject(Error(xhr.response?.error||'영상 전송을 완료하지 못했습니다. 다시 시도해 주세요.'));
   xhr.send(file);
  });
 }

 // The saved square uses the video's natural dimensions, independent of how
 // much padding or letterboxing surrounds it on the device.
 const bound=(n,max=10000)=>Math.max(0,Math.min(max,n));
 function portraitRect(w,h,crop){
  const {size,x,y}=crop||{size:10000,x:5000,y:5000};
  const side=Math.min(w,h)*size/10000;
  return [(w-side)*x/10000,(h-side)*y/10000,side,side];
 }
 function drawPortrait(canvas,v,crop){
  const rect=portraitRect(v.videoWidth||v.width,v.videoHeight||v.height,crop);
  canvas.getContext('2d').drawImage(v,...rect,0,0,canvas.width,canvas.height);
 }
 function faceCanvas(r,frame=r.frame,extra=''){
  return `<canvas data-face-id="${esc(r.id)}" data-frame="${frame||0}" width="180" height="180" ${extra}></canvas>`;
 }
 function cropRole(el,video,role,ms,first,apply){
  const modal=document.createElement('dialog'),events=new AbortController();
  const signal=events.signal;
  modal.className='vd-crop';modal.setAttribute('aria-labelledby','vd-photo-title');
  const start=Math.min(ms-1,Math.round(video.currentTime*1000));
  let frame=(role.crop||role.frame)?role.frame:start, crop={...role.crop||{x:5000,y:5000,size:4200}};
  let drag=null,changed=false;
  video.pause();video.ontimeupdate=null;
  modal.innerHTML=`<header><h2 id="vd-photo-title">${esc(role.name||'배역')} · 배역 사진</h2><button type="button" data-photo="cancel" aria-label="닫기">×</button></header>
   <div class="vd-photo-stage"><canvas tabindex="0" aria-label="얼굴 위치 선택. 방향키로 이동하고 더하기 또는 빼기로 크기를 조절할 수 있습니다."></canvas></div>
   <div class="vd-photo-time"><button type="button" data-photo="prev" aria-label="0.1초 전">${mark('prev')}</button>
    <input type="range" name="still" min="0" max="${ms-1}" step="1" aria-label="장면 선택" value="${frame}">
    <output></output><button type="button" data-photo="next" aria-label="0.1초 후">${mark('next')}</button></div>
   <div class="vd-photo-size"><canvas width="192" height="192" aria-label="배역 사진 미리보기"></canvas>
    <div><b>얼굴에 맞춰 영역을 옮겨 주세요.</b>
    <label>크기<input type="range" name="scale" min="600" max="10000" step="10" value="${crop.size}"></label></div></div>
   <footer><button type="button" data-photo="now">현재 장면</button>${first==null?'':'<button type="button" data-photo="cue">첫 대사</button>'}
    <button type="button" class="vd-main" data-photo="save" disabled>사진 지정</button></footer>`;
  el.append(modal);
  const canvas=one(modal,'.vd-photo-stage canvas'),thumb=one(modal,'.vd-photo-size canvas');
  const time=input(modal,'still'),scale=input(modal,'scale'),save=one(modal,'[data-photo=save]');
  const ctx=canvas.getContext('2d'),label=one(modal,'.vd-photo-size b');
  // A newly loaded video can have dimensions before the decoder presents its
  // first frame. Keep one clean still, and draw every selection on top of it.
  const still=document.createElement('canvas'),image=still.getContext('2d');
  let captured=-1,retry=0,attempts=0;
  function paint(){
   if(!video.videoWidth||!video.videoHeight||video.seeking||video.readyState<2||signal.aborted||Math.abs(video.currentTime*1000-frame)>100)return;
   const w=video.videoWidth,h=video.videoHeight;
   if(captured!==frame){
    still.width=w;still.height=h;
    image.drawImage(video,0,0,w,h);
    if(!image.getImageData(w>>1,h>>1,1,1).data[3]){
     if(!retry&&attempts++<45)retry=requestAnimationFrame(()=>{retry=0;paint();});
     else if(!retry)failed();
     return;
    }
    captured=frame;
   }
   if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
   const [x,y,s]=portraitRect(w,h,crop),unit=w/Math.max(1,canvas.getBoundingClientRect().width);
   ctx.drawImage(still,0,0);
   ctx.fillStyle='rgba(4,8,16,.62)';ctx.beginPath();ctx.rect(0,0,w,h);ctx.rect(x,y,s,s);ctx.fill('evenodd');
   ctx.lineWidth=2*unit;ctx.strokeStyle='#8EDDD2';ctx.strokeRect(x,y,s,s);
   ctx.fillStyle='#8EDDD2';
   for(const dx of [0,s])for(const dy of [0,s]){ctx.beginPath();ctx.arc(x+dx,y+dy,4*unit,0,2*Math.PI);ctx.fill();}
   drawPortrait(thumb,still,crop);save.disabled=false;
   label.textContent='얼굴에 맞춰 영역을 옮겨 주세요.';
  }
  function seek(t){
   frame=Math.round(bound(t,ms-1));time.value=frame;one(modal,'output').textContent=fmt(frame);
   save.disabled=true;drag=null;attempts=0;
   if(video.readyState>=1&&(captured<0||Math.abs(video.currentTime*1000-frame)>.5))video.currentTime=frame/1000;
   paint();
  }
  const point=e=>{
   const r=canvas.getBoundingClientRect();
   return [(e.clientX-r.left)*canvas.width/r.width,(e.clientY-r.top)*canvas.height/r.height];
  };
  function move(cx,cy,sz=crop.size){
   const w=canvas.width,h=canvas.height;
   const size=Math.round(Math.max(600,bound(sz))),s=size*Math.min(w,h)/10000;
   const pos=(c,n)=>n===s?5000:Math.round(bound((c-s/2)*10000/(n-s)));
   crop={x:pos(cx,w),y:pos(cy,h),size};scale.value=size;paint();
  }
  function adjust(dx,dy,size){
   const [x,y,s]=portraitRect(canvas.width,canvas.height,crop);
   move(x+s/2+dx,y+s/2+dy,size);
  }
  canvas.onpointerdown=e=>{
   if(!e.isPrimary||e.button!==0||save.disabled)return;
   canvas.setPointerCapture(e.pointerId);
   const [px,py]=point(e),[x,y,s]=portraitRect(canvas.width,canvas.height,crop);
   const cx=x+s/2,cy=y+s/2,pad=Math.min(s/3,16*canvas.width/canvas.getBoundingClientRect().width);
   const corner=Math.abs(Math.abs(px-cx)-s/2)<pad&&Math.abs(Math.abs(py-cy)-s/2)<pad;
   const inside=Math.abs(px-cx)<=s/2&&Math.abs(py-cy)<=s/2;
   drag={id:e.pointerId,cx,cy,corner,dx:inside?px-cx:0,dy:inside?py-cy:0};
   if(!inside&&!corner)move(px,py);
  };
  canvas.onpointermove=e=>{
   if(!drag||drag.id!==e.pointerId)return;
   const [x,y]=point(e);
   if(drag.corner)move(drag.cx,drag.cy,20000*Math.max(Math.abs(x-drag.cx),Math.abs(y-drag.cy))/Math.min(canvas.width,canvas.height));
   else move(x-drag.dx,y-drag.dy);
  };
  canvas.onlostpointercapture=()=>{drag=null;};
  canvas.onkeydown=e=>{
   const d=e.shiftKey?12:2;
   const step={ArrowLeft:[-d,0],ArrowRight:[d,0],ArrowDown:[0,d],ArrowUp:[0,-d],'+':[0,0,crop.size+200],'-':[0,0,crop.size-200]}[e.key];
   if(step){e.preventDefault();adjust(...step);}
  };
  time.oninput=()=>seek(+time.value);
  scale.oninput=()=>adjust(0,0,+scale.value);
  modal.onclick=e=>{
   const op=e.target.closest('[data-photo]')?.dataset.photo;
   if(op==='cancel'||(e.target===modal&&!insideDialog(e,modal)))modal.close();
   if(op==='save'&&!save.disabled){changed=true;apply(frame,crop);modal.close();}
   if(op==='now')seek(start);
   if(op==='cue')seek(first);
   if(op==='prev'||op==='next')seek(frame+(op==='prev'?-100:100));
  };
  const close=()=>{
   events.abort();cancelAnimationFrame(retry);modal.remove();
   if(!changed&&video.isConnected&&video.readyState>=1)video.currentTime=start/1000;
  };
  modal.onclose=close;
  video.addEventListener('loadedmetadata',()=>seek(frame),{signal});
  for(const event of ['loadeddata','seeked','canplay'])video.addEventListener(event,paint,{signal});
  const failed=()=>{label.textContent='장면을 불러오지 못했습니다. 영상을 확인해 주세요.';save.disabled=true;};
  video.addEventListener('error',failed,{signal});
  modal.showModal();seek(frame);if(video.error)failed();
  return ()=>{if(modal.open)modal.close();events.abort();};
 }
 function insideDialog(e,dialog){
  const rect=dialog.getBoundingClientRect();
  return e.clientX>=rect.left&&e.clientX<=rect.right&&e.clientY>=rect.top&&e.clientY<=rect.bottom;
 }

 async function studio(el,previous){
  let origin=previous,job,stop=false,src='',file,closePhoto,photoLoad;
  registerRouteCleanup(()=>{closePhoto?.();photoLoad?.abort();});
  registerRouteCleanup(()=>{stop=true;clearTimeout(previewTimer);URL.revokeObjectURL(src);});
  el.innerHTML=title('영상 등록')+`<div class="vd-columns"><section><video playsinline controls></video>
   <label>영상 파일<input type="file" name="file" accept="video/mp4,video/webm,video/quicktime"></label>
   <div class="vd-row"><label>시작(초)<input type="number" name="from" min="0" step=".01" value="0"></label><label>사용 길이(초)<input type="number" name="ms" min=".3" max="300" step=".01" value="15"></label></div>
   <small>MP4 · MOV · WebM, 최대 96MB. 사용할 구간은 300초(5분) 이내로 선택해 주세요.</small>
   <div class="vd-row">${checked('stt','자동 자막',true)}${checked('mr','MR로 배경음 유지')}${checked('guide','원본 가이드 제공')}</div>
   ${checked('rights','영상·음악·대사와 더빙, 선택한 가이드의 이용 허락을 받았습니다.')}
   <div class="vd-job-time" hidden><div><strong role="status"></strong><b></b></div><progress aria-label="영상 파일 전송" max="100" hidden></progress><small></small></div>
   <div class="vd-row">${tag('process','영상 처리','class="vd-main"')}${tag('cancel','처리 취소','hidden')}${tag('retry','재시도','hidden')}</div>${alerts}
   </section><aside><label>제목<input name="title" maxlength="100"></label><label>소개<textarea name="description" maxlength="800"></textarea></label>
   <label>원본 출처·권리자<input name="credit" maxlength="250" placeholder="창작자 또는 원본 링크"></label><label>장르<input name="genre"></label><label>대사 언어<select name="language"><option value="">미지정</option>${options(languages)}</select></label><label>태그<input name="tags"></label>
   ${checked('allows','더빙과 합작 허용',true)}</aside></div><section class="vd-edit" hidden></section>`;
  const v=one(el,'video'),edit=one(el,'.vd-edit'),btn=k=>one(el,'[data-v="'+k+'"]');
  const panel=one(el,'.vd-job-time'),bar=one(panel,'progress'),heading=one(panel,'strong'),estimate=one(panel,'b'),hint=one(panel,'small');
  let revision=0,previewTimer,plan=null;
  const settings=()=>({ms:Math.round(+text(el,'ms')*1000),guide:input(el,'guide').checked,mr:input(el,'mr').checked,stt:input(el,'stt').checked});
  const working=enabled=>{
   btn('process').disabled=btn('retry').disabled=enabled;
   for(const key of ['file','from','ms','guide','mr','stt','rights'])input(el,key).disabled=enabled;
   if(enabled){clearTimeout(previewTimer);revision++;btn('retry').hidden=true;note(el,'');}
   else{panel.hidden=true;btn('cancel').hidden=true;}
  };
  function showTime(label,time,details,percent){
   if(stop)return;
   panel.hidden=false;
   if(heading.textContent!==label)heading.textContent=label;
   estimate.textContent=time;hint.textContent=details;
   bar.hidden=percent==null;
   if(percent!=null)bar.value=percent;
  }
  function preview(){
   if(stop||btn('process').disabled)return;
   const ticket=++revision,options=settings();
   clearTimeout(previewTimer);plan=null;panel.hidden=true;
   if(!file||file.size>96000000||!(options.ms>=300&&options.ms<=300000))return;
   btn('retry').hidden=true;
   previewTimer=setTimeout(async()=>{
    try{
     const q=new URLSearchParams(Object.entries(options).map(([k,v])=>[k,String(+v)]));
     const timing=await request(jobs+'/estimate?'+q);
     if(stop||ticket!==revision)return;
     plan=timing;
     const duration=timing.wait==null?'대기 시간 미정':timeRange(timing.wait+timing.seconds,timing.measured);
     const ahead=timing.ahead?'앞선 영상 '+timing.ahead+(timing.wait==null?'건 이상':'건')+' · ':'';
     showTime('전송 후 예상 시간',duration,ahead+'파일 전송 시간 제외 · 서버 상황에 따라 달라집니다.');
    }catch{ /* A missing estimate must never prevent processing a file. */ }
   },260);
  }
  for(const key of ['ms','mr','guide','stt'])input(el,key).addEventListener('input',preview);
  function transfer(loaded,total,elapsed){
   const percent=total>0?Math.min(100,Math.floor(100*loaded/total)):0;
   const seconds=loaded>0&&total>loaded&&elapsed>=.5?(total-loaded)*elapsed/loaded:0;
   const size=value=>(value/1e6).toFixed(1)+' MB';
   const label=percent===100?'서버 수신 확인 중':'파일 전송 중';
   const details=seconds?'전송 완료까지 '+timeRange(seconds,true):percent===100?'파일을 확인하고 있습니다.':'전송 속도를 측정하고 있습니다.';
   showTime(label,percent+'%',size(loaded)+' / '+size(total)+' · '+details,percent);
  }
  function showJob(state,options){
   if('timing' in state)plan=state.timing;
   const elapsed=state.stepSeconds||0;
   if(state.state==='receiving')return showTime('파일 수신 중','','서버에서 파일을 확인하고 있습니다.');
   if(state.state==='queued'){
    const ahead=plan?.ahead?'앞선 영상 '+plan.ahead+(plan.wait==null?'건 이상':'건')+' · ':'';
    const late=plan&&!plan.ahead&&elapsed>15;
    const wait=plan?.wait==null?'대기 시간 확인 중':plan.ahead?'예상 대기 '+timeRange(plan.wait):
     late?'예상보다 늦어지고 있습니다':'15초 이내 시작 예상';
    const tail=plan?'처리 예상 '+timeRange(plan.seconds,plan.measured):'처리 순서를 확인하고 있습니다.';
    return showTime('처리 대기 중',wait,ahead+timeLabel(elapsed)+' 대기 · '+tail);
   }
   const names={verify:'영상 검사 중',captions:options.stt?'자동 자막 인식 중':'음성 확인 중',separate:options.mr?'MR 분리 중':'배경음 설정 중',encode:'영상 변환 중',upload:'결과 저장 중'};
   const order=Object.keys(names),pos=order.indexOf(state.step);
   const stages=plan?.stages;
   const late=stages&&pos>=0&&elapsed>Math.max(15,stages[state.step]*1.8);
   const seconds=stages&&pos>=0?order.slice(pos+1).reduce((n,k)=>n+stages[k],Math.max(0,stages[state.step]-elapsed)):0;
   const left=late||!stages||pos<0?'남은 시간 확인 중':seconds<=6&&state.step==='upload'?'마무리 중':'완료까지 '+timeRange(Math.max(1,seconds),plan.measured);
   const detail=late?'예상보다 오래 걸리고 있습니다.':state.step==='upload'?'변환한 영상과 음성을 저장하고 있습니다.':'처리가 끝나면 대사를 편집할 수 있습니다.';
   showTime(names[state.step]||'영상 처리 중',left,'현재 단계 '+timeLabel(elapsed)+' 경과 · '+detail);
  }
  let roles=[],lines=[];
  const tiles=()=>all(edit,'.vd-character').map(row=>({...roles.find(r=>r.id===row.dataset.key),id:row.dataset.key,name:text(row,'name'),color:text(row,'color'),frame:+row.dataset.frame}));
  const cues=()=>all(edit,'.vd-cue').map(row=>{
   const id=row.dataset.key,old=lines.find(l=>l.id===id);
   const cue={id,role:text(row,'role'),text:text(row,'line'),start:Math.round(text(row,'start')*1000),end:Math.round(text(row,'end')*1000)};
   if(old&&old.start===cue.start&&old.end===cue.end&&old.text===cue.text)cue.words=old.words;
   return cue;
  });
  function redraw(){
   // Reuse only pictures decoded for this movie and the exact same selection.
   const previous=new Map(all(edit,'canvas[data-face-id]').filter(c=>c.portraitKey).map(c=>[c.portraitKey,c]));
   edit.hidden=false;edit.innerHTML=`<div class="vd-row"><h2>배역</h2>${tag('addRole','배역 추가',roles.length>=8?'disabled':'')}</div>
   <small>영상에서 원하는 장면을 멈춘 후 배역마다 얼굴을 지정할 수 있습니다.</small>
   <div class="vd-characters">${roles.map(r=>`<div class="vd-character" data-key="${r.id}" data-frame="${r.frame||0}" style="--role:${r.color}">
    <div class="vd-photo-head">
     <button type="button" class="vd-face" data-v="frame" aria-label="${esc(r.name)} 사진 편집">${r.crop||r.frame?faceCanvas(r):icon('plus')}</button>
     <div><input name="name" aria-label="배역 이름" value="${esc(r.name)}"><small>대사 ${lines.filter(l=>l.role===r.id).length}개${r.crop||r.frame?' · '+fmt(r.frame):''}</small></div>
     <input aria-label="배역 색상" type="color" name="color" value="${r.color}">
    </div><div class="vd-photo-actions">${tag('frame',r.crop?'사진 수정':'얼굴 자르기')}${r.crop||r.frame?tag('clearFace','사진 해제'):''}${tag('removeRole','삭제',roles.length===1?'disabled':'')}</div></div>`).join('')}</div>
   <div class="vd-row"><h2>대사 편집</h2>${tag('addLine','현재 위치에 추가')}</div><small>시간은 초 단위입니다. 같은 배역의 구간이 겹치지 않게 설정해 주세요.</small>
   ${lines.map((l,i)=>`<div class="vd-cue" data-key="${l.id}"><select name="role" aria-label="배역">${roles.map(r=>`<option value="${r.id}" ${l.role===r.id?'selected':''}>${esc(r.name)}</option>`).join('')}</select><input name="start" aria-label="시작" type="number" step=".001" value="${l.start/1000}"><input name="end" aria-label="종료" type="number" step=".001" value="${l.end/1000}"><input name="line" aria-label="대사" value="${esc(l.text)}">${tag('playLine','재생')}${tag('split','분할')}${tag('merge','합치기')}${tag('remove','삭제')}</div>`).join('')}
   ${tag('publish','영상 게시','class="vd-main"')}`;
   photoLoad?.abort();photoLoad=new AbortController();
   for(const c of all(edit,'canvas[data-face-id]')){
    const role=roles.find(r=>r.id===c.dataset.faceId);
    const saved=previous.get(portraitKey(v.src,role));
    if(saved)c.replaceWith(saved);
   }
   void faces(edit,{roles},photoLoad.signal,v.src);
  }
  const newRole=()=>({id:crypto.randomUUID(),name:'배역 '+(roles.length+1),color:['#8eddd2','#cbaafb','#fab7d6'][roles.length%3]});
  function ready(j){
   if(j.draft==='registered'||j.draft==='restricted'){
    edit.hidden=true;job=null;
    note(el,j.draft==='registered'?'이미 등록한 영상입니다. 내 작업에서 원본 영상을 열어 새 버전을 만들어 주세요.':'등록이 제한된 영상입니다.');
    return;
   }
   job=j;roles=[newRole()];lines=(job.info.captions||[]).map(c=>({...c,id:crypto.randomUUID(),role:roles[0].id}));
   v.src=jobs+'/'+job.id+'/movie';redraw();
   const reuse=job.draft==='retired'?'이전 처리 결과를 불러왔습니다. 게시하면 새 작품으로 등록됩니다. ':'';
   const script=lines.length?`자동 자막 ${lines.length}개를 불러왔습니다. 배역과 시간을 확인해 주세요.`:
    job.info.stt==='no-dialogue'?'인식된 대사가 없습니다. 대사를 직접 추가하거나 전체 이어서 녹음할 수 있습니다.':
    input(el,'stt').checked?'자동 자막을 생성하지 못했습니다. 대사를 직접 추가하거나 전체 이어서 녹음할 수 있습니다.':
    '대사를 직접 추가하거나 전체 이어서 녹음할 수 있습니다.';
   note(el,reuse+(job.info.mr?'배경음 분리 완료. ':'배경음은 음소거됩니다. ')+script);
  }
  if(origin){
   job={id:origin.jobId,state:'ready',info:origin};roles=origin.roles;lines=origin.lines;
   v.src=media(origin,'movie');for(const n of ['title','description','genre','tags','language','credit'])input(el,n).value=origin[n];
   input(el,'rights').checked=false;redraw();
  }
  input(el,'file').onchange=()=>{
   file=input(el,'file').files[0];preview();note(el,'');if(!file)return;
   job=null;edit.hidden=true;photoLoad?.abort();URL.revokeObjectURL(src);v.src=src=URL.createObjectURL(file);
   v.onloadedmetadata=()=>{input(el,'ms').value=Math.min(300,Math.floor(v.duration*100)/100);v.onloadedmetadata=null;preview();};
  };
  async function watch(){
   const options=settings();
   let lastTiming=0;
   if(stop)return;
   btn('cancel').hidden=false;
   while(!stop&&['queued','receiving','running'].includes(job.state)){
    showJob(job,options);
    if(lastTiming)await new Promise(ok=>setTimeout(ok,1800));
    if(stop)return;
    const refresh=!lastTiming||job.state==='queued'&&Date.now()-lastTiming>=10000;
    if(refresh)lastTiming=Date.now();
    job=await request(jobs+'/'+job.id+(refresh?'?timing=1':''));
   }
   if(stop)return;
   btn('retry').hidden=job.state!=='failed';
   if(job.state==='ready')ready(job);else note(el,job.error||'처리가 취소되었습니다.');
  }
  el.onclick=e=>{
   const k=e.target.closest('[data-v]')?.dataset.v;if(!k)return;
   run(el,async()=>{
    if(k==='cancel'){
     btn('cancel').disabled=true;
     try{await request(jobs+'/'+job.id,'DELETE');}finally{btn('cancel').disabled=false;}
     return;
    }
    if(k==='retry'||k==='process'){
     if(btn(k).disabled)return;
     if(k==='process'&&(!file||!input(el,'rights').checked))throw Error('영상 파일과 이용 허락을 확인해 주세요.');
     if(k==='process'&&file.size>96000000)throw Error('96MB 이하의 영상을 선택해 주세요.');
     working(true);
     try{
      if(k==='retry'){
       showTime('다시 시도 중','','처리 순서를 확인하고 있습니다.');
       job=await request(jobs+'/'+job.id+'/retry','POST',{});
      }else{
       showTime('영상 확인 중',plan?.wait!=null?'전송 후 '+timeRange(plan.wait+plan.seconds,plan.measured):'','동일한 영상이 등록되어 있는지 확인하고 있습니다.');
       const sha256=[...new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))].map(n=>n.toString(16).padStart(2,'0')).join('');
       if(stop)return;
       job=await request(jobs,'POST',{sha256,from:Math.round(text(el,'from')*1000),rights:true,...settings()});
       if(job.state==='upload'){
        transfer(0,file.size,0);
        job=await sendVideo(jobs+'/'+job.id+'/source',file,transfer);
       }
      }
      await watch();
     }finally{if(!stop)working(false);}
     return;
    }
    roles=tiles();lines=cues();const ri=roles.findIndex(r=>r.id===e.target.closest('.vd-character')?.dataset.key),i=lines.findIndex(l=>l.id===e.target.closest('.vd-cue')?.dataset.key),l=lines[i],at=Math.round(v.currentTime*1000);
    if(k==='addRole'&&roles.length<8)roles.push(newRole());
    if(k==='frame'&&ri>=0){
     const role=roles[ri],first=lines.filter(l=>l.role===role.id).sort((a,b)=>a.start-b.start)[0]?.start;
     closePhoto=cropRole(el,v,role,job.info.ms,first,(frame,crop)=>{
      role.frame=frame;role.crop=crop;redraw();
      one(all(edit,'.vd-character')[ri],'.vd-photo-actions button').focus({preventScroll:true});
     });
     return;
    }
    if(k==='clearFace'&&ri>=0){delete roles[ri].crop;roles[ri].frame=0;}

    if(k==='removeRole'&&roles.length>1){roles.splice(ri,1);for(const x of lines)if(!roles.some(r=>r.id===x.role))x.role=roles[0].id;}
    if(k==='addLine')lines.push({id:crypto.randomUUID(),text:'',start:at,end:Math.min(at+3000,job.info.ms),role:roles[0].id});
    if(k==='remove')lines.splice(i,1);
    if(k==='playLine'){v.currentTime=l.start/1000;v.ontimeupdate=()=>{if(v.currentTime*1000>=l.end){v.pause();v.ontimeupdate=null;}};await v.play();return;}
    if(k==='split'){delete l.words;const mid=Math.floor((l.start+l.end)/2),cut=Math.ceil(l.text.length/2);lines.splice(i+1,0,{...l,id:crypto.randomUUID(),start:mid,text:l.text.slice(cut)});l.end=mid;l.text=l.text.slice(0,cut);}
    if(k==='merge'&&lines[i+1]){delete l.words;const other=lines.splice(i+1,1)[0];l.end=other.end;l.text+=' '+other.text;}
    if(k==='publish'){
     if(!input(el,'rights').checked)throw Error('이용 권한을 확인해 주세요.');
     const values=Object.fromEntries(['title','description','credit','genre','tags','language'].map(n=>[n,text(el,n)]));
     const p=await request(posts,'POST',{...values,job:job.id,previous:origin?.id,rights:true,allows:input(el,'allows').checked,roles,lines});
     location.hash='video-dubbing/'+p.id;return;
    }
    redraw();
   });
  };
 }

 // One request per original cue, even when several cues were recorded together.
 // Count acknowledged files only. A pending final POST is a separate phase.
 const audioProgressHTML=`<div class="vd-job-time" data-audio-progress hidden>
  <div><strong role="status" aria-atomic="true"></strong><b></b></div>
  <progress></progress><small></small></div>`;
 function audioProgress(el,signal){
  const panel=one(el,'[data-audio-progress]'),heading=one(panel,'strong'),time=one(panel,'b'),bar=one(panel,'progress'),hint=one(panel,'small');
  const started=performance.now();
  let advanced=started,message='';
  function tick(){
   const now=performance.now();
   time.textContent=Math.floor((now-started)/1000)+'초 경과';
   hint.textContent=(now-advanced>=8000?'응답이 늦어지고 있습니다. ':'')+message;
  }
  const timer=setInterval(tick,1000);
  function stop(){
   clearInterval(timer);signal.removeEventListener('abort',stop);
   panel.hidden=true;
  }
  signal.addEventListener('abort',stop,{once:true});
  function show(label,details,count,total){
   panel.hidden=false;advanced=performance.now();message=details;
   const progress=total?` · ${count}/${total}개 (${Math.floor(100*count/total)}%)`:'';
   heading.textContent=label+progress;
   bar.hidden=false;bar.setAttribute('aria-label',label);
   if(total){bar.max=total;bar.value=count;}else bar.removeAttribute('value');
   tick();
  }
  function fail(label,details){
   stop();panel.hidden=false;bar.hidden=true;time.textContent='';
   heading.textContent=label;hint.textContent=details;
  }
  return {show,stop,fail};
 }
 async function audioRequest(signal,send,timeout=45000){
  if(signal.aborted)throw new DOMException('화면이 닫혔습니다.','AbortError');
  const controller=new AbortController(),cancel=()=>controller.abort();
  signal.addEventListener('abort',cancel,{once:true});
  const timer=setTimeout(cancel,timeout);
  try{return await send(controller.signal);}
  catch(e){
   if(controller.signal.aborted&&!signal.aborted)throw Error('서버 응답 시간이 초과됐습니다.');
   if(e instanceof TypeError||e instanceof SyntaxError)throw Error('서버 응답을 확인할 수 없습니다.');
   throw e;
  }finally{
   clearTimeout(timer);signal.removeEventListener('abort',cancel);
  }
 }
 function memberProfile(uid,label){
  return uid?`<button type="button" class="vd-member-link" data-profile-preview="member:${esc(uid)}" aria-haspopup="dialog">${esc(label)}</button>`:esc(label);
 }
 function castLayer(p,t){
  const lines=p.recordingLines||p.lines,index=lines.findIndex(l=>l.id===t.line),cue=lines[index];
  const allowed=t.leadMs?AifectDubbing.videoCountInMs(lines,index,cue.end):0;
  const skipMs=Math.min(t.leadMs||0,Math.max(0,-(t.offset||0)-allowed));
  return {...t,start:cue.start,skipMs};
 }
 function myRecording(p,uid){
  const mine=p.tracks.filter(t=>uid&&t.owner===uid);
  if(!mine.length)return null;
  const names=p.roles.filter(r=>mine.some(t=>t.role===r.id)).map(r=>r.name);
  const starts=mine.map(t=>castLayer(p,t)).map(t=>t.start+(t.offset||0)+t.skipMs);
  return {roles:names.join(' · '),count:mine.length,from:Math.max(0,Math.min(...starts)-200)};
 }
 // The movie holds only the MR. Original dialogue is a separate, authorized
 // track and must never be added to a cast mix or carried into the recorder.
 function hasSourceVoice(p){
  return p.kind==='source'&&!!p.enabled&&!!p.guide&&!p.isScript&&!p.tracks.length;
 }
 async function sourceVoice(p,clock){
  const v=clock.video,signal=clock.aborter.signal;
  const buffer=await audioRequest(signal,s=>clock.decode(media(p,'guide'),s));
  if(signal.aborted)return;
  const level=()=>v.muted?0:v.volume;
  const layer={start:0,buffer,volume:level()};
  v.addEventListener('volumechange',()=>clock.volume(layer,level()),{signal});
  return [layer];
 }
 function relatedWorks(container,version,signal){
  // Both lists use the same public, visibility-filtered catalogue as Play.
  // A stalled list must not block the other one, recording or playback.
  for(const [kind,label,empty] of [['complete','완성작','아직 공개된 완성작이 없습니다.'],['open','배역 모집','현재 모집 중인 배역이 없습니다.']]){
   const section=document.createElement('section');
   section.className='vd-shelf';
   section.innerHTML=`<div class="vd-heading"><h2>${label} <span></span></h2></div>
    <div class="vd-rows"><div class="vd-empty" role="status"></div></div>
    <button type="button" hidden></button>`;
   container.append(section);
   const count=one(section,'h2 span'),status=one(section,'[role=status]'),more=one(section,'button');
   let offset=0,pending=[],hasMore=true,busy=false;
   const seen=new Set();
   async function show(){
    if(busy||signal.aborted)return;
    busy=true;more.disabled=true;
    try{
     if(!pending.length&&hasMore){
      status.hidden=false;status.textContent=label+' 목록을 불러오고 있습니다.';
      const page=await catalog(kind,{version,offset},signal);
      if(signal.aborted||!section.isConnected)return;
      count.textContent=page.total;
      offset+=page.items.length;hasMore=page.more&&page.items.length>0;
      pending=page.items.filter(item=>!seen.has(item.id));
     }
     const next=pending.splice(0,seen.size?6:3);
     for(const item of next)seen.add(item.id);
     status.insertAdjacentHTML('beforebegin',next.map(sceneRow).join(''));
     status.hidden=seen.size>0;status.textContent=empty;
     more.hidden=!pending.length&&!hasMore;
     more.textContent=label+' 더 보기';
    }catch(e){
     if(signal.aborted||!section.isConnected)return;
     status.hidden=false;status.textContent=label+' 목록을 불러오지 못했습니다.';
     more.hidden=false;more.textContent=label+' 다시 불러오기';
    }finally{busy=false;more.disabled=false;}
   }
   more.onclick=show;void show();
  }
 }
 async function detail(el,p){
  const taken=new Set(p.tracks.map(t=>t.role)),free=p.roles.filter(r=>!taken.has(r.id)),chosen=new Set();
  const join=p.kind==='open',mine=myRecording(p,me?.id);
  const whole=!!p.recordingLines?.length;
  const source=p.kind==='source',original=hasSourceVoice(p);
  const can=p.enabled&&free.length&&(whole||p.lines.length)&&p.visibility==='public';
  const ref=new URLSearchParams(location.hash.split('?')[1]);
  const fromBrowse=p.kind==='complete'&&p.visibility==='public'&&ref.has('browse');
  const backTab=['recommended','following','popular','latest'].includes(ref.get('browse'))?ref.get('browse'):'recommended';
  const back=playHref('browse',backTab,ref.get('type')==='all'?'all':'dubbing');
  const header=fromBrowse?`<div class="vd-heading"><a class="vd-back" href="${esc(back)}">${icon('chevron-left')}<span>둘러보기</span></a><h1>${esc(p.title)}</h1></div>`:title(p.title);
  el.innerHTML=header+`<div class="vd-columns"><section><div class="vd-screen">${video(p)}<div class="vd-caption"></div></div>
   ${mine?`<div class="vd-row"><b>내 녹음 · ${esc(mine.roles)} · ${whole?'전체 영상':`대사 ${mine.count}개`}</b>${tag('playMine',whole?'내 녹음 재생':'내 첫 대사부터 재생','class="vd-main" disabled')}${join&&p.mine&&!p.sourceRemoved?tag('removeRecruitment','반곡 삭제 후 다시 녹음'):''}</div>`:''}
   ${p.tracks.length||original?audioProgressHTML+tag('retryAudio','음성 다시 불러오기','hidden'):source?
    '<small>'+(p.mr?'원본 음성이 제공되지 않아 배경음만 재생됩니다.':'원본 음성이 제공되지 않는 영상입니다.')+'</small>':''}
   <div class="vd-row"><b>${kind(p)} · ${memberProfile(p.owner,p.name)}</b><small>${fmt(p.ms)} · 배역 ${p.roles.length}명 · ${whole?'전체 이어서 녹음':`대사 ${p.lines.length}개`}</small></div>
   <p>${esc(p.description)}</p><small>출처 · ${esc(p.credit)}　${esc(p.genre)} ${esc(p.tags)}</small>
   <div class="vd-row">${p.sourceRemoved?'<small>원본 삭제됨 · 기존 작품만 감상할 수 있습니다.</small>':p.kind!=='source'?link(p.version,'원본 영상') : link('rooms','더빙룸')}
   ${p.visibility==='public'?tag('like',icon('heart')+' 좋아요 '+p.likes,'aria-pressed="'+!!p.liked+'"')+tag('save',p.saved?'보관 취소':'보관')+window.AifectSupport.reportButton('video',p.id,p.owner):'비공개'}
   ${p.mine&&p.kind==='source'&&p.visibility==='public'?tag('edit','새 버전 만들기'):''}${p.mine&&p.visibility==='public'?tag('private','비공개 전환'):p.mine&&p.tracks.every(t=>t.owner===me.id)?tag('republish','공개로 전환'):''}
   ${p.tracks.some(t=>t.owner===me.id)?tag('revoke','녹음 동의 철회'):''}</div></section>
   <aside><div class="vd-heading"><h2>${can?(join?'빈 배역 선택':'배역 선택'):'출연 배역'}</h2>${can&&!whole?tag('all','전체 선택'):''}</div>
   <div class="vd-roles">${p.roles.map(r=>{
    const cast=p.tracks.find(t=>t.role===r.id);
    const content=`<span class="vd-face" style="--role:${r.color}">${faceCanvas(r)}</span><span><b>${esc(r.name)}</b><small>${cast?esc(cast.name)+' · ':''}${whole?'전체 영상':`대사 ${p.lines.filter(l=>l.role===r.id).length}개`}</small></span>`;
    const item=cast?`<button type="button" class="vd-cast-profile" data-profile-preview="${esc(cast.profile||'member:'+cast.owner)}" aria-haspopup="dialog" title="${esc(cast.name)} 프로필">${content}</button>`:
     tag('role',content,`data-role="${r.id}" aria-pressed="false" ${can?'':'disabled'}`);
    return `<div>${item}${cast?.profile&&cast.owner!==me?.id?tag('gift','선물','data-id="'+esc(cast.profile)+'"'):''}</div>`;
   }).join('')}</div>
   ${can&&whole?'<p>가사나 대사 없이 영상 처음부터 끝까지 한 번에 녹음합니다.</p>':''}
   ${can?tag('record',whole?'전체 이어서 녹음':join?'합작 녹음':'녹음하러 가기','class="vd-main" disabled'):'<p>'+(!whole&&!p.lines.length?'등록된 대사가 없습니다.':p.kind==='complete'?'모든 배역이 녹음되었습니다.':'현재 모집 중이 아닙니다.')+'</p>'}
   ${p.kind!=='source'&&!p.sourceRemoved?link(p.version,'이 장면으로 새로 녹음'):''}${alerts}</aside></div>
   ${source?'<div class="vd-siblings vd-community"></div>':''}${p.visibility==='public'?`<section class="vd-comments"><h2>댓글</h2><form class="vd-row"><input name="body" placeholder="감상 남기기" maxlength="1000" required><button>등록</button></form>
    ${p.comments.map(c=>`<div><b>${memberProfile(c.actor,c.name)}</b> ${c.parent?'↳ '+esc(p.comments.find(x=>x.id===c.parent)?.name||'답글')+' ':''}${esc(c.body)} ${tag('reply','답글','data-id="'+esc(c.id)+'"')}</div>`).join('')}</section>`:''}`;
  const captions=AifectDubbing.videoActingTimeline(p.lines,p.ms);
  const v=one(el,'video'),caption=one(el,'.vd-caption'),clock=new VideoDubClock(v,t=>{
   const line=captions.find(l=>t>=l.start&&t<l.end),s=line?.text||'';if(caption.textContent!==s)caption.textContent=s;
  });
  let rehearsal=join&&can?joinAudio(p):null;
  const close=registerRouteCleanup(()=>{rehearsal?.close();clock.close();});
  const record=one(el,'[data-v=record]'),playMine=one(el,'[data-v=playMine]'),retry=one(el,'[data-v=retryAudio]');
  const decoded=new Map();
  let ready=!p.tracks.length&&!original,loading=false;
  const canRecord=()=>chosen.size&&(ready||original||!!rehearsal);
  async function loadVoices(){
   if(loading||ready||clock.closed)return;
   loading=true;retry.hidden=true;
   if(original){v.pause();v.controls=false;}
   const progress=audioProgress(el,clock.aborter.signal);
   const report=count=>progress.show('출연 음성 불러오는 중','준비가 끝나면 영상과 목소리를 함께 재생할 수 있습니다.',count,p.tracks.length);
   if(original)progress.show('원본 음성 불러오는 중','영상과 원본 음성을 준비하고 있습니다.');
   else if(p.mixReady)progress.show('출연 음성 불러오는 중','영상에 맞춘 음성을 준비하고 있습니다.');
   else report(decoded.size);
   try{
    const layers=original?await sourceVoice(p,clock):rehearsal?await rehearsal.load(clock,report):await decodeTracks(p,clock,report,decoded);
    if(clock.closed||!el.isConnected)return;
    clock.layers=layers;
    if(layers[0]?.take)clock.protectCast(p.ms);
    ready=true;v.controls=true;progress.stop();
    if(playMine)playMine.disabled=false;
    if(record)record.disabled=!chosen.size;
   }catch(e){
    if(clock.closed||!el.isConnected)return;
    if(original){
     v.controls=true;
     progress.fail('원본 음성을 불러오지 못했습니다.',p.mr?'배경음만 재생됩니다. 음성을 다시 불러와 주세요.':'소리 없이 재생됩니다. 음성을 다시 불러와 주세요.');
    }else progress.fail(`음성 불러오기 중단 · ${rehearsal?.count??decoded.size}/${p.tracks.length}개 준비됨`,'저장된 작품은 그대로입니다. 연결을 확인하고 다시 불러와 주세요.');
    retry.hidden=false;
   }finally{loading=false;}
  }
  if(p.tracks.length||original){
   if(!original)v.volume=.3;
   v.controls=false;
   v.addEventListener('play',()=>{if(!ready&&(!original||loading))v.pause();else if(ready)void clock.unlock();},{signal:clock.aborter.signal});
   void loadVoices();
  }
  void faces(el,p,clock.aborter.signal);
  let parent=null;
  const form=one(el,'form');
  if(form)form.onsubmit=e=>{e.preventDefault();run(el,async()=>{await request(url(p.id)+'/comments','POST',{body:text(form,'body'),parent});close();await detail(el,await request(url(p.id)));});};
  el.onclick=e=>{
   const b=e.target.closest('[data-v]');if(!b)return;
   const k=b.dataset.v;
   run(el,async()=>{
    if(k==='retryAudio')return loadVoices();
    if(k==='removeRecruitment'&&join&&p.mine&&mine){
     if(!confirm('이 반곡을 배역 모집과 내 작업에서 삭제하고 다시 녹음할까요? 기존 합작과 음성 파일은 유지됩니다.'))return;
     b.disabled=true;
     try{
      const source=p.parent||p.version;
      const roles=[...new Set(p.tracks.filter(t=>t.owner===me.id).map(t=>t.role))];
      await request(url(p.id)+'/recruitment','DELETE');
      if(clock.closed)return;
      toast('반곡을 삭제했습니다. 배역을 확인하고 다시 녹음해 주세요.','success');
      location.hash=retakePath(source,roles);
     }finally{if(!clock.closed)b.disabled=false;}
     return;
    }
    if(k==='playMine'&&ready&&mine){
     await clock.unlock();
     if(clock.closed)return;
     await clock.seek(mine.from);
     if(!clock.closed)await v.play();
     return;
    }
    if(k==='republish'){
     if(!confirm(publicPrompt(p)))return;
     await request(url(p.id)+'/publish','POST',{consent:publishScope(p)});close();return detail(el,await request(url(p.id)));
    }
    if(k==='gift')return profileGiftDialog(b.dataset.id);
    if(k==='reply'){parent=b.dataset.id;input(el,'body').placeholder='답글 작성';input(el,'body').focus();return;}
    if(k==='edit'){close();el.onclick=null;return studio(el,p);}
    if(k==='role'||k==='all'){
     if(k==='role'){
      const r=b.dataset.role;
      if(chosen.has(r))chosen.delete(r);
      else{if(whole)chosen.clear();chosen.add(r);}
     }
     else if(chosen.size===free.length)chosen.clear();else free.forEach(r=>chosen.add(r.id));
     for(const item of all(el,'[data-role]'))item.setAttribute('aria-pressed',chosen.has(item.dataset.role));
     if(!whole)one(el,'[data-v=all]').textContent=chosen.size===free.length?'선택 해제':'전체 선택';
     record.disabled=!canRecord();
    }else if(k==='record'&&canRecord()){
     // Only a direct handoff for the currently authorized post keeps the voice buffers.
     const audio=rehearsal;rehearsal=null;
     close();el.onclick=null;
     try{recorder(el,p,chosen,null,audio);}catch(error){audio?.close();throw error;}
     window.scrollTo({top:0,behavior:'instant'});
    }
    else if(['like','save'].includes(k)){
     const active=k==='like'?p.liked:p.saved;await request(url(p.id)+'/'+k,active?'DELETE':'PUT');
     if(k==='like'){p.liked=!active;p.likes+=p.liked?1:-1;b.innerHTML=icon('heart')+' 좋아요 '+p.likes;b.setAttribute('aria-pressed',p.liked);}
     else{p.saved=!active;b.textContent=p.saved?'보관 취소':'보관';}
    }else if(['private','revoke'].includes(k)&&confirm('파생 작품도 재생할 수 없게 됩니다. 계속할까요?')){
     await request(url(p.id)+(k==='revoke'?'/withdraw':'/private'),'POST',{});location.hash='video-dubbing/mine';
    }
   });
  };
  if(can&&whole&&free.length===1)one(el,'[data-v=role]').click();
  else if(can&&ref.has('retake')){
   const roles=new Set(ref.get('retake').split(','));
   for(const item of all(el,'[data-v=role]'))if(roles.has(item.dataset.role))item.click();
  }
  if(source)relatedWorks(one(el,'.vd-siblings'),p.id,clock.aborter.signal);
 }

 function portraitKey(source,role){
  return JSON.stringify([source,role.id,role.frame,role.crop]);
 }
 async function faces(el,p,signal,source=media(p,'movie')){
  const items=all(el,'canvas[data-frame]').filter(c=>!c.portraitKey);
  if(!items.length||signal?.aborted)return;
  const tmp=document.createElement('video');tmp.muted=true;tmp.playsInline=true;tmp.preload='auto';
  const wait=event=>new Promise(resolve=>{
   const cleanup=ok=>{
    clearTimeout(timer);tmp.removeEventListener(event,ready);tmp.removeEventListener('error',cancel);
    signal?.removeEventListener('abort',cancel);resolve(ok);
   };
   const ready=()=>cleanup(true),cancel=()=>cleanup(false),timer=setTimeout(cancel,8000);
   tmp.addEventListener(event,ready);tmp.addEventListener('error',cancel);signal?.addEventListener('abort',cancel,{once:true});
  });
  try{
   tmp.src=source;
   if(tmp.readyState<1&&!await wait('loadedmetadata'))return;
   let last=-1;
   for(const c of items.sort((a,b)=>a.dataset.frame-b.dataset.frame)){
    if(!c.isConnected||signal?.aborted)return;
    const frame=+c.dataset.frame||0;
    if(frame!==last){
     const sought=wait('seeked');
     tmp.currentTime=Math.min(frame/1000,Math.max(0,tmp.duration-.001));
     if(!await sought)continue;
     last=frame;
    }
    if(!c.isConnected||signal?.aborted)return;
    if(tmp.readyState<2&&!await wait('loadeddata'))continue;
    const role=p.roles.find(r=>r.id===c.dataset.faceId);
    drawPortrait(c,tmp,role?.crop);
    if(role)c.portraitKey=portraitKey(source,role);
   }
  }catch{ /* Keep names and controls available if media loading is interrupted. */ }
  finally{tmp.removeAttribute('src');tmp.load();}
 }
 // A recruitment detail and its recorder share one in-flight mix or one set of
 // cue decodes. Never retain recordings across routes, posts or accounts.
 function joinAudio(p){
  const aborter=new AbortController(),decoded=new Map();
  let task,consumer,notify;
  const loader={
   aborter,get closed(){return aborter.signal.aborted;},
   decode:(path,signal)=>VideoDubClock.decodeBuffer(path,signal,()=>consumer.context())
  };
  return {
   get count(){return decoded.size;},
   load(clock,report){
    consumer=clock;notify=report;
    if(!task)task=decodeTracks(p,loader,n=>notify?.(n),decoded).catch(e=>{task=null;throw e;});
    return task;
   },
   close(){aborter.abort();decoded.clear();consumer=notify=task=null;}
  };
 }
 async function decodeTracks(p,clock,report,decoded=new Map()){
  if(p.mixReady&&p.kind!=='source'&&!decoded.size){
   const signal=clock.aborter.signal;
   try{
    const buffer=await audioRequest(signal,s=>clock.decode(media(p,'mix'),s));
    if(Math.abs(buffer.duration*1000-p.ms)>100)throw Error('음성 길이가 맞지 않습니다.');
    return [{start:0,buffer,volume:1,baseVolume:1}];
   }catch(error){
    if(signal.aborted||clock.closed)throw error;
    // A missing render or unsupported AAC decoder must not strand a work.
    report?.(0);
   }
  }
  // Keep the original layer order. On a retry, reuse only this view's
  // successful decodes. Never attach a partial cast to the video.
  const pending=p.tracks.filter(t=>!decoded.has(t.take));
  let index=0,failure;
  async function load(){
   while(!failure&&!clock.closed&&index<pending.length){
    const t=pending[index++],path=media(p,t.take);
    try{
     const buffer=report?await audioRequest(clock.aborter.signal,s=>clock.decode(path,s)):await clock.decode(path);
     if(clock.closed)return;
     decoded.set(t.take,{...castLayer(p,t),buffer,baseVolume:t.volume??1});
     report?.(decoded.size);
    }catch(e){failure=e;}
   }
  }
  await Promise.all(Array.from({length:Math.min(report?4:1,pending.length)},load));
  if(failure)throw failure;
  return p.tracks.map(t=>decoded.get(t.take));
 }
 function wave(canvas,layers,start,end,pct){
  const w=canvas.width=Math.max(200,canvas.clientWidth*2),h=canvas.height=98,g=canvas.getContext('2d');
  if(!layers.length)return;
  const bars=Math.floor(w/11),step=(end-start)/bars;
  // Draw all per-cue buffers on the same clock as the video, including gaps.
  const peaks=new Float32Array(bars);
  for(const layer of layers){
   const a=layer.buffer.getChannelData(0),rate=layer.buffer.sampleRate/1000;
   const first=Math.max(0,Math.floor((layer.start-start)/step));
   const last=Math.min(bars,Math.ceil((layer.start+a.length/rate-start)/step));
   for(let i=first;i<last;i++){
    const j=(start+i*step-layer.start)*rate,to=Math.min(a.length,Math.ceil(j+step*rate));
    for(let k=Math.max(0,Math.floor(j));k<to;k+=4)peaks[i]=Math.max(peaks[i],Math.abs(a[k]));
   }
  }
  for(let i=0;i<bars;i++){
   g.fillStyle=i/bars<pct?'#8eddd2':'#647186';const size=Math.min(h,3+Math.sqrt(peaks[i])*105);
   g.fillRect(i*w/bars,(h-size)/2,5,size);
  }
  g.fillStyle='#fff';g.fillRect(pct*w,0,2,h);
 }
function vocalPanel(whole){
  return `<section class="vd-vocals" aria-label="내 목소리 효과">
   <div class="vd-voice-title"><h2>목소리 효과</h2>${whole?'<small>전체 이어서 녹음</small>':checked('continuous','영상 전체 연속 녹음')}</div>
   <div class="vd-voice-presets" role="group" aria-label="목소리 효과 선택">${AifectKaraoke.vocalPresets.map(({id,name})=>
    tag('effect',name,`data-effect="${id}" aria-pressed="${id==='original'}"`)).join('')}</div>
   <div class="vd-voice-hint"><small>내 녹음 전체에 적용됩니다. 저장 전까지 바꿔 들어보세요.</small></div>
   <details><summary>효과 조절 <span data-voice-name>원음</span></summary>
    <div class="vd-voice-knobs">
     ${range('strength','프리셋 강도',0,1,0,.01)}${range('echo','에코',0,.65,0,.01)}
     ${range('room','리버브',0,1,0,.01)}${range('size','룸 크기',.5,1,0,.01)}
     ${range('tone','음색 보정',0,2,-1,.01)}
    </div>
   </details>
  </section>`;
 }
 function syncVocalPanel(panel,fx){
  const name=AifectKaraoke.vocalPresets.find(p=>p.id===fx.base).name;
  const custom=fx.mix.preset==='custom';
  one(panel,'[data-voice-name]').textContent=custom?'직접 조절':name;
  for(const button of all(panel,'[data-effect]'))button.setAttribute('aria-pressed',button.dataset.effect===fx.mix.preset);
  for(const knob of all(panel,'input[type=range]')){
   const locked=knob.name==='strength'&&(custom||!fx.enabled);
   knob.value=locked?0:fx.mix[knob.name];
   slider({target:knob});
   knob.disabled=locked;
  }
  one(panel,'.vd-voice-hint small').textContent=!fx.enabled?'내 녹음 전체에 적용됩니다. 저장 전까지 바꿔 들어보세요.':
   fx.base==='karaoke'?'노래방은 에코를 올릴수록 울림이 풍성해져요. 내 녹음에만 적용됩니다.':'내 목소리 듣기와 전체 듣기에서 확인한 효과로 저장됩니다.';
 }

 // Move the existing controls without recreating their audio state or inputs.
 function arrangeBooth(el,whole){
  const section=one(el,'.vd-rec>section'),aside=one(el,'.vd-rec>aside');
  const tools=document.createElement('div');
  tools.className='vd-tools';
  const fold=(label,node,iconHTML)=>{
   if(!node)return;
   const box=document.createElement('details');
   box.innerHTML=`<summary>${iconHTML}${label}</summary>`;
   box.append(node);tools.append(box);
   box.ontoggle=()=>{
    if(!box.open)return;
    for(const other of all(tools,':scope>details[open]'))if(other!==box)other.open=false;
    tools.scrollIntoView({block:'nearest'});
   };
  };
  if(!whole)fold('내 대사',one(aside,'.vd-transcript'),mark('list'));
  fold('녹음 설정',aside,mark('filters'));
  fold('목소리 효과',one(section,'.vd-vocals'),mark('open'));
  tools.style.setProperty('--booth-tabs',tools.childElementCount);
  section.insertBefore(tools,one(section,'.vd-mix'));
  tools.addEventListener('click',e=>{
   if(e.target.closest('[data-v=jump]'))e.target.closest('details').open=false;
  });
  el.addEventListener('keydown',e=>{
   const active=one(tools,':scope>details[open]');
   if(active&&e.key==='Escape'){active.open=false;one(active,'summary').focus();}
  });
  one(section,'.vd-actions').addEventListener('click',()=>{
   for(const panel of all(tools,':scope>details[open]'))panel.open=false;
  });
 }

 function recorder(el,p,chosen,room=null,rehearsal=null){
  const personal=!p.isScript&&p.kind==='source';
  const backing=personal&&!!p.mr;
  const whole=!!p.recordingLines?.length;
  const timeline=whole?p.recordingLines:p.isScript?p.lines:AifectDubbing.videoActingTimeline(p.lines,p.ms);
  const selected=turn=>chosen.has(turn.role);
  const singles=AifectDubbing.videoTurns(timeline,false).filter(selected);
  const grouped=p.isScript?singles:AifectDubbing.videoTurns(timeline).filter(selected);
  const canGroup=!whole&&grouped.length<singles.length,takes=new Map(),mix={},preroll=3000;
  let lines=grouped;
  let waiting=rehearsal?'loading':'',guideRequest;
  let index=0,candidate,recording=false,playing=false,preparing=false,token=0,guide,partner=[],destroyed=false,mode='idle',visibleLine,prevDraw=0;
  const byId=r=>p.roles.find(x=>x.id===r),roleName=r=>esc(byId(r).name);
  const wholePrompt='영상 처음부터 끝까지 한 번에 녹음하세요.';
  const transcriptHTML=()=>whole?'':lines.map((x,i)=>tag('jump',
   `<small>${fmt(x.start).split('.')[0]}</small><span>${esc(x.text||'자유 연기')}</span><i></i>`,`data-i="${i}"`)).join('');
  el.innerHTML=`<div class="vd-heading">${!room?tag('back',icon('chevron-left')+' 뒤로','class="vd-back"'):''}<div><h1>${esc(p.title)}</h1><small>${room?'더빙룸':p.kind==='open'?'합작 녹음':'개인 녹음'} · <span data-mode>한 줄씩 녹음</span></small></div><div class="vd-progress"><b></b><progress max="${lines.length}" value="0"></progress></div></div>
   <div class="vd-columns vd-rec"><section><div class="vd-screen">${video(p)}<strong class="vd-count"></strong></div>
    <div class="vd-script">
     <div class="vd-line-top"><span class="vd-face">${p.roles.map(r=>faceCanvas(r,r.frame,`data-role="${r.id}" hidden`)).join('')}</span>
      <div><b></b><small data-time></small></div>
      <div class="vd-turn" ${whole&&lines.length===1?'hidden':''}>${tag('prev',mark('prev'),'aria-label="이전 대사"')}<small data-cue></small>${tag('next',mark('next'),'aria-label="다음 대사"')}</div>
     </div>
     <h2>${whole?wholePrompt:esc(lines[0]?.text||'자유 연기')}</h2>
    </div>
    <div class="vd-wave"><canvas></canvas><div><span></span><output></output></div></div>
    <div class="vd-actions">${tag('listen',icon('headphones')+' 원본 듣기')}${tag('rec',icon('mic')+' 녹음 시작','class="vd-main"')}${tag('redo',mark('redo')+' 재녹음')}</div>
    <div class="vd-row vd-review">${tag('check','내 목소리 듣기')}${tag('accept','이 녹음 사용','class="vd-main"')}${tag('discard','삭제')}${tag('preview','전체 듣기')}</div>
    <div class="vd-signal"><span>마이크 입력</span><meter min="0" max="1" value="0" aria-label="마이크 입력 크기"></meter></div>${alerts}${rehearsal?tag('retryAudio','음성 다시 불러오기','hidden'):''}${p.isScript?'':vocalPanel(whole)}<section class="vd-mix" hidden></section>
   </section><aside><div class="vd-transcript" ${whole?'hidden':''}><h2>내 대사 <small data-total></small></h2>
    ${canGroup?checked('group','같은 배역 대사 묶기',true):''}
    <div class="vd-lines" role="group" aria-label="내 대사 목록">${transcriptHTML()}</div></div>
    <h2>녹음 설정</h2>
    ${personal?`<label class="vd-check">녹음 방식<select name="captureMode"><option value="raw" selected>마이크 원음</option><option value="guide">가이드 녹음</option></select></label>
    <small data-raw-info>${backing?'원본 음성 가이드는 꺼집니다. 스피커 소리가 녹음에 섞일 수 있어 이어폰을 권장합니다.':
     p.guide?'원본 소리와 함께 녹음하려면 가이드 녹음을 선택하세요.':'녹음 중에는 영상 소리가 꺼집니다.'}</small>
    ${backing?checked('monitor','녹음 중 배경음·효과음',true)+range('bg','배경음·효과음 음량',.3):'<small>이 영상에는 분리된 배경음·효과음이 없습니다.</small>'}
    <small data-mic-processing role="status" hidden>이 기기에서는 일부 마이크 필터가 계속 적용됩니다.</small>`:''}
    <div data-guide-options>${p.guide?checked('guide','원본 음성 가이드',true)+range('guideVol','녹음 중 가이드 음량',.15):'<small>원본 음성이 없는 장면입니다.</small>'}</div>
    ${checked('autoLevel','작은 목소리 자동 보정',true)}${range('gain','마이크 감도',1,3)}
    ${p.tracks.length?range('partner','상대 배역 음량'):''}
    ${checked('repeat','원본 반복 재생')}<label class="vd-check">연습 속도<select name="speed"><option value=".75">0.75×</option><option value="1" selected>1.0×</option><option value="1.25">1.25×</option></select></label>
    ${whole?'':checked('auto','다음 대사 자동 이동',true)+(p.isScript?checked('continuous','연속 녹음'):'')}
    <details class="vd-mic"><summary>마이크와 배경음</summary>
    <label>입력 장치<select name="device"><option value="">시스템 기본값</option></select></label>
    ${checked('noise','소음 억제')}${personal?'':range('bg','배경음',.3)}${window.AifectMicrophoneCheck?.html()||''}<small data-guide-options>가이드 소리가 마이크로 들어가지 않도록 이어폰을 사용해 주세요.</small></details>
    </aside></div>`;
  const v=one(el,'video'),btn=k=>one(el,'[data-v="'+k+'"]'),is=k=>input(el,k)?.checked;
  if(room)arrangeBooth(el,whole);
  const mic=window.AifectMicrophoneCheck?.bind(one(el,'.microphone-check'));v.volume=personal&&!backing?0:+text(el,'bg');v.preload='auto';
  const captureMode=personal?input(el,'captureMode'):null;
  const rawMode=()=>captureMode?.value==='raw';
  function syncCaptureMode(){
   if(!captureMode)return;
   const raw=rawMode();
   one(el,'[data-raw-info]').hidden=!raw;
   one(el,'[data-mic-processing]').hidden=true;
   for(const box of all(el,'[data-guide-options]'))box.hidden=raw;
   input(el,'noise').closest('label').hidden=raw;
  }
  syncCaptureMode();
  const guideLevel=()=>is('guide')?+text(el,'guideVol'):0;
  async function devices(){
   const picker=input(el,'device'),selected=picker.value;
   const list=await navigator.mediaDevices?.enumerateDevices?.().catch(()=>[]);
   const audio=(list||[]).filter(x=>x.kind==='audioinput'&&x.deviceId&&x.deviceId!=='default');
   if(destroyed||!audio.length)return;
   picker.innerHTML='<option value="">시스템 기본값</option>'+audio.map((x,i)=>`<option value="${esc(x.deviceId)}">${esc(x.label||'마이크 '+(i+1))}</option>`).join('');
   if(audio.some(x=>x.deviceId===selected))picker.value=selected;
  }
  void devices();
  let activity='',priorMute,countInMs=0;
  // The movie contains only the separated backing track. The dialogue
  // guide is a separate Web Audio layer, never part of raw monitoring.
  function setRecordingSound(which,rec,raw){
   if(which==='check'||raw&&!backing){
    priorMute=v.muted;v.muted=true;
   }else if(rec&&backing){
    priorMute=v.muted;v.muted=priorMute||!is('monitor');
   }
  }
  function restoreVideoMute(){
   if(priorMute!==undefined){v.muted=priorMute;priorMute=undefined;}
  }
  const complete=()=>takes.size===singles.length,focused=()=>lines[index];
  const done=l=>l.parts.every(cue=>takes.has(cue.id));
  const playback=l=>l.parts.map(cue=>candidate?.find(t=>t.line===cue.id)||takes.get(cue.id)).filter(Boolean);
  const groupOn=()=>canGroup&&lines===grouped;
  function regroup(){
   const anchor=focused().parts[0];
   lines=is('group')?grouped:singles;
   index=lines.findIndex(turn=>turn.parts.includes(anchor));
   transcript.innerHTML=transcriptHTML();update();
   v.currentTime=focused().start/1000;
  }
  const vocalBox=one(el,'.vd-vocals');
  const clock=new VideoDubClock(v,t=>{
   if(recording){const meter=one(el,'meter');meter.value=Math.min(1,(clock.capture?.peak||0)*2);meter.style.setProperty('--power',Math.round(meter.value*100)+'%');}
   if(!playing||!visibleLine)return;
   if(mode==='continuous'||mode==='preview'){
    const l=lines.find(l=>t<l.end)||lines.at(-1);if(visibleLine!==l)show(l);
   }
   const l=visibleLine,remain=l.start-t;
   const count=one(el,'.vd-count');
   if(recording&&clock.capture?.started){
    const label=remain>0&&remain<=preroll?String(Math.ceil(remain/1000)):remain<=0&&remain> -430?'시작':'';
    if(count.textContent!==label){
     count.textContent=label;
     if(label==='1'&&countInMs===1000)note(el,'녹음 중입니다. 지금부터 목소리가 저장됩니다.');
     if(label==='시작')note(el,'녹음 중입니다. 중단하면 이번 녹음은 저장되지 않습니다.');
    }
   }else if(!recording)count.textContent='';
   if(t-prevDraw>45||prevDraw>t){draw(t);prevDraw=t;}
  });
  if(vocalBox){
   clock.vocals=new VideoDubVocals();
   syncVocalPanel(vocalBox,clock.vocals);
  }
  const release=p.isScript?readingTimeline(v,p):null;
  const followReading=p.isScript?readingPanel(el,p,chosen):null;
  if(p.isScript)one(el,'.vd-face').hidden=true;
  const transcript=one(el,'.vd-lines');
  function revealCue(){
   const selected=one(transcript,'[aria-pressed=true]');
   if(!selected)return;
   const box=transcript.getBoundingClientRect(),line=selected.getBoundingClientRect();
   if(line.top<box.top||line.bottom>box.bottom)transcript.scrollTop+=line.top-box.top-Math.max(0,(box.height-line.height)/2);
  }
  const cueResize=new ResizeObserver(revealCue);
  cueResize.observe(transcript);
  const dispose=()=>{destroyed=true;cueResize.disconnect();token++;restoreVideoMute();rehearsal?.close();clock.close();release?.();mic?.destroy();};
  const close=room?dispose:registerRouteCleanup(dispose);
  function show(l){
   followReading?.(l.parts[0]);
   visibleLine=l;const role=byId(l.role);
   const pos=lines.indexOf(l);
   one(el,'[data-cue]').textContent=(pos+1)+' / '+lines.length;
   const selected=transcript.children[pos];
   if(selected){
    const prior=one(transcript,'[aria-pressed=true]');
    prior?.setAttribute('aria-pressed','false');selected.setAttribute('aria-pressed','true');
    revealCue();
   }
   for(const c of all(el,'canvas[data-role]'))c.hidden=c.dataset.role!==l.role;
   const b=one(el,'.vd-script b');b.textContent=role.name;b.style.color=role.color;
   const h=one(el,'.vd-script h2');
   h.scrollTop=0;
   if(whole)h.textContent=wholePrompt;
   else if(l.parts.length===1&&!l.parts[0].words?.length)h.textContent=l.text||'자유 연기';
   else h.innerHTML=l.parts.map(cue=>`<span data-phrase>${cue.words?.length?cue.words.map(w=>`<span>${esc(w.text)}</span>`).join(''):esc(cue.text||'자유 연기')}</span>`).join(' ');
   const limited=!whole&&!p.isScript&&l.end-l.start<1000;
   one(el,'[data-time]').textContent=fmt(l.start)+' – '+fmt(l.end)+' · '+((l.end-l.start)/1000).toFixed(1)+'초'+(limited?' · 앞뒤 여백 부족':'');
   draw(l.start);
  }
  function draw(t){
   const l=visibleLine,pct=Math.max(0,Math.min(1,(t-l.start)/(l.end-l.start)));
   const review=(mode==='listen'&&playing)||recording?[]:playback(l);
   const layers=review.length?review:guide?[guide]:[];
   const lead=review[0]?.leadMs||0,from=l.start-lead;
   const position=Math.max(0,Math.min(l.end-from,t-from));
   const progress=lead?(playing?position/(l.end-from):0):pct;
   wave(one(el,'.vd-wave canvas'),layers,from,l.end,progress);
   one(el,'.vd-wave span').textContent=review.length?(lead?'내 녹음 · 앞 '+(lead/1000).toFixed(1)+'초 포함':'내 녹음'):guide?'원본 파형':p.guide&&waiting==='loading'?'파형 준비 중':'파형 없음';
   one(el,'.vd-wave output').textContent=fmt((l.end-from)*progress)+' / '+fmt(l.end-from);
   const h=one(el,'.vd-script h2');
   h.classList.toggle('vd-progress-text',!h.childElementCount&&pct>0);
   if(!h.childElementCount){h.style.setProperty('--progress',pct*100+'%');return;}
   let active=0;
   while(active+1<l.parts.length&&l.parts[active+1].start<=t)active++;
   let current=h.children[active];
   for(let i=0;i<h.childElementCount;i++){
    const phrase=h.children[i],cue=l.parts[i];
    if(!cue.words?.length)phrase.classList.toggle('vd-lit',i===active);
    else for(let j=0;j<cue.words.length;j++){
     const spoken=t>=cue.words[j].start;
     phrase.children[j].classList.toggle('vd-lit',spoken);
     if(i===active&&spoken)current=phrase.children[j];
    }
   }
   if(h.scrollHeight>h.clientHeight){
    const box=h.getBoundingClientRect(),r=current.getBoundingClientRect();
    if(r.top<box.top-1||r.bottom>box.bottom+1)h.scrollTop+=r.top-box.top-Math.max(0,(box.height-r.height)/2);
   }
  }
  function update(){
   const busy=playing||preparing,l=focused();
   const finished=lines.filter(done).length;
   one(el,'.vd-progress b').textContent=finished+' / '+lines.length+' 완료';
   one(el,'progress').max=lines.length;one(el,'progress').value=finished;
   one(el,'[data-total]').textContent=lines.length+(groupOn()?'구간':'개');
   one(el,'[data-mode]').textContent=whole?'전체 이어서 녹음':is('continuous')?'연속 녹음':groupOn()?'같은 배역 이어 녹음':'한 줄씩 녹음';
   if(canGroup)input(el,'group').disabled=busy||!!candidate;
   if(!whole)input(el,'continuous').disabled=busy||!!candidate;
   if(vocalBox)for(const knob of all(vocalBox,'input[type=range]')){
    knob.disabled=busy||knob.name==='strength'&&(!clock.vocals.enabled||clock.vocals.mix.preset==='custom');
   }
   for(const item of all(el,'[data-v]'))item.disabled=busy;
   v.controls=!busy&&!waiting;
   if(captureMode)captureMode.disabled=busy;
   input(el,'device').disabled=input(el,'noise').disabled=input(el,'autoLevel').disabled=busy;
   if(!recording){one(el,'meter').value=0;one(el,'meter').style.setProperty('--power','0%');}
   const state=recording?'mic':playing?'listen':candidate?'check':'idle';
   if(room){
    const next=state+'/'+finished+'/'+lines.length;
    if(activity!==next){activity=next;room.activity(state,finished,lines.length);}
   }
   btn('rec').disabled=preparing||!!waiting;
   btn('rec').innerHTML=playing?'중단':waiting==='loading'?'음성 준비 중':icon('mic')+' 녹음 시작';
   btn('rec').classList.toggle('vd-red',recording);
   btn('prev').disabled=busy||index===0||!!candidate;btn('next').disabled=busy||index===lines.length-1||!!candidate;
   btn('listen').disabled=busy||!!waiting||!guide;
   btn('redo').disabled=busy||!candidate&&!l.parts.some(cue=>takes.has(cue.id));
   btn('accept').hidden=btn('discard').hidden=!candidate;
   btn('check').hidden=!candidate&&!done(l);
   btn('preview').hidden=!complete()||!!candidate;one(el,'.vd-mix').hidden=!complete()||!!candidate;
   for(const b of transcript.children){
    const i=+b.dataset.i,x=lines[i],count=x.parts.filter(cue=>takes.has(cue.id)).length;
    const status=done(x)?'녹음 완료':count?`${x.parts.length}줄 중 ${count}줄 완료`:'녹음 전';
    b.disabled=busy||!!candidate;
    b.classList.toggle('vd-multi',x.parts.length>1);
    b.setAttribute('aria-label',`${i+1}번째 대사 · ${x.text} · ${status}`);
    b.setAttribute('aria-pressed',i===index);
    one(b,'i').textContent=done(x)?'✓':count?'◐':'';
    one(b,'i').title=status;
   }
   if(!busy){one(el,'.vd-count').textContent='';show(l);}
  }
  async function cancel(){
   token++;const was=recording;recording=playing=preparing=false;clock.stop();restoreVideoMute();await clock.finish();
   if(destroyed)return;note(el,was?'중단한 녹음은 버렸습니다. 이전에 선택한 녹음은 유지됩니다.':'');update();
  }
  clock.interrupt=()=>{if(recording||playing||preparing&&clock.capture)void cancel();};
  function captureWindows(turns,rec){
   const windows=AifectDubbing.videoRecordingWindows(turns);
   if(!rec||whole||p.isScript)return windows;
   // Keep early speech at its real time, including on joins and continuous
   // takes. The server computes the same limit using every role's cues.
   return windows.map(part=>{
    const at=timeline.findIndex(cue=>cue.id===part.id);
    const leadMs=AifectDubbing.videoCountInMs(timeline,at,part.end);
    return {...part,leadMs,protectPrevious:at>0};
   });
  }
  async function perform(which){
   const turn=++token,rec=['rec','redo'].includes(which),cont=whole?rec&&lines.length===1:which==='rec'&&is('continuous'),full=cont||which==='preview';
   const l=focused(),list=captureWindows(cont?lines:[l],rec);
   const raw=rec&&rawMode();
   countInMs=list[0].leadMs||0;
   const recordingNote=whole?'‘시작’에 맞춰 영상 끝까지 녹음해 주세요.':countInMs===1000?'숫자 1부터 녹음합니다. ‘시작’에 맞춰 말해 주세요.':
    countInMs?'대사 시작 전 '+(countInMs/1000).toFixed(1)+'초부터 녹음합니다.':'‘시작’에 맞춰 말해 주세요. 이 대사는 앞에 여유 시간이 없습니다.';
   v.pause();v.ontimeupdate=null;preparing=true;mode=cont?'continuous':which;update();
   // Choosing continuous mode or a line may have scrolled the video out of view.
   const panel=el.closest('.vd-stage');
   if(panel){
    const rect=panel.getBoundingClientRect(),end=one(el,'.vd-actions').getBoundingClientRect().bottom;
    panel.scrollTop=Math.max(0,panel.scrollTop+end-rect.bottom+16);
   }else if(one(el,'.vd-screen').getBoundingClientRect().top<0){
    one(el,'.vd-screen').scrollIntoView({block:'center',behavior:'instant'});
   }
   try{
    const reviewLead=which==='check'?playback(l)[0]?.leadMs||0:0;
    const from=full?0:rec?Math.max(0,l.start-preroll):l.start-reviewLead,end=full?p.ms:l.end;
    setRecordingSound(which,rec,raw);
    if(rec){
     note(el,'마이크 준비 중입니다.');
     await clock.arm(mic,{device:text(el,'device'),raw,noise:is('noise'),gain:+text(el,'gain'),waitForInput:true});
     if(destroyed||turn!==token)return;
     if(raw){
      const actual=clock.capture.stream.getAudioTracks()[0]?.getSettings?.();
      one(el,'[data-mic-processing]').hidden=!(actual?.echoCancellation||actual?.noiseSuppression||actual?.autoGainControl);
     }
     await clock.seek(from);
     void devices();
    }else await clock.unlock();
    if(destroyed||turn!==token)return;
    const layers=which==='listen'?[{...guide,volume:1}]:which==='check'?playback(l):
     which==='preview'?[...partner,...takes.values()]:[...partner,...(guide?[guide]:[])];
    if(rec){
     // The off-video wait and on-video lead-in share one countdown.
     note(el,recordingNote);
     const lead=(full?lines[0]:l).start-from;
     for(let left=preroll;left>lead;left-=1000){
      one(el,'.vd-count').textContent=Math.ceil(left/1000);
      await new Promise(ok=>setTimeout(ok,Math.min(left-lead,1000)));
      if(destroyed||turn!==token)return;
     }
    }
    if((which==='check'||which==='preview')&&clock.vocals?.enabled){
     const skip=which==='preview'?partner.length:0;
     const own=await clock.vocals.render(layers.slice(skip),clock.aborter.signal,clock.ctx,
      (n,total)=>note(el,`목소리 효과 적용 중 · ${n}/${total}`));
     if(destroyed||turn!==token)return;
     layers.splice(skip,own.length,...own);
    }
    // Raw monitoring plays the film's MR alone, without the dialogue guide.
    preparing=false;playing=true;recording=rec;update();note(el,rec?recordingNote:which==='check'?'내 목소리만 재생 중입니다.':'');
    await clock.play(from,end,raw?[]:layers,which==='listen'?+text(el,'speed'):1,()=>run(el,async()=>{
     playing=recording=false;restoreVideoMute();clock.silence();clock.layers=[];
     if(which==='check')note(el,'');
     try{
      if(rec){
       preparing=true;btn('rec').disabled=true;
       let next;
       try{next=await clock.finish(list,is('autoLevel'),guide?.buffer);}finally{preparing=false;}
       if(destroyed||turn!==token)return;
       candidate=next.map((take,i)=>({...take,session:turn,joined:list[i].joined}));
       const level=next[0]?.level;
       const hint=next.some(t=>t.earlyOverflow)?'시작 전에 말한 부분이 빠졌을 수 있어요. 첫소리를 확인하고 필요하면 ‘시작’에 맞춰 다시 녹음해 주세요.':
        level?.weak?'마이크 입력이 작습니다. 마이크 감도를 높이거나 입력 장치를 확인해 주세요.':
        level?.gain>=1.1?`작은 목소리를 최대 ${level.gain.toFixed(1)}배 키웠습니다.`:'';
       note(el,hint||'녹음을 확인한 뒤 사용할지 선택해 주세요.');
      }
      if(which==='listen'&&is('repeat')&&!destroyed)return perform('listen');
     }finally{if(!destroyed)update();}
    }),which==='check');
   }catch(e){await cancel();throw e;}
  }
  const hasVacancy=()=>chosen.size+new Set(p.tracks.map(t=>t.role)).size<p.roles.length;
  function mixer(){
   const box=one(el,'.vd-mix');box.hidden=false;
   const open=hasVacancy();
   box.innerHTML=`<h2>전체 미리보기</h2>${[...chosen].map(role=>`<div data-mix="${role}">${range('volume',roleName(role)+' 음량',mix[role]?.volume??1,2)}${range('offset','싱크 보정',mix[role]?.offset??0,1000,-1000,10)}</div>`).join('')}
    ${!room?`<label>작품 제목<input name="title" value="${esc(p.title)}"></label><label>소개<textarea name="description"></textarea></label>${checked('agree',open?'내 녹음을 공개하고 다른 사람이 합작과 파생 작품에 재사용하는 데 동의합니다.':'내 목소리를 이 완성작에 공개하는 데 동의합니다.')}${audioProgressHTML}${tag('savePrivate','비공개 저장')}${tag('publish',open?'배역 모집하기':'완성작 게시','class="vd-main"')}`:audioProgressHTML+tag('finish','녹음 제출','class="vd-main"')}`;
   box.oninput=e=>{
    const role=e.target.closest('[data-mix]')?.dataset.mix;if(!role)return;
    const m=mix[role]||={volume:1,offset:0};m[e.target.name]=+e.target.value;
    for(const take of takes.values())if(take.role===role)Object.assign(take,m);
    if(playing){
     if(mode==='preview'&&clock.vocals?.enabled){
      for(const layer of clock.layers.slice(partner.length))if(layer.role===role)Object.assign(layer,m);
     }
     clock.align();
    }
   };
   return open;
  }
  async function save(action,button){
   const publish=action==='publish',open=hasVacancy(),signal=clock.aborter.signal;
   const box=one(el,'.vd-mix'),original=button.textContent;
   let files=[...takes.values()],saved=0,posting=false,finished=false;
   const total=files.length;
   const progress=audioProgress(box,signal);
   const fields=all(box,'input,textarea');
   const stage=room?'녹음 제출':publish?(open?'배역 모집 등록':'완성작 게시'):'비공개 저장';
   function report(){
    if(!progress||saved===total)return;
    button.textContent=`저장 중 · ${saved}/${total}`;
    progress.show('녹음 저장 중',whole?'전체 녹음을 저장하고 있습니다. 이 화면을 열어 두세요.':'대사별로 저장하고 있습니다. 이 화면을 열어 두세요.',saved,total);
   }
   preparing=true;update();note(el,room?'녹음을 저장하고 있습니다.':'');
   for(const field of fields)field.disabled=true;
   try{
    if(clock.vocals?.enabled){
     files=await clock.vocals.render(files,signal,null,(n,total)=>{
      button.textContent=`효과 적용 중 · ${n}/${total}`;
      progress.show('목소리 효과 적용 중','내 녹음에 선택한 효과를 입히고 있습니다.',n,total);
     });
     if(destroyed)return;
    }
    saved=files.filter(t=>t.id).length;
    report();
    for(const t of files){
     if(t.id)continue;
     const query=new URLSearchParams(room?.query||'');
     if(!whole&&!p.isScript)query.set('minCue','1');
     if(t.joined)query.set('joined','1');
     if(t.leadMs)query.set('countIn','2');
     const suffix=query.toString(),path=url(p.version)+'/takes/'+t.line+(suffix?'?'+suffix:'');
     const put=s=>request(path,'PUT',t.bytes,s);
     const result=await audioRequest(signal,put);
     if(destroyed)return;
     if(!result?.id)throw Error('대사 저장 결과를 확인할 수 없습니다.');
     t.id=result.id;saved++;report();
    }
    const ids=files.map(t=>t.id);
    if(room){
     button.textContent='제출 중';
     progress.show('녹음 제출 중','모든 대사를 저장했습니다. 제출을 확인하고 있습니다.');
     await room.finish(ids,mix);finished=true;progress.stop();return;
    }
    posting=true;button.textContent=stage+' 중';
    progress.show(stage+' 중',`음성 파일 ${total}개 저장 완료 · 이 화면을 열어 두세요.`);
    const body={title:text(el,'title'),description:text(el,'description'),takes:ids,mix,publish,consent:publish?(open?'reuse':'public'):'private'};
    const work=await audioRequest(signal,s=>request(url(p.id)+'/works','POST',body,s));
    if(destroyed)return;
    if(!work?.id)throw Error('작품 등록 결과를 확인할 수 없습니다.');
    finished=true;progress.stop();button.textContent=stage+' 완료';
    toast(stage+' 완료 · '+(whole?'전체 녹음':'내 녹음 '+total+'개'),'success');
    location.hash='video-dubbing/'+work.id;
   }catch(e){
    if(destroyed)return;
    if(room)note(el,'제출을 마치지 못했습니다. 녹음을 확인하고 다시 제출해 주세요.');
    const uncertain=posting&&(!e.status||e.status>=500);
    const reason=uncertain?'내 작업에서 등록 여부를 먼저 확인해 주세요.':
     '녹음은 이 화면에 남아 있습니다. 연결과 입력 내용을 확인한 뒤 같은 버튼을 다시 눌러 주세요.';
    progress.fail(posting?stage+(uncertain?' 확인 필요':' 실패'):`녹음 저장 중단 · ${saved}/${total}개 저장됨`,e.message+' '+reason);
    if(uncertain){
     const link=document.createElement('a');
     link.href='#video-dubbing/mine';link.target='_blank';link.rel='noopener';link.textContent='새 탭에서 내 작업 확인';
     one(box,'[data-audio-progress] small').append(' ',link);
    }
   }finally{
    if(!destroyed&&!finished){
     preparing=false;button.textContent=original;
     for(const field of fields)field.disabled=false;
     update();
    }
   }
  }
  el.oninput=e=>{
   slider(e);
   if(e.target.closest('.vd-voice-knobs')){
    clock.vocals.change(e.target.name,+e.target.value);
    syncVocalPanel(vocalBox,clock.vocals);
    return;
   }
   if(e.target.name==='gain'&&clock.capture)clock.capture.inputGain.gain.setTargetAtTime(+e.target.value,clock.ctx.currentTime,.01);
   if(e.target.name==='bg')v.volume=+e.target.value;
   if(e.target.name==='monitor'&&backing&&priorMute!==undefined&&mode!=='check'){
    v.muted=priorMute||!is('monitor');
   }
   if(e.target.name==='guideVol'||e.target.name==='guide'){
    input(el,'guideVol').disabled=!is('guide');
    if(guide)clock.volume(guide,guideLevel());
   }
   if(e.target.name==='partner')partner.forEach(x=>clock.volume(x,x.baseVolume*+e.target.value));
   if(e.target.name==='group')regroup();
   if(e.target.name==='captureMode')syncCaptureMode();
   if(e.target.name==='continuous')update();
  };
  el.onclick=e=>{
   const b=e.target.closest('[data-v]');if(!b||b.disabled)return;
   const k=b.dataset.v;
   run(el,async()=>{
    if(k==='back'){close();el.onclick=el.oninput=null;return detail(el,p);}
    if(k==='retryAudio')return prepareJoin();
    if(playing||preparing){if(k==='rec')await cancel();return;}
    if(k==='effect'){
     clock.vocals.select(b.dataset.effect);
     syncVocalPanel(vocalBox,clock.vocals);
     return;
    }
    if(['rec','listen','redo','check'].includes(k))return perform(k);
    if(k==='accept'){
     for(const t of candidate)takes.set(t.line,Object.assign(t,mix[t.role]));candidate=null;
     if((whole||is('auto'))&&!complete()){
      const next=lines.findIndex((l,i)=>i>index&&!done(l));
      index=next<0?lines.findIndex(l=>!done(l)):next;
     }
     if(complete())mixer();
     note(el,complete()?(room?'녹음을 마쳤습니다. 아래에서 음량을 확인하고 제출하세요.':'선택한 배역을 모두 녹음했습니다.'):'이 녹음을 선택했습니다.');
    }
    if(k==='discard'){candidate=null;note(el,'이번 녹음을 버렸습니다.');}
    if(k==='jump')index=+b.dataset.i;if(k==='prev')index--;if(k==='next')index++;
    if(k==='preview')return perform('preview');
    if(['finish','savePrivate','publish'].includes(k)){
     if(k==='publish'&&!is('agree'))throw Error('공개 범위에 동의해 주세요.');
     return save(k,b);
    }
    update();v.currentTime=focused().start/1000;
   });
  };
  async function prepareJoin(){
   const retry=btn('retryAudio');
   retry.hidden=true;
   if(waiting==='failed'){waiting='loading';update();}
   const report=n=>{
    if(!destroyed&&waiting==='loading')note(el,'음성 준비 중'+(n&&n<p.tracks.length?' · '+n+'/'+p.tracks.length:'')+' · 대사를 먼저 확인할 수 있어요.');
   };
   report(rehearsal.count);
   try{
    if(p.guide&&!guideRequest)guideRequest=audioRequest(clock.aborter.signal,s=>clock.decode(url(p.version)+'/media/guide',s))
     .catch(e=>{guideRequest=null;throw e;});
    const [layers,original]=await Promise.all([rehearsal.load(clock,report),guideRequest]);
    if(destroyed)return;
    partner=layers;
    for(const layer of partner)layer.volume=layer.baseVolume*+text(el,'partner');
    if(original)guide={start:0,buffer:original,volume:guideLevel()};
    waiting='';note(el,'');update();
   }catch{
    if(destroyed)return;
    waiting='failed';update();
    retry.hidden=false;note(el,'음성을 불러오지 못했습니다. 대사를 확인하거나 다시 시도해 주세요.');
   }
  }
  preparing=!rehearsal;update();
  if(preparing)show(focused());
  if(rehearsal)void prepareJoin();
  else run(el,async()=>{
   try{
    partner=await decodeTracks(p,clock);
    if(p.guide)guide={start:0,buffer:await clock.decode(url(p.version)+'/media/guide'),volume:guideLevel()};
   }finally{if(!destroyed){preparing=false;update();}}
  });
  if(!p.isScript)void faces(el,p,clock.aborter.signal);
  return close;
 }

 async function lobby(el){
  el.innerHTML=title('더빙룸')+nav('rooms')+`<div class="vd-columns vd-lobby"><section><h2>열린 더빙룸</h2><div class="vd-rooms vd-rows"></div></section><aside><h2>새 더빙룸</h2><label>방 이름<input name="name" maxlength="60" placeholder="함께 더빙해요"></label>
  <div class="vd-room-guide"><strong>함께 더빙</strong><span>배역을 나눠 각자 녹음하고, 모두 제출하면 완성된 장면을 함께 감상합니다. 녹음 중에만 음성 대화가 잠시 멈춥니다.</span></div>
  <label>입장 범위<select name="visibility"><option value="public">공개방</option><option value="private">초대 전용</option></select></label>
  ${tag('create','방 만들기','class="vd-main"')}${alerts}</aside></div>`;
  centerTab(el);
  one(el,'button[data-v=create]').onclick=e=>run(el,async()=>{
   const b=e.target;b.disabled=true;
   try{
    const result=await voiceRequest('rooms',{title:text(el,'name')||'함께 더빙해요',mode:'talk',videoMode:'blind',visibility:text(el,'visibility'),request_id:crypto.randomUUID()});
    if(result.room.videoMode!=='blind')throw Error('더빙룸 서버 업데이트가 필요합니다.');
    location.hash='voice/'+result.room.id;
   }finally{b.disabled=false;}
  });
  const data=await voiceRequest('rooms');
  one(el,'.vd-rooms').innerHTML=data.rooms.filter(r=>r.videoMode).map(roomEntry).join('')||'<p>열린 더빙룸이 없습니다. 첫 방을 만들어 보세요.</p>';
 }

 // An audition belongs to this client and this waiting scene only. No room
 // operation, take or guide voice is carried across to the recording clock.
 function audition(display,p,clock){
  const board=one(display.closest('.vd-room'),'.vd-casting'),v=clock.video;
  const selected=one(display,'.vd-audition'),signal=clock.aborter.signal;
  let seq=0,track;
  const draw=(r,first,playing)=>{
   const title=one(selected,'b'),text=one(selected,'p');
   selected.style.setProperty('--role',r.color);
   title.textContent=r.name+(first?' · '+fmt(first.start):' · 전체 영상');
   text.textContent=first?.text||'자유롭게 연기하는 배역입니다.';
   for(const btn of all(board,'[data-sample]')){
    const active=r.id===btn.dataset.sample;
    btn.setAttribute('aria-pressed',String(active&&playing));
    btn.closest('article').classList.toggle('vd-selected',active);
   }
   board.dataset.selected=r.id;
  };
  const reset=()=>{
   seq++;delete board.dataset.playing;
   const btn=one(board,'[data-sample][aria-pressed=true]');
   btn?.setAttribute('aria-pressed','false');
  };
  const choose=r=>p.lines.find(l=>l.role===r.id);
  const initial=p.roles.find(r=>r.id===board.dataset.selected)||p.roles[0];
  draw(initial,choose(initial),false);
  const load=async()=>{
   if(!hasSourceVoice(p))return [];
   track??=sourceVoice(p,clock).catch(error=>{track=null;throw error;});
   return track;
  };
  // Native controls also play the permitted voice, synchronized to the movie.
  v.addEventListener('play',()=>run(display,async()=>{
   if(clock.layers.length||!hasSourceVoice(p))return;
   await clock.unlock();
   const layers=await load();
   if(clock.closed||board.dataset.playing)return;
   clock.layers=layers;clock.align();
  }),{signal});
  v.addEventListener('pause',()=>{
   if(!v.paused||!clock.until)return;
   clock.until=0;clock.onDone=null;reset();
  },{signal});
  display.sample=async id=>{
   const r=p.roles.find(r=>r.id===id);
   if(!r||clock.closed)return;
   const stop=board.dataset.playing===id;
   clock.stop();reset();
   if(stop)return;
   const first=choose(r),ticket=seq;
   board.dataset.playing=id;draw(r,first,true);
   try{
    await clock.unlock();
    const layers=await load();
    if(ticket!==seq||clock.closed)return;
    const from=first?.start||0,end=first?.end||Math.min(p.ms,5000);
    await clock.play(from,end,layers,1,reset);
   }catch(e){
    if(ticket!==seq||clock.closed)return;
    reset();throw Error('첫 장면을 재생하지 못했습니다. 다시 시도해 주세요.');
   }
  };
  signal.addEventListener('abort',()=>{reset();display.sample=null;},{once:true});
 }

 function roomShelves(el,room){
  const button=one(el,'.vd-social-toggle');
  const toggle=open=>{
   room.host.classList.toggle('vd-social-open',open);
   button.setAttribute('aria-expanded',String(open));
   button.innerHTML=icon('message')+(open?'닫기':'채팅');
   if(!open&&one(room.host,'.voice-chat-panel')?.contains(document.activeElement))button.focus();
   room.onViewport?.();
  };
  el.closeChat=()=>{if(room.host.classList.contains('vd-social-open'))toggle(false);};
  button.onclick=()=>toggle(!room.host.classList.contains('vd-social-open'));
  const dismiss=e=>{
   if(!room.host.classList.contains('vd-social-open'))return;
   if(e.key==='Escape'&&!e.defaultPrevented||e.type==='click'&&e.target.closest('.vd-stage'))toggle(false);
  };
  room.host.addEventListener('keydown',dismiss);
  el.addEventListener('click',dismiss);
 }

 // Show everyone in the voice session, including guests without a role.
 function paintCast(el,s,d,p,kit){
  const {name,status,photo,profile,waiting,host,stats,actors,finished}=kit;
  const roster=one(el,'.vd-actors'),board=one(el,'.vd-casting');
  const roles=p?.roles||[],taken=roles.filter(r=>d.cast[r.id]).length;
  const members=s.members.slice().sort((a,b)=>Number(b.id===s.room.host_id)-Number(a.id===s.room.host_id));
  const people=members.map(m=>{
   const uid=m.id,parts=roles.filter(r=>d.cast[r.id]===uid),mine=uid===s.self,lead=uid===s.room.host_id;
   const ask=waiting&&roles.find(r=>r.id===d.requests[uid]);
   const label=parts.map(r=>r.name).concat(ask?[ask.name+' 신청']:[]).join(' · ')||
    (waiting?(d.volunteers?.[uid]?'자동 배정 참여':'배역 미정'):'관람 중');
   const state=ask?'신청 중':parts.length?status(uid):'';
   const signal=ask?'request':d.done[uid]||waiting&&d.ready.includes(uid)?'ready':
    !d.done[uid]&&d.activity?.[uid]==='mic'?'rec':'';
   const progress=d.phase==='recording'&&d.progress?.[uid];
   return `<button type="button" class="vd-actor${mine?' is-me':''}${signal==='rec'?' on-mic':''}" ${parts.length?'data-actor="'+esc(uid)+'"':''}
    data-level-user="${esc(uid)}" data-voice="talk-profile" aria-haspopup="dialog" data-target="${esc(uid)}" data-signal="${signal}" style="--role:${parts[0]?.color||'#8b96ae'}" title="${name(uid)} · ${esc(label)}">
    <span class="vd-avatar">${photo(uid)}</span><span class="vd-person"><b><i class="vd-voice-on" aria-label="마이크 켜짐" role="img" hidden>${voiceGlyph('talkMic')}</i>${lead?'<i aria-label="방장">'+voiceGlyph('crown')+'</i>':''}${name(uid)}${mine?'<em>나</em>':''}</b>
    <small>${esc(label)}</small></span>${state?`<span class="vd-state">${state}${progress&&!d.done[uid]?`<small>${progress.completed} / ${progress.total}</small>`:''}</span>`:''}</button>`;
  }).join('');
  const list=one(roster,'.vd-talent'),parts=one(roster,'.vd-role-list');
  one(roster,'.vd-member-count').textContent=members.length+'명';
  if(list.html!==people){
   const x=list.scrollLeft,y=list.scrollTop;
   list.innerHTML=people;list.html=people;
   list.scrollTop=y;list.scrollLeft=x;
  }
  const progress=waiting?d.ready.length:finished;
  const summary=`<div class="vd-roster-head"><b>${stats}</b><progress max="${actors.length||1}" value="${progress}" aria-label="${stats}"></progress></div>`;
  const content=p?summary:'';
  if(content!==parts.html){parts.innerHTML=content;parts.html=content;}
  parts.hidden=!p||waiting;
  board.hidden=!p||!waiting;
  if(board.session!==d.session){delete board.dataset.selected;delete board.dataset.playing;}
  if(!board.hidden){
   const volunteers=members.filter(m=>!m.locked&&(m.id===s.room.host_id||d.volunteers?.[m.id]));
   const eligible=volunteers.map(m=>name(m.id)).join(', '),joined=!!d.volunteers?.[s.self];
   const toolbar=host?
    tag('fill','빈 배역 자동 배정',taken===roles.length?'disabled':'')+
    tag('shuffle','배역 섞기',volunteers.length<2||roles.length<2?'disabled':''):
    tag('volunteer',joined?'자동 배정 참여 취소':'자동 배정 참여',`aria-pressed="${joined}"`);
   const cards=roles.map((r,i)=>{
    const uid=d.cast[r.id],mine=uid===s.self,lines=p.lines.filter(l=>l.role===r.id);
    const requests=members.filter(m=>d.requests[m.id]===r.id);
    const applied=d.requests[s.self]===r.id;
    let action='';
    if(!uid){
     if(host)action=requests.map(m=>tag('assign',name(m.id)+' 배정',`class="vd-grant" data-target="${esc(m.id)}" data-role="${esc(r.id)}"`)).join('');
     action+=tag(host?'assign':'request',host?'내가 맡기':applied?'신청 취소':'배역 신청',`data-role="${esc(r.id)}" aria-label="${esc(r.name)} ${host?'내가 맡기':applied?'신청 취소':'배역 신청'}"`);
    }else if(mine)action=tag('withdraw','내려놓기',`data-role="${esc(r.id)}" aria-label="${esc(r.name)} 내려놓기"`);
    const pic=p.isScript?String(i+1):faceCanvas(r,r.crop?r.frame:Number(r.frame)||lines[0]?.start||0);

    const total=p.recordingLines?.length?p.ms:lines.reduce((ms,l)=>ms+l.end-l.start,0);
    const share=p.recordingLines?.length?'전체 영상':`${lines.length}줄 · ${Math.ceil(total/1000)}초`;
    const label=esc(r.name)+(p.guide&&lines.length?' 첫 대사 듣기':' 첫 장면 보기');
    const audition=p.isScript?'':`<button type="button" class="vd-sample" data-sample="${r.id}" aria-label="${label}" title="${label}" aria-pressed="${board.dataset.playing===r.id}">${p.guide?icon('headphones'):mark('complete')}</button>`;
    return `<article class="vd-part-card${mine?' is-mine':''}${board.dataset.selected===r.id?' vd-selected':''}" style="--role:${r.color}">
     <div class="vd-part-id"><span class="vd-face">${pic}</span><div><b>${esc(r.name)}</b><small>${share}</small></div></div>
     ${audition}
     <div class="vd-holder">${uid?profile(uid,`<span class="vd-avatar">${photo(uid)}</span>${name(uid)}`):applied?'신청 중':requests.length?`${requests.length}명 신청`:'모집 중'}${uid&&d.ready.includes(uid)?'<span aria-label="준비 완료">✓ 준비</span>':mine?'<span>나</span>':''}</div>
     <div class="vd-cast-actions">${action}</div></article>`;

   }).join('');
   const mine=actors.includes(s.self),full=taken===roles.length;
   const hint=mine&&!d.ready.includes(s.self)?'감상 범위를 선택하고 준비해 주세요.':
    full&&d.ready.length===actors.length?(host?'녹음 시작을 눌러 주세요.':'방장의 시작을 기다립니다.'):
    full?'모두 준비하면 시작할 수 있습니다.':d.requests[s.self]?'방장이 신청을 확인하고 있습니다.':
    joined||host?'자동 배정 · '+(eligible||'참여자 없음'):mine?'다른 배역도 맡을 수 있습니다.':'원하는 배역에 직접 신청하세요.';
   const markup=`<div class="vd-cast-title"><h2>배역 선택 <small>${taken} / ${roles.length}</small></h2>${toolbar}</div>
    <div class="vd-cast-grid">${cards}</div><div class="vd-cast-summary"><span title="${hint}">${hint}</span><b>${stats}</b></div>`;
   if(board.html!==markup||board.session!==d.session){
    const old=one(board,'.vd-cast-grid'),top=old?.scrollTop||0;
    const frames=board.session===d.session?all(board,'canvas'):[];
    board.innerHTML=markup;board.html=markup;board.session=d.session;
    one(board,'.vd-cast-grid').scrollTop=top;
    if(frames.length)all(board,'canvas').forEach((c,i)=>c.replaceWith(frames[i]));
    else if(!p.isScript)void faces(board,p);
   }
  }
  one(el,'.vd-suggestions').hidden=!!p;
  el.classList.toggle('with-cast',!!p);
  el.classList.toggle('vd-waiting',waiting);
  const phase=waiting?(p?1:0):d.phase==='review'?3:2;
  const names=['대기실','배역 선택','각자 녹음','함께 감상'];
  const state=one(el,'.vd-phase');
  if(state.dataset.step!==String(phase)){
   state.dataset.step=String(phase);
   state.innerHTML=names.map((label,k)=>`<span ${phase===k?'aria-current="step"':k<phase?'class="passed"':''}><i>${k<phase?'✓':k+1}</i>${label}</span>`).join('');
  }
 }

 const roomSearchButton=()=>`<button type="button" class="vd-find-scene" aria-haspopup="dialog">${icon('search')}영상 검색</button>`;
 // Look beyond the shelf's first page. Picking a search result is local until
 // the host confirms it or a guest explicitly proposes it.
 function findScene(el){
  if(el.searchDialog?.open)return;
  const dialog=document.createElement('dialog');
  dialog.className='vd-scene-search';
  dialog.setAttribute('aria-labelledby','vd-search-title');
  dialog.innerHTML=`<header><h2 id="vd-search-title">영상 검색</h2><button type="button" aria-label="닫기" data-close>×</button></header>
   <form role="search"><label>${icon('search')}<input type="search" data-plain-search autocomplete="off" aria-label="영상 제목, 등록자, 태그 검색" placeholder="제목, 등록자, 태그" maxlength="100" enterkeyhint="search" autofocus></label>
    <select aria-label="배역 수"><option value="">배역 전체</option>${Array.from({length:8},(_,i)=>`<option value="${i+1}">배역 ${i+1}개</option>`).join('')}</select></form>
   <div class="vd-result-info"><span role="status"></span><button type="button" data-reset>초기화</button></div>
   <div class="vd-results"><div></div><button type="button" data-more hidden>더 보기</button></div>`;
  el.append(dialog);el.searchDialog=dialog;
  const query=one(dialog,'input'),count=one(dialog,'select'),status=one(dialog,'[role=status]');
  const results=one(dialog,'.vd-results'),grid=one(results,'div'),more=one(results,'[data-more]');
  const items=new Map();
  let timer,controller,offset=0,composing=false;
  function cancel(){clearTimeout(timer);controller?.abort();}
  async function load(){
   cancel();
   controller=new AbortController();
   const {signal}=controller;
   more.disabled=true;status.textContent='영상을 찾고 있습니다.';
   try{
    const data=await catalog('source',{room:1,q:query.value.trim(),roles:count.value,offset},signal);
    if(signal.aborted||!dialog.open)return;
    const added=data.items.filter(x=>x.enabled&&!items.has(x.id));
    offset+=data.items.length;
    for(const item of added)items.set(item.id,item);
    grid.insertAdjacentHTML('beforeend',added.map(x=>`<button type="button" data-choice="${esc(x.id)}">
     <img loading="lazy" alt="" src="${media(x,'poster')}"><span><b>${esc(x.title)}</b><small>${esc(x.name)} · 배역 ${x.roleCount}개 · ${fmt(x.ms).split('.')[0]}</small></span></button>`).join(''));
    more.hidden=!data.more||!data.items.length||offset>10000;
    more.textContent='더 보기';
    status.textContent=items.size?`영상 ${data.total}개`:'일치하는 영상이 없습니다.';
   }catch(e){
    if(signal.aborted)return;
    status.textContent='영상을 불러오지 못했습니다.';
    more.textContent='다시 시도';more.hidden=false;
   }finally{if(!signal.aborted)more.disabled=false;}
  }
  function reset(delay=0){
   cancel();items.clear();grid.replaceChildren();results.scrollTop=0;offset=0;
   more.hidden=true;status.textContent='영상을 찾고 있습니다.';
   timer=setTimeout(load,delay);
  }
  query.oncompositionstart=()=>{composing=true;cancel();};
  query.oncompositionend=()=>{composing=false;reset(220);};
  query.oninput=()=>reset(220);
  count.onchange=()=>reset();
  one(dialog,'form').onsubmit=e=>{e.preventDefault();if(!composing){query.blur();reset();}};
  more.onclick=load;
  one(dialog,'[data-reset]').onclick=()=>{query.value=count.value='';composing=false;reset();query.focus();};
  dialog.onclick=e=>{
   if(e.target.closest('[data-close]')||(e.target===dialog&&!insideDialog(e,dialog))){dialog.close();return;}
   const item=items.get(e.target.closest('[data-choice]')?.dataset.choice);
   if(!item)return;
   const picker=one(el,'.vd-picker'),select=picker&&input(picker,'source');
   if(!select){dialog.close();return;}
   const list=el.library.items;
   if(!list.some(x=>x.id===item.id)){
    list.unshift(item);
    select.add(new Option(`영상 · ${item.title} · 배역 ${item.roleCount}개`,item.id),0);
   }
   select.value=item.id;
   const repick=picker.closest('details');
   if(repick)repick.open=true;
   else previewChoices(el,list,select);
   dialog.close();
   const confirm=one(picker,'[data-v=select],[data-v=queue]');
   confirm.disabled=false;
   confirm.focus({preventScroll:true});
  };
  dialog.onclose=()=>{
   cancel();dialog.remove();
   if(el.searchDialog===dialog)el.searchDialog=null;
  };
  dialog.showModal();reset();
 }

 function previewChoices(el,list,select){
  const gallery=one(el,'.vd-suggestions'),display=one(el,'.vd-display');
  const pics=list.filter(x=>!x.isScript);
  gallery.innerHTML=`<div class="vd-rail-title"><h2>장면 고르기</h2>${roomSearchButton()}</div><div class="vd-picks">${pics.map(x=>`<button type="button" data-scene="${esc(x.id)}"><img src="${media(x,'poster')}" alt="" loading="lazy"><span><b>${esc(x.title)}</b><small>배역 ${x.roleCount}개 · ${fmt(x.ms).split('.')[0]}</small></span></button>`).join('')}</div>`;
  one(gallery,'.vd-find-scene').onclick=()=>findScene(el);
  if(!select||!list.length){
   display.innerHTML='<div class="vd-empty">등록된 장면이 없습니다. '+link('new','영상 등록')+'</div>';return;
  }

  const show=()=>{
   const pick=list.find(x=>x.id===select.value);
   if(!pick||el.source)return;
   for(const b of all(gallery,'button'))b.setAttribute('aria-pressed',String(b.dataset.scene===pick.id));
   if(display.dataset.pick===pick.id&&display.firstElementChild)return;
   display.closePick?.();display.dataset.pick=pick.id;
   const details=pick.isScript?'대본 리딩':[pick.genre,'배역 '+pick.roleCount+'개',fmt(pick.ms).split('.')[0]].filter(Boolean).join(' · ');
   display.innerHTML=`<div class="vd-stage-poster">${pick.isScript?'':`<img alt="" src="${media(pick,'poster')}"><button type="button" class="vd-view-scene" aria-label="원본 미리보기">${mark('complete')}</button>`}</div>
    <div class="vd-pick-caption"><h2>${esc(pick.title)}</h2><p>${esc(details)}</p></div>`;
   const play=one(display,'.vd-view-scene');
   if(play)play.onclick=()=>run(el,async()=>{
    play.disabled=true;
    const panel=one(display,'.vd-stage-poster');
    const player=document.createElement('video');
    player.playsInline=true;player.preload='metadata';player.poster=media(pick,'poster');
    player.volume=+(el.dataset.bg??.65);player.src=media(pick,'movie');
    const clock=new VideoDubClock(player,()=>{});
    const close=()=>{clock.close();display.closePick=null;};
    display.closePick=close;
    try{
     await clock.unlock();
     const post=await request(url(pick.id),'GET',undefined,clock.aborter.signal);
     if(clock.closed)return;
     if(hasSourceVoice(post))clock.layers=await sourceVoice(post,clock);
     if(clock.closed||!play.isConnected)return;
     panel.replaceChildren(player);player.controls=true;
     await player.play();
    }catch(err){
     if(!clock.closed&&play.isConnected){close();play.disabled=false;}
     if(err.name!=='AbortError')throw Error('영상을 재생할 수 없습니다. 다시 눌러 주세요.');
    }
   });
  };

  gallery.onclick=e=>{
   const b=e.target.closest('[data-scene]');if(!b)return;
   select.value=b.dataset.scene;select.dispatchEvent(new Event('change',{bubbles:true}));
  };
  select.onchange=show;show();
 }


 // Keep the conversation control mounted while roles, takes and votes change.
 function paintConversation(el,c){
  const s=c.state,me=s.members.find(m=>m.id===s.self);
  const button=one(el,'.vd-room-mic'),allowed=c.dubbingChatOpen();
  const active=allowed&&roomMicIsOn(c,me),resume=!!c.resumeDubMic;
  const busy=allowed&&(c.micBusy||c.dubMutePending||c.micDesired&&!active);
  const label=me?.locked?'마이크 제한':!allowed?(resume?'녹음 후 켜짐':'대화 일시정지'):
   busy?'연결 중…':active?'마이크 끄기':'마이크 켜기';
  button.hidden=s.dub.voiceChat===undefined;
  button.disabled=!!(me?.locked||busy||!allowed&&!resume);
  button.setAttribute('aria-pressed',String(active));
  button.setAttribute('aria-busy',String(!!busy));
  button.title=resume?'녹음 후 마이크 자동 켜기 취소':!allowed?'모두 제출하면 음성 대화가 다시 시작됩니다.':label;
  button.setAttribute('aria-label',button.title);
  if(button.dataset.label!==label){
   button.dataset.label=label;
   button.innerHTML=voiceGlyph(active?'talkMic':'talkMicOff')+label;
  }
  const talking=new Set(s.members.filter(m=>m.publishing&&!m.muted&&!m.locked).map(m=>m.id));
  for(const item of all(el,'.vd-actor[data-level-user]')){
   const id=item.dataset.levelUser;
   one(item,'.vd-voice-on').hidden=!allowed||!(id===s.self?active:talking.has(id));
  }
 }

 function showPublication(el,session,state){
  if(!state||el.mixSession!==session)return;
  if(el.publication==='ready'&&state==='pending')return;
  el.publication=state;
  const button=one(el,'[data-v=publish]');
  if(!button)return;
  const labels={
   saving:'게시 중…',pending:'음성 합치는 중…',ready:'저장 완료',
   failed:'음성 합치기 지연',unavailable:'감상 제한'
  };
  if(button.textContent===labels[state])return;
  button.disabled=true;button.textContent=labels[state];
  note(el,{
   saving:'완성작을 게시하고 있습니다.',
   pending:'완성작을 게시했습니다. 출연자 음성을 한 파일로 합치고 있습니다.',
   ready:'출연자 음성을 한 파일로 저장했습니다. 다시 상영과 둘러보기에서 들을 수 있습니다.',
   failed:'작품은 게시됐습니다. 지금은 대사별 녹음으로 재생합니다.',
   unavailable:'이 회차의 완성작을 감상할 수 없습니다.'
  }[state]);
 }

 async function savedRoomAudio(el,d,clock,base,params,ms){
  // Never interrupt a screening to swap tracks. Select a single layer
  // when preparing a replay or joining a round that has already started.
  if(!d.canPublish||d.material?.script||d.loaded)return null;
  const signal=clock.aborter.signal;
  try{
   if(el.publication!=='ready'){
    const fresh=await audioRequest(signal,s=>request(base+params+'&publication=1','GET',undefined,s),3500);
    if(fresh.dub?.session!==d.session||signal.aborted)return null;
    showPublication(el,d.session,fresh.publication);
   }
   if(el.publication!=='ready')return null;
   const buffer=await audioRequest(signal,s=>clock.decode(base+'/media/mix'+params,s));
   return Math.abs(buffer.duration*1000-ms)<=100?buffer:null;
  }catch{
   // The same round and access checks still apply to the original takes.
   return null;
  }
 }

 function roomPanel(c){
  const s=c.state,d=s?.dub;if(!d||!c.host?.isConnected||c.closed)return;
  if(!c.host.classList.contains('vd-live'))c.host.classList.add('vd-live');
  const host=s.self===s.room.host_id,chosen=new Set(Object.keys(d.cast).filter(r=>d.cast[r]===s.self));
  const role=chosen.size>0;
  const root=one(c.host,'.voice-stage');if(!root)return;
  const base='/api/video/rooms/'+c.id;
  const params='?'+new URLSearchParams({generation:s.generation,session:d.session,room:c.id});
  let el=one(root,'.vd-room');
  if(!el){
   c.host.classList.add('vd-live','vd-blind');
   el=document.createElement('div');el.className='vd vd-room';root.prepend(el);
   el.innerHTML=`<section class="vd-actors" aria-label="참여자와 배역">
     <div class="vd-members"><div class="vd-rail-title"><h2>참여자 <span class="vd-member-count"></span></h2><button type="button" class="vd-room-mic" hidden></button>${tag('invite',icon('plus')+' 초대')}<button type="button" class="vd-social-toggle" aria-expanded="false" aria-controls="voice-chat">${icon('message')}채팅</button></div>
      <div class="vd-talent" aria-live="polite"></div></div>
     <div class="vd-role-list" hidden></div>
    </section>
    <div class="vd-stage"><div class="vd-heading vd-room-head"><div class="vd-now" role="status"></div><div class="vd-phase" aria-label="진행 순서"></div><small>${s.room.visibility==='public'?'공개방':'초대 전용'}</small></div>
    <div class="vd-display"></div><div class="vd-suggestions" hidden></div><section class="vd-casting" aria-label="배역 선택" hidden></section><div class="vd-react" aria-label="장면에 공감하기" hidden></div><div class="vd-controls"></div>${alerts}</div>`;
   const chat=one(c.host,'.voice-chat-panel');
   if(chat&&!one(chat,'.vd-chat-heading')){
    const heading=document.createElement('div');heading.className='vd-chat-heading';
    heading.innerHTML=icon('message')+'<b>채팅</b>';chat.prepend(heading);
   }
   roomShelves(el,c);
   c.onViewport?.();
   one(el,'.vd-room-mic').onclick=()=>{
    if(c.resumeDubMic){c.resumeDubMic=null;paintConversation(el,c);return;}
    c.toggleMic();
   };
   one(el,'[data-v=invite]').onclick=()=>run(el,()=>c.openRoomShare());
   const poll=setInterval(async()=>{
    if(c.closed||!el.isConnected){clearInterval(poll);c.videoDispose?.();return;}
    if(!c.state.dub?.material)return;
    try{
     const check=c.state.dub?.canPublish&&c.state.room.host_id===c.state.self&&el.publication!=='ready';
     const start=Date.now(),fresh=await request(base+'?generation='+encodeURIComponent(c.generation)+(check?'&publication=1':''));
     c.setMusicClock(fresh.serverNow,start);
     if(c.acceptState(fresh)&&fresh.publication)showPublication(el,fresh.dub.session,fresh.publication);
    }catch(e){if([403,404,410].includes(e.status)){c.videoDispose?.();one(el,'.vd-display').replaceChildren();note(el,'작품 접근이 제한되었습니다.');}}
   },5000);
   c.videoPoll=poll;
  }
  const display=one(el,'.vd-display'),ctrl=one(el,'.vd-controls');
  if(el.mixSession!==d.session){
   if(el.publication)note(el,'');
   el.mixSession=d.session;el.publication=null;
  }
  const send=async(op,body={})=>{
   if(op==='publish'){
    if(el.publication)return;
    showPublication(el,d.session,'saving');
   }
   try{
    const result=await request(base+'/'+op,'POST',{session:d.session,generation:s.generation,...body});
    if(result.dub)c.acceptState(result);
    else if(result.id){invalidateVideoBrowse();showPublication(el,d.session,'pending');}
   }catch(error){
    if(op==='publish'&&el.mixSession===d.session&&el.publication==='saving'){
     el.publication=null;
     const button=one(ctrl,'[data-v=publish]');
     if(button){button.textContent='완성작 게시';button.disabled=false;}
    }
    throw error;
   }
  };
  const name=uid=>esc(c.state.members.find(m=>m.id===uid)?.name||'퇴장');
  paintConversation(el,c);
  const key=JSON.stringify([d,s.self,s.generation,s.room.visibility,s.members.map(m=>[m.id,m.name,m.profile_id,m.image_version,m.locked]),s.room.host_id,host]);
  if(el.signature===key)return;
  el.signature=key;
  const update=async()=>{
   const stage=JSON.stringify([d.session,d.phase,d.replay,s.generation,d.done[s.self],d.results]);
   const p=d.material?(el.source?.id===d.material.id?el.source:await request(url(d.material.id))):null;
   if(el.signature!==key||!el.isConnected)return;
   el.source=p;
   if(p?.width&&p?.height)el.style.setProperty('--scene-ratio',p.width+'/'+p.height);
   else el.style.removeProperty('--scene-ratio');
   const waiting=d.phase==='waiting',review=d.phase==='review';
   const filmVolume=+(el.dataset.bg??((review||(d.record&&!waiting)) ? .3 : .65));
   const recording=d.phase==='recording'&&role&&!d.done[s.self];
   if(recording&&el.dataset.mode!=='record')el.closeChat();
   el.classList.toggle('vd-recording',recording);
   const observing=d.phase==='recording'&&!recording;
   const current=d.results?'엔딩 크레딧':review?(d.loaded?'상영 준비':'함께 감상'):waiting?(p?'배역 정하기':'작품 고르기'):
    observing?'제출 현황':'각자 녹음';
   const nowLabel=one(el,'.vd-now');
   one(el,'.vd-room-head>small').textContent=s.room.visibility==='public'?'공개방':'초대 전용';
   if(nowLabel.dataset.phase!==current){
    nowLabel.dataset.phase=current;
    nowLabel.innerHTML=`<b>${roomMode}</b><span>${current}</span>`;
   }
   const roster=one(el,'.vd-actors'),actors=[...new Set(Object.values(d.cast))],finished=Object.keys(d.done).length;
   const actor=(uid)=>c.state.members.find(m=>m.id===uid);
   const photo=uid=>{
    const m=actor(uid);
    if(!m)return '<i>+</i>';
    if(!m.image_version){
     const hue=Array.from(m.id).reduce((n,ch)=>(n*31+ch.codePointAt(0))%360,180);
     return `<span class="vd-initial" aria-hidden="true" style="--hue:${hue}">${esc(Array.from((m.name||'').trim())[0]||'·')}</span>`;
    }
    return avatarImage({name:m.name,profile_id:m.profile_id,user_id:m.id,image_version:m.image_version},'producer',false);
   };
   const status=uid=>!uid?'빈 배역':d.done[uid]?'제출 완료':waiting?(d.ready.includes(uid)?'준비 완료':'준비 중'):
     ({mic:'녹음 중',check:'확인 중',listen:'듣는 중',upload:'제출 중',idle:'대기 중'}[d.activity?.[uid]]||'준비 중');
   const stats=waiting?(actors.length?'준비 '+d.ready.length+' / '+actors.length+'명':'배역 선택 중'):'제출 '+finished+' / '+actors.length+'명';
   const profile=(uid,content=name(uid))=>actor(uid)?
    `<button type="button" class="vd-member-link" data-voice="talk-profile" data-target="${esc(uid)}" title="${name(uid)} 프로필" aria-haspopup="dialog">${content}</button>`:
    `<span class="vd-member-link">${content}</span>`;
   paintCast(el,s,d,p,{name,status,photo,profile,waiting,host,actors,stats,finished});
   el.dataset.mode=waiting?p?'cast':'lobby':recording?'record':review&&!d.results?'watch':'credits';
   paintConversation(el,c);
   const enjoy=review;
   const reactions={clap:'박수',heart:'좋아요',laugh:'재밌어요',fire:'멋져요',wow:'놀라워요'};
   const actions=one(el,'.vd-react');
   actions.hidden=!enjoy||!!d.results;
   if(!actions.hidden){
    if(!actions.childElementCount)actions.innerHTML=Object.entries(reactions).map(([k,v])=>tag('react',mark(k)+' <span>'+v+'</span> <small></small>','data-reaction="'+k+'"')).join('');
    for(const btn of all(actions,'button')){
     const k=btn.dataset.reaction,n=d.reactions?.[k]||0;
     one(btn,'small').textContent=n;btn.setAttribute('aria-label',reactions[k]+' '+n);
    }
   }
   actions.onclick=e=>{const b=e.target.closest('[data-reaction]');if(b)run(el,()=>send('react',{reaction:b.dataset.reaction}));};
   const credits=(title,summary)=>{
    const votes=Object.values(d.totals).reduce((a,b)=>a+b,0);
    const rows=actors.map(uid=>{
     const parts=p.roles.filter(r=>d.cast[r.id]===uid),r=parts[0],count=d.totals[uid]||0;
     return `<li style="--role:${r.color}">${profile(uid,`<span class="vd-avatar">${photo(uid)}</span><span><b>${name(uid)}</b><small>${esc(parts.map(x=>x.name).join(" · "))}</small></span>`)}
      ${d.results?`<progress aria-label="${name(uid)} 득표" max="${Math.max(votes,1)}" value="${count}"></progress><strong>${count}표</strong>`:
       `<strong>${d.done[uid]?'제출 완료':status(uid)}</strong>`}</li>`;
    }).join('');
    return `<section class="vd-finale"><div class="vd-credit-title">${p.isScript?'':`<img alt="" src="${media(p,'poster')}">`}<div><small>${esc(p.title)}</small><h2>${title}</h2><p>${summary}</p></div></div><ul>${rows}</ul></section>`;
   };
   if(display.stage!==stage){
    el.scrollTop=0;root.scrollTop=0;one(el,'.vd-stage').scrollTop=0;
    el.searchDialog?.close();
    c.videoDispose?.();c.videoDispose=null;delete display.dataset.pick;
    display.stage=stage;display.replaceChildren();display.onclick=display.oninput=null;
    if(p&&!d.results){
     const remaining=()=>(c.state.dub?.start??d.start)-(Date.now()+(c.musicClock||0));
     if(recording){
      const inner=document.createElement('div');display.append(inner);
      const start=()=>{
       if(display.stage!==stage)return;
       if(remaining()>0){inner.innerHTML='<div class="vd-count-in"><small>잠시 후 내 대사가 열립니다.</small><b>'+Math.ceil(remaining()/1000)+'</b></div>';return;}
       clearInterval(wait);
       c.videoDispose=recorder(inner,p,chosen,{query:params,
        activity:(activity,completed,total)=>{void send('activity',{activity,completed,total}).catch(()=>{});},
        finish:(takes,mix)=>send('finish',{takes,mix})});
      };
      const wait=setInterval(start,150);c.videoDispose=()=>clearInterval(wait);start();
     }else if(observing){
      display.textContent='녹음 제출 현황을 확인하고 있습니다.';
     }else{
      display.innerHTML=`<div class="vd-screen">${video(p)}<div class="vd-speaking" hidden></div><div class="vd-caption"></div><b class="vd-count"></b>${review?`<div class="vd-reveal"><small>${esc(p.title)}</small><h2>상영 준비</h2><p>목소리를 맞추고 있습니다.</p></div>`:''}</div><div class="vd-watch"><progress value="0" max="${p.ms}"></progress><small>00:00</small></div><div class="vd-row"><b>${esc(p.title)}</b>${p.isScript?'':tag('fit','화면 채우기','aria-pressed="false"')}${tag('sync','재생 맞추기')}</div>${waiting&&!p.isScript?'<div class="vd-audition"><b></b><p></p></div>':''}`;
      const v=one(display,'video'),caption=one(display,'.vd-caption'),count=one(display,'.vd-count');
      const fit=one(display,'[data-v=fit]');
      if(fit){
       const screen=one(display,'.vd-screen');
       screen.style.setProperty('--scene-poster',`url("${v.poster}")`);
       const applyFit=()=>{
        const crop=el.dataset.fit==='fill';
        screen.classList.toggle('vd-fill',crop);fit.setAttribute('aria-pressed',String(crop));
        fit.textContent=crop?'원본 비율':'화면 채우기';
       };
       fit.onclick=()=>{el.dataset.fit=el.dataset.fit==='fill'?'contain':'fill';applyFit();};
       applyFit();
      }
      const release=p.isScript?readingTimeline(v,p):null;
      const followReading=p.isScript?readingPanel(display,p,chosen):null;
      v.controls=waiting;v.volume=filmVolume;
      const speaker=one(display,'.vd-speaking'),bar=one(display,'.vd-watch progress'),timeText=one(display,'.vd-watch small'),reveal=one(display,'.vd-reveal');
      const captions=p.isScript?p.lines:AifectDubbing.videoActingTimeline(p.lines,p.ms);
      let currentRole,currentLine;
      const clock=new VideoDubClock(v,t=>{
       bar.value=t;
       const time=fmt(t).split('.')[0]+' / '+fmt(p.ms).split('.')[0];if(timeText.textContent!==time)timeText.textContent=time;
       const l=captions.find(x=>t>=x.start&&t<x.end);
       const speaking=captions.filter(x=>t>=x.start&&t<x.end&&(c.state.dub?.cast||d.cast)[x.role]);
       const active=speaking.map(x=>x.role).join('/');
       if(currentRole!==active){
        currentRole=active;speaker.hidden=!active;
        speaker.innerHTML=speaking.map(x=>{
         const uid=(c.state.dub?.cast||d.cast)[x.role],r=p.roles.find(a=>a.id===x.role);
         return `<div style="--role:${r.color}">${profile(uid,`<span class="vd-avatar">${photo(uid)}</span><b>${name(uid)}<small>${esc(r.name)}</small></b>`)}</div>`;
        }).join('');
       }
       for(const item of all(roster,'[data-actor]'))item.classList.toggle('speaking',speaking.some(x=>c.state.dub?.cast[x.role]===item.dataset.actor));
       if(currentLine!==l){
        currentLine=l;caption.textContent=l?.text||'';
        caption.classList.toggle('vd-lit',!!l&&c.state.dub?.cast[l.role]===s.self);
        followReading?.(l);
       }
      });
      let timer,starting=false,finished=false;
      c.videoDispose=()=>{
       clearInterval(timer);clock.close();release?.();
      };
      display.reviewClock=review?clock:null;
      const syncButton=one(display,'[data-v=sync]');
      syncButton.hidden=waiting;
      if(waiting&&!p.isScript)audition(display,p,clock);
      // A small pool avoids serial downloads delaying the first lines. Only
      // attach a complete set, and reuse successful decodes for a local retry.
      let loading=false,prepared=false;
      const buffers=new Map();
      const prepare=async()=>{
       if(loading||prepared||clock.closed)return;
       loading=true;
       const title=one(reveal,'h2'),detail=one(reveal,'p');
       title.textContent='함께 감상할 준비 중';syncButton.disabled=true;
       let next=0,error;
       const mixed=await savedRoomAudio(el,d,clock,base,params,p.ms);
       if(clock.closed)return;
       const pending=mixed?[]:d.takes.filter(t=>!buffers.has(t.id));
       const load=async()=>{
        while(!error&&!clock.closed&&next<pending.length){
         const take=pending[next++];
         try{
          const buffer=await audioRequest(clock.aborter.signal,signal=>clock.decode(base+'/media/'+take.id+params,signal));
          if(clock.closed)return;
          buffers.set(take.id,buffer);
          detail.textContent='목소리 불러오는 중 · '+buffers.size+' / '+d.takes.length;
         }catch(e){error=e;}
        }
       };
       await Promise.all(Array.from({length:Math.min(4,pending.length)},load));
       if(clock.closed)return;
       loading=false;syncButton.disabled=false;
       if(error){
        title.textContent='녹음을 불러오지 못했습니다';detail.textContent='아래에서 다시 시도해 주세요.';
        syncButton.textContent='녹음 다시 불러오기';throw error;
       }
       clock.layers=mixed?[{start:0,buffer:mixed,gain:1,volume:+(el.dataset.actors??1)}]:d.takes.map(take=>{
        const cue=(p.recordingLines||p.lines).find(l=>l.id===take.line);
        return {start:cue.start,offset:(take.offset||0)-(take.lead||0),gain:take.volume??1,
         volume:(take.volume??1)*+(el.dataset.actors??1),buffer:buffers.get(take.id)};
       });
       if(!mixed)clock.protectCast(p.ms);
       prepared=true;syncButton.textContent='재생 맞추기';
       if(d.loaded&&role&&!d.loaded[s.self])void send('loaded').catch(()=>{});
      };
      const sync=async()=>{
       if(starting||finished||clock.closed)return;
       if(waiting||!prepared)return;
       const t=-remaining();
       reveal.hidden=t>=0;
       if(t<0){
        const pending=c.state.dub?.loaded;
        one(reveal,'h2').textContent=pending?'모두의 영상을 맞추고 있습니다':'잠시 후 함께 감상합니다';
        one(reveal,'p').textContent=pending?'준비 완료 '+Object.keys(pending).length+' / '+actors.length+'명':'재생까지 '+Math.ceil(-t/1000)+'초';
        return;
       }
       if(t>=p.ms){finished=true;v.pause();return;}
       if(document.hidden)return;
       if(v.paused||Math.abs(v.currentTime*1000-t)>180){
        starting=true;
        try{v.currentTime=t/1000;await v.play();clock.align();}
        finally{starting=false;}
       }
      };
      if(review){
       syncButton.onclick=()=>run(el,async()=>{await clock.unlock();await prepare();await sync();});
       void clock.unlock().catch(()=>{});
       timer=setInterval(()=>run(el,sync),120);await prepare();await sync();
      }
     }
    }
   }
   if(el.signature!==key)return;
   if(p&&observing)display.innerHTML=credits(role?'내 목소리를 제출했습니다':'출연진이 녹음하고 있습니다',finished+' / '+actors.length+'명 제출 · 모두 마치면 자동으로 재생됩니다.');
   if(d.results&&p){
    const best=Math.max(0,...Object.values(d.totals)),names=actors.filter(uid=>d.totals[uid]===best).map(name);
    display.innerHTML=credits(best?'오늘의 목소리 · '+names.join(', '):'출연진',best?'총 '+Object.values(d.totals).reduce((a,b)=>a+b,0)+'표'+(names.length>1?' · 공동 최다 득표':''):'집계된 표가 없습니다.');
   }
   let html='',library=[];
   if(waiting||!host&&d.phase!=='recording'){
    // The video and the participant list stay mounted while cast changes arrive.
    if(!el.library||el.library.session!==d.session){
     const [titles,scripts]=await Promise.all([request(posts+'?kind=source&room=1'),request('/api/dubbing/projects?tab=open').catch(()=>null)]);
     if(el.signature!==key)return;
     el.library={session:d.session,items:titles.items.filter(x=>x.enabled)};
     for(const x of scripts?.projects||[])el.library.items.push({id:'script_'+x.id,title:x.title,isScript:true});
    }
    library=el.library.items;
    // A guest can propose a search result beyond the host's first page.
    if(host){
     const missing=d.queue.filter(x=>!library.some(i=>i.id===x.id)&&!x.id.startsWith('script_'));
     if(missing.length){
      const proposals=await Promise.all(missing.map(x=>request(posts+'?'+new URLSearchParams({kind:'source',room:1,version:x.id})).catch(()=>null)));
      if(el.signature!==key||!el.isConnected)return;
      for(const page of proposals)if(page?.items[0]?.enabled)library.push(page.items[0]);
     }
    }
    const chosen=ctrl.dataset.session===d.session?input(ctrl,'source')?.value:p?.id;
    const options=library.map(x=>`<option value="${esc(x.id)}" ${chosen===x.id?'selected':''}>${x.isScript?'대본':'영상'} · ${esc(x.title)}${x.roleCount?' · 배역 '+x.roleCount+'개':''}</option>`).join('');
    const suggestions=host?d.queue.map(x=>tag('select','제안 · '+esc(library.find(i=>i.id===x.id)?.title||'작품'),'data-id="'+esc(x.id)+'"')).join(''):'';
    const picker=`<div class="vd-picker">${p?roomSearchButton():''}<select aria-label="다음 작품" name="source">${options}</select>${tag(host?'select':'queue',host?(p?'작품 바꾸기':'배역 선택하기'):'다음 작품 제안',(p?'':'class="vd-main"')+(options?'':' disabled'))}</div>`;
    html+=p?`<details class="vd-repick" ${one(ctrl,'.vd-repick')?.open?'open':''}><summary>${mark('clips')}${host?'다른 작품':'작품 제안'}</summary>${picker}</details>`:picker;
    if(suggestions)html+='<div class="vd-row vd-proposals">'+suggestions+'</div>';
   }
   if(p){
    if(review&&!d.results&&(d.voting||Object.keys(d.totals).length))html+='<div class="vd-votes">'+actors.map(uid=>{
     const r=p.roles.find(x=>d.cast[x.id]===uid);
     return `<div style="--role:${r.color}"><b>${esc(p.roles.filter(x=>d.cast[x.id]===uid).map(x=>x.name).join(" · "))}</b>${profile(uid)} ${d.voting?tag('vote',(d.myVote===uid?'✓ 내 선택 ':'투표 ')+(d.totals[uid]||0),'data-target="'+esc(uid)+'"'):'득표 '+(d.totals[uid]||0)}</div>`;
    }).join('')+'</div>';
    if(role&&waiting){
     const ready=d.ready.includes(s.self);
     html+=`<div class="vd-agree"><span>녹음</span><select name="scope" aria-label="녹음 및 게시 동의"><option value="room">방에서만 감상</option>${p.isScript?'':'<option value="public">완성작 공개 허용</option>'}</select>${tag('ready',ready?'✓ 준비 완료':'동의 후 준비',ready?'class="vd-ready" disabled':'class="vd-main"')}</div>`;
    }
    if(waiting&&!role)html+=`<span class="vd-tip">${Object.keys(d.cast).length===p.roles.length?'모든 배역이 정해졌습니다.':d.requests[s.self]?'방장이 배역 신청을 확인하고 있습니다.':host?'맡을 배역을 선택하세요.':'빈 배역에 신청하거나 관람할 수 있습니다.'}</span>`;
    if(p.isScript)html+='<small>대본 리딩은 방에서만 감상할 수 있습니다.</small>';
    if(role&&!review&&!waiting)html+=tag('withdraw','배역 내려놓기');
    if(host){
     const canStart=p.roles.length&&p.roles.every(r=>d.ready.includes(d.cast[r.id]));
     if(waiting)html+=tag('start',icon('mic')+'녹음 시작','class="vd-main"'+(canStart?'':' disabled title="모든 배역이 준비되면 시작할 수 있습니다."'));
     if(!waiting)html+=tag('reset','새 회차 준비');
     if(review)html+=tag('replay','다시 상영')+(d.results?'':tag('poll',d.voting?'투표 마감':'목소리 투표 열기')+tag('results','엔딩 크레딧','class="vd-main"'))+(d.canPublish?tag('publish','완성작 게시'):'');
    }
   }
   if(el.signature!==key)return;
   if(d.voiceChat||!d.results&&p&&d.phase!=='recording'&&(!p.isScript||review))html+=`<details class="vd-audio" ${one(ctrl,'.vd-audio')?.open?'open':''}><summary>${icon('headphones')}소리 조절</summary><div class="vd-sounds">`+(p&&!p.isScript&&!d.results?range('roomMusic','영상 음량',filmVolume):'')+
    (review&&!d.results?range('actorVol','녹음 음량',+(el.dataset.actors??1)):'')+
    (d.voiceChat?range('roomVoice','대화 음량',c.preferences.voice):'')+'</div></details>';
   const roleKey=JSON.stringify([...chosen].sort());
   const prevScope=ctrl.dataset.session===d.session&&ctrl.dataset.roles===roleKey&&input(ctrl,'scope')?.value;
   ctrl.innerHTML=html;ctrl.dataset.session=d.session;ctrl.dataset.roles=roleKey;
   showPublication(el,d.session,el.publication);
   const scope=input(ctrl,'scope'),source=input(ctrl,'source');
   const search=one(ctrl,'.vd-find-scene');
   if(search)search.onclick=()=>findScene(el);
   if(!p&&waiting){
    if(el.pickSession===d.session&&library.some(row=>row.id===display.dataset.pick))source.value=display.dataset.pick;
    el.pickSession=d.session;
    previewChoices(el,library,source);
    c.videoDispose=()=>display.closePick?.();
   }
   if(scope){
    if(prevScope||d.scope)scope.value=prevScope||d.scope;
    const change=()=>{
     const b=one(ctrl,'[data-v=ready]'),confirmed=!!d.scope&&scope.value===d.scope;
     b.disabled=confirmed;b.className=confirmed?'vd-ready':'vd-main';
     b.textContent=confirmed?'✓ 준비 완료':d.scope?'동의 변경':'동의 후 준비';
     const start=one(ctrl,'[data-v=start]');
     if(start)start.disabled=!confirmed||!p.roles.every(r=>d.ready.includes(d.cast[r.id]));
    };
    scope.onchange=change;change();
   }

   const movie=one(display,'video');
   for(const menu of all(ctrl,'details'))menu.ontoggle=e=>{
    if(e.target.open)for(const other of all(ctrl,'details[open]'))if(other!==e.target)other.open=false;
   };
   if(movie&&input(ctrl,'roomMusic'))movie.volume=+input(ctrl,'roomMusic').value;
   ctrl.oninput=e=>{
    if(e.target.name==='actorVol'&&display.reviewClock){
     slider(e);el.dataset.actors=e.target.value;
     for(const layer of display.reviewClock.layers)display.reviewClock.volume(layer,(layer.gain??1)*+e.target.value);
    }
    if(e.target.name==='roomVoice'){slider(e);c.preferences.voice=+e.target.value;c.applyListenVolumes();}
    if(e.target.name==='roomMusic'&&movie){slider(e);el.dataset.bg=e.target.value;movie.volume=+e.target.value;}};
   ctrl.onclick=roster.onclick=one(el,'.vd-casting').onclick=e=>{
    const sample=e.target.closest('[data-sample]')||e.target.closest('.vd-part-id')?.closest('article')?.querySelector('[data-sample]');
    if(sample){run(el,()=>display.sample?.(sample.dataset.sample));return;}
    const b=e.target.closest('[data-v]');if(!b||b.dataset.v==='invite'||b.disabled)return;
    const op=b.dataset.v;
    if(d.phase==='recording'&&['reset','withdraw'].includes(op)&&!confirm('이번 회차의 녹음을 중단하고 모두 배역 선택으로 돌아갈까요?'))return;
    if(op==='shuffle'&&d.ready.length&&!confirm('배역이 바뀌면 해당 참여자는 다시 준비해야 합니다. 배역을 섞을까요?'))return;
    const body={version:b.dataset.id||input(ctrl,'source')?.value,role:b.dataset.role,target:b.dataset.target||s.self,scope:input(ctrl,'scope')?.value};
    if(op==='ready')body.roles=[...chosen];
    if(op==='volunteer')body.join=!d.volunteers?.[s.self];
    if(op==='start')body.buffered=true;
    b.disabled=true;
    run(el,async()=>{try{await send(op,body);}finally{if(b.isConnected)b.disabled=op==='publish'&&!!el.publication;}});
   };
  };
  void run(el,update);
 }
 function bind(key){
  const el=document.querySelector('#video-dubbing');if(!el)return;
  audio.pause();
  document.querySelector('.vd-primary')?.addEventListener('keydown',playTabKeydown);
  run(el,async()=>{
   if(key==='new')return studio(el);
   if(key==='rooms')return lobby(el);
   if(key==='home')return portal(el);
   if(['clips','open','mine','saved'].includes(key))return browse(el,key);
   const p=await request(url(encodeURIComponent(key)));if(el.isConnected)await detail(el,p);
  });
 }
 return {bind,roomPanel};
})();
if(typeof VoiceRoomClient!=='undefined'){
 const vdPaint=VoiceRoomClient.prototype.paint,vdLeave=VoiceRoomClient.prototype.leave;
 VoiceRoomClient.prototype.paint=function(...args){const result=vdPaint.apply(this,args);if(this.state?.dub)VideoDubbing.roomPanel(this);return result;};
 VoiceRoomClient.prototype.leave=function(...args){clearInterval(this.videoPoll);this.videoDispose?.();return vdLeave.apply(this,args);};
}
