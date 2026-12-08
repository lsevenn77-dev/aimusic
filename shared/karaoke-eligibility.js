// This is a lyric-presence check, not a word-sync requirement. Older releases
// stored readable plain lyrics under mode=none; keep those songs available.
export const KARAOKE_LYRIC_WHITESPACE_CODES=/* @__PURE__ */Object.freeze([9,10,11,12,13,32,133,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8203,8204,8205,8206,8207,8232,8233,8234,8235,8236,8237,8238,8239,8287,8288,8294,8295,8296,8297,12288,65279]);
export const KARAOKE_ROUND_SECTIONS = /* @__PURE__ */Object.freeze(["intro","outro","verse","prechorus","pre chorus","pre-chorus","chorus","finalchorus","final chorus","final-chorus","lastchorus","last chorus","last-chorus","postchorus","post chorus","post-chorus","bridge","hook","refrain","interlude","instrumental","instrumental break","breakdown","solo","ending","후렴","간주","전주","인트로","아웃트로","브릿지","브리지","벌스","코러스","프리코러스"]);
const SECTION_NAMES = new Set(KARAOKE_ROUND_SECTIONS);
const whitespace = KARAOKE_LYRIC_WHITESPACE_CODES.map(code=>String.fromCodePoint(code)).join('');
const edgeWhitespace = new RegExp(`^[${whitespace}]+|[${whitespace}]+$`,'g');
const numberedKoreanSection = new RegExp(`^(?:제[${whitespace}]*)?[0-9]+[${whitespace}]*절$`);
const trimSection = value => value.replace(edgeWhitespace,'');
function stripRoundSections(text){
 return text.replace(/\(([^()]*)\)/g,(whole,label)=>{
  const name=trimSection(trimSection(label.split(/[:：]| -/,1)[0]).replace(/[0-9]+$/,'')).replace(/[A-Z]/g,letter=>letter.toLowerCase());
  return SECTION_NAMES.has(name)||numberedKoreanSection.test(name)?'':whole;
 });
}
let lyricWhitespace;
export function hasKaraokeLyrics(track={}){
 if(['no_lyrics','later'].includes(track.lyrics_mode)||typeof track.lyrics!=='string')return false;
 lyricWhitespace??=new Set(whitespace);
 let depth=0,digits=false,colon=false;
 // SQLite text functions stop at NUL, including in an old stored lyric.
 const lyrics=stripRoundSections(track.lyrics.split('\0',1)[0]);
 for(const character of lyrics){
  if(character==='['){depth++;continue;}
  if(character===']'){depth=Math.max(0,depth-1);continue;}
  if(depth||lyricWhitespace.has(character))continue;
  if('0123456789'.includes(character)){digits=true;continue;}
  if(character===':'){colon=true;continue;}
  if(character!=='.')return true;
 }
 // Also exclude bare timestamp-only legacy text, while retaining numeric lyrics.
 return digits&&!colon;
}
