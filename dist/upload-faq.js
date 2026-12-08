const uploadFaq = [
 ['음원 업로드', [
  ['음원은 어떻게 등록하나요?',
   '스튜디오에서 ‘음원 업로드’를 선택해 주세요. 원본 음원과 커버 이미지, 곡 정보 등 필수 항목을 입력해 주세요. 화면 맨 아래의 필수 등록 동의를 확인하고 ‘음원 등록’을 누르면 됩니다. 자세한 과정은 ‘업로드 순서’에서 확인할 수 있습니다.',
   '곡 올리기 음악 업로드 등록 방법'],
  ['음원 등록은 무료인가요?',
   '네. 회원별 제작곡 등록 가능 한도 내에서 별도의 등록 비용 없이 음원을 올릴 수 있습니다.',
   '무료 업로드 등록 비용'],
  ['한 달에 몇 곡까지 등록할 수 있나요?',
   '일반 회원은 월 3곡, 프리미엄 회원은 월 10곡의 제작곡을 등록할 수 있습니다. 등록 한도는 매월 1일 한국시간을 기준으로 초기화됩니다. 커버곡은 등록 횟수 제한 없이 올릴 수 있습니다.\n\n현재 남은 등록 가능 곡 수는 업로드 화면 상단에서 확인해 주세요.',
   '등록 제한 업로드 한도 최대 곡 수 월간 횟수 Premium'],
  ['어떤 음원 파일을 등록할 수 있나요?',
   'WAV, FLAC, MP3 형식의 음원을 등록할 수 있습니다. 파일 용량은 최대 80MB이며, 재생 시간은 5초 이상 20분 이하입니다.',
   '원본 오디오 확장자 길이 파일 크기'],
  ['커버 이미지는 어떻게 등록하나요?',
   '‘커버 이미지 등록’에서 JPG, PNG, WebP 형식의 최대 5MB 이미지를 선택해 주세요. 미리보기를 확인하고, ‘이미지 편집’에서 원하는 구도로 자를 수 있습니다.',
   '사진 앨범 커버 앨범 아트 자르기 JPEG 썸네일'],
 ]],
 ['AI와 음악 제작', [
  ['AI로 만든 음악만 등록할 수 있나요?',
   'AI를 사용하지 않고 직접 만든 음악도 등록할 수 있습니다. 직접 작사·작곡하거나 악기를 연주하고 노래한 창작곡도 올릴 수 있습니다.',
   'AI 사용 안 함 비AI 사람 자작곡'],
  ['AI와 사람이 함께 만든 음악도 등록할 수 있나요?',
   '네. AI를 일부 제작 과정에 활용하거나 직접 부른 보컬에 AI로 만든 반주를 사용하는 등 다양한 방식으로 제작한 곡을 등록할 수 있습니다. 실제 제작 과정에 맞게 음악 제작 정보를 입력해 주세요.',
   'AI 반주 사람이 부른 노래 공동 제작 제작 참여'],
  ['AI 도구를 여러 개 사용했다면 어떻게 하나요?',
   '음악 제작 정보에서 사용한 AI 도구를 모두 선택해 주세요. 목록에 없는 도구는 ‘기타’를 선택하여 직접 입력할 수 있습니다.\n\nAI를 사용하지 않았다면 ‘AI 사용 안 함’을 선택해 주세요.',
   '수노 Suno 복수 선택 여러 도구'],
  ['커버 이미지에 사용한 AI도 선택해야 하나요?',
   '음원과 가사 제작에 사용한 AI 도구만 선택해 주세요. 커버 이미지 제작이나 태그 추천에 사용한 AI는 이 항목에서 제외합니다.',
   '사진 앨범 커버 AI 그림 태그 추천'],
 ]],
 ['가사와 노래방', [
  ['가사가 없는 음악도 등록할 수 있나요?',
   '네. 가사 등록 방식에서 ‘가사가 없는 노래’를 선택해 주세요. 해당 곡은 감상용으로 등록되며 노래방에는 제공되지 않습니다.',
   '연주곡 무가사 인스트루멘털 BGM'],
  ['가사를 나중에 등록해도 되나요?',
   '네. ‘나중에 등록’을 선택하면 음원을 먼저 등록하고 이후 스튜디오의 ‘곡 정보 수정’에서 가사를 추가할 수 있습니다.\n\n가사가 준비되기 전까지는 노래방에 제공되지 않습니다.',
   '가사 추가 가사 생략 미등록'],
  ['가사 자동 싱크는 어떤 기능인가요?',
   '등록한 음원과 가사를 바탕으로 노래에 맞게 가사의 표시 시간을 맞추는 기능입니다. ‘가사 입력하고 자동 싱크’를 선택하고 가사 언어를 지정한 뒤 가사를 직접 입력하거나 UTF-8 TXT 파일을 불러오세요.\n\n스튜디오에서 싱크 결과를 확인하고 필요한 경우 타이밍을 수정해 적용해 주세요.',
   '가사 타이밍 자동 정렬 자막'],
  ['가사는 어떤 형식으로 입력해야 하나요?',
   '실제로 부르는 가사를 곡 순서대로 한 구절씩 줄을 나누어 입력해 주세요. 반복되는 후렴도 생략하지 않고 모두 입력하는 것이 좋습니다.\n\n[Verse], [Chorus], [간주] 같은 구간 설명은 자동 싱크 계산에서 제외됩니다.',
   '가사 작성 팁 대괄호 줄바꿈 구간 표시'],
  ['가사 입력에 글자 수 제한이 있나요?',
   '자동 싱크용 원문은 최대 6,000자입니다. 빈 줄과 구간 설명을 제외한 실제 가사는 최대 200줄, 한 줄은 최대 300자입니다. UTF-8 TXT 파일은 최대 64KB까지 불러올 수 있습니다.\n\n직접 싱크·LRC에 등록하는 시간 표시 포함 가사는 최대 12,000자입니다. UTF-8 LRC·TXT 파일은 최대 64KB까지 불러올 수 있습니다.',
   '가사 글자수 용량 파일 제한 텍스트'],
  ['가사 싱크를 직접 등록할 수 있나요?',
   '네. ‘직접 싱크 등록 / LRC’를 선택해 가사의 표시 시간을 한 줄씩 설정하거나 UTF-8 LRC·TXT 파일을 불러오세요.',
   '가사 타임코드 수동 싱크 시간 표시'],
  ['가사 등록에 실패하면 어떻게 하나요?',
   '스튜디오에서 해당 곡의 가사 등록 상태를 확인해 주세요. 실제 음원과 가사가 일치하는지, 반복되는 구절이 빠지지 않았는지 살펴보세요.\n\n실패 안내의 작성 팁을 확인하고 가사를 수정한 뒤 자동 싱크를 다시 요청할 수 있습니다.',
   '가사 오류 싱크 실패 재등록 재시도 싱크 안 됨'],
  ['노래방 반주(MR)를 따로 준비해야 하나요?',
   '10분 이하의 지원 대상 곡은 반주 파일을 올리지 않아도 노래방용 MR이 자동으로 생성됩니다. 가사와 반주가 모두 준비되면 노래방에서 이용할 수 있습니다. 10분을 초과하는 곡은 감상용으로 제공됩니다.',
   '자동 MR 반주 생성 보컬 분리 노래방'],
  ['직접 만든 반주도 등록할 수 있나요?',
   '네. 10분 이하의 노래방 지원 대상 곡은 ‘직접 만든 반주 등록’에서 WAV, FLAC, MP3 형식의 최대 80MB 파일을 올릴 수 있습니다. 원곡과 시작점 및 재생 시간이 같은 반주를 등록해 주세요.',
   'MR 파일 인스트 반주 업로드'],
 ]],
 ['곡 정보와 아티스트', [
  ['추천 목록에 없는 장르도 등록할 수 있나요?',
   '네. 원하는 장르를 직접 입력해 추가할 수 있습니다. 공개 곡에 등록한 장르는 곡 검색에 반영되며, 한 곡에 최대 3개까지 등록할 수 있습니다.',
   '장르 추가 사용자 지정 분류'],
  ['기분·활동과 태그는 어떤 차이가 있나요?',
   '기분·활동은 음악을 듣기 좋은 상황이나 분위기를 나타냅니다. 태그는 곡의 소재나 특징을 표현하는 검색 키워드입니다.\n\n기분·활동은 원하는 항목을 직접 추가할 수 있으며, 한 곡에 최대 4개까지 등록할 수 있습니다.',
   '기분 활동 무드 상황 키워드 해시태그'],
  ['아티스트를 반드시 등록해야 하나요?',
   '별도의 아티스트를 선택하지 않으면 제작자 이름으로 등록됩니다. 등록된 아티스트 카드를 선택하거나 새 아티스트를 등록할 수도 있습니다.',
   'AI 가수 제작자 이름 가수명 표시 프로필'],
 ]],
 ['권리 및 이용허락', [
  ['다른 사람의 음악을 사용해 만든 곡도 등록할 수 있나요?',
   '다른 사람의 음원이나 가사 등을 사용한 경우, 곡을 등록·공개하고 아이팩트에 필요한 이용을 허락할 권한을 확보해 주세요. 타인의 음악이나 음성을 무단 사용하거나 자신의 창작물인 것처럼 등록해서는 안 됩니다.',
   '저작권 샘플링 리믹스 타인 음성 권리'],
  ['무료 AI 서비스로 만든 음악도 등록할 수 있나요?',
   '사용한 AI 서비스의 제작 당시 요금제와 이용약관을 확인해 주세요. 제작곡 등록 약관은 Suno 무료 플랜에서 만든 곡은 기본적으로 비상업적 용도로 제한된다고 안내합니다.\n\n상업적 이용과 음원 등록에 필요한 이용허락이 가능한 권한을 보유한 경우에 등록해 주세요.',
   '수노 Suno 무료 플랜 무료 요금제 무료 계정 AI 저작권'],
  ['음원을 등록하면 저작권이 아이팩트로 넘어가나요?',
   '음원의 권리는 기존 권리자에게 남습니다. 등록 시에는 동의한 약관에 적힌 범위에서 아이팩트에 비독점적으로 이용을 허락합니다.',
   '권리 이전 양도 소유권 저작권', 'original-upload'],
  ['음원 등록 시 아이팩트에 어떤 이용을 허락하게 되나요?',
   '제작곡을 등록할 때에는 약관에 따라 아이팩트 안에서 음원을 보관·변환·재생하고, 노래방 MR을 만들고 다른 이용자가 커버를 제작·공개할 수 있도록 허락합니다.\n\n아이팩트가 직접 운영하는 게임과 웹사이트에서의 비독점적 이용허락은 해당 내용에 동의해 올린 제작곡에 적용됩니다.',
   '필수 동의 사용 범위 게임 웹사이트 스트리밍', 'original-upload'],
  ['아이팩트에서 다른 사람이 제 곡을 커버할 수 있나요?',
   '노래방·커버 이용허락에 동의한 곡은 서비스 이용 조건에 따라 다른 이용자가 아이팩트 웹과 앱에서 커버를 제작하고 공개할 수 있습니다. 이전 등록곡은 해당 조항에 별도로 동의한 경우에 참여할 수 있습니다.\n\n아이팩트 밖에서 사용하려면 별도의 이용허락을 받아야 합니다.',
   '커버곡 원곡자가 허락 외부 이용 2차 창작', 'karaoke'],
  ['무료 상업적 이용 허용은 무엇인가요?',
   '상업적으로 사용할 음악을 찾는 사람들에게 내 곡을 소개하는 선택 기능입니다. 선택한 공개 제작곡은 ‘상업적 이용 가능’ 검색 필터에 표시됩니다. 실제 사용 전에는 제작자의 허락을 받아야 합니다.\n\n다른 사람에게 음원 이용을 허락할 권한이 있는 경우에만 선택해 주세요.',
   '무료 BGM 상업용 음악 검색 필터 제작자 허락'],
  ['무료 상업적 이용이 표시된 곡은 바로 사용해도 되나요?',
   '해당 표시는 제작자가 설정한 정보입니다. 곡을 사용하려면 먼저 제작자의 허락을 받고 필요한 이용 권한과 조건을 확인해 주세요.',
   '바로 사용 자유 사용 제작자 허락 상업용'],
  ['무료 상업적 이용 허용 설정을 나중에 변경할 수 있나요?',
   '네. 스튜디오의 ‘곡 정보 수정’에서 곡별로 설정을 바꿀 수 있습니다. 선택하지 않아도 음원을 등록하고 서비스를 이용할 수 있습니다.',
   '상업적 이용 변경 선택 동의 해제'],
  ['아이팩트 SNS 홍보에 반드시 동의해야 하나요?',
   '아이팩트 공식 SNS 홍보 동의는 선택사항입니다. 동의하지 않아도 음원을 등록하고 서비스를 이용할 수 있습니다. 스튜디오의 ‘곡 정보 수정’에서 곡별로 동의 여부를 바꿀 수 있습니다.',
   '소셜 홍보 유튜브 인스타그램 홍보 동의 철회'],
 ]],
 ['등록 후 관리', [
  ['등록한 음원은 어디에서 확인할 수 있나요?',
   '스튜디오의 제작곡 목록에서 등록한 음원과 변환 상태를 확인할 수 있습니다. 각 곡의 ‘곡 정보 수정’에서 가사 싱크와 노래방 반주 준비 상태를 확인해 주세요.',
   '내 음원 내 작품 업로드 현황 준비 상태'],
  ['등록한 곡의 정보를 수정할 수 있나요?',
   '네. 스튜디오의 ‘곡 정보 수정’에서 곡 제목, 커버 이미지, 곡 소개, 장르, 기분·활동, 태그, 아티스트, 가사, 음악 제작 정보 및 이용·홍보 설정을 수정할 수 있습니다.',
   '등록 후 편집 정보 변경 제작자'],
  ['음원 업로드에 실패하면 어떻게 하나요?',
   '음원의 파일 형식, 용량, 재생 시간과 필수 입력 항목을 확인해 주세요. 화면의 오류 안내와 네트워크 연결 상태를 확인한 후 다시 시도해 주세요. 문제가 계속되면 고객센터로 문의해 주세요.',
   '음원 등록 오류 전송 실패 발매 안 됨 재시도'],
 ]],
];

