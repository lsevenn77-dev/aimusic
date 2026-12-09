export {parseLoungeVideo} from './lounge-content.js';

export const services = {
 instagram: ['Instagram','instagram.com','www.instagram.com'],
 youtube: ['YouTube','youtube.com','www.youtube.com','m.youtube.com','youtu.be'],
 tiktok: ['TikTok','tiktok.com','www.tiktok.com','m.tiktok.com','vm.tiktok.com','vt.tiktok.com'],
 threads: ['Threads','threads.net','www.threads.net','threads.com','www.threads.com'],
 x: ['X','x.com','www.x.com','twitter.com','www.twitter.com','mobile.twitter.com'],
 facebook: ['Facebook','facebook.com','www.facebook.com','m.facebook.com','fb.com','fb.me'],
 website: ['공식 홈페이지']
};

export function socialURL(service, value) {
 if (!Object.hasOwn(services, service) || typeof value !== 'string') return null;
 const text = value.trim();
 if (text.length > 2048 || !/^https:\/\//i.test(text) || /[\s\\\u0000-\u001f\u007f]|%(?:00|0a|0d)/i.test(text)) return null;
 try {
  const url = new URL(text);
  if (url.username || url.password || url.href.length > 2048) return null;
  if (service === 'website') {
   const host = url.hostname;
   if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]+)$/i.test(host) ||
       /\.(?:localhost|local|internal|lan|test|invalid|example|home|arpa|onion)$/i.test(host)) return null;
  } else {
   if (url.port || !services[service].slice(1).includes(url.hostname) ||
       /^\/(?:redirect|l\.php|away\.php|flx\/warn|intent)(?:\/|$)/i.test(url.pathname)) return null;
  }
  return url.href;
 } catch { return null; }
}

export function socialLinks(input) {
 if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k=>!Object.hasOwn(services,k))) {
  throw new Error('SNS 링크 입력을 확인해 주세요.');
 }
 const links = {};
 for (const [key,[label]] of Object.entries(services)) {
  const value = input[key];
  if (value === undefined || typeof value === 'string' && !value.trim()) continue;
  const url = socialURL(key,value);
  if (!url) throw new Error(label+'의 올바른 HTTPS 주소를 입력해 주세요.');
  links[key] = url;
 }
 return links;
}

export function referringService(value) {
 try {
  const host = new URL(value).hostname;
  for (const [key,[, ...hosts]] of Object.entries(services)) if (hosts.includes(host)) return key;
  return ({'l.instagram.com':'instagram','l.facebook.com':'facebook','lm.facebook.com':'facebook','t.co':'x','l.threads.net':'threads'})[host] || '';
 } catch { return ''; }
}