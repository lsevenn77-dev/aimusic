export const commercialUseLabel='제작자 허락 후 무료 상업적 이용 허용';
export const commercialUseNotice='제작자 허락 후 무료 상업적 이용 가능';

const permission='상\\s*업\\s*(?:적(?:\\s*(?:인|으\\s*로))?|용)?\\s*(?:이\\s*용|사\\s*용)\\s*';
const negative=new RegExp(permission+'(?:불\\s*가|금\\s*지|불\\s*허|(?:가\\s*능|허\\s*용)\\s*(?:하\\s*지\\s*않|하\\s*지\\s*못|이?\\s*아니|되\\s*지\\s*않|되\\s*지\\s*못))','iu');
const phrases=new RegExp([
 permission+'(?:가\\s*능(?:한)?|허\\s*용(?:된)?)',
 '(?:상\\s*업\\s*용\\s*무\\s*료|무\\s*료\\s*상\\s*업\\s*용)\\s*(?:음\\s*악|음\\s*원)',
 '무\\s*료\\s*(?:bgm(?![a-z])|배\\s*경\\s*음\\s*악)',
 '(?:영\\s*상\\s*(?:제\\s*작\\s*)?용|유\\s*튜\\s*브|광\\s*고\\s*용|게\\s*임\\s*용)\\s*무\\s*료\\s*(?:음\\s*악|음\\s*원)',
 '\\bfree\\s*(?:music\\s*for\\s*commercial\\s*use|commercial\\s*music)(?![a-z])'
].join('|'),'giu');

export function commercialSearchIntent(query,flag){
 const normalized=query.normalize('NFKC');
 let found=false;
 const q=negative.test(normalized)?query:normalized.replace(phrases,()=>{found=true;return ' ';});
 return {q:found?q.trim().replace(/\s+/gu,' '):query,commercial:flag==='1'||flag!=='0'&&found};
}
