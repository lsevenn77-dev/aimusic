import {now,fail} from './db.js';

const KST_OFFSET=9*3600,DAY=86400;
const kstMidnight=at=>Math.floor((at+KST_OFFSET)/DAY)*DAY-KST_OFFSET;

// Period boundaries use the Korean calendar, independent of browser timezone.
export function rankingPeriod(period,at=now()){
 const local=new Date((at+KST_OFFSET)*1000),midnight=kstMidnight(at);
 const periods={today:{label:'오늘',from:midnight},week:{label:'이번 주',from:midnight-((local.getUTCDay()+6)%7)*DAY},month:{label:'이달',from:Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),1)/1000-KST_OFFSET},all:{label:'명예의 전당',from:0}};
 if(!Object.hasOwn(periods,period))fail(400,'랭킹 기간을 확인해 주세요.');
 return {period,...periods[period],until:at,time_zone:'Asia/Seoul'};
}

// Chart windows include the current KST calendar day, up to the time of the read.
export function chartPeriod(period,at=now()){
 const bounds=rankingPeriod(period,at);
 const days=period==='week'?7:period==='month'?30:0;
 if(!days)return bounds;
 const next_rollover_at=kstMidnight(at)+DAY;
 return {...bounds,from:next_rollover_at-days*DAY,next_rollover_at};
}
