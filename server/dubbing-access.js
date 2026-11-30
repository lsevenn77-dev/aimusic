import {one,fail} from './db.js';
import {reportVisibleSQL} from './support-visibility.js';

export function dubbingPartSQL(alias,part){
 const script=reportVisibleSQL('dub_script',`COALESCE(${alias}.root_id,${alias}.id)`);
 const final=reportVisibleSQL('dub_final',alias+'.id');
 if(part==='script')return script;
 if(part==='final')return final;
 return `CASE WHEN ${alias}.state='complete' THEN ${final} ELSE ${script} END`;
}
// Shared by public reads and workers. An appeal does not silently republish a removed work.
export const dubbingVisibleSQL=(alias='p',part='project')=>`${alias}.deleted_at=0
 AND (${alias}.root_id IS NULL OR EXISTS(SELECT 1 FROM dubbing_projects root JOIN users ru ON ru.id=root.owner_id WHERE root.id=${alias}.root_id AND root.deleted_at=0 AND ru.provider!='deleted'))
 AND NOT EXISTS(SELECT 1 FROM track_reports dr WHERE dr.dubbing_id IN (${alias}.id,${alias}.root_id) AND dr.status IN ('removed','appealed','upheld')) AND ${part==='legacy'?'1':dubbingPartSQL(alias,part)}`;
export async function dubbingRemoved(env,pid){return !!await one(env,"SELECT id FROM track_reports WHERE dubbing_id=? AND status IN ('removed','appealed','upheld') LIMIT 1",pid);}
export async function assertDubbingPublic(env,pid,uid='',part='project'){
 const p=await one(env,`SELECT p.* FROM dubbing_projects p JOIN users u ON u.id=p.owner_id WHERE p.id=? AND p.visibility='public' AND u.provider!='deleted' AND ${dubbingVisibleSQL('p',part)}
 AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.user_id=? AND b.blocked_id=p.owner_id) OR (b.blocked_id=? AND b.user_id=p.owner_id))`,pid,uid,uid);
 if(!p)fail(404,'더빙 작품을 찾을 수 없습니다.');return p;
}
