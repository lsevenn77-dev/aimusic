const uploadGuideSteps = [
 {
  title:'음원과 기본 정보',intro:'첫 번째 카드에서 원본 음원을 선택해 미리 듣고, 커버 이미지·곡 제목·곡 소개를 입력합니다.',
  groups:[{
   images:'files',
   actions:['원본 음원을 선택하거나 파일을 변경합니다.','민트색 버튼을 눌러 미리 듣고, 재생바를 움직여 원하는 부분을 찾아보세요. 오른쪽 보라색 바에서 볼륨을 조절합니다.'],
   notes:['WAV · FLAC · MP3 / 최대 80MB / 5초~20분']
  },{
   images:'basics',
   actions:['커버 이미지를 고르고 이미지 편집에서 크기와 위치를 맞춥니다.','커버 아래에 곡 제목을 입력합니다.','곡을 만든 계기나 가사에 담은 이야기를 곡 소개에 적을 수 있습니다.'],
   notes:['JPG · PNG · WebP / 최대 5MB','곡 제목 최대 120자 · 곡 소개 최대 4,000자']
  }]
 },
 {
  title:'가사와 노래방 반주',intro:'가사가 있는지에 따라 등록 방식을 선택하세요.',
  groups:[{
   images:'lyrics',
   actions:['자동 싱크 또는 직접 싱크를 선택합니다.','자동 싱크에서는 언어를 고르고 가사를 입력하거나 TXT 파일을 불러옵니다. 직접 싱크에서는 줄마다 시간을 지정하거나 LRC를 불러옵니다.'],
   notes:['가사가 없으면 ‘가사가 없는 노래’, 나중에 추가하려면 ‘나중에 등록’을 선택합니다. 가사가 준비되기 전에는 감상용으로 제공됩니다.']
  },{
   title:'직접 만든 반주',optional:true,images:'backing',
   actions:['원곡과 시작점과 길이가 같은 반주 파일을 선택합니다.','재생 버튼과 재생바로 반주를 확인합니다.'],
   callout:['10분 이하 곡은 MR 자동 생성','반주를 올리지 않아도 10분 이하 곡은 반주가 자동으로 만들어집니다. 가사와 반주가 준비되면 노래방에서 이용할 수 있습니다.']
  }]
 },
 {
  title:'장르 및 태그',intro:'장르, 기분·활동, 태그를 추가하면 취향이 비슷한 청취자가 곡을 찾기 쉬워집니다.',
  groups:[{
   images:'genres',
   actions:['추가한 장르는 위에 모입니다. ×를 눌러 빼세요.','장르를 검색하거나 직접 입력한 뒤 추가를 누릅니다. 원본 음원에서 자동으로 기입할 수도 있습니다.','추천 장르를 펼치고 원하는 항목을 선택합니다. 같은 항목을 다시 누르면 해제됩니다.'],
   notes:['장르는 최대 3개까지 등록할 수 있습니다.']
  },{
   images:'moods',
   actions:['선택한 기분·활동을 위에서 확인합니다.','새벽 산책처럼 원하는 이름을 검색하거나 직접 입력해 추가합니다.','‘추천 기분 · 활동’을 펼쳐 필요한 항목을 선택할 수 있습니다.'],
   notes:['기분·활동은 최대 4개까지 등록할 수 있습니다.']
  },{
   images:'tags',
   actions:['태그는 쉼표로 구분해 입력합니다.','제목·가사로 추천을 받고 원하는 태그를 누릅니다.']
  }]
 },
 {
  title:'제작자와 아티스트',intro:'별도의 아티스트를 선택하지 않으면 제작자 이름으로 등록됩니다.',
  groups:[{
   images:'artist',
   actions:['제작자 정보는 계정에서 불러옵니다. 이름, 사진, 소개는 ‘프로필 수정’에서 바꿀 수 있습니다.','‘+ 아티스트 등록’으로 새 아티스트를 만들면 자동 선택됩니다.','표시할 카드를 선택하세요. 곡에 표시될 이름이 목록 위에 나옵니다.'],
   notes:['카드가 많으면 좌우로 이동해 확인할 수 있습니다.']
  }]
 },
 {
  title:'음악 제작 정보',intro:'사용한 AI 도구와 제작 참여 항목을 표시하세요.',
  groups:[{
   images:'credits',
   actions:['음원·가사에 사용한 AI 도구를 모두 선택합니다. 목록에 없으면 ‘기타’에 적습니다.','사용한 도구가 없다면 ‘AI 사용 안 함’을 선택합니다.','사람이 참여한 작사·작곡·편곡·보컬·믹싱을 표시합니다.'],
   callout:['AI 없이 직접 만든 곡도 등록할 수 있습니다.','입력한 음악 제작 정보는 곡 이야기의 곡 정보에 표시됩니다.']
  }]
 },
 {
  title:'등록 동의',intro:'필수 동의 내용을 확인하고 페이지 맨 아래에서 등록합니다.',
  groups:[{
   images:'consent',
   actions:['‘동의 내용 펼쳐보기’로 권리 확인과 이용허락 원문을 읽고 동의에 체크합니다.','공식 SNS 홍보를 원하는 경우 체크합니다. 상세 내용도 펼쳐볼 수 있습니다.','제작자 허락을 조건으로 무료 상업적 이용을 허용하려면 음원 이용허락을 선택하세요. 이용자는 사용 전에 제작자의 허락을 받아야 합니다.','남은 필수 입력을 확인한 뒤 카드 맨 아래 ‘음원 등록’을 누릅니다.'],
   notes:['등록 후 스튜디오에서 음원 변환과 가사·반주 준비 상태를 확인할 수 있습니다.']
  }]
 }
];

