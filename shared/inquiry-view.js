import {escapeHTML as esc} from './site-info.js';
import {inquiryDisplayStates} from './support-cases.js';

export function inquiryBadge(status, admin=false) {
 const label=admin&&status==='followup'?'추가 문의 · 답변 대기':inquiryDisplayStates[status];
 return `<span class="inquiry-badge" data-status="${esc(status)}">${esc(label)}</span>`;
}

export function inquiryTimeline(messages,{path,member,date,admin=false,edit=()=>''}) {
 const profileImage=member?.profile_id&&member.image_version
  ?'/media/producer/'+encodeURIComponent(member.profile_id)+'?v='+encodeURIComponent(member.image_version)
  :'/assets/default-avatar.webp?v=20261130-gray-headphones';
 return messages.map(message=>{
  const operator=message.author_role==='operator',id=esc(message.id);
  const name=operator?'아이팩트 고객센터':member?.display_name||member?.name||(admin?'회원':'나');
  const label=operator?'':message.sequence===1?'최초 문의':'추가 문의';
  const avatar=operator?'/assets/brand/20261117/aifect-icon-48.png':profileImage;
  const prefix=path+'/image/'+encodeURIComponent(message.id);
  const attachments=[...(message.has_image?[null]:[]),...message.images].map((position,i)=>{
   const src=esc(position===null?prefix:prefix+'/'+position);
   const tools=admin?` data-message="${id}" data-position="${position??''}"`:'';
   return `<button type="button" class="inquiry-thumbnail" data-support-image="${src}"${tools} aria-label="첨부 이미지 ${i+1} 확대"><img src="${src}" alt="" loading="lazy"></button>`;
  }).join('');
  return `<article class="inquiry-message inquiry-message--${operator?'operator':'member'}" data-inquiry-message="${id}" tabindex="-1">
   <header class="inquiry-author">
    <img class="inquiry-avatar" src="${esc(avatar)}" alt="" width="40" height="40">
    <div><div class="inquiry-author-name"><strong>${esc(name)}</strong>${label?`<span class="inquiry-message-type">${label}</span>`:''}</div>
     <div class="inquiry-time"><time datetime="${new Date(message.created*1000).toISOString()}">${esc(date(message.created))}</time>${message.edited_at?' <span>· 수정됨</span>':''}</div>
    </div>
   </header>
   <p class="inquiry-message-body">${esc(message.body)}</p>
   ${attachments?`<div class="inquiry-attachments">${attachments}</div>`:''}${operator?edit(message):''}
  </article>`;
 }).join('');
}
