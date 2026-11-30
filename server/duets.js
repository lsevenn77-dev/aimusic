import * as AifectMessages from '../shared/system-messages.js';
import {readDuetGuide} from './duet-guide.js';
import {sceneFields} from './scene-photos.js';
import {one,fail,json} from './db.js';
import {objectResponse} from './storage.js';
import {requireUser} from './auth.js';
import {trackList,VISIBLE,SINGABLE} from './catalog.js';
import {coverEditWords,readCoverEdit} from './cover-edit.js';

export const otherPart=part=>part==='male'?'female':'male';
export async function duetSource(env,tid,user){
 const source=await one(env,`SELECT t.* FROM tracks t WHERE t.id=? AND t.kind='cover' AND t.cover_mode='duet' AND t.duet_open=1 AND t.duet_parent_id IS NULL AND ${VISIBLE()}`,tid);
 if(!source)fail(404,'참여할 수 있는 듀엣을 찾을 수 없습니다.');
 if(source.user_id===user.id)fail(400,'다른 사람이 올린 듀엣의 빈 파트에 참여해 주세요.');
 const original=await one(env,`SELECT t.* FROM tracks t WHERE t.id=? AND ${VISIBLE()} AND ${SINGABLE()}`,source.original_id);
 if(!original)fail(404,'원곡의 부르기 제공이 종료되었습니다.');
 return {source,original};
}
export async function duetRoute(req,env,path,user){
 if(path==='/api/duets'&&req.method==='GET')return json({tracks:await trackList(env,`${VISIBLE()} AND t.kind='cover' AND t.cover_mode='duet' AND t.duet_open=1 AND t.duet_parent_id IS NULL AND EXISTS(SELECT 1 FROM tracks d WHERE d.id=t.original_id AND ${SINGABLE('d')})`,[],'t.created DESC',100)});
 const stem=path.match(/^\/api\/duets\/([\w-]+)\/(instrument|partner)$/);if(stem&&['GET','HEAD'].includes(req.method)){requireUser(user);await duetSource(env,stem[1],user);return objectResponse(req,env,'karaoke/'+stem[1]+'/duet-'+stem[2]+'.mp3','audio/mpeg');}
 const match=path.match(/^\/api\/duets\/([\w-]+)$/);if(!match)return null;
 if(req.method!=='GET')fail(405,AifectMessages.unsupportedRequest);
 requireUser(user);const {source,original}=await duetSource(env,match[1],user);
 const [track]=await trackList(env,`t.id=? AND ${VISIBLE()}`,[original.id]);
 const [partner]=await trackList(env,`t.id=? AND ${VISIBLE()}`,[source.id]);
 const window=readCoverEdit(source.recording_edit)?.window;
 const words=(await coverEditWords(env,original.id,window)).map(word=>word.line);
 if(window)track.duration=window.end-window.start;
 const parts=['instrument','partner'];const files=env.BUCKET?.head?await Promise.all(parts.map(p=>env.BUCKET.head('karaoke/'+source.id+'/duet-'+p+'.mp3'))):[];
 const stems=files.length===2&&files.every(Boolean)?Object.fromEntries(parts.map(p=>[p,'/api/duets/'+source.id+'/'+p])):undefined;
 return json({track,words,mr:`/media/${source.id}/stream`,duet:{stems,parent_id:source.id,slot:'second',part:otherPart(source.duet_part),guide:readDuetGuide(source.duet_guide),partner:{...partner,...sceneFields('cover',source)}}});
}