// Marker heights are percentages of each original crop.
const uploadGuideScreens = {
 files:[{name:'files',width:1582,height:454,alt:'원본 음원 파일 변경과 선택 해제, 재생 위치와 볼륨 조절',marks:[[1,22.5],[2,88.3]]}],
 basics:[
  {name:'cover',width:1582,height:434,alt:'커버 미리보기와 다른 사진 선택, 이미지 편집',marks:[[1,50]]},
  {name:'basics',width:1582,height:547,alt:'곡 제목과 곡 소개 입력란 및 글자 수',marks:[[2,20],[3,76.5]]}
 ],
 lyrics:[{name:'lyrics',width:1582,height:1302,alt:'가사 등록 방식, 언어, TXT 파일 불러오기와 가사 입력',marks:[[1,15],[2,73.6]]}],
 backing:[{name:'backing',width:1582,height:774,alt:'직접 만든 반주 파일과 반주 미리듣기',marks:[[1,48.1],[2,93.1]]}],
 genres:[{name:'genres',width:1582,height:1012,alt:'Dream Pop과 Indie Pop을 선택한 상태의 장르 검색 및 추천',marks:[[1,15.1],[2,26.1],[3,35.5]]}],
 moods:[{name:'moods',width:1582,height:556,alt:'새벽 산책과 드라이브를 선택한 상태의 기분·활동 검색 및 추천',marks:[[1,20.2],[2,40.3],[3,57.5]]}],
 tags:[{name:'tags',width:1582,height:620,alt:'태그 입력과 곡 제목 및 가사 기반 추천 태그',marks:[[1,16.7],[2,54.9]]}],
 artist:[
  {name:'producer',width:1582,height:98,alt:'제작자 프로필 사진과 프로필 수정 버튼',marks:[[1,50]]},
  {name:'artist',width:1582,height:518,alt:'아티스트 등록 버튼, 표시 이름과 제작자·아티스트 선택 카드',marks:[[2,14.2],[3,70.6]]}
 ],
 credits:[{name:'credits',width:1682,height:728,alt:'AI 도구 선택과 AI 사용 안 함, 사람이 참여한 부분',marks:[[1,56.1],[2,69.9],[3,87.1]]}],
 consent:[{name:'consent',width:1682,height:1988,alt:'펼친 등록 동의, 선택 SNS 홍보와 음원 이용허락, 하단 음원 등록',marks:[[1,18.1],[2,47.4],[3,77.8],[4,95.3]]}]
};

