export {hasKaraokeLyrics} from './karaoke-eligibility.js';

export const MAX_LYRICS=12000;
export const isEmptyLyricsMode=mode=>['none','no_lyrics','later'].includes(mode);
export function cleanLyricAnnotations(value,preserveLrc=false,selection=null,onRemove){
 const source=String(value??'');let text='',cursor=0,depth=0,start=0,removed=0;
 const position=value=>Math.max(0,Math.min(source.length,Number(value)||0));
 const from=position(selection?.start),to=position(selection?.end);let selectionStart=from,selectionEnd=to;
 for(let i=0;i<source.length;i++){
  if(source[i]==='['){if(!depth)start=i;depth++;}
  else if(source[i]===']'&&depth&&!--depth){
   const label=source.slice(start,i+1);
   if(preserveLrc&&/^\[(?:\d{1,3}:\d{2}(?:[.:]\d{1,3})?|(?:ar|al|ti|by|re|ve|length|offset):[^\]]*)\]$/i.test(label))continue;
   text+=source.slice(cursor,start);cursor=i+1;removed++;onRemove?.(start,cursor);
   selectionStart-=Math.min(label.length,Math.max(0,from-start));selectionEnd-=Math.min(label.length,Math.max(0,to-start));
  }
 }
 const result={text:text+source.slice(cursor),removed};
 if(selection)Object.assign(result,{selectionStart,selectionEnd});return result;
}
// Keep the origin of each surviving line, including when a bracketed note spans lines.
export function lyricSourceLines(source,preserveLrc=false){
 const gaps=[];let skipped=0;
 const cleaned=cleanLyricAnnotations(source,preserveLrc,null,(start,end)=>{
  gaps.push({at:start-skipped,length:end-start});skipped+=end-start;
 });
 const lines=[];let gap=0,removedChars=0,previous=0,number=1;
 for(const match of cleaned.text.matchAll(/[^\r\n]+/g)){
  const text=match[0].trim();if(!text)continue;
  const at=match.index+match[0].indexOf(text);
  while(gap<gaps.length&&gaps[gap].at<=at)removedChars+=gaps[gap++].length;
  const offset=at+removedChars;
  number+=(source.slice(previous,offset).match(/\r\n?|\n/g)||[]).length;previous=offset;
  lines.push({text,number});
 }
 return {lines,removed:cleaned.removed};
}
export function timestamp(seconds){
 const ms=Math.round(seconds*1000),minutes=Math.floor(ms/60000),rest=ms%60000;
 return `${String(minutes).padStart(2,'0')}:${String(Math.floor(rest/1000)).padStart(2,'0')}.${String(rest%1000).padStart(3,'0')}`;
}
export function parseLrc(input,maxSeconds=1200){
 if(typeof input!=='string'||input.length>MAX_LYRICS)throw new Error('가사는 최대 12,000자까지 등록할 수 있습니다.');
 const {lines}=lyricSourceLines(input,true),entries=[];let offset=0;
 for(const {text} of lines){const m=/^\[offset:([+-]?\d+)\]$/i.exec(text);if(m)offset=Number(m[1])/1000;}
 for(const row of lines){
  let line=row.text;if(/^\[(ar|al|ti|by|re|ve|length|offset):[^\]]*\]$/i.test(line))continue;
  const invalid=message=>Object.assign(new Error(`${row.number}번째 줄${message}`),{line:row.number,tip:'lrc'});
  const times=[];let m;
  while((m=/^\[(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?\]/.exec(line))){times.push(Number(m[1])*60+Number(m[2])+Number('0.'+(m[3]||'0'))+offset);line=line.slice(m[0].length);}
  if(!times.length)throw invalid('의 시작 시간을 [00:12.500] 형식으로 지정해 주세요.');
  const text=line.trim();if(text.length>500)throw invalid('이 500자를 넘었습니다. 부르는 구절에 맞춰 나눠 주세요.');
  for(const value of times){const time=Math.round(value*1000)/1000;if(!Number.isFinite(time)||time<0||time>maxSeconds)throw invalid('의 시간을 곡의 재생 범위 안으로 지정해 주세요.');entries.push({time,text});}
  if(entries.length>500)throw invalid('에서 500개 구절을 넘었습니다. 가사와 시간 표시를 확인해 주세요.');
 }
 if(!entries.some(c=>c.text))throw new Error('시간을 지정한 가사를 한 줄 이상 입력해 주세요.');
 entries.sort((a,b)=>a.time-b.time);
 const cues=[];for(const entry of entries){const last=cues.at(-1);if(last?.time===entry.time){if(entry.text)last.text=last.text?last.text+'\n'+entry.text:last.text;}else cues.push({...entry});}
 return cues;
}
export function serializeLrc(cues){return cues.flatMap(c=>(c.text||'').split('\n').map(text=>`[${timestamp(c.time)}]${text}`)).join('\n');}
export function activeCueIndex(cues,seconds){
 if(!Number.isFinite(seconds)||seconds<0)return -1;
 let lo=0,hi=cues.length-1,found=-1;while(lo<=hi){const mid=(lo+hi)>>1;if(cues[mid].time<=seconds){found=mid;lo=mid+1;}else hi=mid-1;}return found;
}
