const uploadGuideSteps = [
 {
  title:'음원과 기본 정보',intro:'음원과 커버를 선택하고 곡의 기본 정보를 입력해 주세요.',
  groups:[{images:'basics',actions:[
   ['원본 음원 선택','WAV · FLAC · MP3 파일을 선택하세요. 선택 후 미리듣기로 확인할 수 있어요.'],
   ['커버 이미지 등록','이미지를 선택하고 필요하면 크롭 화면에서 구도를 조정해 주세요.'],
   ['곡 제목 입력','예: 별이 빛나는 밤'],
   ['곡 소개 (선택)','곡을 만든 계기나 담긴 이야기를 적어 주세요.']
  ]}],
  tip:'필수: 원본 음원 · 커버 이미지 · 곡 제목'
 },
 {
  title:'가사와 노래방 반주',intro:'가사가 있는지에 따라 등록 방식을 먼저 선택해 주세요.',
  groups:[
   {images:'lyrics',actions:[
    ['가사 등록 방식 선택','가사가 있다면 자동 싱크를 선택하세요. 가사가 없는 노래 또는 나중에 등록도 선택할 수 있어요.'],
    ['가사 입력','실제로 부르는 가사를 순서대로 붙여넣거나 TXT 파일을 불러오세요. 가사 언어도 확인해 주세요.']
   ]},
   {images:'backing',start:3,actions:[
    ['직접 만든 반주 (선택)','직접 만든 반주가 있는 경우에만 파일을 선택하세요. 가사와 반주가 준비되면 노래방에서 이용할 수 있어요.']
   ]}
  ],
  tip:'10분 이하 곡은 반주를 따로 올리지 않아도 노래방용 MR이 자동 생성됩니다. 가사가 없으면 감상용으로 등록됩니다.'
 },
 {
  title:'장르 및 태그',intro:'곡의 장르와 분위기를 설정해 다른 이용자가 쉽게 찾을 수 있도록 해 주세요.',
  groups:[{images:'classification',actions:[
   ['등록 장르 (최대 3개)','검색·직접 입력하거나 추천 장르를 펼쳐 선택하세요. 목록에 없는 장르도 추가할 수 있어요.'],
   ['기분 · 활동 (최대 4개)','추천 목록을 펼쳐 선택하거나 원하는 항목을 직접 입력하세요.'],
   ['태그 입력','태그는 쉼표로 구분해 입력하세요.'],
   ['추천 태그','제목이나 가사를 입력하면 추천 태그를 받을 수 있어요.']
  ]}],
  tip:'직접 입력한 장르와 기분 · 활동도 곡 검색에 반영됩니다.'
 },
 {
  title:'제작자와 아티스트',intro:'제작자 정보를 확인하고 곡에 표시할 이름을 선택해 주세요.',
  groups:[{images:'artist',caption:'가상 제작자 · 아티스트 예시',actions:[
   ['제작자 정보 확인','프로필 수정에서 기존 제작자 정보 변경이 가능해요.'],
   ['아티스트 선택 (선택)','필요하면 우측 아티스트 등록 버튼으로 새 아티스트를 추가하세요.'],
   ['카드 선택','등록된 아티스트 카드를 눌러 선택하고, 목록이 많으면 좌우로 스크롤하세요.']
  ]}],
  tip:'별도의 아티스트를 선택하지 않으면 제작자 이름으로 등록됩니다.'
 },
 {
  title:'음악 제작 정보',intro:'곡을 만들 때 사용한 도구와 사람이 참여한 부분을 알려 주세요.',
  groups:[{images:'credits',actions:[
   ['사용한 AI 도구','여러 도구를 선택할 수 있어요. 목록에 없으면 기타를 선택하고, AI를 사용하지 않았다면 AI 사용 안 함을 선택하세요.'],
   ['제작 참여','작사 · 작곡 · 편곡 · 보컬 · 믹싱 중 사람이 참여한 부분을 선택하세요.']
  ]}],
  tip:'AI 없이 직접 만든 곡도 등록할 수 있어요.'
 },
 {
  title:'등록 동의',intro:'필수 동의와 선택 항목을 확인하고 음원을 등록해 주세요.',
  groups:[{images:'consent',actions:[
   ['음원 이용허락 및 등록 동의 (필수)','상세보기를 눌러 동의 내용을 확인한 후 체크하세요.'],
   ['내 음악을 더 많은 사람에게 알리기 (선택)','공식 SNS를 통한 음악 홍보를 원하는 경우 체크하세요.'],
   ['상업적 이용 가능 (선택)','제작자의 별도 허락을 조건으로 무료 상업적 이용을 허용하는 경우 체크하세요.'],
   ['음원 등록','필수 항목을 완료한 후 음원 등록 버튼을 누르세요.']
  ]}],
  tip:'각 항목의 상세보기를 통해 자세한 내용을 확인할 수 있습니다.'
 }
];