function uploadGuideImage({name,width,height,alt,marks}){
 return `<div class="upload-guide-shot">
  <div class="upload-guide-rail" aria-hidden="true">${marks.map(([number,y])=>`<span style="--mark-y:${y}%">${number}</span>`).join('')}</div>
  <img src="/assets/upload-guide/${name}.webp" alt="${esc(alt)}" width="${width}" height="${height}" decoding="async">
 </div>`;
}

function uploadGuideGroup(group){
 const {title,optional,images,actions,notes,callout}=group;
 return `<div class="upload-guide-group">
  ${title?`<h4>${title}${optional?' <small>선택</small>':''}</h4>`:''}
  <div class="upload-guide-detail">
   <div class="upload-guide-shots">${uploadGuideScreens[images].map(uploadGuideImage).join('')}</div>
   <div class="upload-guide-instructions">
    <ol class="upload-guide-actions" role="list">${actions.map((text,i)=>`<li><span aria-hidden="true">${i+1}</span>${text}</li>`).join('')}</ol>
    ${notes?`<div class="upload-guide-notes">${notes.map(text=>`<p>${text}</p>`).join('')}</div>`:''}
   </div>
  </div>
  ${callout?`<aside class="upload-guide-callout${images==='credits'?' is-credits':''}"><strong>${callout[0]}</strong><p>${callout[1]}</p></aside>`:''}
 </div>`;
}

function openUploadGuide(opener){
 const scrollX=window.scrollX,scrollY=window.scrollY;
 dialog(`<div class="upload-guide">
  <header><h2>업로드 순서</h2><p>아래 화면을 보며 차례대로 따라 해 주세요.</p></header>
  <div class="upload-guide-scroll" role="region" aria-label="업로드 순서 6단계" tabindex="0" autofocus>
   <p class="upload-guide-prep"><strong>준비물</strong><span>음원 파일 · 커버 이미지 · 가사(있는 경우)</span></p>
   ${uploadGuideSteps.map(({title,intro,groups},i)=>`<section class="upload-guide-step">
    <h3><span>${String(i+1).padStart(2,'0')}</span>${title}</h3><p>${intro}</p>
    ${groups.map(uploadGuideGroup).join('')}
   </section>`).join('')}
  </div>
  <footer><span class="upload-guide-current" aria-live="polite" aria-atomic="true">현재 <b>1</b> / ${uploadGuideSteps.length}단계</span>
   <button type="button" class="primary-button" data-guide-return>업로드 화면으로</button></footer>
 </div>`);
 const modal=$('#dialog'),scroller=modal.querySelector('.upload-guide-scroll');
 const sections=[...scroller.querySelectorAll('.upload-guide-step')],current=modal.querySelector('.upload-guide-current b');
 const update=()=>{
  const line=scroller.getBoundingClientRect().top+Math.min(90,scroller.clientHeight/4);
  let number=1;
  for(const [index,section] of sections.entries()){
   if(section.getBoundingClientRect().top>line)break;
   number=index+1;
  }
  if(scroller.scrollHeight-scroller.scrollTop-scroller.clientHeight<=2)number=sections.length;
  if(current.textContent!==String(number))current.textContent=String(number);
 };
 const close=()=>modal.close();
 modal.querySelector('[data-guide-return]').onclick=close;
 scroller.addEventListener('scroll',update,{passive:true});
 const resize=new ResizeObserver(update);
 resize.observe(scroller);
 window.addEventListener('hashchange',close,{once:true});
 modal.addEventListener('close',()=>{
  resize.disconnect();
  window.removeEventListener('hashchange',close);
  if(opener.isConnected){
   opener.focus({preventScroll:true});
   window.scrollTo({left:scrollX,top:scrollY,behavior:'instant'});
  }
 },{once:true});
}