const normalizeUploadFaq = text => text.normalize('NFKC').toLowerCase().replace(/\s+/gu,'');
const uploadFaqQuestions = uploadFaq.flatMap(([,questions],category)=>questions.map(([question,answer,keywords,terms])=>({
 category:category+1, question, answer, terms, searchText:normalizeUploadFaq([question,answer,keywords].join(' ')),
})));
function findUploadFaq(category,query){
 const search=normalizeUploadFaq(query);
 return uploadFaqQuestions.filter(item=>(category===0||item.category===category)&&item.searchText.includes(search));
}

function openUploadFaq(opener){
 const scrollX=window.scrollX,scrollY=window.scrollY,route=location.hash;
 dialog(`<div class="upload-qa">
  <header>
   <h2 tabindex="-1" autofocus>업로드 Q&A</h2>
   <p>음원 등록과 관련해 궁금한 내용을 찾아보세요.</p>
   <div class="upload-qa-search" role="search">
    ${icon('search',18)}<input type="search" data-plain-search aria-label="질문 검색" placeholder="궁금한 내용을 검색해 주세요." enterkeyhint="search" autocomplete="off">
    <button type="button" data-faq-clear aria-label="검색어 지우기" hidden><span aria-hidden="true">×</span></button>
   </div>
   <div class="upload-qa-categories" role="group" aria-label="질문 카테고리">
    ${['전체',...uploadFaq.map(([category])=>category)].map((category,i)=>`<button type="button" aria-pressed="${i===0}">${category}</button>`).join('')}
   </div>
  </header>
  <div class="upload-qa-count">
   <p role="status" aria-atomic="true">전체 질문 ${uploadFaqQuestions.length}개</p>
   <button type="button" data-faq-collapse hidden>모두 접기</button>
  </div>
  <div class="upload-qa-body">
   <div class="upload-qa-results">
    <ul role="list">${uploadFaqQuestions.map(({question,answer,terms},i)=>`<li>
     <h3><button type="button" class="upload-qa-question" aria-expanded="false" aria-controls="upload-qa-answer-${i}">
      <span aria-hidden="true">Q.</span><span>${esc(question)}</span>${icon('chevron',16)}
     </button></h3>
     <div id="upload-qa-answer-${i}" class="upload-qa-answer" hidden>
      <span aria-hidden="true">A.</span>
      <div>${answer.split('\n\n').map(text=>`<p>${esc(text)}</p>`).join('')}
       ${terms?`<a href="/terms#${esc(terms)}" target="_blank" rel="noopener">음원 이용허락 약관 보기</a>`:''}
      </div>
     </div>
    </li>`).join('')}</ul>
    <div class="upload-qa-empty" hidden>
     <strong>${AifectMessages.searchEmpty}</strong><p>다른 검색어로 찾아보세요.</p>
     <button type="button" class="small-button" data-faq-reset>전체 질문 보기</button>
    </div>
   </div>
   <footer class="upload-qa-footer">
    <div class="upload-qa-notice">
     <h3>음원 등록 및 이용 안내</h3>
     <p>음원 등록 전 필요한 권한과 사용한 제작 도구의 이용약관을 확인해 주세요. 아이팩트는 등록된 음원의 권리 보유 여부나 외부 이용 가능성을 보증하지 않습니다.</p>
    </div>
    <div class="upload-qa-contact">
     <p>찾으시는 답변이 없으신가요?</p>
     <a class="text-link" href="/support/new" target="_blank" rel="noopener">고객센터 문의</a>
    </div>
   </footer>
  </div>
 </div>`);
 const modal=$('#dialog'),faq=modal.querySelector('.upload-qa');
 const input=faq.querySelector('input'),clear=faq.querySelector('[data-faq-clear]');
 const categories=[...faq.querySelectorAll('.upload-qa-categories button')];
 const items=[...faq.querySelectorAll('.upload-qa-results li')];
 const count=faq.querySelector('[role="status"]'),empty=faq.querySelector('.upload-qa-empty');
 const collapse=faq.querySelector('[data-faq-collapse]');
 let category=0,expanded=null;

 function setExpanded(button){
  if(expanded){
   expanded.setAttribute('aria-expanded','false');
   expanded.closest('li').querySelector('.upload-qa-answer').hidden=true;
  }
  expanded=button;
  if(expanded){
   expanded.setAttribute('aria-expanded','true');
   expanded.closest('li').querySelector('.upload-qa-answer').hidden=false;
  }
  collapse.hidden=!expanded;
 }
 function update(){
  setExpanded(null);
  const query=input.value.trim(),matches=new Set(findUploadFaq(category,query));
  categories.forEach((button,i)=>button.setAttribute('aria-pressed',String(i===category)));
  items.forEach((item,i)=>item.hidden=!matches.has(uploadFaqQuestions[i]));
  clear.hidden=!input.value;
  empty.hidden=matches.size!==0;
  count.textContent=(query?'검색 결과':category?'질문':'전체 질문')+` ${matches.size}개`;
  faq.querySelector('.upload-qa-results').scrollTop=0;
  faq.querySelector('.upload-qa-body').scrollTop=0;
 }
 categories.forEach((button,i)=>button.onclick=()=>{
  if(i===category)return;
  category=i;
  update();
 });
 faq.querySelectorAll('.upload-qa-question').forEach(button=>button.onclick=()=>setExpanded(button===expanded?null:button));
 collapse.onclick=()=>{
  const button=expanded;
  setExpanded(null);
  button?.focus();
 };
 input.addEventListener('input',update);
 input.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!event.isComposing){
   event.preventDefault();
   modal.close();
  }
 });
 clear.onclick=()=>{
  input.value='';
  update();
  input.focus({preventScroll:true});
 };
 faq.querySelector('[data-faq-reset]').onclick=()=>{
  category=0;
  input.value='';
  update();
  categories[0].scrollIntoView({block:'nearest',inline:'nearest'});
  input.focus({preventScroll:true});
 };

 const close=()=>modal.close();
 window.addEventListener('hashchange',close,{once:true});
 modal.addEventListener('close',()=>{
  window.removeEventListener('hashchange',close);
  if(opener.isConnected&&location.hash===route){
   opener.focus({preventScroll:true});
   window.scrollTo({left:scrollX,top:scrollY,behavior:'instant'});
  }
 },{once:true});
}
