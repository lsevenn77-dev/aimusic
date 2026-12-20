import {KaraokeHall} from './karaoke-hall.js';
import {RoomReverb,roomGain,restoreRoomMix} from './room-reverb.js';
const thresholds=[0,.004,.008,.016,.032];
const clamp=(x,a,b)=>Number.isFinite(x)?Math.max(a,Math.min(b,x)):a;
export const vocalPresets=[
 {id:'original',name:'원음',description:'울림과 음색 보정 없이 담백하게'},
 {id:'karaoke',name:'노래방',description:'익숙한 에코와 풍성한 울림'},
 {id:'studio',name:'스튜디오',description:'또렷한 목소리와 짧고 부드러운 울림'},
 {id:'hall',name:'홀',description:'넓은 공간에서 부르는 듯한 긴 울림'}
];
const customValues=m=>({roomModel:m.roomModel==='sing-c'?'sing-c':'classic',echo:clamp(m.echo??0,0,.65),room:clamp(m.room??0,0,1),size:clamp(m.size??.5,0,1),tone:clamp(m.tone??0,-1,2),noise:Math.round(clamp(m.noise??0,0,4))});
export function editVocalMix(mix,key,value){
 const next={...mix,[key]:value};if(['echo','room','size','tone'].includes(key))next.preset='custom';
 if(next.preset==='custom')next.custom=customValues(next);return next;
}
export function presetMix(mix,id,strength=.5){
 if(mix.preset==='custom')mix={...mix,custom:customValues(mix)};
 if(id==='custom'){const custom=customValues(mix.custom||mix);return {...mix,...custom,custom,preset:'custom',roomScaleVersion:2};}
 if(!vocalPresets.some(p=>p.id===id))return {...mix,preset:'custom'};
 const a=clamp(strength,0,1),p={original:[0,0,.5,0],karaoke:[.24,.65,.55,.65],studio:[.025,.3,.15,1],hall:[.07,.9,.95,.7]}[id];
 return {...mix,preset:id,roomModel:'classic',strength:a,echo:p[0]*a,room:p[1]*a,size:p[2],tone:p[3]*a,roomScaleVersion:2};
}
// Only song recording opts in. Rooms, voice chat and unversioned drafts keep the old sound.
export function recordingPresetMix(mix,id,strength=id==='karaoke'?.6:.5){
 const next=presetMix(mix,id,strength);
 return id==='karaoke'?{...next,roomModel:'sing-c',echo:0,room:next.strength,size:.65,tone:mix.tone??0}:next;
}
export const defaultVocalMix=()=>presetMix({offset:80,voice:1,mr:1,partner:1,noise:2,pitchCorrection:0},'studio',.5);
export function restoreVocalMix(mix={}){
 const m=restoreRoomMix(mix);if(m.custom)m.custom=customValues(m.custom);
 // Existing custom drafts keep their exact effect values, including noise off.
 return {...m,roomModel:m.roomModel==='sing-c'?'sing-c':'classic',pitchCorrection:0,preset:vocalPresets.some(p=>p.id===m.preset)?m.preset:'custom',strength:clamp(m.strength??.5,0,1),tone:clamp(m.tone??0,-1,2),size:clamp(m.size??.5,0,1),noise:Math.round(clamp(m.noise??0,0,4))};
}
// RBJ Butterworth high-pass, two sections. Coefficients are precomputed off the audio path.
class HighPass {
 constructor(rate,hz){const w=2*Math.PI*hz/rate,c=Math.cos(w),alpha=Math.sin(w)/Math.SQRT2,a0=1+alpha;this.b0=(1+c)/2/a0;this.b1=-(1+c)/a0;this.a1=-2*c/a0;this.a2=(1-alpha)/a0;this.z1=0;this.z2=0;}
 process(x){const y=this.b0*x+this.z1;this.z1=this.b1*x-this.a1*y+this.z2;this.z2=this.b0*x-this.a2*y;return y;}
}
export class NoiseCleaner {
 constructor(rate){
  this.filters=[65,80,100,120].map(h=>[new HighPass(rate,h),new HighPass(rate,h)]);
  this.attack=1-Math.exp(-1/(rate*.002));this.release=1-Math.exp(-1/(rate*.12));this.up=1-Math.exp(-1/(rate*.003));this.down=1-Math.exp(-1/(rate*.07));
  this.lowCoefficient=1-Math.exp(-2*Math.PI*90/rate);this.rumbleAttack=1-Math.exp(-1/(rate*.001));this.rumbleRelease=1-Math.exp(-1/(rate*.07));
  this.low=0;this.lowEnvelope=0;this.envelope=0;this.gain=1;this.rumbleGain=1;this.blend=0;
 }
 process(x,level){
  level=Math.round(clamp(level,0,4));let filtered=x;
  // Keep each filter warm across live mode changes; no buffer allocation or look-ahead.
  for(let i=0;i<4;i++){const f=this.filters[i],y=f[1].process(f[0].process(x));if(i===level-1)filtered=y;}
  this.low+=(x-this.low)*this.lowCoefficient;
  this.lowEnvelope+=(Math.abs(this.low)-this.lowEnvelope)*this.attack;
  const a=Math.abs(filtered);this.envelope+=(a-this.envelope)*(a>this.envelope?this.attack:this.release);
  const threshold=thresholds[level],ratio=threshold?Math.min(1,this.envelope/threshold):1;
  const target=.005+.995*ratio*ratio;
  this.gain+=(target-this.gain)*(target>this.gain?this.up:this.down);
  // Loud low-frequency handling noise can open a conventional noise gate. Attenuate only
  // when it dominates the vocal band; this is not speech/music source separation.
  const rumble=level>=2&&this.lowEnvelope>.04&&this.lowEnvelope>this.envelope*2.5?Math.max(.16,this.envelope/(this.lowEnvelope*.8)):1;
  this.rumbleGain+=(rumble-this.rumbleGain)*(rumble<this.rumbleGain?this.rumbleAttack:this.rumbleRelease);
  this.blend+=((level?1:0)-this.blend)*this.up;
  return x+(filtered*this.gain*this.rumbleGain-x)*this.blend;
 }
}
class ToneBand {
 constructor(rate,hz,q,db){const a=10**(db/40),w=2*Math.PI*Math.min(hz,rate*.4)/rate,c=Math.cos(w),alpha=Math.sin(w)/(2*q),a0=1+alpha/a;this.b0=(1+alpha*a)/a0;this.b1=-2*c/a0;this.b2=(1-alpha*a)/a0;this.a1=-2*c/a0;this.a2=(1-alpha/a)/a0;this.z1=0;this.z2=0;}
 process(x){const y=this.b0*x+this.z1;this.z1=this.b1*x-this.a1*y+this.z2;this.z2=this.b2*x-this.a2*y;return y;}
}
export class VocalTone {
 constructor(rate){
  this.amount=0;this.smooth=1-Math.exp(-1/(rate*.025));
  this.bright=[new ToneBand(rate,280,.7,-4),new ToneBand(rate,2600,.7,6),new ToneBand(rate,6200,.8,2)];
  this.deep=[new ToneBand(rate,280,.7,5),new ToneBand(rate,2600,.7,-6),new ToneBand(rate,6200,.8,-3)];
  this.extra=[new ToneBand(rate,280,.7,-2),new ToneBand(rate,2600,.7,4),new ToneBand(rate,6200,.8,2)];
 }
 process(x,amount){
  this.amount+=(clamp(amount,-1,2)-this.amount)*this.smooth;
  // Keep all EQ branches warm. 0 is exact bypass; 0..1 preserves existing drafts.
  const bright=this.bright[2].process(this.bright[1].process(this.bright[0].process(x)))*.9;
  const deep=this.deep[2].process(this.deep[1].process(this.deep[0].process(x)))*.9;
  const extra=this.extra[2].process(this.extra[1].process(this.extra[0].process(bright)))*.85;
  const a=this.amount;return a<0?x+(deep-x)*-a:a<=1?x+(bright-x)*a:bright+(extra-bright)*(a-1);
 }
}
export class VocalProcessor {
 constructor(rate,mix={}){this.rate=rate;this.side=0;this.hall=null;this.noise=new NoiseCleaner(rate);this.tone=new VocalTone(rate);this.room=new RoomReverb(rate);this.echo=new Float32Array(Math.round(rate*.235));this.at=0;this.echoLevel=0;this.roomLevel=0;this.size=.5;this.ramp=1-Math.exp(-1/(rate*.015));this.update(mix);}
 update(m){
  if(m.roomModel==='sing-c'){
   // 'sing-c' is the persisted singing insert ID. Here the existing
   // echo slider blends between two room responses, not a delayed copy.
   const blend=clamp(m.echo??0,0,.65)/.65;
   if(this.hall)this.hall.update(m.room,m.size,blend);
   else this.hall=new KaraokeHall(this.rate,m.room,m.size,blend);
  }else this.hall=null;
  this.side=0;
  this.mix={echo:clamp(m.echo??0,0,.65),room:clamp(m.room??0,0,1),size:clamp(m.size??.5,0,1),tone:clamp(m.tone??0,-1,2),noise:Math.round(clamp(m.noise??0,0,4))};}
 process(input){
  const m=this.mix,dry=this.tone.process(this.noise.process(Number.isFinite(input)?clamp(input,-1,1):0,m.noise),m.tone);
  this.echoLevel+=(m.echo-this.echoLevel)*this.ramp;this.roomLevel+=(roomGain(m.room)-this.roomLevel)*this.ramp;this.size+=(m.size-this.size)*this.ramp;
  const delayed=this.echo[this.at];this.echo[this.at]=this.hall?0:dry+delayed*.32;if(++this.at===this.echo.length)this.at=0;
  if(this.hall){
   const mid=this.hall.process(dry);
   this.side=this.hall.side;
   return mid;
  }
  return dry+delayed*this.echoLevel+this.room.process(dry,this.size)*this.roomLevel;
 }
}
export function renderVocals(input,rate,mix){const processor=new VocalProcessor(rate,mix),out=new Float32Array(input.length);for(let i=0;i<input.length;i++)out[i]=processor.process(input[i]);return out;}

// A mono dry take is always retained. Widen the monitored/rendered copy only.
export function renderVocalChannels(input,rate,mix){
 if(mix.roomModel!=='sing-c')return [renderVocals(input,rate,mix)];
 const fx=new VocalProcessor(rate,mix),left=new Float32Array(input.length),right=new Float32Array(input.length);
 for(let i=0;i<input.length;i++){
  const mid=fx.process(input[i]);
  left[i]=mid+fx.side;right[i]=mid-fx.side;
 }
 return [left,right];
}
