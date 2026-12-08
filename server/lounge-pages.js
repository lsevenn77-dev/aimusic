import {blockedContext} from './account-safety.js';
import {viewer} from './auth.js';
import {one,rows} from './db.js';
import {loungeBody,loungeCategoryBadge,loungeImage,loungeImageURL,loungeIntro,loungePath,loungeTeamByline,loungeVideoURL,renderLoungeDocument,unavailableTrack} from '../shared/lounge-content.js';
import {escapeHTML as esc} from '../shared/site-info.js';
import {loungeDetail,loungeList,postVisible} from './lounge-read.js';

const site='https://aifect.co.kr';
const xmlHead='<?xml version="1.0" encoding="UTF-8"?>';
const xmlNS='xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';
export async function loungeSitemap(req,env,path){
 const match=/^\/lounge-sitemap(?:-(\d{1,6}))?\.xml$/.exec(path);
 if(!match||!['GET','HEAD'].includes(req.method))return null;
 const count=1000,page=Number(match[1]||0);
 const headers={'content-type':'application/xml; charset=utf-8','cache-control':'no-store'};
 if(!page){
  const row=await one(env,`SELECT count(*) n FROM lounge_posts p WHERE ${postVisible()}`);
  const links=Array.from({length:Math.max(1,Math.ceil(row.n/count))},(_,i)=>`<sitemap><loc>${site}/lounge-sitemap-${i+1}.xml</loc></sitemap>`);
  return new Response(req.method==='HEAD'?null:xmlHead+`<sitemapindex ${xmlNS}>${links.join('')}</sitemapindex>`,{headers});
 }
 const entries=await rows(env,`SELECT p.id,p.updated FROM lounge_posts p WHERE ${postVisible()} ORDER BY p.created DESC,p.id DESC LIMIT ? OFFSET ?`,count,(page-1)*count);
 const links=entries.map(p=>`<url><loc>${site}${loungePath}/${esc(p.id)}</loc><lastmod>${new Date(p.updated*1000).toISOString()}</lastmod></url>`);
 if(page===1)links.unshift(`<url><loc>${site}${loungePath}</loc></url>`);
 return new Response(req.method==='HEAD'?null:xmlHead+`<urlset ${xmlNS}>${links.join('')}</urlset>`,{status:links.length?200:404,headers});
}

