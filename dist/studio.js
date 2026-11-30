let studioData={producer:null,artists:[],tracks:[]};
let uploadFormDraft=null;
const uploadDraftControls=form=>[...form.querySelectorAll('input:not([name="genres"]),textarea,select')].filter(field=>!field.closest('#lyrics-rows'));
function rememberUploadForm(){
 const owner=me?.id,form=$('#upload-form');
 if(uploadFormDraft?.owner!==owner)uploadFormDraft=null;
 if(!owner||form?.dataset.owner!==owner||form._submitted)return;
 uploadFormDraft={
  owner,artist:form.elements.artist_id.value,genres:[...form.querySelectorAll('[name="genres"]')].map(i=>i.value),
  values:uploadDraftControls(form).map(field=>({value:field.value,checked:field.checked,files:field.type==='file'?[...field.files]:null})),
  filename:$('#auto-lyrics-filename')?.textContent||'',
  directRows:[...form.querySelectorAll('#lyrics-rows input')].map(field=>field.value),
  dirty:lyricEditor?.dirty,draft:form._draft,request:form._request
 };
}
function restoreUploadForm(form,stored){
 form._draft=stored.draft;form._request=stored.request;
 uploadDraftControls(form).forEach((field,index)=>{
  const draft=stored.values[index];if(!draft)return;
  if(field.type==='file'){
   if(!draft.files?.length)return;
   const selected=new DataTransfer();for(const file of draft.files)selected.items.add(file);field.files=selected.files;
  }else if(field.type==='checkbox')field.checked=draft.checked;
  else field.value=draft.value;
 });
 const filename=$('#auto-lyrics-filename');
 if(stored.filename&&filename){filename.textContent=stored.filename;filename.hidden=false;}
}
const bioField=(label,name,value='',hint='')=>`<label class="form-field">${label}<textarea name="${name}" maxlength="1000" placeholder="${esc(hint)}">${esc(value)}</textarea><small class="field-help">최대 1,000자</small></label>`;
function genreField(value='K-POP'){const custom=!genres.includes(value);return `<div class="genre-field"><label class="form-field">장르<select data-genre-select ${custom?'':'name="genre"'}>${genres.slice(1).map(g=>`<option value="${esc(g)}" ${g===value?'selected':''}>${esc(g)}</option>`).join('')}<option value="__custom" ${custom?'selected':''}>직접 입력</option></select></label><label class="form-field" data-custom-genre ${custom?'':'hidden'}>장르 직접 입력<input name="genre" value="${custom?esc(value):''}" maxlength="80" required ${custom?'':'disabled'} placeholder="예: Dark Contemporary Korean Folklore Fusion"></label><small class="field-help">어울리는 장르가 없으면 직접 입력하세요. 세부 분위기·스타일은 태그에도 추가할 수 있습니다.</small></div>`;}
document.addEventListener('change',e=>{if(!e.target.matches('[data-genre-select]'))return;const select=e.target,custom=select.value==='__custom',label=select.closest('.genre-field').querySelector('[data-custom-genre]'),input=label.querySelector('input');label.hidden=!custom;input.disabled=!custom;if(custom){select.removeAttribute('name');input.focus();}else select.name='genre';});
document.addEventListener('focusout',e=>{if(e.target.matches('[data-custom-genre] input'))e.target.value=e.target.value.trim();});

