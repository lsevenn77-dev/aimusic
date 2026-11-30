// This is a lyric-presence check, not a word-sync requirement. Older releases
// stored readable plain lyrics under mode=none; keep those songs available.
export const KARAOKE_LYRIC_WHITESPACE_CODES=/* @__PURE__ */Object.freeze([9,10,11,12,13,32,133,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8203,8204,8205,8206,8207,8232,8233,8234,8235,8236,8237,8238,8239,8287,8288,8294,8295,8296,8297,12288,65279]);
let lyricWhitespace;
export function hasKaraokeLyrics(track={}){
 if(['no_lyrics','later'].includes(track.lyrics_mode)||typeof track.lyrics!=='string')return false;
 lyricWhitespace??=new Set(KARAOKE_LYRIC_WHITESPACE_CODES.map(code=>String.fromCodePoint(code)));
 let depth=0,digits=false,colon=false;
 for(const character of track.lyrics){
  // SQLite text functions stop at NUL, so reject a control-only legacy suffix
  // consistently here as well. Ordinary creator text is never rewritten.
  if(character==='\0')break;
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
