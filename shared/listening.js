export {dubbingRecordingWindows} from './dubbing-recording.js';

export const defaultListeningTemplate = 'cover';

export const listeningTemplates = Object.freeze([
 {id:defaultListeningTemplate,label:'기본'},
 {id:'turntable-v1',label:'턴테이블'},
 {id:'projector-v1',label:'영사기'},
 {id:'scene-v1',label:'장면전환'},
]);


export const sceneIntervals=[5100,4400,5800,4700,5400,4200,5600];
export const sceneEffects=['fade','left','zoomOut','right','wipe','up','zoomIn'];
const cycleMs=sceneIntervals.reduce((sum,ms)=>sum+ms,0);
export function sceneAt(seconds,count){
 const ms=Math.max(0,Math.round((Number.isFinite(seconds)?seconds:0)*1000));
 const cycle=Math.floor(ms/cycleMs);
 let elapsed=ms%cycleMs,index=0;
 while(index<sceneIntervals.length-1&&elapsed>=sceneIntervals[index])elapsed-=sceneIntervals[index++];
 const step=cycle*sceneIntervals.length+index;
 return {index:step%Math.max(1,count),previous:Math.max(0,step-1)%Math.max(1,count),
  effect:sceneEffects[(step+2*cycle)%sceneEffects.length],progress:step&&count>1?Math.min(1,elapsed/900):1};
}

export const isListeningTemplate = value => listeningTemplates.some(template=>template.id===value);
export const displayListeningTemplate = value => isListeningTemplate(value)?value:defaultListeningTemplate;
