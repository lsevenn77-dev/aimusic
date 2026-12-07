const uploadGuideSteps = [
 {
  title:'음원과 커버 고르기', intro:'PC에서는 왼쪽에서 파일 두 개를 고르고 오른쪽에서 곡 제목을 입력해 주세요. 모바일에서는 파일 아래에 곡 제목 입력란이 있습니다.',
  groups:[{
   images:'files',
   actions:['음원 선택','커버 선택','제목 입력'],
   notes:['음원 · WAV · FLAC · MP3 / 최대 80MB / 5초~20분','커버 · JPG · PNG · WebP / 최대 5MB']
  }]
 },
 {
  title:'가사 등록 방식 고르기', intro:'가사가 있는지에 따라 등록 방식을 골라 주세요.',
  groups:[{
   images:'lyrics',
   actions:['등록 방식과 가사 언어를 선택해 주세요.','가사를 붙여넣거나 ‘TXT 파일 불러오기’를 눌러 주세요.'],
   choices:[['가사가 있어요','가사 입력하고 자동 싱크 (추천)'],['가사가 없어요','가사가 없는 노래']],
   notes:['실제로 부르는 순서대로, 한 줄씩 입력해 주세요.','가사는 ‘나중에 등록’할 수도 있어요. 가사 등록 전까지는 감상용으로 제공되며, 노래방에는 표시되지 않아요.']
  },{
   title:'반주 직접 등록', images:'backing',
   actions:['직접 만든 반주가 있을 때만 파일을 골라 주세요.'],
   callout:['10분 이하 곡은 MR 자동 생성','반주를 따로 올리지 않아도 자동으로 만들어요. 가사와 반주가 준비되면 노래방에서 이용할 수 있어요.'],
   notes:['원곡과 시작점·길이가 같은 파일 / WAV · FLAC · MP3 / 최대 80MB']
  }]
 },
 {
  title:'장르와 분위기 고르기', intro:'추천 장르를 누르거나 검색해서 추가해 주세요.',
  groups:[{
   images:'genres',
   actions:['고른 장르는 위쪽 ‘등록 장르’에 모여요.','검색·직접 입력·추천 선택으로 추가해요.'],
   notes:['‘자동 장르 기입’도 사용할 수 있어요.','장르 최대 3개 · 기분·활동 최대 4개']
  },{
   title:'곡 소개와 태그', intro:'곡에 담긴 이야기를 적고, 추천 태그를 눌러 추가해 보세요.', images:'tags',
   actions:['곡 소개에 곡을 만든 이야기를 적어요.','태그를 직접 쓰거나 추천 태그를 선택해요.'],
   notes:['제목이나 가사를 입력하면 어울리는 태그를 추천받을 수 있어요.']
  }]
 },
 {
  title:'곡에 표시할 이름 정하기', intro:'제작자 이름과 표시할 아티스트를 확인해 주세요.',
  groups:[{
   images:'artist', actions:['곡을 만든 사람의 이름을 확인해 주세요.','내 활동명 또는 아티스트를 골라 주세요.'],
   notes:['제작자 사진과 소개도 등록할 수 있어요.','AI 가수를 선택하지 않아도 ‘내 활동명으로 표시’할 수 있어요.']
  }]
 },
 {
  title:'제작 과정 체크하기', intro:'사용한 도구와 사람이 참여한 부분을 체크해 주세요.',
  groups:[{
   images:'credits',
   actions:['음원·가사에 사용한 AI 도구를 모두 선택해요. 목록에 없으면 ‘기타’에 직접 적어 주세요.','사용한 도구가 없다면 ‘AI 사용 안 함’을 선택해요.','사람이 참여한 작사·작곡·편곡·보컬·믹싱을 표시해요.'],
   callout:['AI 없이 직접 만든 곡도 환영해요.','AI를 쓰지 않았다면 ‘AI 사용 안 함’을 선택하면 돼요.'],
   notes:['커버 이미지 제작·태그 추천에 쓴 AI는 제외해요.','입력한 제작 정보는 곡 이야기의 크레딧에 표시돼요.']
  }]
 },
 {
  title:'확인하고 음원 등록하기', intro:'동의 내용을 읽고, ‘음원 등록’을 눌러 주세요.',
  groups:[{
   images:'consent',
   actions:['약관을 읽고 동의하는 경우 체크해 주세요.','‘음원 등록’을 눌러 업로드해 주세요.'],
   summary:['음원·가사·이미지의 권리','MR 제작','다른 이용자의 커버 제작·공개','아이팩트가 직접 운영하는 게임·웹사이트의 비독점 이용허락'],
   callout:['등록 후에는 스튜디오에서 확인해요.','음원 변환과 가사·반주 준비 상태를 볼 수 있어요.']
  }]
 }
];

