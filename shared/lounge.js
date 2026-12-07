import {escapeHTML as esc} from './site-info.js';
import {squareMark} from './web-brand.js';

export const loungeCategories=Object.freeze({free:'자유',music:'음악 이야기',tracks:'곡 소개',questions:'질문·답변',tips:'정보·팁',feedback:'피드백',notice:'공지'});
export const loungeTeam=Object.freeze({name:'아이펙트팀',avatar:squareMark});
export const loungeTeamByline=`<span class="lounge-author"><img src="${loungeTeam.avatar}" alt="" width="22" height="22"><span>${loungeTeam.name}</span></span>`;
export const loungeCategoryBadge=category=>`<span class="lounge-category" data-lounge-category="${esc(category)}">${esc(loungeCategories[category])}</span>`;
export const loungeSearchScopes=Object.freeze({all:'전체 검색',title:'제목',body:'본문',author:'작성자'});
export const loungeLimits=Object.freeze({title:120,body:8000,comment:1000,images:5,imageBytes:700000,page:25});
export const loungePath='/lounge';
export const loungeIntro='음악으로 만나고, 이야기로 가까워지는 공간.';
export const unavailableTrack='현재 감상할 수 없는 곡입니다.';
export const loungeTarget=kind=>kind==='lounge_post'||kind==='lounge_comment';

function inline(text){
 return text.split(/(\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^\s)]+\))/g).map(token=>{
  if(token.startsWith('**')&&token.endsWith('**')&&token.length>4)return '<strong>'+esc(token.slice(2,-2))+'</strong>';
  const link=/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/i.exec(token);
  if(link){
   try{
    const url=new URL(link[2]);
    if(url.hostname&&!url.username&&!url.password)return '<a href="'+esc(url.href)+'" target="_blank" rel="noopener noreferrer ugc nofollow">'+esc(link[1])+'</a>';
   }catch{}
  }
  return esc(token);
 }).join('');
}
export function loungeBody(value,{copy=false}={}){
 const lines=value.replace(/\r\n?/g,'\n').split('\n'),out=[];
 let type='',block=[];
 const flush=()=>{
  if(!block.length){type='';return;}
  if(type==='code')out.push('<div class="lounge-code">'+(copy?'<button type="button" class="small-button" data-lounge-copy>복사</button>':'')+'<pre><code>'+esc(block.join('\n'))+'</code></pre></div>');
  else if(type==='ul'||type==='ol')out.push('<'+type+'>'+block.map(t=>'<li>'+inline(t)+'</li>').join('')+'</'+type+'>');
  else {const tag=type==='quote'?'blockquote':'p';out.push('<'+tag+'>'+block.map(inline).join('<br>')+'</'+tag+'>');}
  block=[];type='';
 };
 for(let i=0;i<lines.length;i++){
  const line=lines[i];
  if(/^\x60{3}\s*$/.test(line)){
   if(type==='code'){flush();continue;}
   if(lines.slice(i+1).some(next=>/^\x60{3}\s*$/.test(next))){flush();type='code';continue;}
  }
  if(type==='code'){block.push(line);continue;}
  if(!line.trim()){flush();continue;}
  const match=/^(> ?|[-*] |\d+\. )(.*)$/.exec(line);
  const next=!match?'p':match[1][0]==='>'?'quote':/^\d/.test(match[1])?'ol':'ul';
  if(next!==type){flush();type=next;}
  block.push(match?match[2]:line);
 }
 flush();
 return out.join('');
}
