import {one} from './db.js';
export async function canManageArtist(env,aid,user){
 if(!user)return false;
 return !!await one(env,'SELECT a.id FROM artists a JOIN producers p ON p.id=a.producer_id WHERE a.id=? AND p.user_id=?',aid,user.id);
}
