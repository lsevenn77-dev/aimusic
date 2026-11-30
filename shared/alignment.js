import {serializeLrc,parseLrc,MAX_LYRICS,lyricSourceLines} from './lyrics.js';
export const LYRIC_LANGUAGES={ko:'한국어',en:'영어',ja:'일본어',zh:'중국어',es:'스페인어',fr:'프랑스어',de:'독일어',pt:'포르투갈어'};
// Square-bracket annotations are removed everywhere; recognised round labels stay compatible.
export function cleanLyricSections(value){
 const source=lyricSourceLines(String(value??''));let removed=source.removed;
 const section=/^(?:intro|outro|verse|pre[ -]?chorus|(?:final[ -]?|last[ -]?)?chorus|post[ -]?chorus|bridge|hook|refrain|interlude|instrumental(?: break)?|breakdown|solo|ending|후렴|간주|전주|인트로|아웃트로|브릿지|브리지|벌스|코러스|프리코러스|(?:제\s*)?\d+\s*절)(?:\s*\d+)?(?:\s*[:：-].*)?$/i;
 const lines=[];
 for(const row of source.lines){
  const text=row.text.replace(/^(?:\[([^\]\n]+)\]|\(([^)\n]+)\))\s*/, (label,square,round)=>{
   if(!section.test((square||round).trim()))return label;removed++;return '';
  }).trim();
  if(text)lines.push({text,number:row.number});
 }
 return {text:lines.map(row=>row.text).join('\n'),lines,removed};
}
export function plainLyrics(value){
 const error=(message,tip,line)=>Object.assign(new Error(message),{tip,line});
 const lineAt=index=>value.slice(0,index).split(/\r\n?|\n/).length;
 if(typeof value!=='string')throw error('실제로 부르는 가사를 입력해 주세요.','words');
 if(value.length>6000){const line=lineAt(6000);throw error(`${line}번째 줄에서 원문이 6,000자를 넘었습니다. 구간 설명을 포함해 6,000자 이내로 줄여 주세요.`,'lines',line);}
 const timestamp=value.search(/\[\d{1,3}:/);
 if(timestamp>=0){const line=lineAt(timestamp);throw error(`${line}번째 줄에 시간 정보가 있습니다. ‘직접 싱크 등록 / LRC’를 선택해 주세요.`,'lrc',line);}
 const {lines,text,removed}=cleanLyricSections(value);
 if(!lines.length)throw error('실제로 부르는 가사를 한 줄 이상 입력해 주세요. 빈 줄과 구간 설명은 제외됩니다.',removed?'sections':'words');
 for(const [i,row] of lines.entries()){
  if(i===200)throw error(`${row.number}번째 줄에서 실제 가사가 200줄을 넘었습니다. 실제 부르는 가사를 200줄 이내로 정리해 주세요.`,'lines',row.number);
  if(row.text.length>300)throw error(`${row.number}번째 줄이 300자를 넘었습니다. 실제 부르는 구절에 맞춰 나눠 주세요.`,'lines',row.number);
  if(/^\[.*\]$/.test(row.text))throw error(`${row.number}번째 줄의 대괄호를 확인해 주세요. 실제로 부르는 가사는 대괄호 밖에 입력해 주세요.`,'sections',row.number);
 }
 return text;
}
export function alignedLrc(source,timings,duration){
 const lines=plainLyrics(source).split('\n');
 if(!Array.isArray(timings)||timings.length!==lines.length||!Number.isFinite(duration)||duration<5||duration>1200)throw new Error('자동 싱크 결과가 가사와 일치하지 않습니다.');
 const cues=[];let previous=-1;
 for(let i=0;i<lines.length;i++){
  const {start,end}=timings[i]||{};
  if(typeof start!=='number'||typeof end!=='number'||!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start||end>duration+.25||start<previous)throw new Error('자동 싱크 시간을 확인할 수 없습니다. 다시 시도해 주세요.');
  const from=Math.round(start*1000)/1000,to=Math.min(Math.round(end*1000)/1000,duration);
  if(to<=from)throw new Error('시작 시간을 찾지 못한 가사가 있습니다.');
  cues.push({time:from,text:lines[i]});previous=start;
  const next=i+1<lines.length?timings[i+1]?.start:duration;
  if(next-to>=3)cues.push({time:to,text:''});
 }
 const result=serializeLrc(parseLrc(serializeLrc(cues),duration));if(result.length>MAX_LYRICS)throw new Error('가사가 너무 깁니다. 줄 수를 줄여 다시 시도해 주세요.');return result;
}
