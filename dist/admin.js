(()=>{
  const app=document.getElementById('admin-app');
  if(!app||app.dataset.ready==='1')return;
  app.dataset.ready='1';

  const $=(selector,root=document)=>root.querySelector(selector);
  const $$=(selector,root=document)=>Array.from(root.querySelectorAll(selector));
  const fmt=new Intl.NumberFormat('ko-KR');
  const money=value=>'₩'+fmt.format(Math.round(Number(value)||0));
  const num=value=>fmt.format(Math.round(Number(value)||0));
  const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const kstDate=seconds=>{
    if(!seconds)return '-';
    return new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'2-digit',month:'2-digit',day:'2-digit'}).format(new Date(Number(seconds)*1000));
  };
  const kstDateTime=seconds=>{
    if(!seconds)return '-';
    return new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(Number(seconds)*1000));
  };
  const statusName=value=>({
    active:'활성',cancelled:'해지',failed:'실패',pending:'결제대기',registering:'카드등록',review:'확인중',idle:'대기',
    scheduled:'지급예정',held:'정보대기',paid:'지급완료',removed:'삭제',dismissed:'유지'
  }[value]||value||'-');
  const state={days:7,data:null,me:null,view:'dashboard',payoutPeriod:null,review:null};
  let reviewRequest=0,supportSummaryRequest=0,caseTab='reports';
  const directory={group:'all',cursor:null,lastDay:'',count:0,request:0,page:[],selected:new Set(),query:''};
  const eventTime=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'long',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const memberTime=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const chartRenderers=new WeakMap();
  const chartObserver=new ResizeObserver(entries=>{
    for(const {target,contentRect} of entries)chartRenderers.get(target)?.(contentRect);
  });

  function toast(message){
    const el=$('#admin-toast');
    el.textContent=message;
    el.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer=setTimeout(()=>el.classList.remove('show'),2300);
  }

  async function api(url,{download=false,...options}={}){
    const headers=new Headers(options.headers||{});
    if(options.body&&!(options.body instanceof FormData)&&!headers.has('content-type'))headers.set('content-type','application/json');
    const res=await fetch(url,{credentials:'same-origin',...options,headers});
    if(res.ok&&download)return res;
    let body={};
    try{body=await res.json();}catch{}
    if(res.status===401&&url!=='/api/admin/login')showLogin('로그인 시간이 만료되었습니다. 다시 로그인해 주세요.');
    if(!res.ok)throw Object.assign(new Error(body.error||'요청을 처리하지 못했습니다.'),{status:res.status,data:body});
    return body;
  }

  function showLogin(message=''){
    state.data=null;state.me=null;state.review=null;
    reviewRequest++;supportSummaryRequest++;
    for(const name of ['track','report','payout','inquiry','lounge-review','lounge-report'])setBadge(name,0);
    directory.request++;
    directory.selected.clear();updateMemberSelection();
    document.dispatchEvent(new CustomEvent('aifect-admin-notices-reset'));
    document.dispatchEvent(new Event('aifect-admin-locked'));
    $('#member-list').replaceChildren();
    ++supportListRequest;++supportDetailRequest;
    clearSupportFiles();
    supportOffset=0;supportCursors.clear();
    $('#support-inquiries').replaceChildren();$('#support-thread').replaceChildren();$('#support-summary').replaceChildren();
    app.classList.add('locked');
    $('#admin-content').hidden=true;
    const gate=$('#access-gate');
    gate.hidden=false;
    gate.innerHTML='<form class="admin-login" id="admin-login-form">'+
      '<img src="/assets/brand/20261117/aifect-wordmark-horizontal.webp" alt="AIFECT">'+
      '<h1>관리자 로그인</h1><p>관리자 비밀번호를 입력해 주세요.</p>'+
      '<label>비밀번호<input id="admin-password" name="password" type="password" autocomplete="current-password" maxlength="256" required></label>'+
      '<p id="login-error" class="login-error" role="alert">'+esc(message)+'</p>'+
      '<button class="primary-button" type="submit">로그인</button>'+
      '<a class="login-home" href="/">AIFECT 홈으로</a></form>';
    $('#admin-login-form').addEventListener('submit',async e=>{
      e.preventDefault();const button=e.currentTarget.querySelector('button');button.disabled=true;
      $('#login-error').textContent='';
      try{
        await api('/api/admin/login',{method:'POST',body:JSON.stringify({password:$('#admin-password').value})});
        $('#admin-password').value='';await init();
      }catch(error){$('#login-error').textContent=error.message;$('#admin-password').value='';$('#admin-password').focus();}
      finally{button.disabled=false;}
    });
  }

  function navigate(view,selection=null){
    if(state.view==='notice-chat'&&view!=='notice-chat'&&
      !document.dispatchEvent(new Event('aifect-admin-notices-leave',{cancelable:true})))return;
    state.view=view;
    $('#period-select').hidden=['people','lounge','notice-chat','products','gift-dispatch'].includes(view);
    $$('.view-page').forEach(page=>page.classList.toggle('hidden',page.dataset.page!==view));
    $$('.admin-nav-item').forEach(btn=>btn.classList.toggle('active',btn.dataset.view===view));
    if(view==='tracks')loadTrackReview();else stopTrackPreview();
    if(view==='people')loadMembers();
    if(view==='lounge')void lounge.load();
    if(view==='moderation'){void showCaseTab(caseTab);void updateSupportSummary();void lounge.summary();}
    if(view==='dubbing')loadDubbing();
    if(['tracks','moderation','dubbing'].includes(view))void loadReviewCounts();
    if(view==='payouts')loadPayouts();
    if(view==='notice-chat')document.dispatchEvent(new CustomEvent('aifect-admin-notices',{detail:{request:api,toast,ids:selection}}));
    if(view==='products')products?.open();
    if(view==='gift-dispatch')void gifts.open(selection);
    if(view==='ai-bots')document.dispatchEvent(new CustomEvent('aifect-admin-ai-bots'));if(view==='cover-compression')document.dispatchEvent(new CustomEvent('aifect-admin-cover-compression'));
    window.scrollTo({top:0,behavior:'smooth'});
  }

  function kpiCard(icon,label,value,detail,positive=true,memberGroup=''){
    const tag=memberGroup?'button':'article';
    return '<'+tag+' class="kpi-card"'+(memberGroup?' type="button" data-open-members="'+memberGroup+'"':'')+'><span class="kpi-icon">'+icon+'</span><small>'+esc(label)+'</small><strong>'+esc(value)+'</strong><em style="'+(positive?'':'color:var(--muted)')+'">'+esc(detail)+'</em></'+tag+'>';
  }

  function renderKPIs(data){
    const s=data.summary;
    const visits=data.visitors?.today||{web:0,android:0,ios:0};
    $('#kpi-grid').innerHTML=[
      kpiCard('♙','총 회원',num(s.users),'전체 회원 보기',true,'all'),
      kpiCard('♕','활성 Premium',num(s.active_subscribers),'프리미엄 회원 보기',true,'premium'),
      kpiCard('▶','유효 재생',num(s.qualified_plays),'최근 '+data.days+'일'),
      kpiCard('♫','공개 음원',num(s.published_tracks),'현재 공개'),
      kpiCard('◌','창작자',num(s.creators),'등록 프로필'),
      kpiCard('◉','오늘 방문자',num(visits.web+visits.android+visits.ios),'웹 '+num(visits.web)+' · 앱 '+num(visits.android+visits.ios)),
      kpiCard('＋','오늘 가입',num(s.today_users),'오늘 가입 회원 보기',true,'today')
    ].join('');
  }

  function normalizeSeries(series,days){
    const map=new Map((series||[]).map(x=>[x.day,Number(x.value)||0]));
    const out=[];
    const today=new Date();
    const kst=new Date(today.getTime()+9*3600*1000);
    const y=kst.getUTCFullYear(),m=kst.getUTCMonth(),d=kst.getUTCDate();
    const samples=days<=7?7:days<=30?Math.min(days,15):18;
    const step=Math.max(1,Math.floor(days/samples));
    for(let offset=days-1;offset>=0;offset-=step){
      const dt=new Date(Date.UTC(y,m,d-offset));
      const key=dt.toISOString().slice(0,10);
      let sum=0;
      for(let i=0;i<step;i++){
        const part=new Date(dt.getTime()+i*86400000).toISOString().slice(0,10);
        sum+=map.get(part)||0;
      }
      out.push({day:key,value:sum});
    }
    return out.slice(-samples);
  }

  function renderChart(svg,raw,days,draw){
    const data=normalizeSeries(raw,days);
    const render=({width,height})=>{
      if(width<=0||height<=0)return;
      // Match CSS pixels so axis labels keep their size when a panel shrinks.
      svg.setAttribute('viewBox','0 0 '+width+' '+height);
      draw(svg,data,width,height);
    };
    chartObserver.observe(svg);
    chartRenderers.set(svg,render);
    render(svg.getBoundingClientRect());
  }

  function dateLabelStep(count,spacing){
    return Math.max(count>10?2:1,Math.ceil(48/Math.max(1,spacing)));
  }

  function barChart(svg,data,W,H){
    if(!data.some(x=>x.value)){
      svg.innerHTML='<text x="'+W/2+'" y="'+H/2+'" text-anchor="middle" class="axis-label">기간 내 집계된 재생이 없습니다.</text>';
      return;
    }
    const max=Math.max(...data.map(x=>x.value),1),p={l:Math.max(42,12+num(max).length*8),r:22,t:18,b:34};
    const slot=(W-p.l-p.r)/data.length,gap=Math.min(9,slot*.25),bw=slot-gap;
    const dateStep=dateLabelStep(data.length,slot);
    let out='<defs><linearGradient id="playGradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e86eb3"/><stop offset="1" stop-color="#8b73e8"/></linearGradient></defs>';
    [0,.25,.5,.75,1].forEach(r=>{
      const y=p.t+(H-p.t-p.b)*(1-r);
      out+='<line class="chart-gridline" x1="'+p.l+'" y1="'+y+'" x2="'+(W-p.r)+'" y2="'+y+'"/>';
      out+='<text class="axis-label" x="'+(p.l-8)+'" y="'+(y+4)+'" text-anchor="end">'+num(max*r)+'</text>';
    });
    data.forEach((x,i)=>{
      const h=(x.value/max)*(H-p.t-p.b-8),xx=p.l+i*slot+gap/2,yy=H-p.b-h;
      out+='<rect class="chart-bar" x="'+xx+'" y="'+yy+'" width="'+bw+'" height="'+h+'" rx="5"><title>'+esc(x.day)+' · '+num(x.value)+'회</title></rect>';
      if(i%dateStep===0)out+='<text class="axis-label" x="'+(xx+bw/2)+'" y="'+(H-12)+'" text-anchor="middle">'+x.day.slice(5).replace('-','/')+'</text>';
    });
    svg.innerHTML=out;
  }

  function lineChart(svg,data,W,H){
    const p={l:28,r:22,t:22,b:34};
    if(!data.some(x=>x.value)){
      svg.innerHTML='<text x="'+W/2+'" y="'+H/2+'" text-anchor="middle" class="axis-label">기간 내 신규 회원이 없습니다.</text>';
      return;
    }
    const max=Math.max(...data.map(x=>x.value),1),usableW=W-p.l-p.r,usableH=H-p.t-p.b;
    const spacing=usableW/Math.max(1,data.length-1),dateStep=dateLabelStep(data.length,spacing);
    const pts=data.map((x,i)=>[p.l+i*spacing,H-p.b-(x.value/max)*usableH,x]);
    let out='<defs><linearGradient id="lineGradient" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#9a82ff"/><stop offset="1" stop-color="#6fd8ff"/></linearGradient></defs>';
    [0,.5,1].forEach(r=>{const y=p.t+usableH*(1-r);out+='<line class="chart-gridline" x1="'+p.l+'" y1="'+y+'" x2="'+(W-p.r)+'" y2="'+y+'"/>';});
    out+='<polyline class="chart-line" points="'+pts.map(x=>x[0]+','+x[1]).join(' ')+'"/>';
    pts.forEach((pt,i)=>{
      out+='<circle class="chart-dot" cx="'+pt[0]+'" cy="'+pt[1]+'" r="5"><title>'+esc(pt[2].day)+' · '+num(pt[2].value)+'명</title></circle>';
      if(i%dateStep===0)out+='<text class="axis-label" x="'+pt[0]+'" y="'+(H-12)+'" text-anchor="middle">'+pt[2].day.slice(5).replace('-','/')+'</text>';
    });
    svg.innerHTML=out;
  }

  function detailedChart(svg,data,W,H){
    const max=Math.max(...data.map(x=>x.value),1),p={l:Math.max(52,14+num(max).length*8),r:24,t:24,b:38};
    const spacing=(W-p.l-p.r)/Math.max(1,data.length-1),dateStep=dateLabelStep(data.length,spacing);
    let out='<defs><linearGradient id="detailGradient" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#e86eb3"/><stop offset=".55" stop-color="#9a82ff"/><stop offset="1" stop-color="#6fd8ff"/></linearGradient></defs>';
    [0,.25,.5,.75,1].forEach(r=>{const y=p.t+(H-p.t-p.b)*(1-r);out+='<line class="chart-gridline" x1="'+p.l+'" y1="'+y+'" x2="'+(W-p.r)+'" y2="'+y+'"/><text class="axis-label" x="'+(p.l-10)+'" y="'+(y+4)+'" text-anchor="end">'+num(max*r)+'</text>';});
    if(data.length){
      const pts=data.map((x,i)=>[p.l+i*spacing,H-p.b-(x.value/max)*(H-p.t-p.b),x]);
      out+='<polyline points="'+pts.map(x=>x[0]+','+x[1]).join(' ')+'" fill="none" stroke="url(#detailGradient)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>';
      pts.forEach((pt,i)=>{
        out+='<circle cx="'+pt[0]+'" cy="'+pt[1]+'" r="5" fill="#f18ac4" stroke="#141824" stroke-width="3"><title>'+num(pt[2].value)+'회</title></circle>';
        if(i%dateStep===0)out+='<text class="axis-label" x="'+pt[0]+'" y="'+(H-13)+'" text-anchor="middle">'+pt[2].day.slice(5).replace('-','/')+'</text>';
      });
    }
    svg.innerHTML=out;
  }

  function renderRevenue(data){
    const r=data.revenue,total=r.subscription_krw+r.gold_gross_krw;
    $('#revenue-total').textContent=money(total);
    $('#revenue-grid').innerHTML=[
      ['웹 구독 결제',money(r.subscription_krw),num(r.subscription_payments)+'건'],
      ['골드 결제',money(r.gold_gross_krw),num(r.gold_orders)+'건'],
      ['결제 수수료',money(r.gold_fee_krw),'골드 결제 기록'],
      ['선물 플랫폼 몫',money(r.gift_platform_krw),num(r.gifts)+'건 선물']
    ].map(([a,b,c])=>'<div class="mini-stat"><small>'+a+'</small><strong>'+b+'</strong><em>'+c+'</em></div>').join('');

    $('#revenue-kpis').innerHTML=[
      kpiCard('♕','웹 구독 결제',money(r.subscription_krw),num(r.subscription_payments)+'건'),
      kpiCard('◎','골드 결제',money(r.gold_gross_krw),num(r.gold_orders)+'건'),
      kpiCard('◇','선물 플랫폼 몫',money(r.gift_platform_krw),num(r.gifts)+'건'),
      kpiCard('◌','창작자 선물 몫',money(r.gift_creator_krw),'확정 배분')
    ].join('');
    $('#revenue-detail').innerHTML='<div class="revenue-grid">'+[
      ['기간 총 결제',money(total),'웹 구독 + 골드'],
      ['골드 수수료',money(r.gold_fee_krw),'결제 건 기록'],
      ['골드 세금',money(r.gold_tax_krw),'결제 건 기록'],
      ['정산대기',money(data.payouts.pending_krw),num(data.payouts.pending_count)+'건']
    ].map(([a,b,c])=>'<div class="mini-stat"><small>'+a+'</small><strong>'+b+'</strong><em>'+c+'</em></div>').join('')+'</div>';
    $('#payout-summary-box').innerHTML='<div class="stat-box"><small>지급 예정·정보 대기</small><strong>'+money(data.payouts.pending_krw)+'</strong><div class="management-meta"><span class="soft-badge">'+num(data.payouts.pending_count)+'건</span><span class="soft-badge">다이아 현금 정산 신청</span></div></div>';
  }

  const sourceLabels=new Map([['yt','유튜브 채널'],['yt_v','유튜브 영상'],['yt_s','유튜브 쇼츠'],['ig','인스타'],['app','앱'],['youtube','유튜브'],['instagram','인스타'],['naver','네이버'],['google','구글'],['kakao','카카오'],['daum','다음'],['facebook','페이스북'],['x','X(트위터)'],['tiktok','틱톡'],['bing','빙'],['internal','사이트 내부 이동'],['no_referrer','직접 방문 · 출처 미전달'],['other_referral','기타 외부 사이트'],['kakao_browser','카카오톡 내 브라우저'],['ig_browser','인스타 내 브라우저']]);
  const sourceLabel=src=>sourceLabels.get(src)||src||'유입 정보 미기록';
  function renderProviders(data){
    $('#source-heading').textContent='유입 경로별 방문·가입 · 최근 '+data.days+'일';
    const entries=data.visitors?.sources||[];
    $('#signup-sources').innerHTML=entries.length?'<table aria-labelledby="source-heading"><thead><tr><th>유입 경로</th><th>방문</th><th>가입</th></tr></thead><tbody>'+entries.map(x=>'<tr><td>'+esc(sourceLabel(x.src))+'</td><td>'+num(x.visits)+'</td><td>'+num(x.signups)+'</td></tr>').join('')+'</tbody></table>':'<div class="empty-state">이 기간에 집계된 방문과 가입이 없습니다.</div>';
    const colors=['#e86eb3','#9a82ff','#6fd8ff','#58d7a7','#f0c76c','#ff7f91'];
    const providers=data.providers||[],total=providers.reduce((a,x)=>a+x.count,0);
    $('#provider-total').textContent=num(total)+'명';
    $('#provider-center').textContent=num(total);
    const labels={email:'이메일',google:'Google',kakao:'Kakao',apple:'Apple'};
    let acc=0,segments=[];
    providers.forEach((x,i)=>{const start=total?acc/total*100:0;acc+=x.count;const end=total?acc/total*100:0;segments.push(colors[i%colors.length]+' '+start+'% '+end+'%');});
    $('#provider-donut').style.background=segments.length?'conic-gradient('+segments.join(',')+')':'#202532';
    $('#provider-legend').innerHTML=providers.map((x,i)=>'<div class="legend-row"><span class="legend-dot" style="background:'+colors[i%colors.length]+'"></span><span>'+esc(labels[x.provider]||x.provider)+'</span><strong>'+num(x.count)+'</strong></div>').join('')||'<div class="empty-state">가입 채널 데이터가 없습니다.</div>';
  }

  function cover(track){
    const src=track.artwork_id?'/media/'+encodeURIComponent(track.artwork_id)+'/cover?artwork=track&v='+encodeURIComponent(track.cover_version||'original'):'/assets/brand/20261117/aifect-icon-512.png';
    return '<img class="album-thumb" src="'+esc(src)+'" alt="">';
  }

  function renderLists(data){
    $('#top-track-list').innerHTML=(data.top_tracks||[]).map((x,i)=>'<div class="rank-row"><span class="rank-no">'+(i+1)+'</span>'+cover(x)+'<div class="row-main"><strong>'+esc(x.title)+'</strong><span>'+esc(x.artist)+'</span></div><span class="row-value"><span class="row-icon" aria-hidden="true">▶</span> '+num(x.plays)+'</span></div>').join('')||'<div class="empty-state">기간 내 재생 데이터가 없습니다.</div>';
    $('#recent-track-list').innerHTML=(data.recent_tracks||[]).map(x=>'<div class="compact-row">'+cover(x)+'<div class="row-main"><strong>'+esc(x.title)+'</strong><span>'+esc(x.artist)+' · '+esc(x.genre||'장르 미지정')+'</span></div><span class="row-value">'+kstDate(x.created)+'</span></div>').join('')||'<div class="empty-state">공개된 음원이 없습니다.</div>';
  }

  function setBadge(name,count){
    const badge=$('#'+name+'-badge');
    badge.textContent=count>0?num(count):'';
    badge.hidden=!(count>0);
  }

  function renderOperationAlerts(){
    const review=state.review||{};
    const payouts=state.data?.payouts;
    const reports=(review.pending_comment_reports||0)+(review.open_dubbing_reports||0)+(review.open_lounge_reports||0);
    const alerts=[];
    if(reports)alerts.push(['report','신고',num(reports)+'건의 신고·이의신청이 대기 중입니다.','moderation']);
    if(review.track_review_candidates)alerts.push(['track','음원',num(review.track_review_candidates)+'곡의 검토가 필요합니다.','tracks']);
    if(payouts?.pending_count)alerts.push(['payout','정산',num(payouts.pending_count)+'건 · '+money(payouts.pending_krw)+' 지급 대기','payouts']);
    if(!alerts.length)alerts.push(['payout','정상','현재 즉시 확인할 운영 알림이 없습니다.','dashboard']);
    $('#operation-alerts').innerHTML=alerts.map(x=>'<button class="alert-row" data-jump="'+x[3]+'" type="button"><span class="alert-label '+x[0]+'">'+x[1]+'</span><span class="row-main"><strong>'+esc(x[2])+'</strong></span><span class="row-value row-icon" aria-hidden="true">›</span></button>').join('');
  }

  function renderReviewCounts(review){
    state.review=review;
    setBadge('track',review.track_review_candidates);
    setBadge('report',(review.pending_comment_reports||0)+(review.open_dubbing_reports||0)+(review.open_lounge_reports||0));
    renderOperationAlerts();
  }

  async function loadReviewCounts(){
    const current=++reviewRequest;
    try{
      const review=await api('/api/admin/dashboard/review-counts');
      if(current===reviewRequest)renderReviewCounts(review);
    }catch(error){if(current===reviewRequest)toast(error.message);}
  }

  function renderTableRows(body,rows,emptyMessage=''){
    const headers=[...body.closest('table').tHead.rows[0].cells];
    if(!rows.length){
      body.innerHTML=emptyMessage?'<tr><td colspan="'+headers.length+'">'+esc(emptyMessage)+'</td></tr>':'';
      return;
    }
    body.innerHTML=rows.map(cells=>'<tr>'+cells.map((content,i)=>{
      const label=headers[i].textContent.trim();
      return '<td'+(label?' data-label="'+esc(label)+'"':'')+'>'+content+'</td>';
    }).join('')+'</tr>').join('');
  }

  function renderPlaysView(data){
    const s=data.summary;
    $('#play-stat-strip').innerHTML=[
      ['유효 재생',num(s.qualified_plays)],
      ['공개 음원',num(s.published_tracks)],
      ['활성 Premium',num(s.active_subscribers)],
      ['기간',data.days+'일']
    ].map(x=>'<div class="stat-box"><small>'+x[0]+'</small><strong>'+x[1]+'</strong></div>').join('');
    $('#play-range-label').textContent='최근 '+data.days+'일';
    renderChart($('#plays-detail-chart'),data.series.plays,data.days,detailedChart);
    renderTableRows($('#top-track-table'),(data.top_tracks||[]).map((x,i)=>[
      i+1,esc(x.title),esc(x.artist),num(x.plays),num(x.likes)
    ]),'기간 내 재생 데이터가 없습니다.');
  }

  function renderPeople(data){
    $('#people-creators-count').textContent=num(data.recent_creators.length)+'명 표시';
    renderTableRows($('#recent-creator-table'),data.recent_creators.map(x=>[
      esc(x.name),num(x.tracks),num(x.followers),kstDate(x.created)
    ]),'창작자 데이터가 없습니다.');
  }

  function directoryParams(){
    const {group,query}=directory,day=$('#member-day').value;
    return new URLSearchParams({group,...(day&&group!=='today'?{day}:{}),...(query?{q:query}:{})});
  }

  function updateMemberSelection(){
    const size=directory.selected.size;
    $('#member-selected-count').value=num(size)+'명 선택';
    $('#member-go-notice').disabled=$('#member-go-gift').disabled=!size;
    for(const checkbox of $$('[data-member-select]'))checkbox.checked=directory.selected.has(checkbox.value);
  }

  function updateMemberIds(ids){
    if(ids.length>AifectNoticeAudience.max){toast('회원 ID는 10,000개까지 선택할 수 있습니다.');return;}
    directory.selected=new Set(ids);
    updateMemberSelection();
  }

  async function loadMembers(append=false){
    const {group}=directory,request=++directory.request;
    const list=$('#member-list'),more=$('#member-more'),status=$('#member-status');
    const params=directoryParams();
    $('#member-day-field').hidden=group==='today';
    for(const button of $$('[data-member-group]'))button.setAttribute('aria-pressed',String(button.dataset.memberGroup===group));
    if(!append){
      directory.cursor=null;directory.lastDay='';directory.count=0;directory.page=[];
      list.replaceChildren();
    }
    if(directory.cursor)params.set('cursor',directory.cursor);
    more.disabled=true;more.hidden=!append;status.textContent='회원 목록을 불러오는 중입니다.';
    try{
      const page=await api('/api/admin/dashboard/members?'+params);
      if(request!==directory.request)return;
      const providers={email:'이메일',google:'Google',apple:'Apple',kakao:'카카오'};
      let html='';
      for(const member of page.members){
        const date=new Date(member.created*1000);
        const joinedDay=new Date(date.getTime()+9*3600000).toISOString().slice(0,10);
        if(joinedDay!==directory.lastDay){
          html+='<h3 class="member-day">'+joinedDay+'</h3>';
          directory.lastDay=joinedDay;
        }
        const until=member.event_premium_until;
        const eventLabel=until?'<small>'+ (until>page.as_of?'이벤트 적용 중':'이벤트 만료')+' · '+eventTime.format((until-1)*1000)+' KST까지</small>':'';
        html+='<div class="member-row"><div><label class="notice-member-picker"><input type="checkbox" data-member-select value="'+esc(member.id)+'" aria-label="'+esc(member.name)+' 선택"><strong>'+esc(member.name)+'</strong></label>'+
          (member.public_id?' <code>#'+esc(member.public_id)+'</code>':'')+' <code class="member-uid">'+esc(member.id)+'</code> <button type="button" class="link-button" data-member-copy="'+esc(member.id)+'" aria-label="회원 ID 복사">ID 복사</button>'+
          '<button type="button" class="link-button" data-member-lounge="'+esc(member.id)+'">라운지 제재 이력</button>'+
          (member.login_email?'<small>'+esc(member.login_email)+'</small>':'')+eventLabel+'</div><span>'+esc(providers[member.provider]||member.provider)+'<small class="member-source">'+esc(sourceLabel(member.signup_source))+'</small></span>'+
          '<span>'+(member.other_premium?'Premium':member.premium?'이벤트 Premium':'무료')+'</span><time datetime="'+date.toISOString()+'">'+memberTime.format(date)+'</time></div>';
      }
      list.insertAdjacentHTML('beforeend',html);
      directory.page=page.members.map(member=>member.id);updateMemberSelection();
      directory.count+=page.members.length;directory.cursor=page.next_cursor;
      status.textContent=directory.count?num(directory.count)+'명 표시':'해당하는 회원이 없습니다.';
      more.hidden=!directory.cursor;more.textContent='더 보기';
    }catch(error){
      if(request!==directory.request)return;
      status.textContent=error.message;more.textContent='다시 시도';more.hidden=false;
    }finally{if(request===directory.request)more.disabled=false;}
  }

  function renderSubscriptions(data){
    const states=data.subscription_states||[];
    const webTotal=states.reduce((a,x)=>a+x.n,0),cancelled=states.filter(x=>x.cancel_requested||x.state==='cancelled').reduce((a,x)=>a+x.n,0);
    $('#subscription-kpis').innerHTML=[
      kpiCard('♕','전체 Premium',num(data.summary.active_subscribers),'프리미엄 회원 보기',true,'premium'),
      kpiCard('▣','웹 구독 레코드',num(webTotal),'NICEPAY'),
      kpiCard('✓','갱신 상태',num(Math.max(0,webTotal-cancelled)),'취소요청 제외'),
      kpiCard('×','해지·취소 요청',num(cancelled),'웹 구독')
    ].join('');
    $('#subscription-state-grid').innerHTML=states.map(x=>'<div class="status-card"><span>'+esc(statusName(x.state))+(x.cancel_requested?' · 취소요청':'')+'</span><strong>'+num(x.n)+'</strong><div class="progress-track"><div class="progress-fill" style="width:'+Math.min(100,webTotal?x.n/webTotal*100:0)+'%"></div></div></div>').join('')||'<div class="empty-state">웹 정기결제 데이터가 없습니다.</div>';
  }

  function renderGold(data){
    const r=data.revenue;
    $('#gold-kpis').innerHTML=[
      kpiCard('◎','골드 결제액',money(r.gold_gross_krw),num(r.gold_orders)+'건'),
      kpiCard('↘','결제 수수료',money(r.gold_fee_krw),'결제 기록 합계'),
      kpiCard('◇','플랫폼 선물 몫',money(r.gift_platform_krw),num(r.gifts)+'건'),
      kpiCard('♥','창작자 선물 몫',money(r.gift_creator_krw),'확정 배분')
    ].join('');
    renderTableRows($('#gold-table'),(data.recent_gold||[]).map(x=>[
      esc(x.name),esc(x.channel),num(x.gold)+'G',money(x.price_krw),kstDateTime(x.paid_at)
    ]),'결제 내역이 없습니다.');
  }

  function renderDashboard(data,currentReviewRequest){
    state.data=data;
    if(currentReviewRequest===reviewRequest)renderReviewCounts(data.summary);
    else renderOperationAlerts();
    setBadge('payout',data.payouts.pending_count);
    renderKPIs(data);
    renderChart($('#plays-chart'),data.series.plays,data.days,barChart);
    renderChart($('#users-chart'),data.series.users,data.days,lineChart);
    $('#plays-total').textContent=num(data.summary.qualified_plays)+'회';
    $('#new-users-total').textContent='+'+num(data.summary.new_users)+'명';
    $('#insight-text').textContent='최근 '+data.days+'일 동안 유효 재생 '+num(data.summary.qualified_plays)+'회, 신규 회원 '+num(data.summary.new_users)+'명입니다.';
    renderRevenue(data);
    renderProviders(data);
    renderLists(data);
    renderPlaysView(data);
    renderPeople(data);
    renderSubscriptions(data);
    renderGold(data);
    $('#generated-at').textContent='갱신 '+kstDateTime(data.generated_at);
  }

  async function loadDashboard(showNotice=false){
    const button=$('#refresh-button');button.disabled=true;
    const currentReviewRequest=reviewRequest;
    try{
      const data=await api('/api/admin/dashboard?days='+state.days);
      if(state.me)renderDashboard(data,currentReviewRequest);
      if(showNotice)toast('최신 운영 데이터를 불러왔습니다.');
    }catch(error){
      toast(error.message);
      if(!state.data)$('#admin-content').innerHTML='<section class="access-gate"><h1>대시보드를 불러오지 못했습니다.</h1><p>'+esc(error.message)+'</p></section>';
    }finally{button.disabled=false;}
  }

  async function globalSearch(query){
    const q=query.trim();
    if(q.length<2){toast('검색어를 2자 이상 입력해 주세요.');return;}
    navigate('search');
    $('#search-result-caption').textContent='“'+q+'” 검색 중...';
    $('#search-result-content').innerHTML='<div class="admin-card panel-loader">검색 중입니다.</div>';
    try{
      const result=await api('/api/admin/dashboard/search?q='+encodeURIComponent(q));
      $('#search-result-caption').textContent='“'+q+'” 검색 결과';
      const group=(title,rows,renderer)=>'<section class="search-group"><h2>'+title+' <span class="soft-badge">'+rows.length+'</span></h2>'+(rows.length?rows.map(renderer).join(''):'<div class="empty-state">결과 없음</div>')+'</section>';
      $('#search-result-content').innerHTML='<div class="search-groups">'+
        group('음원',result.tracks,x=>'<div class="search-result-row"><strong>'+esc(x.title)+'</strong><span>'+esc(x.artist)+' · '+esc(statusName(x.status))+'</span></div>')+
        group('창작자',result.creators,x=>'<div class="search-result-row"><strong>'+esc(x.name)+'</strong><span>곡 '+num(x.tracks)+' · 팔로워 '+num(x.followers)+'</span></div>')+
        group('사용자',result.users,x=>'<div class="search-result-row"><strong>'+esc(x.name)+'</strong><span>'+esc(x.email)+' · '+(x.premium?'Premium':'무료')+'</span></div>')+
        '</div>';
    }catch(error){$('#search-result-content').innerHTML='<div class="admin-card empty-state">'+esc(error.message)+'</div>';}
  }

  async function loadReviewPage({box,url,field,loading,empty,render},cursor=null){
    const request=String((Number(box.dataset.reviewRequest)||0)+1);
    box.dataset.reviewRequest=request;
    const more=box.querySelector('[data-review-more]');
    if(!cursor)box.innerHTML='<div class="panel-loader">'+loading+'</div>';
    try{
      const result=await api(url+(cursor?(url.includes('?')?'&':'?')+'cursor='+encodeURIComponent(cursor):''));
      if(box.dataset.reviewRequest!==request)return;
      const html=result[field].map(render).join('');
      if(cursor){
        more?.remove();
        box.insertAdjacentHTML('beforeend',html);
      }else box.innerHTML=html||'<div class="empty-state">'+empty+'</div>';
      if(result.next_cursor){
        const button=document.createElement('button');
        button.type='button';
        button.className='small-button';
        button.dataset.reviewMore='';
        button.textContent='더 보기';
        button.onclick=()=>{
          button.disabled=true;
          void loadReviewPage({box,url,field,loading,empty,render},result.next_cursor);
        };
        box.append(button);
      }
    }catch(error){
      if(box.dataset.reviewRequest!==request)return;
      if(cursor&&more){more.disabled=false;toast(error.message);}
      else box.innerHTML='<div class="empty-state">'+esc(error.message)+'</div>';
    }
  }

  const mrSources={auto:'자동 생성',upload:'직접 등록',none:'미등록'};
  const mrStates={ready:'사용 가능',queued:'생성 대기',processing:'생성 중',failed:'생성 실패',playback_error:'재생 오류',none:'미등록'};
  let trackPreview;
  function stopTrackPreview(){
    if(!trackPreview)return;
    trackPreview.media.pause();trackPreview.media.removeAttribute('src');trackPreview.media.load();
    trackPreview.button.textContent='▷';trackPreview.button.setAttribute('aria-label','반주 재생');trackPreview=null;
  }
  function trackRow(x){
    const reasons=(x.reasons||[]).map(r=>r==='inactive'?'장기 비활성':'음질 신고');
    const action=x.status==='removed'?'restore':'remove',reports=$('#track-review-filter').value==='candidates'?(x.pending_report_count??x.report_count):x.report_count;
    const mr=x.mr_status||'none';
    return `<article class="mr-review" data-review-track-id="${esc(x.id)}"><div class="mr-review-line">
      <strong title="${esc(x.title)} · ${esc(x.artist||x.producer)}">${esc(x.title)} · ${esc(x.artist||x.producer)}</strong>
      <span>${esc(statusName(x.status))} · 신고 ${num(reports)}</span><span>${mrSources[x.mr_source]||'미등록'}</span>
      <span class="mr-state" data-state="${esc(mr)}">${mrStates[mr]||'미등록'}</span>
      ${mr==='ready'?'<button type="button" class="mr-listen" aria-label="반주 재생" data-mr-listen>▷</button>':'<span></span>'}
      <button type="button" class="small-button" data-mr-more aria-expanded="false">더보기</button></div>
      ${x.kind==='original'?promoReviewLine(x,esc):''}
      <div class="mr-review-details" hidden>${x.kind==='original'?promoReviewDetails(x,esc):''}<p>${esc(x.producer)} · ${esc(statusName(x.status))} · 신고 ${num(reports)} · ${mrSources[x.mr_source]||'미등록'} · 최근 재생 ${x.last_played?kstDate(x.last_played):'없음'}${reasons.length?' · '+reasons.join(' · '):''}</p>
      ${x.mr_job_state?'작업 상태 '+esc(mrStates[x.mr_job_state]||x.mr_job_state):''} ${esc(x.playback_error||x.mr_error||'')}
      <p data-mr-history></p>
      ${x.mr_retry?`<button type="button" class="small-button" data-mr-job="${esc(x.mr_job_id)}">실패 작업 재시도</button>`:''}
      ${['published','removed'].includes(x.status)?`<button class="small-button ${action==='remove'?'danger':'good'}" data-track-action="${action}" data-id="${esc(x.id)}">${action==='remove'?'공개에서 제거':'공개 복구'}</button>`:''}</div></article>`;
  }
  async function refreshReviewRow(row){
    const {track}=await api('/api/admin/track-review/'+encodeURIComponent(row.dataset.reviewTrackId));
    if(!row.isConnected)return;
    const view=$('#track-review-filter').value,source=$('#track-mr-source').value,state=$('#track-mr-status').value;
    if(trackPreview&&row.contains(trackPreview.button))stopTrackPreview();
    if(view.startsWith('promo'))return loadTrackReview();
    if((view==='removed'&&track.status!=='removed')||(view!=='removed'&&track.status!=='published')||(view==='candidates'&&!track.reasons.length)||(source&&track.mr_source!==source)||(state&&track.mr_status!==state))row.remove();
    else row.outerHTML=trackRow(track);
    const list=$('#track-review-content');if(!list.children.length)list.innerHTML='<div class="empty-state">조건에 맞는 음원이 없습니다.</div>';
  }
  async function retryReviewRows(buttons){
    const rows=buttons.map(b=>b.closest('[data-review-track-id]'));
    if(!rows.length){toast('재시도할 실패 작업이 없습니다.');return;}
    for(const b of buttons)b.disabled=true;
    try{const jobs=buttons.map((b,i)=>({track_id:rows[i].dataset.reviewTrackId,job_id:b.dataset.mrJob}));
      let count=0;for(let i=0;i<jobs.length;i+=100){const r=await api('/api/admin/track-review/mr-retry',{method:'POST',body:JSON.stringify({jobs:jobs.slice(i,i+100)})});count+=r.retried.length;}
      for(const row of rows)await refreshReviewRow(row);
      toast(count+'건을 기존 작업 대기열에 등록했습니다.');
    }catch(error){toast(error.message);}finally{for(const b of buttons)b.disabled=false;}
  }
  async function loadTrackReview(){
    stopTrackPreview();
    const box=$('#track-review-content');
    if(!$('#cover-purge-tools')){
      const tools=document.createElement('section');tools.id='cover-purge-tools';tools.className='admin-card';
      tools.innerHTML='<h2>사이트 전체 커버 관리</h2><p>원곡과 더빙 작품을 제외한 모든 회원의 커버곡을 확인합니다.</p><button class="small-button danger" id="cover-purge-preview">전체 커버 삭제 대상 확인</button><div id="cover-purge-result"></div>';
      box.before(tools);$('#cover-purge-preview').onclick=previewCoverPurge;
    }
    const view=$('#track-review-filter').value,q=$('#track-review-search').value.trim();
    return loadReviewPage({
      box,url:'/api/admin/track-review?view='+encodeURIComponent(view)+'&q='+encodeURIComponent(q)+'&mr_source='+encodeURIComponent($('#track-mr-source').value)+'&mr_status='+encodeURIComponent($('#track-mr-status').value)+'&promo_status='+encodeURIComponent($('#track-promo-status').value),field:'tracks',
      loading:'음원 검토 목록을 불러오는 중입니다.',empty:'조건에 맞는 음원이 없습니다.',
      render:trackRow
    });
  }

  async function previewCoverPurge(){
    const box=$('#cover-purge-result');
    try{
      const d=await api('/api/admin/track-review/covers/purge');
      box.innerHTML='<h3>삭제 대상 '+num(d.count)+'곡</h3><p>삭제 후 사이트에서 다시 공개할 수 없습니다. 선물·정산 기록은 유지됩니다.</p>'+
        '<div class="management-list">'+d.tracks.map(t=>'<p>'+esc(t.title)+' · '+esc(t.status)+'</p>').join('')+'</div>'+
        (d.count?'<button class="small-button danger" id="cover-purge-confirm">위 커버 '+num(d.count)+'곡 전체 삭제</button>':'<p>삭제할 커버곡이 없습니다.</p>');
      if(d.count)$('#cover-purge-confirm').onclick=async e=>{
        e.currentTarget.disabled=true;
        try{
          const result=await api('/api/admin/track-review/covers/purge',{method:'POST',body:JSON.stringify({snapshot:d.snapshot,count:d.count,confirm:'DELETE_ALL_COVERS'})});
          box.innerHTML='<p role="status">커버 '+num(result.deleted)+'곡을 삭제했습니다. 원곡과 더빙 작품은 유지됩니다.</p>';
          await Promise.all([loadTrackReview(),loadReviewCounts()]);
        }catch(error){box.textContent=error.message;}
      };
    }catch(error){box.textContent=error.message;}
  }

  async function changeTrackVisibility(id,action,row){
    const note=prompt(action==='remove'?'제거 사유 메모를 입력하세요. (선택)':'복구 메모를 입력하세요. (선택)','');
    if(note===null)return;
    try{
      await api('/api/admin/track-review/'+encodeURIComponent(id)+'/visibility',{method:'POST',body:JSON.stringify({action,note})});
      toast(action==='remove'?'음원을 공개 목록에서 제거했습니다.':'음원을 다시 공개했습니다.');
      await Promise.all([row?refreshReviewRow(row):loadTrackReview(),loadReviewCounts()]);
    }catch(error){toast(error.message);}
  }

  const {inquiryDisplayStates:supportStates,inquiryLabels:supportTypes,inquiryBadge,inquiryTimeline}=AifectAdminLounge;
  const supportFilters=$('#support-filters');
  for(const [value,name] of Object.entries(supportTypes))supportFilters.elements.category.add(new Option(name,value));
  const supportTemplates={
   checking:'문의해 주셔서 감사합니다. 요청하신 내용을 확인하고 있습니다. 확인하는 대로 이 문의에 답변드리겠습니다.',
   details:'정확한 확인을 위해 문제가 발생한 화면과 발생 시각을 추가로 알려 주세요.',
   billing:'결제하신 날짜와 결제 경로를 알려 주세요. 카드번호나 비밀번호를 보내실 필요는 없습니다.'
  };
  async function updateSupportSummary(quiet=false){
    const ticket=++supportSummaryRequest;
    try{
      const {summary:s}=await api('/api/admin/support/inquiries?summary=1');
      if(ticket!==supportSummaryRequest||!state.me)return;
      setBadge('inquiry',s.open+s.waiting);
      $('#support-summary').innerHTML=[['전체 문의',s.total],['답변 대기',s.open],['검토 중',s.waiting],['답변 완료',s.answered]]
       .map(([name,count])=>`<article class="admin-card admin-case-count"><span>${name}</span><strong>${num(count)}</strong></article>`).join('');
    }catch(error){if(!quiet&&ticket===supportSummaryRequest&&state.me)toast(error.message);}
  }
  setInterval(()=>{if(state.me&&!document.hidden)void updateSupportSummary(true);},30000);
  function openMember(id){
    directory.group='all'; directory.query=id;
    $('#member-search-query').value=id;$('#member-day').value='';navigate('people');
    return lounge.member(id);
  }
  async function showCaseTab(name){
    caseTab=name;
    for(const button of $$('[data-case-tab]'))button.setAttribute('aria-pressed',String(button.dataset.caseTab===name));
    for(const panel of $$('[data-case-panel]'))panel.hidden=panel.dataset.casePanel!==name;
    if(name==='reports')return Promise.all([loadReportGroups(),loadDubbingReports()]);
    return Promise.all([loadSupportInquiries(),updateSupportSummary()]);
  }
  const supportSources={pc_web:'PC 웹',mobile_web:'모바일 웹',android:'Android',ios:'iOS',email:'이메일',report:'신고 추가 자료'};
  const dateSupport=at=>at?new Date(at*1000).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'—';
  let supportOffset=0,supportListRequest=0,supportDetailRequest=0,clearSupportFiles=()=>{};
  const supportCursors=new Map();
  async function loadSupportInquiries(){
    const ticket=++supportListRequest,root=$('#support-inquiries'),source=$('#support-source').value;
    try{
      let page;
      if(source==='legacy_contact'){
        const cursor=supportCursors.get(supportOffset);
        const old=await api('/api/admin/dashboard/contact-inquiries'+(cursor?'?cursor='+encodeURIComponent(cursor):''));
        if(ticket!==supportListRequest)return;
        if(old.next_cursor)supportCursors.set(supportOffset+50,old.next_cursor);
        page={items:old.inquiries,more:!!old.next_cursor};
      }else{
        const params=source==='internal'?new URLSearchParams(new FormData(supportFilters)):new URLSearchParams();
        params.set('source',source);params.set('offset',supportOffset);
        page=await api('/api/admin/support/inquiries?'+params);
      }
      if(ticket!==supportListRequest)return;
      root.innerHTML=page.items.map(x=>source==='legacy_contact'?
        `<article><strong>${esc(x.name||'회원')}</strong><p>기존 고객센터 메시지 · ${esc(dateSupport(x.created))} · ${esc(x.public_id||'')}</p><p class="inquiry-body">${esc(x.body)}</p></article>`:source==='email'?
        `<article><strong>${esc(x.title)}</strong><p>이메일 · ${esc(dateSupport(x.created))}</p><p>${esc(x.summary)}</p></article>`:
        `<article class="management-card inquiry-list-item"><div class="inquiry-title">
        <button type="button" class="inquiry-list-link" data-support-id="${esc(x.id)}">${esc(x.title)}</button>${inquiryBadge(x.status,true)}</div>
        <p>${esc(supportTypes[x.category])} · ${esc(x.member_name||x.user_id)} · ${esc(supportSources[x.source])}</p>
        <small title="${esc(x.id)}">문의 번호 ${esc(x.id.slice(-10))} · 접수 ${esc(dateSupport(x.created))}${x.last_member_at!==x.created?' · 최근 문의 '+esc(dateSupport(x.last_member_at)):''}${x.answered_at?' · 답변 '+esc(dateSupport(x.answered_at)):''}</small></article>`).join('')||'<p>접수된 문의가 없습니다.</p>';
      $('#support-back').disabled=supportOffset===0;$('#support-next').disabled=!page.more;
    }catch(error){if(ticket===supportListRequest)root.textContent=error.message;}
  }
  async function openSupportInquiry(id,{latest=false}={}){
    const ticket=++supportDetailRequest,root=$('#support-thread'),path='/api/admin/support/inquiries/'+encodeURIComponent(id);
    try{
      const {inquiry:item,messages,history}=await api(path);if(ticket!==supportDetailRequest)return;
      clearSupportFiles();
      const details=Object.entries(item.context).filter(([k])=>k!=='operation').map(([k,v])=>esc(({page:'화면',content_id:'콘텐츠 ID',version:'버전',error_at:'오류 시각',error_code:'오류 코드',order_id:'주문번호'})[k]||k)+' '+esc(k==='error_at'?dateSupport(v):v));
      const historyTypes={note:'내부 메모',edit:'수정 전 답변',status:'상태 변경',purge_image:'첨부 파기'};
      const edit=m=>`<details class="inquiry-edit"><summary>답변 수정</summary><form data-support-action="edit" data-message="${esc(m.id)}"><label>수정할 답변<textarea name="body" required maxlength="4000">${esc(m.body)}</textarea></label><button type="submit" class="small-button">수정 저장</button><p role="alert"></p></form></details>`;
      root.innerHTML=`<section class="inquiry-detail" aria-labelledby="admin-inquiry-title">
       <header class="inquiry-heading"><div class="inquiry-title"><h3 id="admin-inquiry-title" tabindex="-1">${esc(item.title)}</h3>${inquiryBadge(item.status,true)}</div>
       <p class="inquiry-meta"><span>${esc(item.member?.name||item.user_id)}${item.member?.public_id?' ('+esc(item.member.public_id)+')':''}</span><span>${esc(supportTypes[item.category])}</span><span>접수 ${esc(dateSupport(item.created))}</span></p>
       ${details.length?'<p class="inquiry-meta">'+details.join(' · ')+'</p>':''}</header><div class="inline-controls">
       ${item.member&&!item.member.withdrawn?'<button class="small-button" type="button" data-support-member>회원 관리</button>':''}
       <button class="small-button" type="button" data-support-earlier>이 회원의 문의</button>
       ${item.category==='billing'?'<button class="small-button" type="button" data-support-payments>회원 결제 내역</button>':''}
       <button class="small-button" type="button" data-support-reload>문의 새로고침</button></div><div data-support-ledger></div>
       <div class="inquiry-timeline">${inquiryTimeline(messages,{path,member:item.member,date:dateSupport,admin:true,edit})}</div>`+
       (item.status==='closed'?'':`<form class="inquiry-composer" data-support-action="answer"><label>답변 템플릿<select data-support-template>
        <option value="">선택</option><option value="checking">확인 중 안내</option><option value="details">추가 정보 요청</option><option value="billing">결제 정보 안내</option></select></label>
        <label>회원에게 보낼 답변<textarea name="body" rows="3" required maxlength="4000"></textarea></label>
        ${AifectCaseImages.input(10,5,true)}
        <p role="alert"></p><div class="inquiry-submit"><button type="submit" class="primary-button">답변 등록</button></div></form>
        <form data-support-action="status"><label>처리 상태<select name="status"><option value="open">답변 대기</option><option value="waiting">검토 중</option>
        <option value="answered"${item.answered_at?'':' disabled'}>답변 완료</option></select></label><button type="submit" class="small-button">상태 변경</button><p role="alert"></p></form>`)+
       `<form data-support-action="note"><label>운영자 내부 메모<textarea name="body" required maxlength="4000"></textarea></label>
        <button type="submit" class="small-button">메모 저장</button><p role="alert"></p></form>
        <details class="inquiry-history"><summary>관리 이력</summary>${history.map(h=>`<article><strong>${esc(historyTypes[h.action]||h.action)}</strong> · ${esc(h.actor_id)} · ${esc(dateSupport(h.created))}<p class="inquiry-body">${esc(h.action==='status'?(supportStates[h.body]||h.body):h.body)}</p></article>`).join('')||'<p>아직 관리 이력이 없습니다.</p>'}</details></section>`;
      root.querySelector('[data-support-member]')?.addEventListener('click',()=>openMember(item.user_id));
      root.querySelector('[data-support-reload]').onclick=()=>openSupportInquiry(id);
      root.querySelector('[data-support-earlier]').onclick=()=>{
        supportFilters.reset();supportFilters.elements.member.value=item.user_id;$('#support-member-clear').hidden=false;$('#support-source').value='internal';supportFilters.hidden=false;supportOffset=0;void loadSupportInquiries();
      };
      const showPayments=async (offset=0)=>{
        const ledger=root.querySelector('[data-support-ledger]');
        ledger.textContent='결제 내역을 불러오는 중입니다.';
        try{
         const data=await api(path+'/payments?offset='+offset);if(ticket!==supportDetailRequest)return;
         ledger.innerHTML=`<h4>회원 결제 내역</h4>${data.payments.map(p=>`<p>${esc(dateSupport(p.date))} · ${esc(p.product)} · ${esc(p.source)} · ${money(p.amount)} · ${esc(p.state)}</p>`).join('')||'<p>확인할 결제 내역이 없습니다.</p>'}
          ${offset?'<button class="small-button" type="button" data-payment-prev>이전</button>':''}
          ${data.next_offset?'<button class="small-button" type="button" data-payment-next>다음</button>':''}`;
         ledger.querySelector('[data-payment-prev]')?.addEventListener('click',()=>showPayments(Math.max(0,offset-30)));
         ledger.querySelector('[data-payment-next]')?.addEventListener('click',()=>showPayments(data.next_offset));
        }catch(error){if(ticket===supportDetailRequest)ledger.textContent=error.message;}
      };
      root.querySelector('[data-support-payments]')?.addEventListener('click',()=>showPayments());
      for(const button of $$('[data-support-image]',root))button.onclick=()=>{
        const dialog=document.createElement('dialog');dialog.className='admin-case-image';
        const image=new Image(),close=document.createElement('button');image.src=button.dataset.supportImage;image.alt='확대된 문의 첨부 이미지';close.type='button';close.textContent='닫기';close.onclick=()=>dialog.close();
        const purge=document.createElement('button'),controls=document.createElement('div'),errorText=document.createElement('p');
        controls.className='inline-controls';close.className=purge.className='small-button';
        purge.type='button';purge.textContent='첨부 파기';errorText.setAttribute('role','alert');
        const request_id=crypto.randomUUID();
        purge.onclick=async()=>{
          if(!confirm('처리 목적이 끝났고 법령상 보존할 필요가 없는 첨부인지 확인해 주세요. 이 이미지를 파기하시겠습니까?'))return;
          purge.disabled=true;errorText.textContent='';
          const {message,position}=button.dataset;
          try{
            await api(path+'/manage',{method:'POST',body:JSON.stringify({action:'purge_image',version:item.version,request_id,
              message_id:message,position:position===''?null:Number(position),confirmation:true})});
            dialog.close();if(ticket===supportDetailRequest)await openSupportInquiry(id);
          }catch(error){errorText.textContent=error.message;}finally{purge.disabled=false;}
        };
        controls.append(close,purge);dialog.append(controls,image,errorText);dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();
      };
      const preset=root.querySelector('[data-support-template]');
      if(preset)preset.onchange=()=>{
        const textarea=preset.form.elements.body,text=supportTemplates[preset.value];
        if(text){textarea.value+=(textarea.value?'\n\n':'')+text;textarea.dispatchEvent(new Event('input',{bubbles:true}));textarea.focus();}
        preset.value='';
      };
      const stateForm=root.querySelector('[data-support-action="status"]');
      if(stateForm)stateForm.elements.status.value=item.status==='followup'?'open':item.status;
      for(const form of $$('form[data-support-action]',root)){
        const action=form.dataset.supportAction,files=[];
        let requestId=crypto.randomUUID();const resetRequest=()=>{requestId=crypto.randomUUID();};
        form.oninput=resetRequest;
        const encode=action==='answer'?AifectCaseImages.mount(form,{files,max:10,change:resetRequest}):null;
        if(encode)clearSupportFiles=()=>AifectCaseImages.clear(files);
        form.onsubmit=async e=>{
          e.preventDefault();const button=e.submitter||form.querySelector('button[type=submit]');if(button.disabled)return;button.disabled=true;
          const error=form.querySelector('[role=alert]');error.textContent='';
          const picker=form.querySelector('.inquiry-file-picker');
          if(picker){picker.disabled=true;form.elements.body.readOnly=true;}
          const payload={...Object.fromEntries(new FormData(form)),version:item.version,action,request_id:requestId,message_id:form.dataset.message};
          try{
            if(encode)payload.images=await encode();
            await api(path+(action==='answer'?'/messages':'/manage'),{method:'POST',body:JSON.stringify(payload)});
            if(action==='answer')toast('답변이 등록되었습니다.');
            await Promise.all([loadSupportInquiries(),ticket===supportDetailRequest&&openSupportInquiry(id,{latest:action==='answer'}),updateSupportSummary()]);
          }catch(err){error.textContent=err.message;}finally{
            button.disabled=false;if(picker){picker.disabled=false;form.elements.body.readOnly=false;}
          }
        };
      }
      const focus=latest?root.querySelector('.inquiry-message:last-child'):root.querySelector('#admin-inquiry-title');
      focus?.focus({preventScroll:true});focus?.scrollIntoView({block:'nearest'});
    }catch(error){if(ticket===supportDetailRequest)root.textContent=error.message;}
  }
  $('#support-source').onchange=()=>{supportFilters.hidden=$('#support-source').value!=='internal';supportCursors.clear();supportOffset=0;++supportDetailRequest;clearSupportFiles();$('#support-thread').replaceChildren();loadSupportInquiries();};
  supportFilters.elements.status.onchange=supportFilters.elements.sort.onchange=()=>{supportOffset=0;void loadSupportInquiries();};
  supportFilters.onsubmit=e=>{e.preventDefault();supportOffset=0;void loadSupportInquiries();};
  $('#support-member-clear').onclick=()=>{supportFilters.elements.member.value='';$('#support-member-clear').hidden=true;supportOffset=0;void loadSupportInquiries();};
  $('#support-back').onclick=()=>{supportOffset=Math.max(0,supportOffset-50);loadSupportInquiries();};
  $('#support-next').onclick=()=>{supportOffset+=50;loadSupportInquiries();};
  $('#support-inquiries').onclick=e=>{const b=e.target.closest('[data-support-id]');if(b)openSupportInquiry(b.dataset.supportId);};
  const loadReportGroups=AifectAdminReports.setup({api,openMember,refreshCounts:loadReviewCounts,
   openLounge:(kind,id)=>{navigate('lounge');return lounge.open(kind,id);},
   openInquiry:async id=>{await showCaseTab('inquiries');await openSupportInquiry(id);$('#support-thread').scrollIntoView({block:'nearest'});}});
  const lounge=AifectAdminLounge.setup({api,openMember,refreshReports:loadReviewCounts,toast,
   openReports:item=>{
    caseTab='reports';navigate('moderation');
    return loadReportGroups.open({target_kind:item.kind,target_id:item.id,title:item.title,owner_id:item.user_id});
   }});
  for(const button of $$('[data-case-tab]'))button.onclick=()=>showCaseTab(button.dataset.caseTab);

  function payoutStatusClass(status){return status==='paid'?'good':status==='held'?'danger':'';}

  async function loadPayouts(period){
    const query=period?'?period='+encodeURIComponent(period):'';
    try{
      const result=await api('/api/admin/payouts'+query);
      state.payoutPeriod=result.period||null;
      const select=$('#payout-period-select');
      select.innerHTML=(result.periods||[]).map(x=>'<option value="'+esc(x.period)+'" '+(x.period===result.period?'selected':'')+'>'+esc(x.period)+'</option>').join('');
      if(!result.periods?.length)select.innerHTML='<option value="">마감된 기간 없음</option>';
      const close=$('#payout-close-button');
      close.hidden=!result.closable;
      close.dataset.period=result.closable||'';
      if(result.closable)close.textContent=result.closable+' 월 마감';

      const statements=result.statements||[],gross=statements.reduce((a,x)=>a+Number(x.gross_krw||0),0),net=statements.reduce((a,x)=>a+Number(x.net_krw||0),0);
      $('#payout-kpis').innerHTML=[
        kpiCard('▣','정산서',num(statements.length)+'건',result.period||'마감 전'),
        kpiCard('₩','총 정산액',money(gross),'세전'),
        kpiCard('✓','실지급 합계',money(net),'원천징수 후')
      ].join('');
      renderTableRows($('#payout-table'),statements.map(x=>{
        const tax=Number(x.income_tax_krw||0)+Number(x.local_tax_krw||0);
        const button=x.status==='scheduled'?'<button class="small-button good" data-payout-paid="'+esc(x.id)+'">지급 완료</button>':'';
        return [esc(x.profile),money(x.gross_krw),money(tax),money(x.net_krw),
          '<span class="soft-badge '+payoutStatusClass(x.status)+'">'+esc(statusName(x.status))+'</span>',esc(x.due_on||'-'),button];
      }),'선택한 기간에 정산서가 없습니다.');
    }catch(error){toast(error.message);}
  }

  async function closePayoutPeriod(period){
    if(!period||!confirm(period+' 월 정산을 마감할까요?'))return;
    try{
      const result=await api('/api/admin/payouts/close',{method:'POST',body:JSON.stringify({period})});
      toast(result.credited+'명의 선물 수익을 다이아로 확정했습니다.');
      await Promise.all([loadPayouts(result.period),loadDashboard()]);
    }catch(error){toast(error.message);}
  }

  async function markPayoutPaid(id){
    const ref=prompt('송금/지급 확인 번호 또는 메모를 입력하세요.','');
    if(ref===null||!ref.trim()){toast('지급 확인 내용을 입력해 주세요.');return;}
    if(!confirm('실제 송금을 완료한 정산서만 지급 완료 처리해야 합니다. 계속할까요?'))return;
    try{
      await api('/api/admin/payouts/'+encodeURIComponent(id)+'/paid',{method:'POST',body:JSON.stringify({ref:ref.trim()})});
      toast('정산서를 지급 완료로 처리했습니다.');
      await Promise.all([loadPayouts(state.payoutPeriod),loadDashboard()]);
    }catch(error){toast(error.message);}
  }

  const products=window.AifectAdminProducts?.mount($('#admin-products'),{api,esc,toast,jumpToGrant:selection=>navigate('gift-dispatch',selection)});
  const gifts=window.AifectGiftDispatch.mount($('#admin-gift-dispatch'),{api,esc,toast});

  async function init(){
    try{
      const session=await api('/api/admin/session');
      if(!session.authenticated){showLogin();return;}
      state.me={name:'관리자'};
      app.classList.remove('locked');
      $('#admin-name').textContent='로그아웃';
      $('#operator-heading').textContent='관리자';
      $('#access-gate').hidden=true;
      $('#admin-content').hidden=false;
      await Promise.all([loadDashboard(),updateSupportSummary(),lounge.summary()]);
      const params=new URLSearchParams(location.search),member=params.get('member'),inquiry=params.get('inquiry');
      if(inquiry&&/^[\w-]{1,160}$/.test(inquiry)){caseTab='inquiries';navigate('moderation');await openSupportInquiry(inquiry);}
      if(member&&/^[\w-]{1,96}$/.test(member))await openMember(member);
    }catch(error){showLogin(error.message||'로그인 상태를 확인하지 못했습니다.');}
  }

  function dubbingCreditsPanel(box){
    const card=document.createElement('article');card.className='admin-card';
    card.innerHTML='<h2>AI 대본 작성 횟수 추가</h2><p>일일 무료·광고 횟수와 별도로 지급합니다. 추가 횟수는 사용할 때까지 유지됩니다.</p><form id="dubbing-credit-search" class="inline-controls"><label>활동명 또는 계정 ID <input name="account" required maxlength="60" placeholder="정확한 활동명 입력"></label><button class="small-button" type="submit">계정 조회</button></form><div id="dubbing-credit-account" aria-live="polite"></div>';
    box.prepend(card);
    const search=card.querySelector('form'),result=card.querySelector('#dubbing-credit-account');
    search.onsubmit=async e=>{
      e.preventDefault();const button=search.querySelector('button');button.disabled=true;result.textContent='계정을 확인하고 있습니다.';
      try{
        const data=await api('/api/admin/dubbing/script-credits?q='+encodeURIComponent(search.elements.account.value));
        const account=data.account,q=data.quota;
        result.innerHTML='<h3>'+esc(account.name)+'</h3><p>활동명 '+esc(account.handle||account.name)+' · 계정 ID '+esc(account.id)+'</p><p id="dubbing-credit-balance">현재 작성 가능 '+q.remaining+'회 · 추가 지급 잔여 '+q.bonusRemaining+'회</p><form id="dubbing-credit-grant" class="inline-controls"><label>추가 횟수 <input type="number" name="amount" min="1" max="20" step="1" value="3" required></label><label>지급 사유 <input name="reason" maxlength="200" value="운영자 추가 지급" required></label><button class="primary-button" type="submit">횟수 추가 지급</button></form><p id="dubbing-credit-result" role="status"></p>';
        const form=result.querySelector('form'),message=result.querySelector('#dubbing-credit-result');
        let pending=null,finished=false;
        form.onsubmit=async event=>{
          event.preventDefault();if(finished)return;
          if(!pending)pending={requestId:crypto.randomUUID(),userId:account.id,amount:Number(form.elements.amount.value),reason:form.elements.reason.value.trim()};
          const submit=form.querySelector('button');submit.disabled=true;form.elements.amount.disabled=true;form.elements.reason.disabled=true;search.elements.account.disabled=true;button.disabled=true;
          message.textContent='지급 내역을 저장하고 있습니다.';
          try{
            const granted=await api('/api/admin/dubbing/script-credits',{method:'POST',body:JSON.stringify(pending)});
            finished=true;result.querySelector('#dubbing-credit-balance').textContent='현재 작성 가능 '+granted.quota.remaining+'회 · 추가 지급 잔여 '+granted.quota.bonusRemaining+'회';message.textContent=account.name+' 계정에 '+granted.grant.amount+'회를 추가했습니다. 추가 지급 잔여 '+granted.quota.bonusRemaining+'회 · 현재 작성 가능 '+granted.quota.remaining+'회';
            submit.textContent='지급 완료';search.elements.account.disabled=false;button.disabled=false;
          }catch(error){message.textContent=error.message+' 같은 요청으로 다시 확인할 수 있습니다.';submit.textContent='지급 결과 다시 확인';submit.disabled=false;}
        };
      }catch(error){result.textContent=error.message;}finally{button.disabled=false;}
    };
  }

  async function loadDubbing(){
    const box=$('#dubbing-admin-body');if(!box)return;box.innerHTML='<div class="panel-loader">더빙 운영 정보를 불러오는 중입니다.</div>';
    try{
      const d=await api('/api/admin/dubbing?days='+state.days);state.dubbing=d;
      const amount=Number(d.pika.settled_micro_usd||0)/1e6;
      box.innerHTML='<div class="kpi-grid">'+[
        kpiCard('◉','전체 작품',num(d.summary.projects),'완성 '+num(d.summary.completed)+' · 배역 제출 '+num(d.summary.submitted_roles)),
        kpiCard('✦','대본 생성',num(d.generations.filter(x=>x.kind==='script').reduce((a,x)=>a+x.count,0)),'최근 '+d.days+'일 · 성공·실패 포함'),
        kpiCard('♫','Pika 작업',num(d.pika.provider_jobs),'응답 미확인 '+num(d.pika.unconfirmed_requests)),
        kpiCard('$','Pika 확정 비용','$'+amount.toFixed(6),'원화 추정 '+money(d.pika.estimated_krw)),
        kpiCard('◇','신고·이의신청',num(d.summary.open_reports),'운영자 검토 필요'),
        kpiCard('▶','광고 보상',num(d.summary.ad_rewards),'최근 '+d.days+'일 · 웹 화면 광고')
      ].join('')+'</div><article class="admin-card"><h2>음향 제작 가격</h2><form id="dubbing-price-form" class="inline-controls"><label>작품당 Gold <input name="gold" type="number" min="1" max="10000" step="1" required value="'+d.settings.soundGold+'"></label><button class="primary-button" type="submit">가격 저장</button></form><p>기존 결제 금액은 유지됩니다. 변경된 가격은 다음 제작 확인창부터 적용됩니다.</p><p>실제 골드 차감: '+(d.flags.charging?'켜짐':'꺼짐')+' · 유료 API 실행: '+(d.flags.paidAPI?'켜짐':'꺼짐')+'</p></article><article class="admin-card"><h2>비용 · 사용량</h2><p>'+esc(d.costNote)+'</p><p>미정산·미확인 비용 '+num(d.pika.unsettled_costs)+'건 · 환율 미설정 '+num(d.pika.missing_fx)+'건</p><div class="management-list">'+d.generations.map(x=>'<div class="management-meta"><b>'+esc(x.kind==='script'?'대본':'음향 계획')+'</b><span>'+esc(x.state)+' '+num(x.count)+'건</span><span>입력 '+num(x.input_tokens)+' · 출력 '+num(x.output_tokens)+' 토큰</span></div>').join('')+'</div></article><article class="admin-card"><div class="card-heading"><h2>실패 · 확인 필요 작업</h2><button class="small-button" id="dubbing-reconcile">미처리 환급 확인</button></div><p>Pika 결과가 불명확한 작업은 유료 생성을 반복하지 않습니다. 최종 녹음 합성은 저장된 파일로만 재시도합니다.</p>'+ (d.jobs.length?d.jobs.map(j=>'<div class="management-card"><h3>'+esc(j.title)+'</h3><p>'+esc(j.kind==='final'?'최종 합성':'배경 음향')+' · '+esc(j.state)+' · 시도 '+j.attempts+'</p><p>'+esc(j.error)+'</p>'+(j.kind==='sound'?'<p>환급 기록을 보존하며 사용자가 새 제작을 요청할 수 있게 준비합니다. 자동 제작·차감은 하지 않습니다.</p><label class="dubbing-review-note">확인 사유<textarea data-reset-note maxlength="500" rows="2" required></textarea></label>'+(j.state==='unknown'?'<label><input type="checkbox" data-unsubmitted> 외부 요청이 전송되지 않은 것을 확인했습니다.</label>':'')+'<button class="small-button" data-sound-reset="'+esc(j.id)+'" data-updated="'+j.updated+'" data-unknown="'+(j.state==='unknown')+'">실패한 음향 다시 준비</button>':'')+(j.can_retry?'<label class="dubbing-review-note">재시도 사유<textarea maxlength="2000" rows="2" required></textarea></label><button class="small-button" data-final-retry="'+esc(j.id)+'" data-updated="'+j.updated+'">최종 합성 재시도</button>':'')+'</div>').join(''):'<div class="empty-state">확인이 필요한 작업이 없습니다.</div>')+'</article><article class="admin-card"><h2>Gold 이용·환급 내역</h2><div class="data-table-wrap"><table class="admin-table"><thead><tr><th>작품</th><th>사용</th><th>환급</th><th>상태</th><th>일시</th></tr></thead><tbody id="dubbing-payment-table"></tbody></table></div></article>';
      renderTableRows($('#dubbing-payment-table'),d.payments.map(p=>[
        esc(p.title),p.gold+'G',p.refunded_gold+'G',esc(p.state),kstDateTime(p.created)
      ]));
      dubbingCreditsPanel(box);
      $('#dubbing-price-form').onsubmit=async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button');b.disabled=true;try{await api('/api/admin/dubbing/settings',{method:'PUT',body:JSON.stringify({soundGold:Number(e.currentTarget.elements.gold.value),version:d.settings.version})});toast('제작 가격을 저장했습니다.');await loadDubbing();}catch(err){toast(err.message);}finally{b.disabled=false;}};
      $('#dubbing-reconcile').onclick=async e=>{e.currentTarget.disabled=true;try{await api('/api/admin/dubbing/reconcile',{method:'POST',body:'{}'});await loadDubbing();toast('환급 상태를 확인했습니다.');}catch(err){toast(err.message);loadDubbing();}};
      $$('[data-sound-reset]',box).forEach(b=>b.onclick=async()=>{const card=b.closest('.management-card'),input=card.querySelector('[data-reset-note]'),note=input.value.trim(),confirmed=!!card.querySelector('[data-unsubmitted]')?.checked;if(!note){input.reportValidity();return;}if(b.dataset.unknown==='true'&&!confirmed){toast('외부 요청이 전송되지 않았는지 먼저 확인해 주세요.');return;}b.disabled=true;try{await api('/api/admin/dubbing/sound/'+b.dataset.soundReset+'/reset',{method:'POST',body:JSON.stringify({updated:Number(b.dataset.updated),note,unsubmittedConfirmed:confirmed})});toast('새 음향을 요청할 수 있게 준비했습니다. 자동 차감은 없습니다.');await loadDubbing();}catch(err){toast(err.message);b.disabled=false;}});
      $$('[data-final-retry]',box).forEach(b=>b.onclick=async()=>{const input=b.closest('.management-card').querySelector('textarea'),note=input.value.trim();if(!note){input.reportValidity();return;}b.disabled=true;try{await api('/api/admin/dubbing/final/'+b.dataset.finalRetry+'/retry',{method:'POST',body:JSON.stringify({updated:Number(b.dataset.updated),note})});toast('최종 합성을 다시 예약했습니다.');await loadDubbing();}catch(err){toast(err.message);b.disabled=false;}});
    }catch(e){box.innerHTML='<div class="empty-state">'+esc(e.message)+'</div>';}
  }
  async function loadDubbingReports(){
    const box=$('#dubbing-rights-list'),status=$('#dubbing-rights-status').value;
    const links=value=>{let list=[];try{list=JSON.parse(value);}catch{}return list.map(v=>/^https:\/\//.test(v)?'<a href="'+esc(v)+'" target="_blank" rel="noopener noreferrer">'+esc(v)+'</a>':'').join('<br>');};
    const actions={pending:[['removed','공개 중단'],['dismissed','신고 종결']],removed:[['restored','복원']],appealed:[['restored','복원'],['upheld','중단 유지']],upheld:[['restored','복원']]};
    return loadReviewPage({
      box,url:'/api/admin/dubbing-reports?status='+encodeURIComponent(status),field:'reports',
      loading:'권리 신고를 불러오는 중입니다.',empty:'해당 상태의 권리 신고가 없습니다.',
      render:r=>'<article class="management-card"><div class="management-card-head"><h3>'+esc(r.title)+'</h3><span class="soft-badge">'+esc(({pending:'접수',removed:'공개 중단',appealed:'이의신청',upheld:'중단 유지',restored:'복원',dismissed:'종결'})[r.status]||r.status)+'</span></div><p>권리자 '+esc(r.rightsholder)+' · '+esc(r.contact)+'</p><p>'+esc(r.details)+'</p><p>'+links(r.evidence_json)+'</p><p>작성자의 공개 중단 작품 '+num(r.violations)+'개 · 3개 이상이면 새 더빙 제작·참여 제한</p>'+(r.appeal?'<h4>이의신청</h4><p>'+esc(r.appeal)+'</p><p>'+links(r.appeal_evidence_json)+'</p>':'')+'<p>연결 작품: '+JSON.parse(r.linked_projects||'[]').map(p=>'<a href="/#dubbing/'+encodeURIComponent(p.id)+'" target="_blank" rel="noopener">'+esc(p.title)+'</a>').join(' · ')+'</p><p>'+esc(r.decision)+'</p>'+((actions[r.status]||[]).length?'<label class="dubbing-review-note">작성자에게 표시할 검토 사유<textarea maxlength="2000" rows="3" required></textarea></label>':'')+'<div class="management-actions">'+(actions[r.status]||[]).map(([a,label])=>'<button class="small-button" data-rights-id="'+esc(r.id)+'" data-rights-version="'+r.version+'" data-rights-action="'+a+'">'+label+'</button>').join('')+'</div></article>'
    });
  }

  async function resolveDubbingReport(button){
    const input=button.closest('.management-card').querySelector('textarea'),note=input.value.trim();
    if(!note){input.reportValidity();return;}
    button.disabled=true;
    try{
      await api('/api/admin/dubbing-reports/'+encodeURIComponent(button.dataset.rightsId),{method:'PATCH',body:JSON.stringify({status:button.dataset.rightsAction,version:Number(button.dataset.rightsVersion),note})});
      toast('검토 결과를 저장했습니다.');
      await Promise.all([loadDubbingReports(),loadReviewCounts(),state.view==='dubbing'&&loadDubbing()]);
    }catch(error){toast(error.message);button.disabled=false;}
  }

  $('#dubbing-rights-status').addEventListener('change',loadDubbingReports);
  $('#dubbing-rights-list').addEventListener('click',event=>{
    const button=event.target.closest('[data-rights-id]');
    if(button)void resolveDubbingReport(button);
  });
  $$('.admin-nav-item').forEach(btn=>btn.addEventListener('click',()=>navigate(btn.dataset.view)));
  app.addEventListener('click',event=>{
    const shortcut=event.target.closest('[data-open-members]');
    if(shortcut){
      directory.group=shortcut.dataset.openMembers;$('#member-day').value='';navigate('people');
    }
  });
  for(const button of $$('[data-member-group]'))button.addEventListener('click',()=>{
    directory.group=button.dataset.memberGroup;$('#member-day').value='';loadMembers();
  });
  $('#member-day').addEventListener('change',()=>loadMembers());
  $('#member-more').addEventListener('click',()=>loadMembers(Boolean(directory.cursor)));
  AifectNoticeAudience.rosterTools($('#member-notice-roster'),{request:api,getIds:()=>[...directory.selected],setIds:updateMemberIds,notify:toast});
  const searchMembers=()=>{directory.query=$('#member-search-query').value.trim();void loadMembers();};
  $('#member-search-submit').addEventListener('click',searchMembers);
  $('#member-search-query').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();searchMembers();}});
  $('#member-list').addEventListener('change',e=>{
    if(!e.target.matches('[data-member-select]'))return;
    const ids=new Set(directory.selected);
    if(e.target.checked)ids.add(e.target.value);else ids.delete(e.target.value);
    updateMemberIds([...ids]);updateMemberSelection();
  });
  $('#member-list').addEventListener('click',async e=>{
    const uid=e.target.closest('[data-member-copy]')?.dataset.memberCopy;
    if(!uid)return;
    try{await navigator.clipboard.writeText(uid);toast('회원 ID를 복사했습니다.');}catch{toast('회원 ID를 복사할 수 없습니다.');}
  });
  $('#member-select-page').onclick=()=>updateMemberIds([...new Set([...directory.selected,...directory.page])]);
  $('#member-clear-selection').onclick=()=>updateMemberIds([]);
  $('#member-go-notice').onclick=()=>navigate('notice-chat',[...directory.selected]);
  $('#member-go-gift').onclick=()=>navigate('gift-dispatch',{ids:[...directory.selected]});
  $('#member-select-results').onclick=async e=>{
    const button=e.currentTarget,params=directoryParams(),filter=params.toString();
    if(button.disabled)return;
    button.disabled=true;
    try{
      const ids=new Set(directory.selected);
      do{
        const page=await api('/api/admin/dashboard/members?'+params);
        for(const member of page.members)ids.add(member.id);
        if(ids.size>AifectNoticeAudience.max)throw new Error('회원 ID는 10,000개까지 선택할 수 있습니다.');
        if(page.next_cursor)params.set('cursor',page.next_cursor);else params.delete('cursor');
      }while(params.has('cursor'));
      if(filter===directoryParams().toString())updateMemberIds([...new Set([...directory.selected,...ids])]);
    }catch(error){toast(error.message);}finally{button.disabled=false;}
  };
  app.addEventListener('click',e=>{
    const jump=e.target.closest('[data-jump]');if(jump&&app.contains(jump))navigate(jump.dataset.jump);
    const member=e.target.closest('[data-member-lounge]');if(member)void lounge.member(member.dataset.memberLounge);
  });
  async function refreshCurrentView(){if(state.view==='cover-compression')document.dispatchEvent(new CustomEvent('aifect-admin-cover-compression'));if(state.view==='ai-bots')document.dispatchEvent(new CustomEvent('aifect-admin-ai-bots'));await loadDashboard(true);if(state.view==='dubbing')await loadDubbing();if(state.view==='tracks')await loadTrackReview();if(state.view==='moderation')await Promise.all([showCaseTab(caseTab),updateSupportSummary()]);if(state.view==='lounge')await lounge.load();else await lounge.summary();}
  $('#period-select').addEventListener('change',async e=>{state.days=Number(e.target.value)||7;await refreshCurrentView();});
  $('#refresh-button').addEventListener('click',()=>{
    if(state.view==='notice-chat'){document.dispatchEvent(new CustomEvent('aifect-admin-notices-refresh'));return;}
    if(state.view==='gift-dispatch'){void gifts.refresh();return;}
    if(state.view==='products')products?.open();
    if(state.view==='people')loadMembers();refreshCurrentView();
  });
  $('#admin-search-form').addEventListener('submit',e=>{e.preventDefault();globalSearch($('#admin-search-input').value);});
  $('#profile-button').addEventListener('click',async()=>{
    try{
      let ready=Promise.resolve(true);
      document.dispatchEvent(new CustomEvent('aifect-admin-notices-logout',{detail:{waitUntil(promise){ready=promise;}}}));
      if(!await ready)return;
      await api('/api/admin/logout',{method:'POST'});
      document.dispatchEvent(new Event('aifect-admin-notices-reset'));
      location.replace('/admin/dashboard');
    }
    catch(error){toast(error.message);}
  });
  $('#track-review-filter').addEventListener('change',()=>{$('#track-promo-status').value='';loadTrackReview();});
  $('#track-promo-status').addEventListener('change',()=>{$('#track-review-filter').value='promo';loadTrackReview();});
  $('#track-review-search-button').addEventListener('click',loadTrackReview);
  $('#track-review-search').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();loadTrackReview();}});
  for(const id of ['#track-mr-source','#track-mr-status'])$(id).addEventListener('change',loadTrackReview);
  $('#mr-bulk-retry').onclick=()=>retryReviewRows([...$('#track-review-content').querySelectorAll('[data-mr-job]:not(:disabled)')]);
  $('#track-review-content').addEventListener('click',async e=>{
    const row=e.target.closest('[data-review-track-id]'),btn=e.target.closest('button');if(!row||!btn)return;
    try{
      if(btn.hasAttribute('data-track-action'))return changeTrackVisibility(btn.dataset.id,btn.dataset.trackAction,row);
      if(btn.hasAttribute('data-mr-job'))return retryReviewRows([btn]);
      if(btn.hasAttribute('data-mr-listen')){
        const toggle=trackPreview?.button===btn;stopTrackPreview();if(toggle)return;
        const media=new Audio('/api/admin/track-review/'+encodeURIComponent(row.dataset.reviewTrackId)+'/mr');
        trackPreview={media,button:btn};btn.textContent='Ⅱ';btn.setAttribute('aria-label','반주 일시정지');
        media.onended=()=>{if(trackPreview?.media===media)stopTrackPreview();};
        media.onerror=()=>{if(trackPreview?.media===media){stopTrackPreview();toast('반주를 재생하지 못했습니다. 다시 시도해 주세요.');}};
        await media.play();
      }
      if(btn.hasAttribute('data-mr-more')){
        const details=row.querySelector('.mr-review-details');details.hidden=!details.hidden;btn.setAttribute('aria-expanded',String(!details.hidden));
        if(!details.hidden){const d=await api('/api/admin/track-review/'+encodeURIComponent(row.dataset.reviewTrackId));
          const summary=row.querySelector('[data-promo-review]'),fields=row.querySelector('[data-promo-fields]');
          if(summary)summary.outerHTML=promoReviewLine(d.track,esc);
          if(fields)fields.outerHTML=promoReviewDetails(d.track,esc,d.promo_history);
          row.querySelector('[data-mr-history]').textContent=d.mr_history.map(h=>{const v=JSON.parse(h.target);return kstDateTime(h.created)+' · '+(v.error||(h.action==='karaoke:retry'?'재시도':'MR 오류'));}).join('\n');}
      }
    }catch(error){toast(error.message);}
  });
  $('#payout-period-select').addEventListener('change',e=>loadPayouts(e.target.value));
  $('#payout-close-button').addEventListener('click',e=>closePayoutPeriod(e.currentTarget.dataset.period));
  $('#payout-table').addEventListener('click',e=>{const btn=e.target.closest('[data-payout-paid]');if(btn)markPayoutPaid(btn.dataset.payoutPaid);});
  $('#admin-dialog-close').addEventListener('click',()=>$('#admin-dialog').close());

  init();
})();