// Marker heights are percentages of each original crop. Numbers sit in a separate gutter.
const uploadGuideScreens = {
 files:[
  {name:'files',width:690,height:954,alt:'원본 음원과 커버 이미지를 선택하고 곡 제목을 입력한 업로드 폼',marks:[[1,13.5],[2,42.4],[3,94]],
   wide:{name:'files-wide',width:1392,height:846,columns:[0.6,51],titleY:93.6}}
 ],
 lyrics:[
  {name:'lyrics',width:690,height:736,alt:'필수 항목인 가사 등록 방식, 가사 언어, TXT 파일 불러오기 버튼과 가사 입력란',marks:[[1,15.5],[2,57.2]]}
 ],
 backing:[
  {name:'backing',width:690,height:322,alt:'직접 만든 반주 등록에서 반주 파일을 선택하는 곳',marks:[[1,41.8]]}
 ],
 genres:[
  {name:'genres',width:690,height:1198,alt:'등록 장르에 Indie Pop이 추가된 상태와 장르 검색, 추천 장르, 기분·활동 선택 영역',marks:[[1,13.6],[2,25.1]]}
 ],
 tags:[
  {name:'tags',width:690,height:694,alt:'곡 소개와 태그 입력란 아래에 제목과 가사에 어울리는 추천 태그가 표시된 화면',marks:[[1,19.9],[2,50.7]]}
 ],
 artist:[
  {name:'producer',width:690,height:238,alt:'작곡가 / 제작자 이름을 입력하는 칸',marks:[[1,76]]},
  {name:'artist',width:690,height:236,alt:'표시할 이름에서 내 활동명으로 표시를 선택한 화면',marks:[[2,76.2]]}
 ],
 credits:[
  {name:'credits',width:690,height:936,alt:'사용한 AI 도구와 기타, AI 사용 안 함, 사람이 참여한 부분 체크박스',marks:[[1,28.1],[2,70],[3,82.8]]}
 ],
 consent:[
  {name:'consent',width:690,height:672,alt:'음원 이용허락 동의 체크박스, 약관 보기 링크와 음원 등록 버튼',marks:[[1,7.2],[2,92]]}
 ]
};

function uploadGuideImage({name,width,height,alt,marks,wide}){
 return `<div class="upload-guide-shot${wide?' has-wide':''}">
  ${wide?`<div class="upload-guide-top-marks" aria-hidden="true">${wide.columns.map((x,i)=>`<span style="left:${x}%">${i+1}</span>`).join('')}</div>`:''}
  <div class="upload-guide-rail" aria-hidden="true"${wide?` style="--wide-title-y:${wide.titleY}%"`:''}>${marks.map(([number,y])=>`<span style="--mark-y:${y}%">${number}</span>`).join('')}</div>
  <picture>${wide?`<source media="(min-width:621px)" srcset="/assets/upload-guide/${wide.name}.webp" width="${wide.width}" height="${wide.height}">`:''}
   <img src="/assets/upload-guide/${name}.webp" alt="${esc(alt)}" width="${width}" height="${height}" decoding="async"></picture>
 </div>`;
}

function uploadGuideGroup(group){
 const {title,intro,images,actions,choices,notes,summary,callout}=group;
 return `<div class="upload-guide-group">
  ${title?`<h4>${title} <small>선택</small></h4>`:''}
  ${intro?`<p>${intro}</p>`:''}
  <div class="upload-guide-detail${images==='files'?' upload-guide-files':''}">
   <div class="upload-guide-shots">${uploadGuideScreens[images].map(uploadGuideImage).join('')}</div>
   <div class="upload-guide-instructions">
    <ol class="upload-guide-actions" role="list">${actions.map((text,i)=>`<li><span aria-hidden="true">${i+1}</span>${text}</li>`).join('')}</ol>
    ${choices?`<dl class="upload-guide-choices">${choices.map(([label,option])=>`<div><dt>${label}</dt><dd>‘${option}’ 선택</dd></div>`).join('')}</dl>`:''}
    ${notes?`<div class="upload-guide-notes">${notes.map(text=>`<p>${text}</p>`).join('')}</div>`:''}
    ${summary?`<div class="upload-guide-summary"><strong>동의 내용 요약</strong><ul>${summary.map(text=>`<li>${text}</li>`).join('')}</ul></div>`:''}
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
