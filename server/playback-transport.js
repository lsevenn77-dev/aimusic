import {EncryptJWT,jwtDecrypt} from 'jose';
import {cookies,hash,requireUser,viewerForSessionHash} from './auth.js';
import {fail,json,now,one,rate} from './db.js';
import {isPremium} from './membership.js';

const encoder=new TextEncoder();
const audience='aifect-playback-transport';
const client=(req)=>req.headers.get('cf-connecting-ip')||'';
const key=(env)=>crypto.subtle.digest('SHA-256',encoder.encode(audience+':v1:'+env.AUTH_PEPPER)).then(bytes=>new Uint8Array(bytes));

export async function playbackTransport(req,env,track,user){
 requireUser(user);
 const token=cookies(req).aifect_session;
 if(!token||!env.AUTH_PEPPER)fail(401,'현재 로그인으로 음악을 다시 선택해 주세요.');
 const {listen_id,rendition}=await req.json().catch(()=>null)??{};
 if(!['stream','premium'].includes(rendition)||typeof listen_id!=='string'||!/^[-\w]{1,128}$/.test(listen_id))fail(400,'재생 세션을 확인해 주세요.');
 if(!await one(env,'SELECT 1 FROM listens WHERE id=? AND track_id=? AND user_id=?',listen_id,track.id,user.id))fail(404,'재생 세션을 찾을 수 없습니다.');
 if(rendition==='premium'&&!isPremium(user))fail(403,'AAC 256 감상은 Premium 이용권이 필요합니다.');
 await rate(env,'playback-transport:'+user.id,60,3600);
 const path='/media/'+track.id+'/'+rendition;
 const expiry=now()+Math.min(1800,Math.max(300,Math.ceil(track.duration||0)+120));
 const grant=await new EncryptJWT({session:await hash(token),path,client:client(req)})
  .setProtectedHeader({alg:'dir',enc:'A256GCM'}).setAudience(audience).setExpirationTime(expiry).encrypt(await key(env));
 return json({src:path+'?transport='+grant},200,{'cache-control':'private, no-store','referrer-policy':'no-referrer'});
}

export async function playbackTransportViewer(req,env,path,grant){
 if(!env.AUTH_PEPPER||grant.length>2400)return null;
 let payload;
 try {
  ({payload}=await jwtDecrypt(grant,await key(env),{audience,keyManagementAlgorithms:['dir'],contentEncryptionAlgorithms:['A256GCM'],requiredClaims:['exp']}));
 } catch {return null;}
 if(payload.path!==path||payload.client!==client(req)||!/^[0-9a-f]{64}$/.test(payload.session))return null;
 return viewerForSessionHash(env,payload.session);
}
