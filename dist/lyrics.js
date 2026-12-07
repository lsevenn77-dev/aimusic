let lyricEditor=null,currentCues=[],lyricPanelState=null;
const lyricWritingTips=[
 ['words','실제 음원과 같은 가사를 입력해 주세요','처음 작성한 가사와 완성된 음원이 다르면, 실제로 부르는 내용에 맞춰 수정해 주세요.'],
 ['lines','부르는 구절에 맞춰 줄을 나눠 주세요','긴 가사를 한 줄에 몰아넣지 말고, 노래에서 부르는 구절에 맞춰 줄을 나눠 주세요.'],
 ['repeat','반복되는 가사도 모두 입력해 주세요','후렴이 두 번 나오면 같은 가사를 두 번 입력해 주세요. ‘후렴 반복’이라고만 적으면 생략한 가사가 자동으로 채워지지 않습니다.'],
 ['sections','대괄호 안에는 구간 설명만 넣어 주세요','[Verse], [Chorus], [간주] 같은 구간 설명은 싱크 계산에서 제외됩니다. 실제로 부르는 가사를 대괄호 안에 넣으면 해당 가사가 빠질 수 있습니다.'],
 ['language','가사에 주로 사용한 언어를 선택해 주세요','여러 언어가 섞인 곡은 주로 부르는 언어를 선택하고, 자동 싱크가 완료된 뒤 결과를 확인해 주세요.'],
 ['lrc','시간이 들어간 가사는 LRC 방식으로 등록해 주세요','[00:12.500]처럼 시간 정보가 있는 가사는 ‘직접 싱크 등록 / LRC’를 선택해 주세요.'],
 ['review','완료 후 후렴과 간주 전후를 확인해 주세요','자동 싱크가 완료되면 후렴과 간주가 끝난 뒤 첫 가사의 시간을 미리 들어 확인해 주세요. 필요한 부분은 직접 수정할 수 있습니다.']
];
function lyricTipsHTML(){
 return `<details id="lyric-retry-tips" hidden><summary>가사를 다시 등록하기 전에 확인해 주세요</summary><p data-tip-reason></p><div data-tip-list></div><details class="lyric-example"><summary>작성 예시 보기</summary><p>구간 표시는 선택 사항입니다. 같은 후렴도 부르는 순서대로 다시 적어 주세요.</p><pre>[Verse]\n밤길을 함께 걸어요\n[Chorus]\n다시 만나요\n[Chorus]\n다시 만나요</pre></details></details>`;
}
function showLyricTips(reason,first='words'){
 const tips=$('#lyric-retry-tips');if(!tips)return;
 tips.querySelector('[data-tip-reason]').textContent=reason;
 const ordered=[...lyricWritingTips.filter(([key])=>key===first),...lyricWritingTips.filter(([key])=>key!==first)];
 tips.querySelector('[data-tip-list]').innerHTML=ordered.map(([,title,body])=>`<div><strong>${title}</strong><p>${body}</p></div>`).join('');
 tips.hidden=false;tips.open=true;
}
function lyricInputIssue(err,output,field,fromFile=false){
 const message=(fromFile&&err.line?'선택한 파일의 ':'')+err.message;
 output.textContent=message;showLyricTips(message,err.tip);
 if(field){
  const preview=field.closest?.('.lyric-preview');
  if(preview&&!preview.hidden)preview.open=true;
  field.setAttribute?.('aria-invalid','true');
  if(err.line){
   const lines=field.value.split('\n'),start=lines.slice(0,err.line-1).reduce((n,s)=>n+s.length+1,0);
   field.focus?.();field.setSelectionRange(start,start+(lines[err.line-1]?.length||0));
  }
 }
 return Object.assign(err,{inlineLyrics:true});
}
function studioRequestMessage(err){
 if(err.status===401)return '로그인 시간이 만료되었습니다. 이 화면을 열어 둔 채 새 탭에서 다시 로그인한 뒤 시도해 주세요.';
 if(err.status===429)return '요청 한도에 도달했습니다. 입력한 내용은 유지됩니다. 잠시 후 다시 시도해 주세요.';
 if(err.status===409)return err.message;
 if(err.status>=500)return '서버에서 요청 결과를 확인하지 못했습니다. 상태를 확인한 뒤 다시 시도해 주세요.';
 if(!err.status||err.status===408)return '연결이 끊겼거나 응답이 늦어지고 있습니다. 입력한 내용은 유지됩니다. 먼저 접수 상태를 확인해 주세요.';
 return err.message||'요청을 처리하지 못했습니다. 정확한 원인을 확인할 수 없습니다.';
}
async function readLyricFile(file,formats){
 let buffer;try{buffer=await file.arrayBuffer();}catch{throw Error('가사 파일을 읽지 못했습니다. 파일을 다시 선택해 주세요.');}
 try{return new TextDecoder('utf-8',{fatal:true}).decode(buffer);}
 catch{throw Error('UTF-8로 저장된 '+formats+' 파일을 선택해 주세요.');}
}
function cleanLyricsTextInput(input,preserveLrc=false){
 const cleaned=AifectLyrics.cleanLyricAnnotations(input.value,preserveLrc,{start:input.selectionStart,end:input.selectionEnd});
 if(cleaned.removed){const direction=input.selectionDirection;input.value=cleaned.text;input.setSelectionRange(cleaned.selectionStart,cleaned.selectionEnd,direction||'none');}
 return cleaned.removed;
}
function lyricsEditorHTML(t={},afterFields='',{heading=true}={}){
 const mode=t.alignment&&['queued','processing','ready','failed','applied'].includes(t.alignment.state)?'auto':t.lyrics_mode||(t.id?'none':'auto');
 const mark=t.id?'':uploadRequiredMark;
 const listeningNote='가사를 등록하기 전까지는 감상용으로 제공되며, 노래방에는 표시되지 않아요.';
 const later=mode==='none'?'none':'later';
 const choices=[['auto','가사 입력하고 자동 싱크 (추천)'],['no_lyrics','가사가 없는 노래'],[later,'나중에 등록'],['synced','직접 싱크 등록 / LRC']];
 return `<section id="lyrics-editor" class="lyrics-editor ${t.id?'':'upload-section'}" data-track="${esc(t.id||'')}" data-duration="${Number(t.duration)||1200}" data-published="${esc(t.lyrics||'')}">
 ${t.id?(heading?'<div class="form-section-heading"><h2>가사 및 싱크</h2></div>':''):(heading?'<h2><span class="upload-step" aria-hidden="true">02</span>가사와 노래방 반주</h2>':'')+'<p class="upload-section-help">가사와 반주가 준비된 곡은 노래방에서 이용할 수 있습니다. 가사가 없는 곡도 감상용으로 등록할 수 있습니다.</p>'}
 <label class="form-field"><span>가사 등록 방식${mark}</span><select name="lyrics_mode" id="lyrics-mode"${t.id?'':' required'}>${choices.map(([value,label])=>`<option value="${value}" ${mode===value?'selected':''}>${label}</option>`).join('')}</select></label>
 <p class="field-help lyrics-mode-note" data-lyrics-note="no_lyrics" ${mode==='no_lyrics'?'':'hidden'}>${t.id?'이 곡은 감상용으로 등록되며 노래방에는 등록되지 않습니다.':listeningNote}</p>
 <p class="field-help lyrics-mode-note" data-lyrics-note="later" ${['none','later'].includes(mode)?'':'hidden'}>${!t.id?listeningNote:mode==='none'&&t.lyrics?'등록된 가사는 그대로 유지됩니다. 스튜디오에서 가사를 수정할 수 있습니다.':'음원은 먼저 등록할 수 있습니다. 가사를 추가하기 전까지 노래방에는 등록되지 않습니다.'}</p>
 ${alignmentEditorHTML(t,mode==='auto')}
 <div id="lyrics-edit-body" ${mode!=='synced'?'hidden':''}>
  <label class="form-field">가사 파일 불러오기<input id="lyrics-file" type="file" accept=".lrc,.txt"><small class="field-help">LRC 또는 TXT · UTF-8 · 최대 64KB</small></label>
  <div class="form-field"><label for="lyrics-source">${t.id?'가사 붙여넣기':'가사 입력'}</label>${t.id?'':'<small class="field-help" id="direct-lyric-required">이 방식은 가사 입력이 필요해요.</small>'}<textarea id="lyrics-source" maxlength="12000" aria-describedby="${t.id?'':'direct-lyric-required '}direct-lyric-count lyrics-editor-error" placeholder="가사 또는 타임코드가 포함된 LRC를 붙여넣으세요.">${esc(t.lyrics_input&&(!t.alignment||t.alignment.state==='cancelled')?t.lyrics_input:t.lyrics||'')}</textarea></div>
  <small id="direct-lyric-count" class="field-help"></small><button type="button" id="lyrics-build" class="small-button">가사 줄 불러오기</button>
 </div><details class="lyric-preview" ${mode==='synced'||t.lyrics_mode==='synced'?'':'hidden'}><summary>싱크 미리보기 · 직접 수정</summary>${t.id?'<button type="button" class="small-button" id="edit-published-sync">싱크 직접 수정</button>':''}<div class="lyric-preview-player"><audio id="lyrics-audio" preload="none" ${t.duration>0?`src="/api/studio/tracks/${t.id}/lyrics/audio"`:''}></audio>
   ${t.id&&t.karaoke?.mr_ready?'<label class="form-field">미리보기 음원<select id="lyrics-preview-source"><option value="audio">원곡</option><option value="mr">현재 MR</option></select></label>':''}
   <div class="inline-actions"><button type="button" id="lyrics-preview-play" class="small-button" disabled>${icon('audio-play')} 음원 미리 듣기</button><output id="lyrics-clock">00:00.000</output><button type="button" id="lyrics-stamp-next" class="small-button" disabled>다음 줄에 현재 시간 찍기</button></div>
   <input id="lyrics-preview-seek" type="range" min="0" max="0" step="0.01" value="0" aria-label="가사 싱크 미리 듣기 위치" disabled>
   <p class="field-help" id="lyrics-audio-help">${t.status==='published'?'음원을 들으며 시간을 조정할 수 있습니다.':'음원을 선택하면 미리 들으며 시간을 지정할 수 있습니다.'}</p>
  </div><div id="lyrics-rows" class="lyrics-rows"></div></details><p class="field-help" data-lyrics-manual-help ${mode==='synced'?'':'hidden'}>시간은 직접 입력할 수 있습니다. 예 00:12.500 · 최대 12,000자</p>
  <p id="lyrics-editor-error" class="form-error" role="alert"></p>${t.id?lyricTipsHTML():''}${afterFields}</section>`;
}
function cleanupLyricsEditor(){if(lyricEditor){clearTimeout(lyricEditor.alignmentTimer);for(const event of ['onpause','onplay','ontimeupdate','onloadedmetadata','onerror'])lyricEditor.audio[event]=null;lyricEditor.audio.pause();lyricEditor.audio.removeAttribute('src');lyricEditor.audio.load();if(lyricEditor.url)URL.revokeObjectURL(lyricEditor.url);lyricEditor=null;}lyricPanelState=null;closeExpandedLyrics();}
function bindLyricsEditor(){
 const root=$('#lyrics-editor');if(!root)return;
 const source=$('#lyrics-source'),player=$('#lyrics-audio'),box=$('#lyrics-rows'),error=$('#lyrics-editor-error'),mode=$('#lyrics-mode');
 const state=lyricEditor={root,audio:player,url:null,dirty:false,manualChanged:false,initialMode:mode.value,importRevision:0};
 function rowsFrom(cues){box.innerHTML=cues.flatMap(c=>(c.text||'').split('\n').map(text=>({time:c.time,text}))).map((c,i)=>`<div class="lyric-edit-row"><button type="button" class="lyric-number" data-preview-row="${i}" aria-label="${i+1}번째 가사부터 미리 듣기">${i+1}</button><input class="lyric-time-input" aria-label="${i+1}번째 가사 시작 시간" placeholder="00:00.000" value="${c.time==null?'':AifectLyrics.timestamp(c.time)}"><input class="lyric-text-input" aria-label="${i+1}번째 가사" maxlength="500" value="${esc(c.text)}"><button type="button" class="text-link" data-stamp-row="${i}">현재 시간</button></div>`).join('');state.dirty=false;}
 function buildRows(value=source.value){
  error.textContent='';const text=AifectLyrics.cleanLyricAnnotations(value,true).text;if(text.length>AifectLyrics.MAX_LYRICS)throw new Error('가사는 최대 12,000자까지 입력해 주세요.');
  if(/\[\d{1,3}:/.test(text))rowsFrom(AifectLyrics.parseLrc(value,Number(root.dataset.duration)));
  else{const lines=text.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);if(!lines.length||lines.length>500)throw new Error('가사를 1줄 이상, 500줄 이하로 입력해 주세요.');rowsFrom(lines.map(text=>({time:null,text})));}
 }
 state.build=buildRows;
 const autoSource=$('#auto-lyrics-source'),language=$('#auto-lyrics-language');
 const directCount=()=>{const note=$('#direct-lyric-count');if(note){const v=source.value;note.textContent=v.length.toLocaleString()+' / 12,000자 · '+(v?v.split(/\r?\n/).length:0)+'줄';}};
 const preview=root.querySelector?.('.lyric-preview');
 if(preview)preview.ontoggle=()=>{
  player.preload=preview.open?'metadata':'none';
  if(preview.open&&player.readyState===0)player.load();if(!preview.open)player.pause();
 };
 const editSync=$('#edit-published-sync');if(editSync)editSync.onclick=()=>{mode.value='synced';mode.dispatchEvent(new Event('change',{bubbles:true}));preview.open=true;};
 const previewSource=$('#lyrics-preview-source');if(previewSource)previewSource.onchange=()=>{player.pause();player.src='/api/studio/tracks/'+encodeURIComponent(root.dataset.track)+(previewSource.value==='mr'?'/karaoke/mr':'/lyrics/audio');player.load();};
 mode.onchange=()=>{
  state.importRevision++;
  const manual=mode.value==='synced',automatic=mode.value==='auto';
  $('#lyrics-edit-body').hidden=!manual;$('#auto-lyrics-editor').hidden=!automatic;
  const noLyrics=$('[data-lyrics-note="no_lyrics"]'),later=$('[data-lyrics-note="later"]');
  if(noLyrics)noLyrics.hidden=mode.value!=='no_lyrics';
  if(later)later.hidden=!['none','later'].includes(mode.value);
  const manualHelp=$('[data-lyrics-manual-help]');if(manualHelp)manualHelp.hidden=!manual;
  if(!root.dataset.track){autoSource.required=automatic;source.required=manual;}
  if(!manual)player.pause?.();
  if(preview)preview.hidden=!manual&&!root.dataset.published;
  if(editSync)editSync.hidden=manual||!root.dataset.published;
  const toggleField=(field,active)=>{
   field.disabled=!active;
   if(!active){field.setCustomValidity('');field.removeAttribute('aria-invalid');}
  };
  if(!root.dataset.track){
   for(const field of [autoSource,language,$('#auto-lyrics-file')])toggleField(field,automatic);
   for(const field of [source,$('#lyrics-file')])toggleField(field,manual);
   const form=root.closest?.('form'),summary=form?.querySelector(':scope > .form-error');
   for(const note of [!automatic&&$('#alignment-error'),!manual&&error]){
    if(!note?.textContent)continue;
    if(summary?.textContent===note.textContent){
     summary.textContent='';
     const progress=form.querySelector('.upload-progress[data-state="error"]');if(progress)progress.hidden=true;
    }
    note.textContent='';
   }
  }
  if(box.querySelectorAll)for(const field of box.querySelectorAll('input,[data-stamp-row]'))toggleField(field,manual);
  if(language?.closest?.('label'))language.closest('label').hidden=!automatic;
 };
 source.oninput=()=>{state.importRevision++;state.dirty=true;state.sourceEdited=true;state.manualChanged=true;directCount();};
 source.addEventListener('compositionend',()=>{directCount();state.dirty=true;state.sourceEdited=true;state.manualChanged=true;});
 box.addEventListener('input',e=>{state.importRevision++;state.manualChanged=true;if(!e.isComposing&&e.target.matches('.lyric-text-input'))cleanLyricsTextInput(e.target);});
 box.addEventListener('compositionend',e=>{if(e.target.matches('.lyric-text-input'))cleanLyricsTextInput(e.target);});
 $('#lyrics-build').onclick=()=>{try{buildRows();root.closest('form')?._updateWorkspace?.();}catch(e){lyricInputIssue(e,error,source);}};
 $('#lyrics-file').onchange=async e=>{
  const revision=++state.importRevision,file=e.target.files[0];
  const current=()=>root.isConnected&&state.importRevision===revision&&mode.value==='synced';
  if(!file)return;
  try{
   if(!/\.(lrc|txt)$/i.test(file.name))throw new Error('UTF-8로 저장한 LRC 또는 TXT 파일을 선택해 주세요.');
   if(file.size>65536)throw new Error('가사 파일은 64KB 이하로 선택해 주세요.');
   const text=await readLyricFile(file,'LRC 또는 TXT');
   if(!current())return;
   buildRows(text);source.value=text;state.sourceEdited=true;state.manualChanged=true;directCount();source.dispatchEvent(new Event('change',{bubbles:true}));
  }catch(err){if(current()){e.target.value='';lyricInputIssue(err,error,null,true);}}
 };
 const ready=()=>{const available=Number.isFinite(player.duration)&&player.duration>0;$('#lyrics-preview-play').disabled=!available;$('#lyrics-stamp-next').disabled=!available||mode.value!=='synced';$('#lyrics-preview-seek').disabled=!available;if(available){$('#lyrics-preview-seek').max=player.duration;root.dataset.duration=player.duration;}};
 player.onloadedmetadata=ready;
 player.ontimeupdate=()=>{$('#lyrics-clock').textContent=AifectLyrics.timestamp(player.currentTime);$('#lyrics-preview-seek').value=player.currentTime;let selected=-1;const rows=[...box.children];rows.forEach((row,i)=>{const parts=row.querySelector('.lyric-time-input').value.split(':');const seconds=parts.length===2?Number(parts[0])*60+Number(parts[1]):-1;if(seconds>=0&&seconds<=player.currentTime)selected=i;});rows.forEach((row,i)=>row.classList.toggle('is-preview-current',i===selected));};
 player.onplay=()=>{if(!root.dataset.track){++playSerial;window.AifectAudioAds?.cancel();audio.pause();}$('#lyrics-preview-play').textContent='미리 듣기 일시정지';};
 player.onpause=()=>{$('#lyrics-preview-play').innerHTML=icon('audio-play')+' 음원 미리 듣기';};
 player.onerror=()=>{if(root.dataset.track||mode.value==='synced'&&!error.textContent)error.textContent='이 브라우저에서 원본을 미리 듣지 못했습니다. LRC로 등록하거나 음원 변환 후 스튜디오에서 시간을 지정해 주세요.';};
 $('#lyrics-preview-play').onclick=async()=>{try{if(player.paused)await player.play();else player.pause();}catch{error.textContent='음원을 먼저 선택해 주세요.';}};
 $('#lyrics-preview-seek').oninput=e=>{player.currentTime=Number(e.target.value);};
 function stamp(row){if(!Number.isFinite(player.duration))throw new Error('음원을 먼저 선택해 주세요.');state.importRevision++;const input=row.querySelector('.lyric-time-input');input.value=AifectLyrics.timestamp(player.currentTime);input.setCustomValidity('');row.classList.add('has-time');state.manualChanged=true;root.closest('form')?._updateWorkspace?.();}
 root.addEventListener('click',e=>{const previewButton=e.target.closest('[data-preview-row]');if(previewButton){const input=previewButton.closest('.lyric-edit-row').querySelector('.lyric-time-input');const parts=input.value.split(':');if(parts.length===2&&Number.isFinite(Number(parts[1]))){player.currentTime=Number(parts[0])*60+Number(parts[1]);player.play().catch(()=>{error.textContent='음원이 준비된 뒤 다시 미리 들어 주세요.';});}return;}const button=e.target.closest('[data-stamp-row]');if(!button)return;try{stamp(button.closest('.lyric-edit-row'));}catch(err){error.textContent=err.message;}});
 $('#lyrics-stamp-next').onclick=()=>{try{if(state.dirty||!box.children.length)buildRows();const row=[...box.children].find(row=>!row.querySelector('.lyric-time-input').value);if(!row){error.textContent='모든 줄의 시간이 지정되었습니다. 각 줄의 시간을 직접 수정할 수 있습니다.';return;}stamp(row);row.scrollIntoView({block:'nearest',behavior:'smooth'});}catch(e){error.textContent=e.message;}};
 const fileInput=$('#upload-form input[name="audio"]');if(fileInput)fileInput.addEventListener('change',()=>{player.pause();if(state.url)URL.revokeObjectURL(state.url);const file=fileInput.files[0];if(file){state.url=URL.createObjectURL(file);player.src=state.url;if(preview?.open)player.load();}else{player.removeAttribute('src');player.load();}ready();});
 if(source.value){try{buildRows();}catch(e){error.textContent=e.message;if(root.dataset.track&&mode.value==='synced')showLyricTips(e.message,e.tip||'lrc');}}
 if(root.dataset.track&&state.initialMode==='synced'&&root.dataset.published){
  try{rowsFrom(AifectLyrics.parseLrc(root.dataset.published,Number(root.dataset.duration)));}catch{}
 }
 state.applyPublished=lrc=>{
  if(!lrc||root.dataset.published===lrc)return;
  root.dataset.published=lrc;
  if(!state.manualChanged&&mode.value!=='synced'){
   source.value=lrc;rowsFrom(AifectLyrics.parseLrc(lrc,Number(root.dataset.duration)));directCount();
  }
  mode.onchange();
 };
 directCount();bindAlignmentEditor();
 state.initialAuto=[autoSource.value,language.value];
 if(root.dataset.track!==undefined)mode.onchange();
}
function applyLyrics(fd){
 const mode=fd.get('lyrics_mode'),state=lyricEditor;
 fd.delete('lyrics_source');fd.delete('lyrics_language');
 if(state?.root.dataset.track&&mode===state.initialMode&&(
  mode==='auto'?state.initialAuto[0]===$('#auto-lyrics-source').value&&state.initialAuto[1]===$('#auto-lyrics-language').value:
  mode!=='synced'||!state.manualChanged&&!state.loadedJobId
 )){fd.delete('lyrics_mode');fd.delete('lyrics');return;}
 if(mode==='auto'){cleanAutoLyricsInput();const source=$('#auto-lyrics-source');try{AifectAlignment.plainLyrics(source.value);}catch(e){throw Object.assign(lyricInputIssue(e,$('#alignment-error'),source),{field:'#auto-lyrics-source'});}fd.set('lyrics_source',source.value);fd.set('lyrics_language',$('#auto-lyrics-language').value);fd.delete('lyrics');return;}
 if(mode!=='synced'){fd.set('lyrics','');return;}
 if(!lyricEditor)throw new Error('가사 편집기를 다시 열어 주세요.');
 try{
  if(lyricEditor.dirty||!$('#lyrics-rows').children.length)lyricEditor.build();
  const rows=[...$('#lyrics-rows').children],text=rows.map((row,i)=>{const value=row.querySelector('.lyric-time-input').value.trim();if(!/^\d{1,3}:[0-5]\d(?:[.:]\d{1,3})?$/.test(value))throw Object.assign(new Error(`${i+1}번째 가사 시작 시간을 지정해 주세요.`),{field:`#lyrics-rows .lyric-edit-row:nth-child(${i+1}) .lyric-time-input`});return `[${value}]${row.querySelector('.lyric-text-input').value}`;}).join('\n');
  const normalized=AifectLyrics.serializeLrc(AifectLyrics.parseLrc(text,Number(lyricEditor.root.dataset.duration)));
  if(normalized.length>AifectLyrics.MAX_LYRICS)throw new Error('시간을 포함한 가사는 최대 12,000자까지 등록할 수 있습니다.');
  fd.set('lyrics',normalized);if(!state.root.dataset.track||state.sourceEdited)fd.set('lyrics_input',$('#lyrics-source').value);if(lyricEditor.loadedJobId)fd.set('lyrics_job_id',lyricEditor.loadedJobId);
 }catch(error){error.field||='#lyrics-source';throw lyricInputIssue(error,$('#lyrics-editor-error'),$(error.field));}
}
const hasFullLyrics=t=>!!me&&t?.lyrics_access==='full'&&Number(t.lyrics_access_until)*1000>Date.now();
let lyricLines=[],lyricDisplay=null,lyricRequest=0,lyricPending=null,lyricRetryAt=0;
const LYRIC_PREFETCH_SECONDS=3,LYRIC_TRANSITION_GRACE=1.5,PLAYER_LYRIC_LEAD_SECONDS=.5;
function resetLyricLines(){lyricLines=[];lyricDisplay=null;lyricRequest++;lyricPending=null;lyricRetryAt=0;}
function lyricsPanel(t){
 if(t.lyrics_mode!=='synced'){const message={queued:'가사 자동 싱크를 준비하고 있습니다. 완성되면 자동으로 표시됩니다.',processing:'음악과 가사의 시간을 맞추고 있습니다. 완성되면 자동으로 표시됩니다.',ready:'자동 싱크가 완성되었습니다. 제작자가 결과를 적용하면 가사가 표시됩니다.',failed:'가사 자동 싱크에 실패했습니다. 제작자가 스튜디오에서 다시 시도할 수 있습니다.'}[t.alignment_state]||'아직 등록된 가사가 없습니다.';return `<section class="surface lyrics-panel"><h2>가사</h2><p class="field-help" role="status">${message}</p>${me?.id===t.user_id&&t.alignment_state?`<a class="small-button" href="#manage/${t.id}">가사 작업 확인</a>`:''}</section>`;}
 const full=hasFullLyrics(t);let cues=[];if(full){try{cues=AifectLyrics.parseLrc(t.lyrics);}catch{}}
 return `<section class="surface lyrics-panel" id="song-lyrics" data-track="${t.id}" data-mode="${full?'full':'line'}"><div class="section-heading"><h2>${full?'싱크 가사':'지금 흐르는 가사'} <span class="synced-badge">${full?'PREMIUM':'가사 미리보기'}</span></h2><div class="lyrics-panel-actions"><button type="button" class="small-button" id="lyrics-follow" aria-pressed="${full}" ${full?'':'disabled'}>자동 따라가기</button><button type="button" class="small-button" id="lyrics-expand" aria-controls="expanded-song-lyrics" aria-expanded="false">전체 가사</button></div></div><div class="lyrics-toolbar"><p id="lyrics-play-status">이 곡을 재생하면 현재 가사가 표시됩니다.</p></div>${full?`<div class="lyrics-scroll" tabindex="0" role="region" aria-label="시간에 맞춰 표시되는 가사">${cues.map((c,i)=>`<button type="button" class="lyric-line" data-lyric-index="${i}" data-seek="${c.time}" data-track="${t.id}" aria-label="${time(c.time)} 가사로 이동"><span class="lyric-line-time">${time(c.time)}</span><span>${esc(c.text||'♪ 간주')}</span></button>`).join('')}</div>`:'<div class="lyrics-current-line" id="current-lyric-line">♪ 음악을 재생해 주세요</div>'+(typeof AifectSite!=='undefined'&&AifectSite.PREMIUM.catalogVisible===false?'':'<div class="lyrics-upgrade"><span>가사 자동 따라가기는 Premium에서</span><a href="#membership">이용 혜택 보기</a></div>')}</section>`;
}
function clearFullLyrics(){
 if(expandedLyrics?.cues)closeExpandedLyrics();
 for(const [id,t] of trackMap)if(t.lyrics_access==='full')trackMap.set(id,{...t,lyrics:'',lyrics_access:'line',lyrics_access_until:null});
 if(current?.lyrics_access==='full'){current={...current,lyrics:'',lyrics_access:'line',lyrics_access_until:null};currentCues=[];resetLyricLines();}
 const panel=$('#song-lyrics');if(panel?.dataset.mode==='full'){const t=trackMap.get(panel.dataset.track);if(t){panel.outerHTML=lyricsPanel(t);bindLyricsPanel();}}
}
function refreshLyricsPanel(){const panel=$('#song-lyrics');if(panel&&current?.id===panel.dataset.track){panel.outerHTML=lyricsPanel(current);bindLyricsPanel();}}
function setCurrentLyrics(t){resetLyricLines();try{currentCues=hasFullLyrics(t)&&t.lyrics_mode==='synced'?AifectLyrics.parseLrc(t.lyrics):[];}catch{currentCues=[];}updateSyncedLyrics(true);}
function bindLyricsPanel(){
 const expand=$('#lyrics-expand'),panel=$('#song-lyrics'),trackId=expand?.dataset.track||panel?.dataset.track||$('.work-listening[data-listening-track]')?.dataset.listeningTrack;
 const inline=$('.song-main-column > .song-detail-lyrics');
 if(expand)expand.onclick=()=>{
  if(inline&&(expandedLyrics?.button===expand||expandedLyricsLoad?.button===expand)){
   closeExpandedLyrics();
   return;
  }
  return openExpandedLyrics(trackMap.get(trackId));
 };
 const track=trackMap.get(trackId);if(track&&current?.id===track.id){current=track;try{currentCues=hasFullLyrics(track)?AifectLyrics.parseLrc(track.lyrics):[];}catch{currentCues=[];}}
 if((expand||$('.work-listening[data-listening-track]'))&&track&&(pendingPlayerLyricsTrack===track.id||location.hash.endsWith('?lyrics=1'))){
  void openExpandedLyrics(track,pendingPlayerLyricsTrack===track.id?$('#player-lyric'):expand);
 }
 pendingPlayerLyricsTrack=null;
 if(!panel){updateSyncedLyrics(true);return;}
 const state=lyricPanelState={panel,follow:!!panel.querySelector('.lyrics-scroll'),index:-2};const follow=$('#lyrics-follow'),scroller=panel.querySelector('.lyrics-scroll');
 if(follow&&scroller){const setFollow=value=>{setLyricsFollow(value);if(!value)scroller.scrollTo({top:scroller.scrollTop,behavior:'instant'});};follow.onclick=()=>{setFollow(!state.follow);updateSyncedLyrics(true);};setFollow(state.follow);for(const event of ['wheel','touchmove'])scroller.addEventListener(event,()=>setFollow(false),{passive:true});}
 updateSyncedLyrics(true);
}
let expandedLyrics=null,expandedLyricsLoad=null,pendingPlayerLyricsTrack=null;
function openPlayerLyrics(){
 if(!current||current.kind==='dubbing')return;
 const route='#song/'+encodeURIComponent(current.id);
 const button=$('#lyrics-expand'),samePage=location.hash.split('?')[0]===route;
 if(samePage&&(button?.dataset.track===current.id||$('.work-listening')?.dataset.listeningTrack===current.id)&&$('.song-main-column')){
  void openExpandedLyrics(trackMap.get(current.id)||current,$('#player-lyric'));
  return;
 }
 // Wait for the full detail view, including clicks during its first header paint.
 pendingPlayerLyricsTrack=current.id;
 if(!samePage)location.hash=route;
}
function setLyricsFollow(value){
 if(lyricPanelState)lyricPanelState.follow=value;
 $('#lyrics-follow')?.setAttribute('aria-pressed',String(value));
}
function songDetailLyricsHTML(){
 // The native shells can also load this route through their in-app browsers.
 if(inApp||/AIFECT-Mobile\//i.test(window.navigator?.userAgent||''))return '';
 return expandedLyricsHTML('',true);
}
function expandedLyricsHTML(rows,inline=false){
 const section=inline?'class="song-detail-lyrics" hidden':'class="expanded-song-lyrics" role="dialog" popover="manual"';
 const title='<h2 id="expanded-lyrics-title">전체 가사</h2>';
 const header=inline?'<header class="section-heading"><div class="song-detail-lyrics-heading">'+title+
  '<button type="button" class="song-detail-lyrics-copy" aria-label="전체 가사 복사" title="전체 가사 복사" disabled>'+icon('copy')+'</button></div>':'<header>'+title;
 const body=inline?'class="song-detail-lyrics-lines"':'class="expanded-lyrics-scroll" tabindex="0" role="region" aria-label="전체 가사"';
 return '<section '+section+' id="expanded-song-lyrics" aria-labelledby="expanded-lyrics-title">'+header+'<button type="button" class="icon-button expanded-lyrics-close" aria-label="전체 가사 닫기"><svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg></button></header><div '+body+'>'+rows+'</div></section>';
}
async function copySongDetailLyrics(){
 const text=expandedLyrics?.copyText;
 if(!text)return;
 try{
  await navigator.clipboard.writeText(text);
  toast('가사가 복사되었습니다.');
 }catch{
  toast('가사를 복사하지 못했습니다. 다시 시도해 주세요.');
 }
}
function closeExpandedLyrics(){
 if(expandedLyricsLoad){
  expandedLyricsLoad.button.removeAttribute('aria-busy');
  expandedLyricsLoad=null;
 }
 const state=expandedLyrics;
 if(!state)return;
 expandedLyrics=null;
 document.removeEventListener('keydown',state.onEscape);
 if(state.inline){
  state.card.hidden=true;
  state.card.querySelector('.song-detail-lyrics-lines').replaceChildren();
 }else state.card.remove();
 state.button.setAttribute('aria-expanded','false');
}
async function openExpandedLyrics(t,opener=$('#lyrics-expand')){
 const column=$('.song-main-column'),cover=$('.work-listening')?.dataset.listeningTrack;
 const button=$('#lyrics-expand')||(cover===t?.id?$('#player-lyric'):null);
 if(!t||!column||!button||button.dataset.track!==t.id&&cover!==t.id||expandedLyricsLoad?.button===button)return;
 if(expandedLyrics?.card.isConnected&&expandedLyrics.track.id===t.id)return;
 const inline=$('.song-main-column > .song-detail-lyrics');
 let cues=null,textLines=[],rows='',synced=false;
 if(hasFullLyrics(t)&&t.lyrics_mode==='synced'){
  try{cues=AifectLyrics.parseLrc(t.lyrics);}catch{/* Read the published plain text below. */}
 }
 if(cues){
  synced=true;
  rows=cues.map((c,i)=>'<button type="button" data-expanded-lyric="'+i+'" data-lyric-index="'+i+'" data-seek="'+c.time+'" data-track="'+esc(t.id)+'" aria-label="'+time(c.time)+' '+esc(c.text||'간주')+'">'+esc(c.text||'♪ 간주')+'</button>').join('');
 }else{
  const load=expandedLyricsLoad={button},route=location.hash,account=me?.id;
  const stillCurrent=()=>expandedLyricsLoad===load&&button===($('#lyrics-expand')||(cover===t.id?$('#player-lyric'):null))&&column===$('.song-main-column')&&
   (!inline||location.hash===route&&me?.id===account);
  button.setAttribute('aria-busy','true');
  try{
   const data=await api('/api/tracks/'+encodeURIComponent(t.id)+'/lyrics/text');
   if(!stillCurrent())return;
   synced=data.synced===true;
   textLines=data.lines;
   rows=textLines.map((line,i)=>'<p class="lyrics-reading-line"'+(synced?' data-expanded-lyric="'+i+'"':'')+'>'+esc(synced&&!line?'♪ 간주':line)+'</p>').join('');
  }catch(error){if(stillCurrent())toast(error.message);return;}
  finally{
   if(expandedLyricsLoad===load){
    expandedLyricsLoad=null;
    button.removeAttribute('aria-busy');
   }
  }
 }
 closeExpandedLyrics();
 const content=rows||'<p class="lyrics-reading-line">아직 등록된 가사가 없습니다.</p>';
 if(inline){
  inline.querySelector('.song-detail-lyrics-lines').innerHTML=content;
  inline.hidden=false;
 }else column.insertAdjacentHTML('afterbegin',expandedLyricsHTML(content));
 const card=inline||$('#expanded-song-lyrics');if(!card)return;
 const close=()=>{
  const restoreFocus=!inline||card.contains(document.activeElement);
  closeExpandedLyrics();
  if(restoreFocus)opener?.focus({preventScroll:true});
 };
 const onEscape=event=>{if(event.key==='Escape'&&!document.querySelector('dialog[open]'))close();};
 const copyText=inline?(cues?cues.map(c=>c.text):textLines).join('\n'):'';
 expandedLyrics={card,button,inline,track:t,cues,synced,lines:card.querySelectorAll('[data-expanded-lyric]'),copyText,index:-1,onEscape};
 const closeButton=card.querySelector('.expanded-lyrics-close');
 closeButton.onclick=close;
 if(inline){
  const copy=card.querySelector('.song-detail-lyrics-copy');
  copy.disabled=!copyText.trim();
  copy.onclick=copySongDetailLyrics;
 }else{
  card.showPopover?.();
  closeButton.focus?.({preventScroll:true});
 }
 document.addEventListener('keydown',onEscape);
 button.setAttribute('aria-expanded','true');
 updateExpandedLyrics();
}
function updateExpandedLyrics(){
 const state=expandedLyrics;
 if(!state?.card.isConnected||!state.synced)return;
 if(state.cues&&!hasFullLyrics(state.track)){closeExpandedLyrics();return;}
 let index=-1;
 if(current?.id===state.track.id&&(me||audio.currentTime<60)){
  index=state.cues?AifectLyrics.activeCueIndex(state.cues,audio.currentTime):lineAtTime()?.index??-1;
 }
 if(index===state.index)return;
 const last=state.lines[state.index],active=state.lines[index];
 last?.classList.toggle('is-current',false);last?.removeAttribute('aria-current');
 active?.classList.toggle('is-current',true);active?.setAttribute('aria-current','true');
 state.index=index;
}
function containsLyricTime(line,seconds){return line?.id===current?.id&&seconds>=line.from&&(seconds<line.until||(line.until>=current.duration&&seconds<=current.duration));}
function lineAtTime(seconds=audio.currentTime){return lyricLines.find(line=>containsLyricTime(line,seconds))||null;}
async function fetchCurrentLine(seconds=audio.currentTime,prefetch=false){
 if(!current||hasFullLyrics(current)||lyricPending||Date.now()<lyricRetryAt||lineAtTime(seconds))return;
 const t=current;seconds=Math.max(0,Math.min(seconds,t.duration));if(!me&&seconds>=60)return;
 const token=++lyricRequest;lyricPending={token,seconds,prefetch};
 try{
  const d=await api(`/api/tracks/${t.id}/lyrics/line?at=${seconds}`);if(token!==lyricRequest||t.id!==current?.id)return;
  const line=d.line?{...d.line,id:t.id,lines:d.lines||[]}:{id:t.id,from:0,until:me?t.duration:Math.min(t.duration,60),text:'',intro:false};
  if(!containsLyricTime(line,seconds))throw new Error('Invalid lyric interval');
  // Only keep nearby lines in memory; free listeners never receive a full transcript.
  lyricLines=[...lyricLines.filter(c=>c.from!==line.from),line].slice(-3);lyricRetryAt=0;
 }
 catch{if(token===lyricRequest)lyricRetryAt=Date.now()+5000;}
 finally{if(token===lyricRequest){lyricPending=null;updateSyncedLyrics(true);}}
}
function updateSyncedLyrics(force=false){
 if(window.AifectAudioAds?.active)return;
 if(current?.lyrics_access==='full'&&!hasFullLyrics(current))clearFullLyrics();
 updateExpandedLyrics();
 const limitReached=!me&&audio.currentTime>=60,full=hasFullLyrics(current),hasLyrics=current?.lyrics_mode==='synced',index=limitReached?-1:AifectLyrics.activeCueIndex(currentCues,audio.currentTime),cue=currentCues[index],hud=$('#player-lyric');
 const line=lineAtTime();if(line)lyricDisplay=line;
 // Bridge a slow natural transition briefly, but never carry a line across a seek.
 const display=line||(lyricDisplay&&lyricDisplay.id===current?.id&&audio.currentTime>=lyricDisplay.from&&audio.currentTime<lyricDisplay.until+LYRIC_TRANSITION_GRACE?lyricDisplay:null);
 const text=limitReached?'로그인하고 전체곡을 이어 들으세요':full?(cue?.text||'♪ '+(index<0?'전주':'간주')):display?(display.text||'♪ '+(display.intro?'전주':'간주')):'♪';
 const previewLines=limitReached?[]:full?currentCues.slice(Math.max(0,index),Math.max(0,index)+2):display?.lines?.filter(c=>c.time>=display.from).slice(0,2)||[];
 const previewText=previewLines.length?previewLines.map(c=>c.text||'♪').join('\n'):text;
 if(hud){
  // Advance the compact reading preview only; main lyrics and audio keep their clock.
  const at=Math.min(audio.currentTime+PLAYER_LYRIC_LEAD_SECONDS,current?.duration||0,me?Infinity:59.999),ahead=full?null:lineAtTime(at)||display;
  const cues=full?currentCues:(ahead?.lines||[]).filter(c=>c.time>=ahead.from),aheadIndex=AifectLyrics.activeCueIndex(cues,at),aheadCue=cues[aheadIndex];
  const aheadText=limitReached?text:aheadCue?(aheadCue.text||'♪ 간주'):full?'♪ '+(aheadIndex<0?'전주':'간주'):ahead?(ahead.text||'♪ '+(ahead.intro?'전주':'간주')):text;
  const rows=limitReached?[]:cues.slice(Math.max(0,aheadIndex),Math.max(0,aheadIndex)+2),twoLines=rows.length?rows.map(c=>c.text||'♪').join('\n'):aheadText;
  hud.hidden=!current||current.kind==='dubbing';hud.href=current?'#song/'+encodeURIComponent(current.id)+'?lyrics=1':'#home';
  // Two independent single-line rows keep long lyrics from hiding the next cue.
  hud.replaceChildren(...(hasLyrics?twoLines.split('\n').slice(0,2):current?['아직 등록된 가사가 없습니다.']:[]).map(text=>{const row=document.createElement('span');row.textContent=text;row.title=text;return row;}));
 }
 const state=lyricPanelState;if(state?.panel?.isConnected){const active=current?.id===state.panel.dataset.track,indexHere=active?index:-1;
  if(state.panel.dataset.mode==='line'){const el=$('#current-lyric-line');if(el){el.classList.add('lyric-preview-lines');el.textContent=active?previewText:'♪ 음악을 재생해 주세요';}const status=$('#lyrics-play-status');if(status)status.textContent=active?(lyricRetryAt>Date.now()&&!line?'가사를 불러오지 못했습니다. 잠시 후 다시 시도합니다.':'음악에 맞춰 현재·다음 가사이 바뀝니다.'):'이 곡을 재생하면 현재 가사가 표시됩니다.';}
  else if(force||state.index!==indexHere){state.index=indexHere;state.panel.querySelectorAll('.lyric-line').forEach((line,i)=>{line.classList.toggle('is-current',i===indexHere);if(i===indexHere)line.setAttribute('aria-current','true');else line.removeAttribute('aria-current');});$('#lyrics-play-status').textContent=!active?'이 곡을 재생하면 현재 가사를 따라갑니다.':index<0?'♪ 첫 가사를 기다리고 있습니다.':'가사를 누르면 해당 구간으로 이동합니다.';
   if(state.follow&&indexHere>=0){const scroller=state.panel.querySelector('.lyrics-scroll'),el=scroller.children[indexHere];if(el){const top=el.getBoundingClientRect().top-scroller.getBoundingClientRect().top+scroller.scrollTop-scroller.clientHeight/2+el.clientHeight/2;scroller.scrollTo({top,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});}}
  }
 }
 if(hasLyrics&&!full&&!limitReached){
  if(!line)void fetchCurrentLine();
  else if(!audio.paused&&line.until-audio.currentTime<=LYRIC_PREFETCH_SECONDS&&line.until<current.duration&&(me||line.until<60)&&!lineAtTime(line.until))void fetchCurrentLine(line.until,true);
 }
 if(typeof refreshListeningCaptions==='function')refreshListeningCaptions();
}
audio.addEventListener('seeking',()=>{lyricDisplay=null;lyricRequest++;lyricPending=null;lyricRetryAt=0;updateSyncedLyrics(true);});
for(const event of ['timeupdate','play','pause','seeked','loadedmetadata','ended','emptied'])audio.addEventListener(event,()=>updateSyncedLyrics());
