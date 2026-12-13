import {escapeHTML as esc} from './site-info.js';
import {squareMark} from './web-brand.js';

export const loungeCategories=Object.freeze({free:'자유',music:'음악 이야기',tracks:'곡 소개',questions:'질문·답변',tips:'정보·팁',feedback:'피드백',notice:'공지'});
export const loungeTeam=Object.freeze({name:'아이펙트팀',avatar:squareMark});
export const loungeTeamByline=`<span class="lounge-author"><img src="${loungeTeam.avatar}" alt="" width="22" height="22"><span>${loungeTeam.name}</span></span>`;
export const loungeCategoryBadge=category=>`<span class="lounge-category" data-lounge-category="${esc(category)}">${esc(loungeCategories[category])}</span>`;
export const loungeSearchScopes=Object.freeze({all:'전체 검색',title:'제목',body:'본문',author:'작성자'});
export const loungeLimits=Object.freeze({title:120,body:8000,documentBytes:256*1024,comment:1000,images:5,imageBytes:700000,imageInputMB:5,music:10,videos:10,page:25});
export const loungePath='/lounge';
export const loungeIntro='음악으로 만나고, 이야기로 가까워지는 공간.';
export const unavailableTrack='현재 감상할 수 없는 곡입니다.';
export const loungeTarget=kind=>kind==='lounge_post'||kind==='lounge_comment';
export const loungeReasons=Object.freeze({
 abuse:'욕설 및 비방',attack:'인신공격',hate:'혐오 및 차별',privacy:'개인정보 노출',spam:'광고 및 도배',
 copyright:'저작권 침해',sexual:'음란 및 부적절한 콘텐츠',fraud:'사기 및 피싱',other:'기타 이용 수칙 위반',correction:'운영 조치 정정'
});
export const loungeActions=Object.freeze({
 advise:'수정 권고',warn:'경고',hide:'비공개',delete:'삭제',restore:'공개 복구',restrict:'이용 제한',release:'이용 제한 해제',
 cancel:'경고·수정 권고 취소',
 notice:'공지로 변경',unnotice:'공지 해제',edit:'공지 수정',pin:'상단 고정',unpin:'고정 해제',flag:'검토 대상으로 지정',review:'검토 완료',dismiss:'신고 기각',memo:'내부 메모'
});
export const loungeScopes=Object.freeze({post:'게시글 작성 제한',comment:'댓글 작성 제한',both:'게시글 및 댓글 작성 제한',service:'서비스 이용 제한'});
export const loungeSanctionHref=id=>'#notifications?sanction='+encodeURIComponent(id);
export const loungeMemberHref=id=>'/admin/dashboard?member='+encodeURIComponent(id);

export const loungeNoticeTones=Object.freeze({mint:'핵심 소제목 · 민트',purple:'참여 소제목 · 보라',coral:'이용 수칙 소제목 · 코랄'});

function noticeListItem(text){
 const match=/^\[말머리:([a-z]+)\](.*)$/.exec(text),category=match?.[1];
 if(!category||category==='notice'||!Object.hasOwn(loungeCategories,category))return inline(text);
 return '<span class="lounge-notice-label" data-lounge-category="'+category+'">'+esc(loungeCategories[category])+'</span>'+inline(match[2]);
}
export function loungeHref(value){
 if(typeof value!=='string'||value.length>2048||!/^https?:\/\//i.test(value)||/[\s\\\u0000-\u001f\u007f]/u.test(value))return null;
 try{
  const url=new URL(value);
  return url.hostname&&!url.username&&!url.password&&url.href.length<=2048?url.href:null;
 }catch{return null;}
}
export const loungeCode=(text,copy=false)=>'<div class="lounge-code">'+
 (copy?'<button type="button" class="small-button" data-lounge-copy>복사</button>':'')+'<pre><code>'+esc(text)+'</code></pre></div>';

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
export function loungeBody(value,{copy=false,notice=false}={}){
 const listItem=notice?noticeListItem:inline;
 const lines=value.replace(/\r\n?/g,'\n').split('\n'),out=[];
 let type='',block=[];
 const flush=()=>{
  if(!block.length){type='';return;}
  if(type==='code')out.push(loungeCode(block.join('\n'),copy));
  else if(type==='ul'||type==='ol')out.push('<'+type+'>'+block.map(t=>'<li>'+listItem(t)+'</li>').join('')+'</'+type+'>');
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
  if(notice){
   const heading=/^## \[([a-z]+)\] (.+)$/.exec(line);
   if(heading&&Object.hasOwn(loungeNoticeTones,heading[1])){
    flush();out.push('<h2 class="lounge-notice-heading" data-tone="'+heading[1]+'">'+esc(heading[2])+'</h2>');continue;
   }
   if(line==='---'){flush();out.push('<hr class="lounge-notice-rule">');continue;}
  }
  const match=/^(> ?|[-*] |\d+\. )(.*)$/.exec(line);
  const next=!match?'p':match[1][0]==='>'?'quote':/^\d/.test(match[1])?'ol':'ul';
  if(next!==type){flush();type=next;}
  block.push(match?match[2]:line);
 }
 flush();
 return out.join('');
}

// Rows arrive oldest first. Keep sibling order and attach only to visible earlier replies.
export function loungeReplyOrder(rows){
 const roots=[],seen=new Map();
 for(const row of rows){
  const node={row,children:[]};
  (seen.get(row.reply_to_id)?.children||roots).push(node);
  seen.set(row.id,node);
 }
 const ordered=[],stack=roots.reverse();
 while(stack.length){
  const node=stack.pop();
  ordered.push(node.row);
  for(let i=node.children.length-1;i>=0;i--)stack.push(node.children[i]);
 }
 return ordered;
}
