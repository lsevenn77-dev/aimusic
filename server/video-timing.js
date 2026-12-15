import {rows,now} from './db.js';

// The shared worker checks for new jobs every 15s when idle and pauses 5s after a job.
// Stage weights are a cold-start estimate for the 2-thread encoder. Only the worker's
// processingMs measures server work separately from queueing and browser transfer.
const steps=({ms,stt,mr,guide})=>{
 const s=ms/1000;
 return {verify:3,captions:stt?5+s*.16:1,separate:mr?7+s*.28:0,encode:2+s*(guide ? .17 : .15),upload:3+s*.025};
};
const sum=values=>values.reduce((a,b)=>a+b,0);
function budget(opt,history){
 const stages=steps(opt),base=sum(Object.values(stages));
 const runs=history.filter(x=>x.mr===+opt.mr&&x.stt===+opt.stt&&x.ms>=opt.ms/2&&x.ms<=opt.ms*2&&x.duration>0&&x.duration<=1800000)
  .map(x=>x.duration/1000/sum(Object.values(steps(x)))).sort((a,b)=>a-b);
 const measured=runs.length>=3;
 const factor=measured?Math.max(.25,Math.min(12,runs[Math.floor(runs.length/2)])):1;
 for(const k in stages)stages[k]=Math.round(stages[k]*factor*10)/10;
 return {stages,seconds:Math.max(1,Math.round(base*factor)),measured};
}
function left(j,stages,at){
 const keys=Object.keys(stages),index=Math.max(0,keys.indexOf(j.step));
 return Math.max(0,stages[keys[index]]-Math.max(0,at-j.updated))+sum(keys.slice(index+1).map(k=>stages[k]));
}
export async function videoTiming(env,opt,current){
 const at=now(),queue=current?.state!=='running';
 // Read only a bounded sample and only the fields needed for timing. Never return
 // another job's options, identifier, content, captions, or individual measurements.
 const [history,ahead]=await Promise.all([
  rows(env,`SELECT json_extract(info,'$.processingMs') duration,json_extract(options,'$.ms') ms,
   json_extract(options,'$.mr') mr,json_extract(options,'$.stt') stt,json_extract(options,'$.guide') guide
   FROM video_jobs WHERE state='ready' AND updated>=? ORDER BY updated DESC LIMIT 48`,at-30*86400),
  queue?rows(env,`SELECT state,step,updated,until,json_extract(options,'$.ms') ms,
   json_extract(options,'$.mr') mr,json_extract(options,'$.stt') stt,json_extract(options,'$.guide') guide
   FROM video_jobs WHERE state IN ('running','queued') AND id!=?1 AND
   ((state='running' AND until>=?2) OR (attempts<4 AND (created<?3 OR (created=?3 AND rowid<(SELECT rowid FROM video_jobs WHERE id=?1)))))
   ORDER BY created,rowid LIMIT 51`,current?.id||'',at,current?.created??at+1):[]
 ]);
 const plan=budget(opt,history);
 let wait=queue?8:0;
 for(const j of ahead){
  if(!(j.ms>0))continue;
  const other=budget(j,history);
  wait+=5+(j.state==='running'&&j.until>=at?left(j,other.stages,at):other.seconds);
 }
 return {...plan,ahead:Math.min(50,ahead.length),wait:ahead.length>50?null:Math.ceil(wait)};
}