// Marker heights are measured from the top of each production crop.
const uploadGuideScreens = {
 basics:{
  name:'01-basics',width:943,height:1945,alt:'원본 음원과 미리듣기, 커버 이미지, 곡 제목과 곡 소개 입력란',
  marks:[[1,3],[2,33.7],[3,62.9],[4,81.1]],
  wide:{name:'01-basics-wide',width:1132,height:1576,marks:[[1,3],[2,33.9],[3,63.7],[4,82]]}
 },
 lyrics:{name:'02-lyrics',width:943,height:1925,alt:'가사 등록 방식, 가사 언어와 입력란, TXT 파일 불러오기',marks:[[1,2.9],[2,28.3]]},
 backing:{name:'02-backing',width:943,height:1108,alt:'노래방 반주 안내와 직접 만든 반주 파일 등록 및 미리듣기',marks:[[3,43.8]]},
 classification:{name:'03-genres-tags',width:943,height:1878,alt:'등록 장르, 기분 · 활동, 태그 입력과 추천 태그',marks:[[1,4.6],[2,33],[3,64.8],[4,80.5]]},
 artist:{name:'04-artists',width:1180,height:883,alt:'가상 제작자 Melody와 예시 아티스트 LUMI, NOVA의 선택 카드',marks:[[1,7.4],[2,39.7],[3,82]]},
 credits:{name:'05-production',width:943,height:1055,alt:'사용한 AI 도구와 사람이 참여한 제작 항목 선택란',marks:[[1,5.9],[2,85.4]]},
 consent:{name:'06-consent',width:925,height:915,version:'compact-consent-all',
  alt:'등록 동의 오른쪽의 모두 동의와 음원 이용허락 및 등록 동의, 내 음악을 더 많은 사람에게 알리기, 상업적 이용 가능 세 항목이 미체크 상태입니다. 각 항목의 상세보기는 접혀 있고 하단에 음원 등록 버튼이 있습니다.',
  marks:[[1,23.3],[2,38.1],[3,52.9],[4,89.3]]}
};

function uploadGuideGroup({images,actions,start=1,caption}){
 const {name,width,height,alt,marks,wide,version}=uploadGuideScreens[images];
 const image=`<img src="/assets/upload-guide/${name}.webp${version?'?v='+version:''}" alt="${esc(alt)}" width="${width}" height="${height}" decoding="async">`;
 return `<div class="upload-guide-detail">
  <figure class="upload-guide-shots"><div class="upload-guide-shot">
   <div class="upload-guide-rail" aria-hidden="true">${marks.map(([number,y],i)=>`<span style="--mark-mobile-y:${y}%${wide?`;--mark-wide-y:${wide.marks[i][1]}%`:''}">${number}</span>`).join('')}</div>
   ${wide?`<picture><source media="(width > 650px)" srcset="/assets/upload-guide/${wide.name}.webp" width="${wide.width}" height="${wide.height}">${image}</picture>`:image}
  </div>${caption?`<figcaption>${caption}</figcaption>`:''}</figure>
  <ol class="upload-guide-actions" start="${start}" role="list">${actions.map(([label,text],i)=>`<li>
   <span aria-hidden="true">${start+i}</span><div><strong>${label}</strong><p>${text}</p></div>
  </li>`).join('')}</ol>
 </div>`;
}