export async function loungePage(req,env,path){
 if(!['GET','HEAD'].includes(req.method))return null;
 const url=new URL(req.url),board=/^\/lounge(?:\/([\w-]{1,96})(\/edit)?)?\/?$/.exec(path);
 const support=/^\/support\/(new|inquiries)(?:\/([\w-]{1,96}))?\/?$/.exec(path);
 if(!board&&!support)return null;
 if(path.endsWith('/'))return new Response(null,{status:308,headers:{location:path.slice(0,-1)+url.search,'cache-control':'no-store'}});
 const q=url.searchParams,me=await viewer(req,env);
 const editing=board&&(board[1]==='write'||!!board[2]);
 let title=support?'고객센터 1:1 문의':'라운지',description=support?'비공개 고객 문의를 작성하거나 답변을 확인합니다.':loungeIntro;
 let html='',status=200,noindex=!!support||!!editing;
 if(support){
  const memberId=support[2];
  const owned=!memberId||!me||await one(env,'SELECT id FROM support_inquiries WHERE id=? AND user_id=?',memberId,me.id);
  if(!owned)status=404;
  html=`<h1>${title}</h1><p>${owned?(me?'문의 내역을 불러오는 중입니다.':'로그인 후 이용할 수 있습니다.'):'문의를 찾을 수 없습니다.'}</p><a href="/contact">고객센터</a>`;
 }else if(editing){
  html=`<h1>${title}</h1><p>${me?'라운지를 불러오는 중입니다.':'로그인 후 이용할 수 있습니다.'}</p><a href="/lounge">라운지 목록</a>`;
 }else{
  const scoped=await blockedContext(env,me);
  try{
   if(board[1]){
    const post=await loungeDetail(scoped,board[1],me);
    if(post.state==='public'){
     const notice=post.category==='notice';
     title=post.title;description=(notice?post.body.replace(/^## \[[a-z]+\] /gm,''):post.body).replace(/\s+/g,' ').slice(0,160);
     const tracks=new Map((post.tracks||[]).map(track=>[track.id,track]));
     const body=post.document?renderLoungeDocument(post.document,{
      image:id=>loungeImage(loungeImageURL(post.id,id),'게시글 첨부 사진'),
      youtube:({id})=>`<p><a href="${loungeVideoURL(id)}">YouTube에서 보기</a></p>`,
      music:({id})=>{
       const track=tracks.get(id);
       return track?`<p><a href="/#song/${encodeURIComponent(id)}">${esc(track.title)}</a> · ${esc(track.artist)}</p>`:
        '<p class="lounge-track-unavailable">'+unavailableTrack+'</p>';
      }
     }):loungeBody(post.body,{notice});
     html=`<article>${loungeCategoryBadge(post.category)}<h1>${esc(title)}</h1>
      <p>${post.category==='notice'?loungeTeamByline:esc(post.author)}</p><div class="lounge-body${post.document?' lounge-rich-body':''}">${body}</div>
      <a href="/lounge">라운지 목록</a></article>`;
    }else{
     noindex=true;
     html='<h1>라운지</h1><p>공개가 제한된 게시글입니다.</p><a href="/lounge">라운지 목록</a>';
    }
   }else{
    const {items}=await loungeList(scoped,q);
    noindex=q.size>0;
    html=`<h1>라운지</h1>${items.length?'<ul>'+items.map(p=>`<li><a href="/lounge/${esc(p.id)}">${esc(p.title)}</a></li>`).join('')+'</ul>':'<p>아직 게시글이 없습니다.</p>'}`;
   }
  }catch(error){
   if(!error.status)throw error;
   status=error.status;noindex=true;description=String(error.message);
   html=`<h1>라운지</h1><p>${esc(description)}</p><a href="/lounge">라운지 목록</a>`;
  }
 }
 const asset=await env.ASSETS.fetch(new Request(new URL('/aifect-shell.txt',req.url)));
 if(!asset.ok)return asset;
 const canonicalUrl=site+(board&&!board[1]?loungePath:path),pageTitle=esc(title+' | AIFECT'),escapedDescription=esc(description);
 const shell=(await asset.text()).replace(/(src|href)="\/(aifect-app-[a-f0-9]{16}\.(?:js|css))"/g,'$1="/cached-$2"')
   .replace(/<title>[^<]*<\/title>/,()=>`<title>${pageTitle}</title>`)
   .replace(/<meta name="description"[^>]*>/,()=>`<meta name="description" content="${escapedDescription}">`)
  .replace(/<link rel="canonical"[^>]*>/,`<link rel="canonical" href="${esc(canonicalUrl)}">`)
  .replace(/<meta property="og:(type|url|title|description)"[^>]*>/g,(_,key)=>`<meta property="og:${key}" content="${{type:board?.[1]&&!noindex?'article':'website',url:esc(canonicalUrl),title:pageTitle,description:escapedDescription}[key]}">`)
  .replace('</head>',(noindex?'<meta name="robots" content="noindex, nofollow">':'')+'</head>')
   .replace(/<main id="main"[^>]*>[\s\S]*?<\/main>/,()=>`<main id="main" tabindex="-1" class="lounge-page"${board?' data-lounge-page':''}><section class="lounge-content">${html}</section></main>`);
 return new Response(req.method==='HEAD'?null:shell,{status,headers:{
  'content-type':'text/html; charset=utf-8','cache-control':'private, no-store','x-content-type-options':'nosniff',
  ...(noindex?{'x-robots-tag':'noindex, nofollow'}:{})
 }});
}
