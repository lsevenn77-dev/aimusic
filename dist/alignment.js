function cleanAutoLyricsInput(){
 const input=$('#auto-lyrics-source');if(!input)return;
 const {removed,lines}=AifectAlignment.cleanLyricSections(input.value),note=$('#lyrics-cleanup-note'),count=$('#auto-lyric-count');
 if(note){note.hidden=!removed;note.textContent=removed?'싱크 계산에서 구간 설명 '+removed+'개를 제외합니다.':'';}
 if(count)count.textContent='원문 '+input.value.length.toLocaleString()+' / 6,000자 · 실제 가사 '+lines.length+' / 200줄';
}
function alignmentEditorHTML(t={},visible=false){
 const job=t.alignment;
 let original=job?.source_raw||job?.source_text||'';
 if(!original&&t.lyrics){try{original=AifectLyrics.parseLrc(t.lyrics).map(c=>c.text).filter(Boolean).join('\n');}catch{original=t.lyrics;}}
 return `<div id="auto-lyrics-editor" data-track="${t.id||''}" data-job="${esc(JSON.stringify(job||null))}" ${visible?'':'hidden'}>
  <label class="form-field upload-lyrics-language">가사 언어<select id="auto-lyrics-language" name="lyrics_language">${Object.entries(AifectAlignment.LYRIC_LANGUAGES).map(([code,name])=>`<option value="${code}" ${(job?.language||'ko')===code?'selected':''}>${name}</option>`).join('')}</select></label>
  <div class="auto-lyrics-heading"><label for="auto-lyrics-source">가사 입력</label><button type="button" class="small-button" id="auto-lyrics-pick" title="UTF-8 TXT · 최대 64KB">TXT 파일 불러오기</button></div>
  <input type="file" id="auto-lyrics-file" accept=".txt,text/plain" hidden>
  <span id="auto-lyrics-filename" class="field-help" role="status" hidden></span>
  ${t.id?'':'<p id="auto-lyric-required" class="field-help">이 방식은 가사 입력이 필요해요.</p>'}
  <textarea id="auto-lyrics-source" rows="12" aria-describedby="${t.id?'':'auto-lyric-required '}auto-lyrics-limit auto-lyric-count lyrics-cleanup-note alignment-error" name="lyrics_source" maxlength="6000" placeholder="실제로 부르는 가사를 곡 순서대로 한 줄씩 입력해 주세요.">${esc(original)}</textarea>
  <small id="auto-lyrics-limit" class="field-help">한 줄에 최대 300자까지 입력해 주세요. 빈 줄과 [구간 설명]은 싱크 계산에서 제외됩니다. TXT는 UTF-8, 최대 64KB입니다.</small>
  <output id="auto-lyric-count" class="field-help"></output><p id="lyrics-cleanup-note" class="lyrics-cleanup-note" role="status" hidden></p>
  ${t.id?'<div class="inline-actions"><button type="button" class="small-button" id="align-lyrics">자동 싱크 만들기</button><button type="button" class="small-button" id="check-alignment" hidden>상태 확인</button></div><p id="alignment-request-note" class="field-help" role="status"></p>':'<p class="auto-lyrics-note">음원 변환이 끝나면 자동 싱크가 적용됩니다. 스튜디오에서 결과를 확인하고 수정할 수 있습니다.</p>'}
  <div id="alignment-status" class="alignment-status" role="status"></div><p id="alignment-error" class="form-error" role="alert"></p>
 </div>`;
}
function bindAlignmentEditor(){
 const root=$('#auto-lyrics-editor');if(!root)return;const state=lyricEditor,source=$('#auto-lyrics-source'),language=$('#auto-lyrics-language'),error=$('#alignment-error');
 if(root.dataset.track&&language?.closest?.('label')){const mode=$('#lyrics-mode').closest('label');const fields=document.createElement('div');fields.className='lyric-method-fields';mode.before(fields);fields.append(mode,language.closest('label'));}
 let job=JSON.parse(root.dataset.job||'null');root.removeAttribute('data-job');
 const button=$('#align-lyrics'),check=$('#check-alignment'),notice=$('#alignment-request-note'),form=root.closest?.('form');
 const path='/api/studio/tracks/'+root.dataset.track+'/lyrics/align';
 let posting=false,checking=false,pending=null,readVersion=0,lastState='',requestNote='';
 const active=()=>['queued','processing'].includes(job?.state);
 const valid=()=>root.isConnected&&lyricEditor===state;
 const unchanged=()=>{try{return job?.source_text===AifectAlignment.plainLyrics(source.value)&&job.language===language.value;}catch{return false;}};
 const paint=()=>{
  if(!valid())return;const status=$('#alignment-status');
  if(button){button.disabled=posting||checking||!!pending||!!form?._busy||!!form?._checkSave||(active()&&unchanged());button.textContent=job?.state==='failed'?'싱크 다시 시도':job?.state==='applied'?'싱크 다시 생성':'자동 싱크 만들기';}
  if(check){check.hidden=!requestNote&&!pending&&!active()&&job?.state!=='failed';check.disabled=posting||checking;}
  if(notice)notice.textContent=requestNote;
  const failure=job?.error&&!job.error.startsWith('자동으로 시간을 맞추지 못했습니다.')?job.error:'자동 싱크를 완료하지 못했습니다. 정확한 원인을 확인할 수 없습니다. 입력한 가사와 언어를 확인한 뒤 다시 시도해 주세요.';
  const key=job?.id+'/'+job?.state;
  if(key!==lastState){
   if(job?.state==='failed')showLyricTips(failure);
   else if(job&&$('#lyric-retry-tips'))$('#lyric-retry-tips').hidden=true;
   lastState=key;
  }
  const text={queued:'자동 싱크가 대기 중입니다. 화면을 닫아도 계속 진행됩니다.',processing:'음원과 가사를 맞추고 있습니다. 완성되면 재생 가사에 자동으로 적용됩니다.',ready:'자동 싱크가 완성되었습니다. 미리 듣고 확인한 뒤 곡 정보를 저장해 주세요.',applied:'자동 싱크 가사가 적용되었습니다. 필요하면 미리 듣고 수정할 수 있습니다.',failed:failure};
  status.innerHTML=job?`${!unchanged()?'<p>가사 또는 언어를 변경했습니다. 싱크를 갱신해 주세요.</p>':''}<strong>${esc(text[job.state]||'')}</strong>${job.state==='ready'?`<p>${job.needs_attention?'맞추기 어려운 구간이 있습니다. ':' '}후렴과 간주 전후의 시간을 확인해 주세요.</p><button type="button" class="primary-button" id="load-aligned-lyrics" ${unchanged()?'':'disabled'}>결과 불러오기 · 미리 듣기</button>${unchanged()?'':'<p>입력한 가사가 바뀌었습니다. 새 가사로 자동 싱크를 만들어 주세요.</p>'}`:''}`:'';
  if($('#load-aligned-lyrics'))$('#load-aligned-lyrics').onclick=()=>{if(!unchanged())return;$('#lyrics-source').value=job.result_lrc;state.loadedJobId=job.id;state.dirty=true;state.build();$('#lyrics-mode').value='synced';$('#lyrics-mode').dispatchEvent(new Event('change',{bubbles:true}));$('#lyrics-editor-error').textContent='자동 결과를 불러왔습니다. 미리 듣고 필요한 줄의 시간을 수정한 뒤, 아래 곡 정보 저장을 눌러 주세요.';};
 };
 const schedule=()=>{clearTimeout(state.alignmentTimer);if(valid()&&root.dataset.track&&active())state.alignmentTimer=setTimeout(poll,5000);};
 const poll=async()=>{
  const version=++readVersion;checking=true;paint();
  try{
   const data=await api(path,'GET',undefined,{fresh:true,signal:AbortSignal.timeout(30000)});
   if(!valid()||version!==readVersion)return;
   const changed=job?.id!==data.alignment?.id||job?.state!==data.alignment?.state;
   job=data.alignment;requestNote='';
   if(changed){form._studioLyricSummary?.('auto',job);void form._refreshStudioKaraoke?.();}
   if(pending){
    if(job?.id===root.dataset.track+'-'+pending.request_id&&data.revision===pending.expected_revision+1){
     form.dataset.revision=data.revision;state.initialAuto=[pending.lyrics_source,pending.lyrics_language];
     form._acceptStudioLyricRequest?.(state.initialAuto);
     requestNote='이미 접수된 싱크 요청을 확인했습니다.';
    }else if(data.revision===pending.expected_revision)requestNote='아직 접수된 변경이 없습니다. 입력한 가사로 다시 시도할 수 있습니다.';
    else requestNote='다른 변경이 확인되었습니다. 입력한 내용을 보관한 뒤 최신 곡 정보를 확인해 주세요.';
    pending=null;
   }
   if(job?.state==='applied')state.applyPublished(job.result_lrc);
  }catch(err){if(valid()&&version===readVersion)requestNote=studioRequestMessage(err);}
  finally{if(valid()&&version===readVersion){checking=false;form._checkingLyrics=!!pending;form._updateEditActions?.();paint();schedule();}}
 };
 if(check)check.onclick=poll;
 source.oninput=e=>{state.importRevision++;error.textContent='';source.removeAttribute('aria-invalid');if(!e.isComposing){cleanAutoLyricsInput();paint();}};language.onchange=paint;
 source.addEventListener('compositionend',()=>{if(valid()){cleanAutoLyricsInput();paint();}});
 source.addEventListener('paste',e=>{
  const pasted=e?.clipboardData?.getData('text/plain');
  if(pasted&&source.value.length-(source.selectionEnd-source.selectionStart)+pasted.replace(/\r\n?/g,'\n').length>6000){
   e.preventDefault();lyricInputIssue(new Error('붙여넣을 내용이 원문 6,000자를 넘습니다. 구간 설명을 포함해 6,000자 이내로 줄여 주세요.'),error);return;
  }
  setTimeout(()=>{if(valid()){cleanAutoLyricsInput();paint();}},0);
 });
 const importFile=$('#auto-lyrics-file'),pick=$('#auto-lyrics-pick'),filename=$('#auto-lyrics-filename');
 if(pick)pick.onclick=()=>importFile.click();
 importFile.onchange=async e=>{
  const revision=++state.importRevision,file=e.target.files[0];if(!file)return;
  importFile.value='';
  const current=()=>valid()&&state.importRevision===revision&&$('#lyrics-mode').value==='auto';
  try{
   if(!/\.txt$/i.test(file.name))throw Error('UTF-8로 저장된 TXT 파일을 선택해 주세요. LRC 파일은 ‘직접 싱크 등록 / LRC’에서 불러올 수 있습니다.');
   if(file.size>65536)throw Error('TXT 파일은 64KB 이하로 선택해 주세요.');
   const text=await readLyricFile(file,'TXT');
   if(!current())return;
   AifectAlignment.plainLyrics(text);
   source.value=text;source.dispatchEvent(new Event('input',{bubbles:true}));
   if(filename){filename.textContent=file.name;filename.hidden=false;}
  }catch(err){if(current())lyricInputIssue(err,error,null,true);}
 };
 if(button)button.onclick=async()=>{
  if(posting||pending||checking||form._busy||form._checkSave||active()&&unchanged())return;
  try{cleanAutoLyricsInput();AifectAlignment.plainLyrics(source.value);}catch(err){lyricInputIssue(err,error,source);return;}
  const body={lyrics_source:source.value,lyrics_language:language.value,regenerate:true,expected_revision:Number(form.dataset.revision),request_id:crypto.randomUUID()};
  posting=true;form._checkingLyrics=true;form._updateEditActions?.();++readVersion;clearTimeout(state.alignmentTimer);requestNote='자동 싱크를 요청하고 있습니다.';error.textContent='';paint();
  try{
   const data=await api(path,'POST',body,{signal:AbortSignal.timeout(30000)});
   if(!valid())return;
   form.dataset.revision=data.revision;job=data.alignment;state.loadedJobId=null;state.initialAuto=[body.lyrics_source,body.lyrics_language];requestNote='';
   form._acceptStudioLyricRequest?.(state.initialAuto);
   form._studioLyricSummary?.('auto',job);void form._refreshStudioKaraoke?.();
  }catch(err){
   if(!valid())return;
   requestNote=studioRequestMessage(err);
   if(!err.status||err.status===408||err.status===409||err.status>=500)pending=body;
   if(err.lyricTip)showLyricTips(requestNote,err.lyricTip);
  }finally{
   if(valid()){posting=false;form._checkingLyrics=!!pending;form._updateEditActions?.();paint();schedule();}
  }
 };
 state.refreshAlignment=paint;
 state.acceptAlignment=next=>{++readVersion;checking=false;job=next;if(job?.state==='applied')state.applyPublished(job.result_lrc);paint();schedule();};
 cleanAutoLyricsInput();paint();schedule();
}
function alignmentBadge(state){const label={queued:'가사 싱크 대기',processing:'가사 싱크 작업 중',ready:'자동 가사 확인 필요',failed:'가사 싱크 재시도 필요'}[state];return label?`<small class="studio-alignment-state ${state==='ready'?'is-ready':''}">${label}</small>`:'';}
