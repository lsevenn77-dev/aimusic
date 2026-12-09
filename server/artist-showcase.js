import {fail} from './db.js';
import {loungeVideoId,loungeVideoURL} from '../shared/lounge-content.js';
import {socialLinks} from '../shared/profile-links.js';

export function validatedSocialLinks(value) {
 try { return socialLinks(value); } catch (error) { fail(400,error.message); }
}

const metadataCache = new Map();
export async function youtubeMetadata(id, cache=true) {
 if (!loungeVideoId(id)) fail(400,'유튜브 영상 주소를 확인해 주세요.');
 const cached = metadataCache.get(id);
 if (cache && cached?.until > Date.now()) return cached.result;
 const url = loungeVideoURL(id);
 const result = (async()=>{
  try {
   const endpoint = 'https://www.youtube.com/oembed?'+new URLSearchParams({url,format:'json'});
   const response = await fetch(endpoint,{redirect:'manual',signal:AbortSignal.timeout(3500),cf:{cacheTtl:300}});
   if (!response.ok) return null;
   const data = await response.json();
   const title = typeof data.title === 'string' ? data.title.trim().slice(0,200) : '';
   if (!title) return null;
   const thumbnail = typeof data.thumbnail_url === 'string' && /^https:\/\/(?:i(?:[1-4])?\.ytimg\.com|img\.youtube\.com)\/(?:vi|vi_webp)\//.test(data.thumbnail_url)
    ? data.thumbnail_url : 'https://i.ytimg.com/vi/'+id+'/hqdefault.jpg';
   return {id,url,original_title:title,thumbnail_url:thumbnail};
  } catch { return null; }
 })();
 if (!cache) return result;
 const entry = {result,until:Date.now()+300000};
 metadataCache.set(id,entry);
 if (metadataCache.size > 256) metadataCache.delete(metadataCache.keys().next().value);
 if (!await result) entry.until = Date.now()+20000;
 return result;
}

export function readShowcase(encoded) {
 const stored = JSON.parse(encoded || '{}');
 return {social_links:stored.social_links || {},featured_type:stored.featured_type || 'gallery',
  featured_video_id:stored.featured_video_id || '',videos:stored.videos || []};
}

export async function prepareShowcase(input, previous) {
 if (!input || !['gallery','video'].includes(input.featured_type) || !Array.isArray(input.videos) || input.videos.length > 200)
  fail(400,'대표 콘텐츠와 영상 목록을 확인해 주세요.');
 const links = validatedSocialLinks(input.social_links);
 const ids = new Set(), existing = new Map(previous.videos.map(v=>[v.id,v]));
 const videos = [];
 for (const item of input.videos) {
  if (!loungeVideoId(item?.id) || typeof item.display_title !== 'string' || item.display_title.length > 200)
   fail(400,'영상 주소와 표시 제목을 확인해 주세요.');
  if (ids.has(item.id)) fail(409,'이미 등록된 영상입니다.');
  ids.add(item.id);
  const prior = existing.get(item.id);
  const metadata = prior || await youtubeMetadata(item.id);
  if (!metadata) fail(422,'YouTube에서 영상 정보를 확인할 수 없습니다. 공개 상태와 주소를 확인해 주세요.');
  videos.push({...metadata,display_title:item.display_title.trim(),registered_at:prior?.registered_at ?? Date.now()});
 }
 const featured = input.featured_video_id;
 if (typeof featured !== 'string' || featured && !ids.has(featured) && featured !== previous.featured_video_id)
  fail(400,'등록한 영상 중 대표 영상을 선택해 주세요.');
 const selected = ids.has(featured) ? featured : '';
 return {social_links:links,featured_type:selected ? input.featured_type : 'gallery',featured_video_id:selected,videos};
}