const profileImageURL=(p,kind)=>p?.image_version?`/media/${kind}/${p.id}?v=${p.image_version}`:'';
const bannerURL=p=>p?.banner_version?`/media/banner/${p.id}?v=${p.banner_version}`:'';
function imageField(label,name,src='',{round=false,required=false,compact=required,album=false}={}){
 const image=src||round?`<img class="${round?'profile-avatar-image':''}" src="${esc(src||DEFAULT_AVATAR)}" alt="${label} 미리보기">`:`<span>${icon('plus')}</span>`;
 const preview=album?`<button type="button" class="image-preview" data-cover-preview aria-label="${src?'커버 이미지 편집':'커버 이미지 선택'}">${image}</button>`:`<div class="image-preview ${round?'profile-avatar':''}">${image}</div>`;
 const help=album?'JPG · PNG · WebP · 최대 5MB<br>최대 1,600px WebP로 저장합니다.':compact?'JPG · PNG · WebP · 최대 5MB · 정사각형 권장<br>최대 1,600px WebP로 자동 저장':'JPG · PNG · WebP / 최대 5MB<br>업로드 시 WebP로 자동 압축합니다 (최대 1600px).<br>정사각형 이미지를 권장합니다.';
 return `<div class="image-field ${album?'album-cover-field':round?'is-portrait':''}">${preview}<div class="image-field-controls"><label class="form-field"><span>${label}${required?uploadRequiredMark:''}</span><input type="file" name="${name}" accept="image/jpeg,image/png,image/webp" ${required?'required':''} aria-label="${label}" data-image-input></label><p class="field-help">${help}</p><span class="image-selection" role="status"></span>${album?`<button type="button" class="text-link" data-edit-cover ${src?'':'hidden'}>이미지 편집</button>`:''}<button type="button" class="text-link" data-reset-image hidden>선택 취소</button></div></div>`;
}
function uploadQuotaHTML(q){return q?`<section class="upload-quota" aria-label="이번 달 제작곡 업로드"><strong>이번 달 제작곡 ${q.used} / ${q.limit}곡 · ${q.remaining}곡 남음</strong><p>매월 1일 한국시간에 새로 시작합니다. 커버곡은 제한 없이 올릴 수 있습니다.</p></section>`:'';}
const uploadRequiredMark='<span class="upload-required-mark" aria-hidden="true">*</span>';
const uploadSectionHeading=(number,title)=>`<h2><span class="upload-step" aria-hidden="true">${number}</span>${title}</h2>`;
function uploadBackingTrackHTML(){
 return `<div class="upload-backing" data-upload-backing>
  <h3>노래방 반주 (MR)</h3>
  <p class="field-help upload-backing-guide" data-mr-auto-note><strong>반주 파일을 올리지 않아도 10분 이하 곡은 노래방용 MR을 자동으로 만듭니다.</strong><br>가사와 반주가 준비되면 노래방에서 제공됩니다. 직접 만든 반주가 있다면 아래에 올려 주세요.</p>
  <p class="field-help" data-mr-no-lyrics-note hidden>가사가 없는 곡은 노래방에 제공되지 않으므로 반주 파일을 등록하지 않아도 됩니다.</p>
  <label class="form-field" data-mr-upload-field><span>직접 만든 반주 등록 <small class="upload-optional">선택</small></span><input name="initial_mr" type="file" accept=".wav,.flac,.mp3" aria-label="직접 만든 반주 등록" aria-describedby="upload-mr-help"><small class="field-help" id="upload-mr-help">WAV · FLAC · MP3 · 최대 80MB. 원곡과 시작점과 길이가 같은 파일을 선택해 주세요.</small></label>
 </div>`;
}
function bindUploadBackingTrack(form){
 const mode=form?.querySelector('#lyrics-mode'),file=form?.querySelector('[name="initial_mr"]');
 if(!mode||!file)return;
 const update=()=>{
  const noLyrics=mode.value==='no_lyrics';
  file.disabled=noLyrics;
  form.querySelector('[data-mr-auto-note]').hidden=noLyrics;
  form.querySelector('[data-mr-no-lyrics-note]').hidden=!noLyrics;
  form.querySelector('[data-mr-upload-field]').hidden=noLyrics;
 };
 mode.addEventListener('change',update);update();
}
function uploadHTML(d){
 const producer=d.producer;
 return `<div class="upload-page-heading"><h1>음원 업로드</h1>
  <div class="upload-heading-tools"><span>${uploadRequiredMark} 필수 입력</span><div class="upload-help-actions">
   <button type="button" class="small-button upload-qa-button" data-upload-guide aria-haspopup="dialog">${icon('list')} 업로드 순서</button>
   <button type="button" class="small-button upload-qa-button" data-upload-qa><span aria-hidden="true">?</span> 업로드 Q&A</button>
  </div></div>
 </div>${uploadQuotaHTML(d.upload_quota)}
 <div class="upload-layout"><form id="upload-form" class="surface upload-form">
  <section class="upload-section">
   ${uploadSectionHeading('01','음원과 기본 정보')}
   <p class="upload-section-help">공개할 음원과 커버 이미지를 선택하고 곡 제목을 입력해 주세요.</p>
   <div class="upload-files">
    <label class="file-zone"><strong>원본 음원${uploadRequiredMark}</strong><input name="audio" type="file" accept=".wav,.flac,.mp3" required aria-label="원본 음원"><span>WAV · FLAC · MP3 · 최대 80MB · 5초~20분</span></label>
    ${imageField('커버 이미지','cover','',{album:true,required:true})}
   </div>
   ${formField(`<span>곡 제목${uploadRequiredMark}</span>`,'title','text','','required maxlength="120" placeholder="최대 120자"')}
  </section>
  ${lyricsEditorHTML({},uploadBackingTrackHTML())}
  <section class="upload-section">${uploadSectionHeading('03','장르와 곡 소개')}
   <p class="upload-section-help">장르는 최대 3개, 기분·활동은 최대 4개까지 선택할 수 있습니다.</p>
   ${uploadGenresHTML()}
   <label class="form-field"><span>곡 소개 <small class="upload-optional">선택</small></span><textarea name="description" maxlength="4000" placeholder="곡을 만든 계기나 가사에 담은 이야기를 소개해 주세요. (최대 4,000자)"></textarea></label>
   ${songTagFieldHTML()}
  </section>
  <section class="upload-section">${uploadSectionHeading('04','제작자와 아티스트')}
   <p class="upload-section-help">곡을 만든 사람과 곡에 표시할 아티스트를 정해 주세요.</p>
   <div class="upload-profile-grid">
    <div><h3>작곡가 · 제작자</h3>
     ${formField(`<span>작곡가 / 제작자 이름${uploadRequiredMark}</span>`,'producer','text',producer?.name||me.name,'required maxlength="60"')}
     ${imageField('작곡가 / 제작자 사진','producer_image',profileImageURL(producer,'producer'),{round:true,compact:true})}
     ${bioField('작곡가 / 제작자 소개','producer_bio',producer?.bio||'','작업 스타일이나 음악 활동을 소개해 주세요.')}
     <p class="field-help">프로필을 수정하면 기존 곡에도 반영됩니다.</p>
    </div>
    <div><h3>AI 가수 · 아티스트</h3>
     <label class="form-field">표시할 이름<select name="artist_id" id="upload-artist"><option value="none">내 활동명으로 표시</option><option value="">새 AI 가수 만들기</option>${d.artists.map(a=>`<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</select></label>
     <p class="field-help">AI 가수를 선택하지 않아도 내 활동명으로 곡을 등록할 수 있습니다.</p>
     <div id="upload-artist-fields"></div>
    </div>
   </div>
  </section>
  <section class="upload-section">${uploadSectionHeading('05','제작 크레딧')}
   <p class="upload-section-help">AI를 사용하지 않은 곡도 환영합니다. 사용한 도구와 사람이 참여한 부분은 곡 이야기의 크레딧에 표시됩니다.</p>
   ${productionCreditsFieldsHTML('',true)}${participationFields()}
  </section>
  <section class="upload-section">${uploadSectionHeading('06','등록 동의'+uploadRequiredMark)}
   ${originalUploadConsentHTML()}
   <p class="field-help upload-submit-help">등록 후 음원 변환과 가사·반주 준비 상태는 스튜디오에서 확인할 수 있습니다.</p>
   <button type="submit" class="primary-button" id="upload-submit">음원 등록 ${icon('upload')}</button>
   <div class="upload-progress" hidden><progress aria-label="파일 전송 진행률" max="100" value="0"></progress><p role="status" aria-live="polite"></p><small>전송이 끝날 때까지 이 화면을 유지해 주세요.</small></div>
  </section>
  <p class="form-error" role="alert"></p>
 </form></div>`;
}
function uploadQaHTML(){
 return `<div class="upload-qa"><h2 tabindex="-1" autofocus>업로드 Q&A</h2><dl>
  <dt>어떤 파일을 준비해야 하나요?</dt><dd>5초~20분, 80MB 이하 WAV·FLAC·MP3와 5MB 이하 JPG·PNG·WebP 커버가 필요합니다. 커버는 정사각형을 권장하며 최대 1,600px WebP로 압축됩니다.</dd>
  <dt>AI를 100% 사용해야 하나요?</dt><dd>아닙니다. AI 없이 직접 만든 곡도 등록할 수 있습니다. 사람이 직접 만들거나 AI를 활용해 완성한 음악을 모두 환영합니다. 제작 크레딧에서 사용한 AI 도구를 복수 선택하거나 ‘AI 사용 안 함’을 선택해 주세요.</dd>
  <dt>장르는 어떻게 추가하나요?</dt><dd>한글·영문 검색, 직접 입력, 추천, 자동 기입을 함께 사용할 수 있습니다. 최대 3개이며 첫 장르가 대표 장르입니다. 자동 기입은 버튼을 누를 때 선택한 음원을 분석해 빈자리에 추가합니다.</dd>
  <dt>어떤 가사 방식을 선택하나요?</dt><dd>자동 싱크는 음원 변환 후 적용됩니다. 가사가 없으면 ‘가사가 없는 노래’, 스튜디오에서 추가하려면 ‘나중에 등록’을 선택하세요. 직접 싱크에서는 줄마다 시간을 지정하거나 LRC 파일을 불러올 수 있습니다.</dd>
  <dt>가사가 없는 곡도 등록할 수 있나요?</dt><dd>감상용 음원으로 등록할 수 있지만 노래방에는 등록되지 않습니다. ‘나중에 등록’을 선택한 곡도 가사를 등록하기 전까지 노래방에 표시되지 않습니다. 10분 이하 곡은 이후 가사와 반주가 준비되면 노래방에서 이용할 수 있습니다.</dd>
  <dt>노래방 반주를 꼭 직접 올려야 하나요?</dt><dd>10분 이하 곡은 반주를 직접 올리지 않아도 AIFECT가 노래방용 반주(MR)를 자동으로 만듭니다. 가사와 반주가 준비되면 노래방에서 제공됩니다. 직접 만든 반주가 있다면 원곡과 시작점과 길이가 같은 WAV·FLAC·MP3 파일을 올려 주세요. 자동 생성된 반주에는 일부 보컬이나 잡음이 남을 수 있습니다. 10분을 초과하는 곡은 감상용으로만 등록됩니다.</dd>
  <dt>가사 파일과 입력 제한은 무엇인가요?</dt><dd>자동 싱크는 최대 6,000자·200줄·줄당 300자입니다. 반복 가사는 모두 적고, 대괄호 안 설명은 자동으로 제외합니다. UTF-8 TXT(자동 싱크) 또는 LRC·TXT(직접 싱크)는 최대 64KB입니다.</dd>
  <dt>등록하면 어디에 표시되나요?</dt><dd>커버는 곡 목록과 플레이어에, 제작자와 아티스트의 사진·소개는 각 프로필에 표시됩니다. 프로필은 스튜디오에서 수정할 수 있습니다. 감상용 음원과 60초 미리 듣기가 자동으로 생성됩니다.</dd>
  <dt>업로드 횟수와 이용 조건은 어디에서 확인하나요?</dt><dd>이번 달 제작곡 한도는 화면 상단에 표시됩니다. 매월 1일 한국시간에 초기화되며 커버곡은 제한이 없습니다. 저작권과 반주·커버 이용허락은 <a href="/terms#original-upload" target="_blank" rel="noopener">음원 이용허락 약관</a>에서 확인할 수 있습니다.</dd>
 </dl></div>`;
}
function artistUploadFields(a){return `${formField(`<span>AI 가수 / 아티스트 이름${uploadRequiredMark}</span>`,'artist','text',a?.name||'','required maxlength="60"')}${imageField('AI 가수 / 아티스트 사진','artist_image',profileImageURL(a,'artist'),{round:true,compact:true})}${bioField('AI 가수 / 아티스트 소개','artist_bio',a?.bio||'','목소리, 음악 스타일과 세계관을 소개해 주세요.')}${a?'<p class="field-help">프로필을 수정하면 기존 곡에도 반영됩니다.</p>':''}`;}
function participationFields(value=''){return `<div class="participation">사람이 참여한 부분 ${['작사','작곡','편곡','보컬','믹싱'].map(v=>`<label><input type="checkbox" name="participation" value="${v}" ${value.split(',').map(s=>s.trim()).includes(v)?'checked':''}>${v}</label>`).join('')}</div>`;}
function studioHTML(d){return heading('스튜디오','음악, 이미지, 프로필을 한곳에서 관리하세요.')+uploadQuotaHTML(d.upload_quota)+`<div class="stats-grid"><div class="stat-card"><span>공개한 음악</span><strong>${d.tracks.filter(t=>t.status==='published').length}</strong></div><div class="stat-card"><span>업로드 · 변환 중</span><strong>${d.tracks.filter(t=>['queued','processing','uploading'].includes(t.status)).length}</strong></div><div class="stat-card"><span>AI 아티스트</span><strong>${d.artists.length}</strong></div></div><div class="section-heading"><h2>내 음원 · 앨범 커버</h2><a class="primary-button" href="#upload">음원 업로드 ${icon('plus')}</a></div><div class="surface">${d.tracks.length?d.tracks.map(t=>`<div class="studio-track"><div class="studio-track-title">${cover(t,'mini-cover')}<div><strong>${esc(t.title)}${t.kind==='cover'?' <b class="ai-mini cover-mini">COVER</b>':''}</strong><p>${{uploading:'파일 전송 대기',queued:'변환 대기',processing:'음원 변환 중',published:'공개됨',hidden:'비공개',failed:'변환 실패'}[t.status]}</p>${alignmentBadge(t.alignment_state)}<small class="classification-summary">${t.classification_source==='ai'?'AI · '+esc(AifectGenres.parseList(t.genres_json).join(' · '))+' / '+esc(AifectGenres.parseList(t.moods_json).map(id=>AifectGenres.MOODS.find(m=>m.id===id)?.name||id).join(' · ')):t.classification_state==='failed'?'AI 분류를 완료하지 못했습니다. 곡 정보에서 다시 요청할 수 있습니다.':['queued','processing'].includes(t.classification_state)?'AI가 장르와 기분을 분석하고 있습니다.':''}</small>${t.error?`<small class="form-error">${esc(t.error)}</small>`:''}</div></div><div class="inline-actions studio-track-actions"><a class="small-button" href="#manage/${t.id}">수정</a><button type="button" class="small-button danger-button" data-delete-track="${t.id}" data-track-title="${esc(t.title)}" data-track-kind="${t.kind}">삭제</button>${t.status==='published'?`<a class="small-button" href="#song/${t.id}">곡 보기</a><button class="small-button" data-hide-track="${t.id}">비공개</button>`:['failed','hidden'].includes(t.status)?`<button class="small-button" data-retry-track="${t.id}">${t.status==='hidden'?'다시 공개':'다시 변환'}</button>`:''}</div></div>`).join(''):'아직 업로드한 곡이 없습니다.'}</div>${section('내 프로필')}<a class="small-button" href="#profile/edit">프로필 수정</a>${section('AI 가수 · 아티스트 프로필')}<div class="artist-editors">${d.artists.length?d.artists.map(a=>`<details class="surface artist-editor"><summary>${portrait(a,'artist')}<div><strong>${userNickname(a.name,{artistId:a.id,entityType:'artist'})}</strong><span>${esc(a.genre)} · 사진과 소개 수정</span></div>${icon('chevron')}</summary><form class="upload-form artist-form" data-id="${a.id}">${imageField('AI 가수 / 아티스트 사진','image',profileImageURL(a,'artist'),{round:true})}${formField('AI 가수 / 아티스트 이름','name','text',a.name,'required maxlength="60"')}${bioField('AI 가수 / 아티스트 소개','bio',a.bio)}${genreField(a.genre)}<button class="primary-button">아티스트 프로필 저장</button><p class="form-error" role="alert"></p></form></details>`).join(''):'<p class="quiet">음원 업로드에서 첫 AI 아티스트를 등록해 보세요.</p>'}</div>`;}
function originalUploadConsentHTML(){
 return `<div class="rights-check"><p class="field-help" id="upload-rights-note">${esc(AifectSite.AI_UPLOAD_RIGHTS_NOTE)}</p><label class="checkbox-line"><input name="upload_consent_version" value="${esc(AifectSite.ORIGINAL_UPLOAD_TERMS_VERSION)}" type="checkbox" required aria-describedby="upload-rights-note"><span>${esc(AifectSite.ORIGINAL_UPLOAD_TERMS_TEXT)}</span></label><a href="/terms#original-upload" target="_blank" rel="noopener">음원 이용허락 약관 보기</a></div>`;
}
function karaokeStatusHTML(t){if(t.karaoke_at)return karaokePanelHTML(t);return `<div class="rights-check karaoke-optin"><p>이 곡은 노래방 MR 제공 · 커버 허락 조항이 생기기 전에 올라왔습니다. 동의하면 노래방과 커버곡 기능에 포함됩니다.</p><label class="checkbox-line"><input type="checkbox" id="karaoke-accept"> <span>${esc(AifectSite.KARAOKE_TERMS_TEXT)} <a href="/terms#karaoke" target="_blank" rel="noopener">약관 보기</a></span></label><button type="button" class="small-button" data-karaoke-track="${t.id}">동의하고 노래방에 포함하기</button></div>`;}
function karaokePanelHTML(t){
 const k=t.karaoke,ready=!!k?.mr_ready&&!k.playback_error,busy=['queued','processing'].includes(k?.state);
 const uploaded=(k?.active_source||k?.mr_source)==='upload';
 const label=ready?(uploaded?'직접 등록 완료':'자동 생성 완료'):k?.playback_error?'재생 오류':k?.state==='failed'?'생성 실패':busy?(k.state==='queued'?'생성 대기':'생성 중'):'미등록';
 const detail=k?.playback_error||k?.upload_failure?.error||k?.error||(busy&&ready?'새 작업을 처리하고 있습니다. 현재 반주는 계속 사용할 수 있습니다.':'');
 const src='/api/studio/tracks/'+encodeURIComponent(t.id)+'/karaoke/mr?version='+encodeURIComponent(k?.active_version||k?.updated||'');
 return `<section class="karaoke-panel" data-karaoke-id="${esc(t.id)}" data-job="${esc(k?.job_id||'')}" data-pending="${busy}" data-active-version="${esc(k?.active_version||'')}">
  <header><h2>노래방 MR</h2><span class="mr-status">${label}</span></header>
  ${detail?`<p class="field-help" role="status">${esc(detail)}</p>`:''}
  ${ready?`<div class="studio-mr-player"><audio preload="metadata" src="${esc(src)}"></audio>
   <button type="button" class="mr-toggle" aria-label="반주 재생">${icon('ui-play')}</button>
   <input type="range" data-mr-seek min="0" max="0" value="0" step=".05" aria-label="반주 재생 위치" disabled>
   <output data-mr-clock>0:00 / --:--</output><label class="mr-volume">${icon('volume')}<input type="range" data-mr-volume min="0" max="1" step=".05" value="1" aria-label="반주 음량"></label>
   <span data-mr-feedback role="status">재생시간을 불러오는 중입니다.</span></div>`:''}
  ${ready&&uploaded&&k.active_filename?`<p class="field-help">${esc(k.active_filename)}${k.active_bytes?' · '+(k.active_bytes/1048576).toFixed(1)+' MB':''}</p>`:''}
  ${ready&&!uploaded?'<p class="field-help">자동 생성된 MR에는 일부 보컬이나 잡음이 남을 수 있어요. 더 좋은 녹음 품질을 위해 직접 만든 반주 파일을 권장합니다.</p>':''}
  <div class="inline-actions"><label class="small-button mr-file">${ready&&uploaded?'반주 파일 교체':'반주 파일 직접 등록'}<input type="file" accept=".wav,.flac,.mp3" data-karaoke-upload="${esc(t.id)}"></label>
  ${k?.playback_error?'<button type="button" class="small-button" data-mr-check>파일 재생 상태 확인</button>':''}
  ${!ready&&!busy&&(k?.state==='failed'||k?.playback_error&&!uploaded)&&!k?.permanent?'<button type="button" class="small-button" data-mr-retry>실패 작업 재시도</button>':''}</div>
  <p class="field-help">WAV · FLAC · MP3, 최대 80MB. 원곡과 시작점과 길이가 같은 반주를 선택해 주세요.</p>
  <p class="field-help">노래방 MR 제공 · 커버 허락 동의 ${new Date(t.karaoke_at*1000).toLocaleDateString('ko-KR')} · 약관 ${esc(t.karaoke_terms)}</p>
  <p class="field-help" data-mr-operation role="status"></p></section>`;
}
function bindStudioKaraoke(form){
 const host=form.querySelector('[data-mr-region]');if(!host)return;
 const id=form.dataset.id,base='/api/studio/tracks/'+encodeURIComponent(id)+'/karaoke';
 let timer,upload,closed=false,lastStatus='',request=0;
 const paint=k=>{
  if(closed)return;
  const signature=JSON.stringify(k);if(lastStatus===signature){schedule();return;}
  const playing=host.querySelector('audio');
  if(playing&&!playing.paused){playing.addEventListener('pause',refresh,{once:true});schedule();return;}
  lastStatus=signature;playing?.pause();
  host.innerHTML=karaokePanelHTML({id,karaoke:k,karaoke_at:Number(host.dataset.consent),karaoke_terms:host.dataset.terms});
  bindPlayer();schedule();
 };
 const refresh=async()=>{const serial=++request;try{const d=await api(base,'GET',undefined,{fresh:true});if(!closed&&serial===request&&!upload)paint(d.karaoke);}catch{schedule();}};
 form._acceptKaraoke=async()=>{const d=await api('/api/studio/tracks/'+encodeURIComponent(id),'GET',undefined,{fresh:true});if(!closed){host.dataset.consent=d.profile.karaoke_at;host.dataset.terms=d.profile.karaoke_terms;paint(d.karaoke);}};
 const schedule=()=>{clearTimeout(timer);if(!closed&&host.querySelector('[data-pending="true"]'))timer=setTimeout(refresh,10000);};
 function bindPlayer(){
  const media=host.querySelector('audio');if(!media)return;
  const toggle=host.querySelector('.mr-toggle'),seek=host.querySelector('[data-mr-seek]'),clock=host.querySelector('[data-mr-clock]'),note=host.querySelector('[data-mr-feedback]');
  const sync=()=>{
   const known=Number.isFinite(media.duration)&&media.duration>0;
   clock.textContent=time(media.currentTime||0)+' / '+(known?time(media.duration):'--:--');
   seek.disabled=!known;if(known){seek.max=media.duration;seek.value=media.currentTime;}
   const label=media.error?'재생 재시도':media.paused?'반주 재생':'반주 일시정지';
   toggle.setAttribute('aria-label',label);toggle.innerHTML=icon(media.paused?'ui-play':'pause');
   note.textContent=media.error?'반주를 재생하지 못했습니다. 재생 버튼을 눌러 다시 시도해 주세요.':!known?'재생시간을 불러오는 중입니다.':'';
  };
  for(const event of ['loadedmetadata','durationchange','timeupdate','play','pause','ended','error','canplay'])media.addEventListener(event,sync);
  media.onwaiting=()=>{note.textContent='반주를 불러오고 있습니다.';};
  media.addEventListener('error',()=>{const version=new URL(media.src).searchParams.get('version');if(version)void api(base+'/mr/check','POST',{version}).catch(()=>{});},{once:true});
  toggle.onclick=async()=>{try{if(media.error)media.load();if(media.paused)await media.play();else media.pause();}catch{note.textContent='재생 버튼을 눌러 다시 시도해 주세요.';}};
  seek.oninput=()=>{if(!seek.disabled)media.currentTime=Number(seek.value);};
  host.querySelector('[data-mr-volume]').oninput=e=>{media.volume=Number(e.target.value);};
 }
 host.onchange=async e=>{
  const field=e.target.closest('[data-karaoke-upload]');if(!field||upload)return;const file=field.files[0];if(!file)return;
  const ext=file.name.split('.').pop().toLowerCase(),note=host.querySelector('[data-mr-operation]');
  if(!file.size||file.size>80*1024*1024||!['wav','flac','mp3'].includes(ext)){note.textContent='80MB 이하 WAV·FLAC·MP3 파일을 선택해 주세요.';field.value='';return;}
  clearTimeout(timer);++request;upload=new AbortController();field.disabled=true;
  try{
   note.textContent='반주 파일을 전송하고 있습니다.';
   const args=new URLSearchParams({ext,name:file.name,version:field.closest('[data-job]').dataset.job});
   const result=await uploadFile(base+'/mr?'+args,file,undefined,{signal:upload.signal});
   if(!closed)paint(result.karaoke);
  }catch(err){if(!closed){note.textContent=err.message;field.value='';field.disabled=false;schedule();}}
  finally{upload=null;}
 };
 host.onclick=async e=>{
  const check=e.target.closest('[data-mr-check]');
  if(check){check.disabled=true;try{const d=await api(base+'/mr/check','POST',{version:check.closest('[data-active-version]').dataset.activeVersion});paint(d.karaoke);}catch(error){if(!closed)host.querySelector('[data-mr-operation]').textContent=error.message;}finally{check.disabled=false;}return;}
  const button=e.target.closest('[data-mr-retry]');if(!button)return;button.disabled=true;
  try{const d=await api(base,'POST',{version:button.closest('[data-job]').dataset.job});paint(d.karaoke);}
  catch(error){if(!closed){host.querySelector('[data-mr-operation]').textContent=error.message;button.disabled=false;}}
 };
 bindPlayer();schedule();
 registerRouteCleanup(()=>{closed=true;clearTimeout(timer);upload?.abort();});
}
function studioWorkBackHTML(fromWorks){
 return fromWorks?'<a href="#profile" class="text-link">← 내 작품으로</a>':'<a href="#studio" class="text-link">← 스튜디오로</a>';
}
function trackEditHTML(t,d,fromWorks=false){
 return heading('곡 정보 수정','')+studioWorkBackHTML(fromWorks)+trackCoverFormHTML(t)+`<form id="track-edit-form" data-id="${esc(t.id)}" data-revision="${Number(t.classification_revision)||0}" class="surface upload-form track-editor">
  <section class="edit-section"><h2>곡 기본 정보</h2>${formField('곡 제목','title','text',t.title,'required maxlength="120"')}${releaseDateField(t)}
  <label class="form-field">표시할 이름<select name="artist_id"><option value="none">AI 가수 선택 안 함 · 내 활동명으로 표시</option>${d.artists.map(a=>`<option value="${esc(a.id)}" ${a.id===t.artist_id?'selected':''}>${esc(a.name)}</option>`).join('')}</select></label>
  ${musicClassificationHTML(t)}${songTagFieldHTML(t.tags)}<label class="form-field">곡 소개<textarea name="description" maxlength="4000">${esc(t.description)}</textarea></label></section>
  <section class="edit-section"><h2>제작 정보</h2>${productionCreditsFieldsHTML(t.ai_tool)}${participationFields(t.participation)}</section>
  <div class="edit-section" data-mr-region data-consent="${Number(t.karaoke_at)||0}" data-terms="${esc(t.karaoke_terms||'')}">${karaokeStatusHTML(t)}</div>
  ${lyricsEditorHTML(t)}<p class="form-error" role="alert"></p>
  <footer class="track-edit-actions"><button type="button" class="small-button" data-check-save hidden>저장 상태 확인</button><a class="small-button" href="${fromWorks?'#profile':'#studio'}">취소</a><button type="submit" class="primary-button" disabled>곡 정보 저장</button></footer></form>`;
}
function bindTrackEditor(form){
 bindStudioKaraoke(form);
 const focusMedia=e=>{const playing=e.target;if(playing!==audio){++playSerial;window.AifectAudioAds?.cancel();audio.pause();}for(const other of form.querySelectorAll('audio'))if(other!==playing)other.pause();};
 form.addEventListener('play',focusMedia,true);audio.addEventListener('play',focusMedia);
 registerRouteCleanup(()=>audio.removeEventListener('play',focusMedia));
 const submit=form.querySelector('button[type="submit"]'),check=form.querySelector('[data-check-save]'),route=location.hash,path='/api/studio/tracks/'+form.dataset.id;
 function fields(){
  const entries=[...new FormData(form)].filter(([key,value])=>typeof value==='string'&&!['lyrics_mode','lyrics_source','lyrics_language'].includes(key));
  const mode=form.elements.lyrics_mode.value;
  return JSON.stringify([entries,mode,mode==='auto'?[$('#auto-lyrics-source').value,$('#auto-lyrics-language').value]:mode==='synced'?[$('#lyrics-source').value,...[...form.querySelectorAll('#lyrics-rows input')].map(el=>el.value)]:null]);
 }
 let initial=fields();const dirty=()=>fields()!==initial;
 const update=()=>{submit.disabled=form._busy||!!form._checkSave||!!form._checkingLyrics||!dirty();};
 form._updateEditActions=update;
 form.addEventListener('input',update);form.addEventListener('change',update);form.addEventListener('click',()=>queueMicrotask(update));
 const unload=e=>{if(dirty()){e.preventDefault();e.returnValue='';}};
 window.addEventListener('beforeunload',unload);
 form._retainEditor=()=>{if(!dirty())return false;if(location.hash===route)return true;if(confirm('저장하지 않은 변경사항이 있습니다. 이 화면을 나갈까요?'))return false;history.replaceState(history.state,'',route);window.AifectRender?.syncTarget?.();return true;};
 registerRouteCleanup(()=>window.removeEventListener('beforeunload',unload));
 const send=busyForm(form,async fd=>{
  const submitted=fields();applyLyrics(fd);
  const body={...textFields(fd),expected_revision:Number(form.dataset.revision),...productionCreditPayload(fd),participation:fd.getAll('participation').join(', ')};
  let d;
  try{d=await api(path,'PUT',body,{signal:AbortSignal.timeout(30000)});}
  catch(err){
   if(err.lyricTip)showLyricTips(err.message,err.lyricTip);
   if(!err.status||err.status===408||err.status===409||err.status>=500){form._checkSave={body,submitted};check.hidden=false;}
   throw Error(studioRequestMessage(err));
  }
  form.dataset.revision=d.revision;initial=submitted;if(!form.isConnected)return;
  if(d.alignment?.state==='failed'){lyricEditor?.acceptAlignment?.(d.alignment);formError(form).textContent='곡 정보를 저장했습니다. 가사 및 싱크에서 요청 상태를 확인해 주세요.';return;}
  if(dirty()){toast('곡 정보를 저장했습니다. 방금 수정한 내용은 저장 버튼으로 반영해 주세요.');return;}
  toast('곡 정보를 저장했습니다.');await finishStudioWorkEdit(form);
 });
 check.onclick=async()=>{
  if(check.disabled||!form._checkSave)return;check.disabled=true;
  const {body,submitted}=form._checkSave,note=formError(form);
  try{
   const {profile,alignment}=await api(path,'GET',undefined,{fresh:true,signal:AbortSignal.timeout(30000)});
   if(!form.isConnected)return;
   if(profile.classification_revision===body.expected_revision)note.textContent='아직 저장된 변경이 없습니다. 입력한 내용을 확인한 뒤 다시 저장해 주세요.';
   else{
    const metadata=['title','description','tags','release_date','ai_tool','participation'].every(key=>body[key]===undefined||String(profile[key]??'')===String(body[key]).trim());
    const classification=['genres','moods'].every(key=>!body[key]||JSON.stringify(body[key])===JSON.stringify(profile[key]));
    const lyrics=body.lyrics_mode==='auto'?alignment?.source_raw===body.lyrics_source&&alignment.language===body.lyrics_language:
     !body.lyrics_mode||profile.lyrics_mode===body.lyrics_mode&&profile.lyrics===body.lyrics;
    if(profile.classification_revision!==body.expected_revision+1||!metadata||!classification||!lyrics||(body.artist_id||'none')!==(profile.artist_id||'none')){
     note.textContent='다른 변경이 확인되었습니다. 현재 입력을 보관한 뒤 새 탭에서 최신 곡 정보를 확인해 주세요.';return;
    }
    form.dataset.revision=profile.classification_revision;initial=submitted;lyricEditor?.acceptAlignment?.(alignment);
    note.textContent='요청한 내용이 이미 저장되었습니다. 그 뒤에 수정한 내용은 계속 편집할 수 있습니다.';
   }
   form._checkSave=null;check.hidden=true;
  }catch(err){note.textContent=studioRequestMessage(err);}
  finally{check.disabled=false;update();lyricEditor?.refreshAlignment?.();}
 };
 form.onsubmit=async e=>{e.preventDefault();if(submit.disabled||form._checkingLyrics||form._checkSave||!dirty())return;await send(e);if(form.isConnected){update();lyricEditor?.refreshAlignment?.();}};
}
function bindImageInputs(root=document){
 root.querySelectorAll('[data-image-input]').forEach(input=>{
  if(input.dataset.bound)return;input.dataset.bound='true';
  const box=input.closest('.image-field'),preview=box.querySelector('.image-preview'),status=box.querySelector('.image-selection'),reset=box.querySelector('[data-reset-image]');preview.dataset.saved=preview.innerHTML;let url='';
  if(box.querySelector('[data-edit-cover]')){bindAlbumCover(input,box,preview,status,reset);return;}
  input.onchange=async()=>{if(url)URL.revokeObjectURL(url);status.textContent='';input.setCustomValidity('');const file=input.files[0];if(!file){preview.innerHTML=preview.dataset.saved;reset.hidden=true;return;}
   try{await validateImage(file);if(input.files[0]!==file)return;url=URL.createObjectURL(file);preview.innerHTML='';const img=document.createElement('img');img.src=url;img.alt='선택한 이미지 미리보기';preview.append(img);status.textContent=file.name;reset.hidden=false;}
   catch(e){if(input.files[0]!==file)return;input.setCustomValidity(e.message);input.reportValidity();status.textContent=e.message;preview.innerHTML=preview.dataset.saved;reset.hidden=false;}
  };reset.onclick=()=>{input.value='';input.onchange();};
 });
}
let lastAlbumCover=null;
function bindAlbumCover(input,box,preview,status,reset){
 const edit=box.querySelector('[data-edit-cover]'),form=input.form;
 let savedURL=preview.querySelector('img')?.getAttribute('src')||'',selected=input.files[0],url='',controller;
 const restoreFiles=()=>{const transfer=new DataTransfer();if(selected)transfer.items.add(selected);input.files=transfer.files;};
 function paint(){
  if(url)URL.revokeObjectURL(url);url='';
  if(selected){url=URL.createObjectURL(selected);const img=new Image();img.src=url;img.alt='선택한 커버 이미지 미리보기';preview.replaceChildren(img);}
  else preview.innerHTML=preview.dataset.saved;
  status.textContent=selected?(albumCoverEdits.get(selected)?.original.name||selected.name):'';
  edit.hidden=!selected&&!savedURL;reset.hidden=!selected;
  preview.setAttribute('aria-label',edit.hidden?'커버 이미지 선택':'커버 이미지 편집');
 }
 async function open(file,opener){
  controller?.abort();controller=new AbortController();const {signal}=controller;
  status.textContent='커버 이미지를 열고 있습니다.';
  try{
   if(!file&&lastAlbumCover?.url===savedURL)file=lastAlbumCover.file;
   if(!file){
    const response=await fetch(savedURL,{signal});
    if(!response.ok)throw Error('저장된 커버 이미지를 불러오지 못했습니다. 연결을 확인하거나 다른 사진을 선택해 주세요.');
    const blob=await response.blob();file=new File([blob],'앨범 커버',{type:blob.type});
   }
   const result=await cropPhotoEditor(file,{album:true,signal});
   if(signal.aborted||!input.isConnected)return;
   selected=result;restoreFiles();input.setCustomValidity('');paint();
  }catch(error){
   if(signal.aborted||!input.isConnected)return;
   paint();if(error.name!=='AbortError')status.textContent=error.message||'이미지를 열지 못했습니다. 다른 사진을 선택해 주세요.';
  }finally{if(!signal.aborted&&opener.isConnected)opener.focus({preventScroll:true});}
 }
 input.onchange=()=>{const picked=input.files[0];restoreFiles();if(picked)void open(picked,input);};
 preview.onclick=()=>{if(edit.hidden)input.click();else void open(selected,preview);};
 edit.onclick=()=>void open(selected,edit);
 reset.onclick=()=>{controller?.abort();selected=null;restoreFiles();paint();input.focus();};
 form._rememberAlbumCover=(file,id,version)=>{
  if(!version||!albumCoverEdits.has(file))return;
  const src=`/media/${id}/cover?v=${version}`;lastAlbumCover={url:src,file};
  if(form.id!=='track-cover-form')return;
  const img=new Image();img.src=src;img.alt='저장된 앨범 커버';preview.dataset.saved=img.outerHTML;savedURL=src;
  if(selected===file){selected=null;restoreFiles();}paint();if(!selected)status.textContent='저장된 앨범 커버';
 };
 registerRouteCleanup(()=>{controller?.abort();if(url)URL.revokeObjectURL(url);});
 paint();
}
function workPhotoField(src,custom=false){
 return `<fieldset class="work-photo"><legend>작품 커버사진</legend><img class="work-photo-preview" src="${esc(src)}" data-saved-src="${esc(src)}" alt="현재 작품 커버사진"><div class="work-photo-actions">
 <button type="button" class="small-button" data-pick-photo>커버사진 변경</button><input hidden type="file" name="cover" accept="image/jpeg,image/png,image/webp">
 <button type="button" class="small-button" data-cancel-photo hidden>선택 취소</button>
 ${custom?'<button type="button" class="small-button" data-inherit-photo>원곡 커버로 되돌리기</button>':''}
 <small class="field-help">JPG · PNG · WebP · 최대 5MB</small><span role="status" class="work-photo-status"></span></div></fieldset>`;
}
function bindWorkPhoto(form,session,options={}){
 const field=form?.querySelector('.work-photo');if(!field)return;
 const input=field.querySelector('input'),img=field.querySelector('img'),cancel=field.querySelector('[data-cancel-photo]'),status=field.querySelector('[role=status]');
 let preview=null,observer=null,revision=0;
 const release=()=>{if(preview)URL.revokeObjectURL(preview);preview=null;observer?.disconnect();observer=null;};
 const pick=file=>{
  release();
  form._photo=file;cancel.hidden=!file;status.textContent=file?.name||'';
  const source=file||session?.inheritedCoverFile;
  if(source){
   preview=URL.createObjectURL(source);
   observer=new MutationObserver(()=>{if(!field.isConnected)release();});
   observer.observe(document.querySelector('#main')||document.body,{childList:true,subtree:true});
  }
  const src=preview||img.dataset.savedSrc;
  img.src=src;options.onPhoto?.(src);
 };
 const changed=file=>{pick(file);options.onChange?.();if(session){session.coverFile=file;queueSingDraft(session);}};
 const cancelSelection=()=>{revision++;input.value='';changed(null);};
 field.querySelector('[data-pick-photo]').onclick=()=>{if(!form._busy)input.click();};
 cancel.onclick=()=>{if(!form._busy)cancelSelection();};
 input.onchange=async()=>{
  if(form._busy)return;
  const file=input.files[0];if(!file)return;
  input.value='';
  const attempt=++revision;
  if(!file.size||file.size>5*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type)){
   status.textContent='5MB 이하의 JPG·PNG·WebP 이미지를 선택해 주세요.';return;
  }
  status.textContent='커버사진을 확인하고 있습니다.';
  const pending=optimizeUploadImage(file,{allowFallback:true});
  form._photoPending=pending;
  try{
   await pending;
   if(form.isConnected&&attempt===revision)changed(file);
  }catch(error){if(form.isConnected&&attempt===revision)status.textContent=error.message;}
  finally{if(form._photoPending===pending)form._photoPending=null;}
 };
 form._paintInheritedPhoto=()=>{if(!form._photo)pick(null);};
 form._clearWorkPhoto=cancelSelection;
 if(session?.coverFile||session?.inheritedCoverFile||options.selectedFile)pick(session?.coverFile||options.selectedFile||null);
}
function applyWorkPhoto(profile){
 const update=t=>{if(t?.id===profile.id)Object.assign(t,{artwork_id:profile.artwork_id,cover_version:profile.cover_version,has_cover:profile.has_cover,work_cover_version:profile.work_cover_version,work_has_cover:profile.work_has_cover,listening_template:profile.listening_template,scene_photos:profile.scene_photos,description:profile.description,release_date:profile.release_date});};
 update(trackMap.get(profile.id));update(current);library.likes.forEach(update);
 if(current?.id===profile.id){const art=$('#now-playing .mini-cover');if(art)art.outerHTML=cover(current,'mini-cover');window.dispatchEvent(new Event('aifect-artwork-change'));}
}
function bindCoverListeningEdit(form){
 const url='/api/studio/tracks/'+encodeURIComponent(form.dataset.id);
 const photo=form.querySelector('.work-photo-preview').dataset.savedSrc;
 bindListeningEditor(form,{template:form.dataset.listeningTemplate,photos:JSON.parse(form.dataset.scenePhotos||'[]'),photo});
 form.onsubmit=busyForm(form,async fd=>{
  if(form._photoPending)throw new Error('커버사진을 확인하고 있습니다. 잠시 뒤 다시 저장해 주세요.');
  const photos=form._scenesChanged?await form._scenePayload():undefined;
  const version=form._photo?await stageWorkPhoto(url+'/image',form._photo):undefined;
  await api(url,'PUT',{description:fd.get('description')||'',release_date:fd.get('release_date')||'',listening_template:form._listeningTemplate,scene_photos:photos,work_photo_version:version});
  const {profile}=await api(url,'GET',undefined,{fresh:true});
  applyWorkPhoto(profile);
  toast('커버곡 정보를 저장했습니다.');
  await finishStudioWorkEdit(form);
 });
 const reset=form.querySelector('[data-inherit-photo]');
 if(reset)reset.onclick=busyForm(form,async()=>{
  await api(url+'/image','DELETE');
  const {profile}=await api(url,'GET',undefined,{fresh:true});
  applyWorkPhoto(profile);
  form.querySelector('.work-photo-preview').dataset.savedSrc=trackArtworkPath(profile);
  form._clearWorkPhoto();
  reset.remove();
  toast('원곡 커버로 되돌렸습니다.');
 });
}
function coverListeningFields(track,template=track.listening_template,{canReset=false,playable=false,duration=0,...editor}={}){
 const photo=trackArtworkPath(track);
 return listeningEditorHTML(template,photo,workPhotoField(photo,canReset),duration,playable,editor);
}
function trackCoverFormHTML(t){
 return `<form id="track-cover-form" data-id="${esc(t.id)}" class="surface upload-form track-cover-editor"><h2>앨범 커버 변경</h2>${imageField('새 앨범 커버 선택','image',t.has_cover?`/media/${t.id}/cover?v=${t.cover_version||'original'}`:'',{album:true})}<button type="submit" class="primary-button">앨범 커버 저장</button><p class="field-help">이미지를 편집한 뒤 앨범 커버를 저장해 주세요.</p><div class="upload-progress" hidden><progress aria-label="커버 전송 진행률" max="100" value="0"></progress><p role="status" aria-live="polite"></p></div><p class="form-error" role="alert"></p></form>`;
}
function bindTrackCoverForm(){
 const form=$('#track-cover-form');if(!form)return;
 bindUploadForm(form,async fd=>{
  const file=fd.get('image');if(!file?.size)throw new Error('새 앨범 커버 사진을 먼저 선택해 주세요.');
  await validateImage(file);uploadStage(form,'앨범 커버를 저장하고 있습니다.');
  const saved=await uploadFile(`/api/studio/tracks/${form.dataset.id}/image`,file,p=>uploadStage(form,'앨범 커버를 저장하고 있습니다.',p),{allowFallback:true});
  // Read the new version so cached old artwork is never reused after saving.
  const {profile}=await api(`/api/studio/tracks/${form.dataset.id}`,'GET',undefined,{fresh:true});
  if(typeof markMyWorkChanged==='function')markMyWorkChanged('track:'+profile.id);
  const cached=trackMap.get(profile.id);if(cached)Object.assign(cached,{artwork_id:profile.artwork_id,has_cover:profile.has_cover,cover_version:profile.cover_version,work_has_cover:profile.work_has_cover,work_cover_version:profile.work_cover_version});
  if(saved?.version===profile.cover_version)form._rememberAlbumCover(file,profile.id,profile.cover_version);
  if(current?.id===profile.id){Object.assign(current,{artwork_id:profile.artwork_id,has_cover:profile.has_cover,cover_version:profile.cover_version,work_has_cover:profile.work_has_cover,work_cover_version:profile.work_cover_version});const art=$('#now-playing .mini-cover');if(art)art.outerHTML=cover(current,'mini-cover');}
  uploadStage(form,'앨범 커버를 저장했습니다.',100,'done');toast('앨범 커버를 저장했습니다.');
 });
}
async function validateImage(file){if(!file?.size)return;if(file.size>5*1024*1024)throw new Error('이미지는 5MB 이하로 업로드해 주세요.');if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('JPG·PNG·WebP 이미지를 선택해 주세요.');const bitmap=await decodeUploadImage(file);const ok=bitmap.width>0&&bitmap.height>0;bitmap.close();if(!ok)throw new Error('올바른 이미지 파일을 선택해 주세요.');}
function textFields(fd){const fields=Object.fromEntries([...fd].filter(([,v])=>typeof v==='string'));if(fd.has('classification_fields')){fields.genres=fd.getAll('genres');fields.moods=fd.getAll('moods');fields.genre=fields.genres[0]||'분석 대기';}return fields;}
function finishStudioWorkEdit(form){
 if(typeof markMyWorkChanged==='function')markMyWorkChanged('track:'+form.dataset.id);
 if(!form.isConnected)return;
 if(new URLSearchParams(location.hash.split('?')[1]||'').get('from')==='works'){location.hash='profile';return;}
 return render();
}
function bindStudioForms(){
 bindDiamondForms();
 const coverUpload=$('#cover-upload-form'),preview=coverUpload?.querySelector('.work-photo-preview');
 if(preview)bindListeningEditor(coverUpload,{template:AifectListening.defaultListeningTemplate,photo:preview.dataset.savedSrc});
 const uploadForm=$('#upload-form');
 const remembered=uploadForm&&uploadFormDraft?.owner===me?.id?uploadFormDraft:null;
 if(uploadForm){
  uploadForm.dataset.owner=me.id;
  bindUploadGenres(uploadForm,remembered?.genres);
  const qa=$('[data-upload-qa]');qa.onclick=()=>dialog(uploadQaHTML());
  const guide=$('[data-upload-guide]');guide.onclick=()=>openUploadGuide(guide);
  const select=$('#upload-artist'),fields=$('#upload-artist-fields'),profileDrafts=new Map();
  let selected=select.value;
  select.onchange=()=>{
   profileDrafts.set(selected,[...fields.childNodes]);selected=select.value;
   if(profileDrafts.has(selected))fields.replaceChildren(...profileDrafts.get(selected));
   else fields.innerHTML=selected==='none'?'':artistUploadFields(studioData.artists.find(a=>a.id===selected));
   bindImageInputs(fields);
  };
  if(remembered){
   select.value=remembered.artist;
   if(select.value!==remembered.artist)select.value='none';
   if(select.value!=='none')select.onchange();
   if(select.value===remembered.artist)restoreUploadForm(uploadForm,remembered);
   uploadFormDraft=null;
  }
 }
 bindImageInputs();bindLyricsEditor();bindUploadBackingTrack(uploadForm);bindTrackCoverForm();bindProductionCredits();bindSongTagSuggestions();
 if(remembered){
  const rows=uploadForm.querySelectorAll('#lyrics-rows input');
  if(rows.length===remembered.directRows.length)rows.forEach((field,index)=>{field.value=remembered.directRows[index];});
  if(lyricEditor)lyricEditor.dirty=!!remembered.dirty;
  for(const field of uploadForm.querySelectorAll('input[name="audio"],[data-image-input]'))if(field.files.length&&!field.closest('.album-cover-field'))field.dispatchEvent(new Event('change',{bubbles:true}));
 }

 const payout=$('#payout-form');if(payout)payout.onsubmit=busyForm(payout,async fd=>{await api('/api/studio/payout-account','PUT',{holder:fd.get('holder'),bank:fd.get('bank'),account:fd.get('account'),resident_number:fd.get('resident_number'),consent:fd.has('consent')});toast('정산 정보를 저장했습니다.');await render();});
 const coverEdit=$('#cover-edit-form');if(coverEdit)bindCoverListeningEdit(coverEdit);
 document.querySelectorAll('.artist-form').forEach(form=>{form.onsubmit=busyForm(form,async fd=>{await validateImage(fd.get('image'));await api(`/api/studio/artists/${form.dataset.id}`,'PUT',textFields(fd));if(fd.get('image')?.size)await uploadFile(`/api/studio/artists/${form.dataset.id}/image`,fd.get('image'));toast('AI 아티스트 사진과 소개를 저장했습니다.');await render();});});
 const track=$('#track-edit-form');if(track)bindTrackEditor(track);
}
function coverUploadHTML(o){return heading('커버곡 올리기','원곡자가 허락한 곡을 내 목소리로 들려 주세요.')+`<div class="upload-layout"><form id="cover-upload-form" class="surface upload-form" data-original="${o.id}"><div class="cover-original">${cover(o,'mini-cover')}<div><span class="eyebrow">원곡</span><strong>${esc(o.title)}</strong><p>${trackNickname(o)} · ${trackNickname(o,'producer')}</p></div></div>${o.accepts_covers?`<label class="file-zone">${icon('upload')}<strong>커버 녹음 파일 선택</strong><span>WAV · FLAC · MP3 / 최대 80MB</span><input name="audio" type="file" accept=".wav,.flac,.mp3" required aria-label="커버 녹음 파일 선택"></label><fieldset class="sing-mix-group"><legend>공개 종류</legend><label class="form-field">솔로 커버 · 듀엣 참여 모집<select name="cover_kind" required><option value="">공개할 종류를 선택해 주세요</option><option value="solo">솔로 커버 · 내 녹음으로 완성</option><option value="duet">듀엣 참여 모집 · 다른 사람이 이어 부르기</option></select></label><p class="field-help">듀엣은 내 파트를 먼저 올린 뒤 다른 사람이 이어 불러 완성합니다. 반주는 곡 끝까지 포함해 주세요.</p><label class="checkbox-line"><input name="duet_consent" type="checkbox">다른 사람이 이 녹음에 목소리를 더하는 것에 동의합니다. (듀엣 필수)</label></fieldset>${coverListeningFields(o,AifectListening.defaultListeningTemplate)}<label class="form-field">한마디 (선택)<textarea name="description" maxlength="1000" placeholder="어떤 마음으로 불렀는지 들려 주세요."></textarea></label><label class="checkbox-line rights-check"><input name="own_voice" type="checkbox" required> <span>제가 직접 부른 녹음입니다. 다른 사람의 목소리나 AI 음성 복제가 아닙니다.</span></label><label class="checkbox-line rights-check"><input name="rights" type="checkbox" required> <span>이 녹음을 AIFECT에 공개할 권리가 있고, 원곡 정보와 함께 공개되는 데 동의합니다.</span></label><button class="primary-button">커버곡 올리기 ${icon('upload')}</button><div class="upload-progress" hidden><progress aria-label="파일 전송 진행률" max="100" value="0"></progress><p role="status" aria-live="polite"></p><small>전송이 끝날 때까지 이 화면을 유지해 주세요.</small></div><p class="form-error" role="alert"></p>`:'<p class="empty-note">원곡자가 노래방 · 커버를 허락하지 않은 곡이라 커버를 올릴 수 없습니다.</p>'}</form><aside class="surface upload-guide"><span class="eyebrow">COVER</span><h2>원곡을<br>내 목소리로.</h2><p>커버곡은 횟수 제한 없이 올릴 수 있습니다. 무료회원은 업로드 완료 후 광고가 표시될 수 있습니다.</p><p>커버곡은 원곡 페이지의 커버곡 목록과 내 프로필의 커버곡 탭에 함께 표시됩니다.</p><p>원곡이 비공개로 바뀌면 커버곡도 함께 비공개가 됩니다.</p></aside></div>`;}
function coverEditHTML(t,fromWorks=false){
 const original='<a class="listening-original text-link" href="#song/'+esc(t.original_id)+'">원곡 「'+esc(t.original_title||t.title)+'」 보기 '+icon('chevron',14)+'</a>';
 const fields='<div class="listening-date">'+releaseDateField(t)+'</div><label class="form-field">한마디<textarea name="description" rows="3" maxlength="1000">'+esc(t.description||'')+'</textarea></label>';
 return '<article class="listening-edit-page"><header class="listening-edit-heading">'+studioWorkBackHTML(true)+
  '<h1>커버곡 수정</h1><p>커버사진과 감상 화면, 발매일과 한마디를 수정할 수 있습니다.</p></header>'+
  '<form id="cover-edit-form" data-id="'+esc(t.id)+'" data-scene-photos="'+esc(JSON.stringify(t.scene_photos||[]))+'" data-listening-template="'+esc(t.listening_template||'')+'" class="surface upload-form">'+
  coverListeningFields(t,t.listening_template,{canReset:!!t.work_has_cover,playable:t.status==='published',duration:t.duration,previewTitle:true,afterPreview:original,fields})+
  '<footer class="listening-edit-footer">'+(fromWorks?'':'<a class="text-link" href="#studio">스튜디오로</a>')+'<button type="submit" class="primary-button">저장</button></footer><p class="form-error" role="alert"></p></form></article>';
}
function earningsOverviewHTML(e){
 const a=e.activity||{},original=Number(a.original_streams)||0,covers=Number(a.cover_streams)||0,total=original+covers,share=total?original/total*100:0;
 const schedule=e.current_schedule||AifectGifts.earningsSchedule(e.current_month);
 return `<section class="surface payout-overview" aria-labelledby="payout-overview-title"><div class="payout-activity"><h2 id="payout-overview-title">누적 스트리밍</h2><div class="payout-donut ${total?'':'is-empty'}" style="--original-share:${share}%" role="img" aria-label="총 ${number(total)}회, 원곡 ${number(original)}회, 커버곡 ${number(covers)}회"><div><strong>${number(total)}</strong><span>스트리밍</span></div></div><ul class="payout-legend"><li><i class="original"></i>원곡 <strong>${number(original)}회</strong></li><li><i class="cover"></i>커버곡 <strong>${number(covers)}회</strong></li></ul></div><div class="payout-summary"><p class="payout-period">전체 기간 · 실제 집계</p><dl class="payout-counts"><div><dt>선물 예상 다이아</dt><dd>${diamondNumber((e.breakdown?.estimated_earnings_krw||0)/100)} <span><span class="diamond-emoji" aria-label="다이아">💎</span></span></dd></div><div><dt>스트리밍 수</dt><dd>${number(total)} <span>회</span></dd></div></dl><div class="payout-schedule"><h3>매월 5일, 전월 정산 다이아를 확인하세요</h3><p>확정된 다이아는 골드 전환 또는 현금 정산을 신청할 수 있습니다. 25일까지 신청하면 같은 달 25일, 이후 신청하면 다음 달 25일 지급 예정입니다.</p><small>${esc(e.current_month)} 수익 · ${esc(schedule.available_on)} 공개 · 운영자 마감 후 다이아 확정</small></div><p class="field-help">스트리밍 수는 내 원곡·커버곡의 유효 재생을 집계합니다.</p></div></section>`;
}
function earningsHTML(e){const label={accruing:'적립 중',payable:'정산 예정',carried:'다음 달로 이월',settled:'다이아 확정',pending_review:'마감 검토 중'},s=e.splits,p=e.payout;
 const statementStatus=st=>st.status==='paid'?`지급 완료 · ${new Date(st.paid_at*1000).toLocaleDateString('ko-KR')}`:st.status==='held'?'정산 정보 등록 후 지급':`지급 예정 · ${st.due_on}`;
 const history=diamondHistoryHTML(e.diamonds);
 return '<div class="payout-management">'+diamondWalletHTML(e.diamonds)+earningsOverviewHTML(e)+`<section class="surface earnings payout-months" aria-labelledby="payout-months-title"><header class="payout-card-heading"><h2 id="payout-months-title">월별 예상 수익</h2></header><p class="field-help">월별 예상 수익은 다음 달 5일부터 확인할 수 있습니다. 마감 전 예상 수익은 아직 사용할 수 없는 다이아입니다.</p>${e.months.length?`<div class="table-scroll" tabindex="0" role="region" aria-label="월별 예상 수익 표 · 좌우로 스크롤"><table class="earnings-table"><thead><tr><th>기간</th><th>커버 가창</th><th>원곡</th><th>합계</th><th>상태</th></tr></thead><tbody>${e.months.map(m=>{const available=m.earnings_available===true;return `<tr><td>${esc(m.month)}</td>${available?`<td>${diamondNumber(m.singer_krw/100)} <span class="diamond-emoji" aria-label="다이아">💎</span></td><td>${diamondNumber(m.creator_krw/100)} <span class="diamond-emoji" aria-label="다이아">💎</span></td><td>${diamondNumber(m.total_krw/100)} <span class="diamond-emoji" aria-label="다이아">💎</span></td><td>${label[m.status]}${m.status==='payable'?` · ${esc(m.payout_on)} · ${number(m.payable_krw)}원`:''}</td>`:`<td colspan="3" class="payout-pending">${esc(m.available_on)}에 확인할 수 있습니다</td><td>집계 중 · 마감 후 다이아 확정</td>`}</tr>`;}).join('')}</tbody></table></div>`:'<p class="empty-note">아직 집계된 선물 수익이 없습니다.</p>'}<details class="payout-rules"><summary>수익 배분 · 파트너 · 다이아 안내</summary>${AifectGifts.settlementPolicyHTML()}</details></section>`
 +(history?`<section class="payout-history-panel" aria-label="다이아 내역">${history}</section>`:'')
 +(p.statements.length?`<section class="surface earnings payout-statements" aria-labelledby="payout-statements-title"><header class="payout-card-heading"><h2 id="payout-statements-title">정산 내역</h2></header><div class="table-scroll" tabindex="0" role="region" aria-label="정산 내역 표 · 좌우로 스크롤"><table class="earnings-table"><thead><tr><th>정산 기간</th><th>수익</th><th>원천징수</th><th>지급액</th><th>상태</th></tr></thead><tbody>${p.statements.map(st=>`<tr><td>${st.from_month===st.period?st.period:`${st.from_month} ~ ${st.period}`}</td><td>${number(st.gross_krw)}원</td><td>${number(st.income_tax_krw+st.local_tax_krw)}원</td><td>${number(st.net_krw)}원</td><td>${statementStatus(st)}</td></tr>`).join('')}</tbody></table></div></section>`:'')
 +`<section class="surface earnings payout-account" aria-labelledby="payout-account-title"><header class="payout-card-heading"><h2 id="payout-account-title">정산 정보</h2></header>${p.account?`<dl class="payout-account-summary"><div><dt>정산 계좌</dt><dd><strong>${esc(p.account.bank)} ${esc(p.account.account)}</strong></dd></div><div><dt>예금주</dt><dd>${esc(p.account.holder)}</dd></div><div><dt>주민등록번호</dt><dd>${esc(p.account.resident)}</dd></div></dl>`:''}${p.can_register||p.account?`<details ${p.account?'':'open'}><summary>${p.account?'정산 정보 수정':'정산 정보 등록'}</summary><form id="payout-form" class="upload-form"><div class="payout-account-fields">${formField('예금주 (실명)','holder','text','','required maxlength="40" autocomplete="name"')}<label class="form-field">은행<select name="bank" required><option value="">선택</option>${p.banks.map(b=>`<option>${esc(b)}</option>`).join('')}</select></label>${formField('계좌번호','account','text','','required inputmode="numeric" autocomplete="off" placeholder="숫자만 입력"')}${formField('주민등록번호 (원천징수용)','resident_number','password','','required inputmode="numeric" autocomplete="off" placeholder="13자리"')}</div><label class="checkbox-line rights-check"><input name="consent" type="checkbox" required> <span>예금주 실명, 은행, 계좌번호, 주민등록번호를 선물 수익 지급과 원천징수 · 지급명세서 제출을 위해 처리하는 데 동의합니다. 계좌번호와 주민등록번호는 암호화해 보관합니다. <a href="/privacy" target="_blank" rel="noopener">개인정보처리방침</a></span></label><button class="primary-button">정산 정보 저장</button><p class="form-error" role="alert"></p></form></details>`:'<p class="empty-note">골드 선물 수익이 생기거나 스트리밍 수익이 확정되면 정산 정보를 등록할 수 있습니다.</p>'}<p class="field-help">개인 창작자 기준으로 사업소득세 3% · 지방소득세 0.3%를 원천징수합니다(소득세 1,000원 미만은 제외). 사업자로 정산받으려면 고객센터로 문의해 주세요.</p></section></div>`;}
function adminHTML(d){const status={scheduled:'지급 예정',held:'계좌 미등록',paid:'지급 완료'};
 return heading('정산 관리','월 수익을 다이아로 확정하고 신청한 지급 결과를 기록합니다.')+'<a class="small-button" href="#admin/partners">파트너 검증 · 스트리밍 · 다이아 관리</a>'+`<section class="surface earnings"><p>미지급 정산서 ${number(d.unpaid.n)}건 · ${number(d.unpaid.krw)}원</p>${d.closable?`<p class="field-help">${d.closable}을 마감하면 검증된 선물 수익이 다이아로 확정됩니다. 이용자는 확정 다이아를 골드로 전환하거나 현금 정산을 신청할 수 있습니다.</p><button class="primary-button" data-close-period="${d.closable}">${d.closable} 마감하기</button>`:'<p class="field-help">마감할 수 있는 달이 없습니다. 끝난 달만 마감할 수 있습니다.</p>'}</section>`
 +(d.periods.length?`<div class="tabs">${d.periods.map(p=>`<a class="tab ${p.period===d.period?'active':''}" href="#admin/${p.period}">${p.period}</a>`).join('')}</div>`:'')
 +(d.statements.length?`<div class="surface earnings"><div class="table-scroll"><table class="earnings-table"><thead><tr><th>프로필</th><th>이메일</th><th>기간</th><th>수익</th><th>원천징수</th><th>지급액</th><th>계좌</th><th>상태</th><th></th></tr></thead><tbody>${d.statements.map(st=>`<tr><td>${esc(st.profile)}</td><td>${esc(st.email)}</td><td>${st.from_month===st.period?st.period:`${st.from_month} ~ ${st.period}`}</td><td>${number(st.gross_krw)}원</td><td>${number(st.income_tax_krw+st.local_tax_krw)}원</td><td>${number(st.net_krw)}원</td><td>${st.account_snapshot?esc(st.account_snapshot):st.bank?`${esc(st.bank)} ****${esc(st.account_last4)} ${esc(st.holder)}`:'-'}</td><td>${status[st.status]}${st.paid_ref?` · ${esc(st.paid_ref)}`:''}</td><td class="inline-actions">${st.bank?`<button class="small-button" data-reveal-payout="${st.id}">계좌 보기</button>`:''}${st.status==='scheduled'?`<button class="small-button" data-pay-statement="${st.id}">지급 완료</button>`:''}</td></tr>`).join('')}</tbody></table></div></div>`:`<p class="surface empty-note">${d.period?'이 달에는 정산서가 없습니다.':'아직 마감한 달이 없습니다.'}</p>`);}

function releaseDateField(t){return formField('발매일','release_date','date',t.release_date||trackDefaultReleaseDate(t),'min="1900-01-01" max="2199-12-31"')+'<small class="field-help">기본값은 업로드 날짜입니다. 발매일을 바꿔도 업로드 기록은 유지됩니다.</small>'; }
function trackDefaultReleaseDate(t){const d=new Date(Number(t.created)*1000+9*3600000);return Number.isFinite(d.getTime())?d.toISOString().slice(0,10):'';}
