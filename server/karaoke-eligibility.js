import {KARAOKE_LYRIC_WHITESPACE_CODES,KARAOKE_ROUND_SECTIONS} from '../shared/karaoke-eligibility.js';

const whitespace=`char(${KARAOKE_LYRIC_WHITESPACE_CODES.join(',')})`;
const roundNames=KARAOKE_ROUND_SECTIONS.map(name=>`'${name}'`).join(',');
const withoutRoundSections=source=>`(
 WITH groups AS (
  SELECT p.key,p.value,p.key<MAX(p.key) OVER () closed,
   CASE WHEN instr(p.value,'(')>0 THEN (SELECT value FROM json_each('['||replace(json_quote(p.value),'(','","')||']') ORDER BY key DESC LIMIT 1) END label
  FROM json_each('['||replace(json_quote(${source}),')','","')||']') p
 ), names AS (
  SELECT *,lower(trim(rtrim(trim(substr(label,1,instr(replace(replace(label,'：',':'),' -',':')||':',':')-1),${whitespace}),'0123456789'),${whitespace})) name FROM groups
 ), tags AS (
  SELECT *,trim(substr(name,CASE WHEN name LIKE '제%' THEN 2 ELSE 1 END,length(name)-1-(name LIKE '제%')),${whitespace}) number FROM names
 ) SELECT group_concat(part,'') FROM (SELECT
  CASE WHEN NOT closed THEN value
   WHEN name IN (${roundNames}) OR (name LIKE '%절' AND number!='' AND trim(number,'0123456789')='') THEN substr(value,1,length(value)-length(label)-1)
   ELSE value||')' END part FROM tags ORDER BY key)
)`;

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
const visibleLyrics=source=>`CASE
 WHEN trim(${source},${whitespace}||'[]')='' THEN 0
 WHEN ${visibleTextSQL(`substr(${source},1,128)`,false)} THEN 1
 ELSE ${visibleTextSQL(source,true)} END`;

export const hasKaraokeLyricsSQL=(t='t')=>{
 const source=`substr(COALESCE(${t}.lyrics,''),1)`;
 return `(COALESCE(${t}.lyrics_mode,'none') NOT IN ('no_lyrics','later') AND CASE
  WHEN instr(${source},'(')>0 AND instr(${source},')')>0 THEN (SELECT ${visibleLyrics('lyric_without_sections')} FROM (SELECT ${withoutRoundSections(source)} lyric_without_sections))
  ELSE ${visibleLyrics(source)} END)`;
};

// A new build waits for submitted automatic timings to be applied.
export const karaokeLyricsReadySQL=(t='t')=>`${hasKaraokeLyricsSQL(t)} AND NOT EXISTS(SELECT 1 FROM lyric_jobs lyric WHERE lyric.track_id=${t}.id AND lyric.state IN ('queued','processing','ready'))`;
