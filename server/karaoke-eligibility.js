import {KARAOKE_LYRIC_WHITESPACE_CODES} from '../shared/karaoke-eligibility.js';

// JSON-quote first, then split at closing brackets. Quotes, backslashes and
// control characters remain safely encoded; each row is a whole annotation
// segment rather than one character or a repeatedly copied suffix.
const visibleTextSQL=(source,allowNumeric)=>`(
 WITH chunks AS (
  SELECT key position,length(value)-length(replace(value,'[',''))-1 delta,
   CASE WHEN instr(value,'[')>0 THEN substr(value,1,instr(value,'[')-1) ELSE value END text
  FROM json_each('['||replace(json_quote(${source}),']','","')||']')
 ), levels AS (
  SELECT position,text,COALESCE(SUM(delta) OVER (ORDER BY position ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) raw_depth FROM chunks
 ), visible AS (
  SELECT text,raw_depth-MIN(0,MIN(raw_depth) OVER (ORDER BY position ROWS UNBOUNDED PRECEDING)) depth FROM levels
 ) SELECT COALESCE(MAX(trim(text,char(${KARAOKE_LYRIC_WHITESPACE_CODES.join(',')})||'0123456789.:')!='')${allowNumeric?" OR (MAX(text GLOB '*[0-9]*') AND NOT MAX(instr(text,':')>0))":''},0) FROM visible WHERE depth=0
)`;

// The running minimum clamps unmatched closing brackets at depth zero, matching
// hasKaraokeLyrics. A short prefix handles normal songs immediately. It only
// accepts non-timestamp text: numeric-only prefixes need the complete scan in
// case a later colon proves that the whole text consists of bare timecodes.
export const hasKaraokeLyricsSQL=(t='t')=>`(COALESCE(${t}.lyrics_mode,'none') NOT IN ('no_lyrics','later') AND CASE
 WHEN trim(substr(COALESCE(${t}.lyrics,''),1),char(${KARAOKE_LYRIC_WHITESPACE_CODES.join(',')})||'[]')='' THEN 0
 WHEN ${visibleTextSQL(`substr(COALESCE(${t}.lyrics,''),1,128)`,false)} THEN 1
 ELSE ${visibleTextSQL(`substr(COALESCE(${t}.lyrics,''),1)`,true)} END)`;