function openUploadGuide(opener){
 const scrollX=window.scrollX,scrollY=window.scrollY;
 const number=i=>String(i+1).padStart(2,'0'),total=number(uploadGuideSteps.length-1);
 const progressText=i=>`${number(i)} / ${total} · ${uploadGuideSteps[i].title}`;
 dialog(`<div class="upload-guide">
  <header>
   <div class="upload-guide-eyebrow" aria-hidden="true">AIFECT · UPLOAD GUIDE</div>
   <h2 tabindex="-1" autofocus>업로드 가이드</h2>
   <p>아래 화면을 보며 차례대로 따라 해 주세요.</p>
   <div class="upload-guide-prep"><strong>미리 준비해 주세요</strong><span>음원 파일</span><span>커버 이미지</span><span>가사(있는 경우)</span></div>
   <nav class="upload-guide-nav" aria-label="단계 이동">
    <span aria-hidden="true">단계 이동</span>
    ${uploadGuideSteps.map(({title},i)=>`<button type="button" aria-controls="upload-guide-step-${i+1}" aria-label="${number(i)} ${title}"${i===0?' aria-current="step"':''}>${number(i)}</button>`).join('')}
   </nav>
  </header>
  <div class="upload-guide-scroll" role="region" aria-label="업로드 가이드 6단계" tabindex="0">
   ${uploadGuideSteps.map(({title,intro,groups,tip},i)=>`<section class="upload-guide-step" id="upload-guide-step-${i+1}">
    <div class="upload-guide-step-heading"><h3><span aria-hidden="true">${number(i)}</span>${title}</h3><p>${intro}</p></div>
    ${groups.map(uploadGuideGroup).join('')}
    <aside class="upload-guide-tip"><span aria-hidden="true">i</span><p>${tip}</p></aside>
   </section>`).join('')}
  </div>
  <footer><small class="upload-guide-current" aria-live="polite" aria-atomic="true">${progressText(0)}</small>
   <button type="button" data-guide-return>업로드 화면으로</button></footer>
 </div>`);

 const modal=$('#dialog'),scroller=modal.querySelector('.upload-guide-scroll'),progress=modal.querySelector('.upload-guide-current');
 const sections=[...scroller.children],buttons=[...modal.querySelectorAll('.upload-guide-nav button')];
 let current=0;
 const update=()=>{
  const top=scroller.scrollTop,line=top+Math.min(80,scroller.clientHeight/4);
  const atEnd=top>0&&scroller.scrollHeight-top-scroller.clientHeight<=2;
  const next=atEnd?sections.length-1:Math.max(0,sections.findLastIndex(section=>section.offsetTop<=line));
  if(next===current)return;
  buttons[current].removeAttribute('aria-current');
  buttons[next].setAttribute('aria-current','step');
  progress.textContent=progressText(next);
  current=next;
 };

 buttons.forEach((button,i)=>{button.onclick=()=>{
  const behavior=matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth';
  scroller.scrollTo({top:sections[i].offsetTop-sections[0].offsetTop,behavior});
 };});
 const close=()=>modal.close();
 modal.querySelector('[data-guide-return]').onclick=close;
 scroller.addEventListener('scroll',update,{passive:true});
 const resize=new ResizeObserver(update);
 resize.observe(scroller);
 window.addEventListener('hashchange',close,{once:true});
 modal.addEventListener('close',()=>{
  resize.disconnect();
  window.removeEventListener('hashchange',close);
  if(!modal.open&&opener.isConnected){
   opener.focus({preventScroll:true});
   window.scrollTo({left:scrollX,top:scrollY,behavior:'instant'});
  }
 },{once:true});
}
