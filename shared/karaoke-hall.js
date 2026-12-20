// Song recording insert. Echo is the D-to-E balance, independent of room level.
// Stereo is mid +/- side. No lookahead, buffer allocation or pitch correction
// on the audio thread. Keep coefficients in sync with the Java and C++ copies.
class Band {
  constructor(rate,hz,q,db) {
    const w=2*Math.PI*Math.min(hz/rate,.45),c=Math.cos(w),s=Math.sin(w);
    const a=Math.pow(10,db/40),alpha=s/(2*q);
    let b0,b1,b2,a0,a1,a2;
    if(db===0){ // high-pass
      b0=(1+c)/2;b1=-2*b0;b2=b0;a0=1+alpha;a1=-2*c;a2=1-alpha;
    }else if(q<0){ // high shelf
      const u=a+1,v=a-1,h=s*Math.sqrt(2*a);
      b0=a*(u+v*c+h);b1=-2*a*(v+u*c);b2=a*(u+v*c-h);
      a0=u-v*c+h;a1=2*(v-u*c);a2=u-v*c-h;
    }else{
      b0=1+alpha*a;b1=-2*c;b2=1-alpha*a;
      a0=1+alpha/a;a1=b1;a2=1-alpha/a;
    }
    this.b0=b0/a0;this.b1=b1/a0;this.b2=b2/a0;this.a1=a1/a0;this.a2=a2/a0;
    this.z1=0;this.z2=0;
  }
  tick(x) {
    const y=this.b0*x+this.z1;
    this.z1=this.b1*x-this.a1*y+this.z2;
    this.z2=this.b2*x-this.a2*y;
    return y;
  }
}

function clamp(x){return Math.max(0,Math.min(1,x));}
function knee(x){return x<=-4?0:x>=4?x:(x+4)*(x+4)/16;}

export class KaraokeHall {
  constructor(rate,amount=.6,size=.65,echo=0) {
    if(!Number.isFinite(rate)||rate<8000||rate>192000)throw RangeError('sample rate');
    this.hp=new Band(rate,68,.70710678,0);
    this.body=new Band(rate,420,.90,-2.8);
    this.box=new Band(rate,760,1.30,-.9);
    this.presence=new Band(rate,2640,.8,3.1);
    this.air=new Band(rate,6100,-1,2.25);
    this.fast=1-Math.exp(-1/(rate*.005));
    this.slow=1-Math.exp(-1/(rate*.098));
    this.slew=1-Math.exp(-1/(rate*.023));
    this.smooth=1-Math.exp(-1/(rate*.0015));
    this.high=1-Math.exp(-2*Math.PI*5000/rate);
    this.lowK=1-Math.exp(-2*Math.PI*185/rate);
    this.airK=1-Math.exp(-2*Math.PI*7200/rate);
    this.dampK=1-Math.exp(-2*Math.PI*5400/rate);
    this.interval=Math.round(rate*.001);
    this.tick=0;this.fastPower=0;this.slowPower=0;this.sibilance=0;this.top=0;
    this.voice=0;this.reduction=0;this.deEss=0;this.gain=1;this.toGain=1;
    this.direct=0;this.side=0;this.low=0;this.send=0;
    const n=ms=>Math.max(1,Math.round(rate*ms/1000));
    this.early=new Float32Array(n(128));this.index=0;
    this.taps=[18,42.7,55.9,74.3,96.7,115.1].map(n);
    this.coeff=[.61,-.58,.55,-.47,.57];
    this.scatter=[3.41,5.83,8.93,12.37,16.13].map(ms=>new Float32Array(n(ms)));
    this.at=new Int32Array(5);
    this.ring=[21.97,25.73,30.17,34.31,39.37,43.63,48.11,55.13].map((ms,k)=>{
      const w=2*Math.PI*(.34+.061*k)/rate;
      return {buf:new Float32Array(n(ms)),head:0,s:Math.sin(k),c:Math.cos(k),
        sn:Math.sin(w),cs:Math.cos(w),damp:0,ms,loss:0,targetLoss:0};
    });
    this.mod=rate*.00045;
    this.v=new Float64Array(8);
    this.update(amount,size,echo);
    this.amount=this.target;this.echo=this.targetEcho;
    for(const r of this.ring)r.loss=r.targetLoss;
  }
  update(amount,size,echo=0) {
    this.target=Number.isFinite(amount)?clamp(amount):0;
    this.targetEcho=Number.isFinite(echo)?clamp(echo):0;
    const tail=260+(1420+760*this.targetEcho)*(Number.isFinite(size)?clamp(size):.65);
    for(const r of this.ring)r.targetLoss=Math.pow(.001,r.ms/tail);
  }
  // Causal phrase levelling, soft-knee compression and de-essing at 1 kHz.
  lead(input) {
    const x=this.air.tick(this.presence.tick(this.box.tick(this.body.tick(this.hp.tick(input)))));
    this.top+=(x-this.top)*this.high;
    const hf=x-this.top;
    this.fastPower+=(x*x-this.fastPower)*this.fast;
    this.slowPower+=(x*x-this.slowPower)*this.slow;
    this.sibilance+=(hf*hf-this.sibilance)*this.fast;
    if(--this.tick<=0){
      this.tick=this.interval;
      const level=10*Math.log10(this.fastPower+1e-12);
      const phrase=10*Math.log10(this.slowPower+1e-12);
      const hiss=10*Math.log10(this.sibilance+1e-12);
      const speech=clamp((level+48)/13);
      this.voice+=(speech-this.voice)*(speech>this.voice ? .28347:.01258);
      const ride=.53*Math.max(-7,Math.min(7,-23-phrase))*this.voice-2*(1-this.voice);
      const gr=Math.min(7.7,.67*knee(level+ride+24));
      this.reduction+=(gr-this.reduction)*(gr>this.reduction ? .171:.013);
      const cut=Math.min(5.5,.60*knee(hiss+36))*clamp((hiss-level+20)/14);
      this.deEss+=(cut-this.deEss)*(cut>this.deEss ? .4447:.016);
      this.toGain=Math.pow(10,(ride+3.35-this.reduction)/20);
    }
    this.gain+=(this.toGain-this.gain)*this.smooth;
    const z=(x-.1*this.deEss*hf)*this.gain;
    const sq=9*z*z;
    return z*(.65+.35*(27+sq)/(27+9*sq));
  }
  tap(i) {
    const j=this.index-this.taps[i];
    return this.early[j<0?j+this.early.length:j];
  }
  process(input) {
    if(!Number.isFinite(input))input=0;
    this.amount+=(this.target-this.amount)*this.slew;
    this.echo+=(this.targetEcho-this.echo)*this.slew;
    const wet=this.amount/.6,e=this.echo;
    const depth=Math.min(1,wet);
    const dry=input+depth*(this.lead(input)-input);
    this.low+=(dry-this.low)*this.lowK;
    this.send+=(dry-this.low-this.send)*this.airK;
    // Diffuse the send before the predelay. No discrete repeats in the lead.
    let feed=this.send;
    for(let i=0;i<5;i++){
      const b=this.scatter[i],y=b[this.at[i]]-this.coeff[i]*feed;
      b[this.at[i]]=feed+this.coeff[i]*y;
      if(++this.at[i]===b.length)this.at[i]=0;
      feed=y;
    }
    this.early[this.index]=feed;
    const early=.50*this.tap(1)-.57*this.tap(2)+.52*this.tap(3)-.38*this.tap(4)+.24*this.tap(5);
    feed=this.tap(0);
    if(++this.index===this.early.length)this.index=0;
    const v=this.v;
    let sum=0;
    for(let i=0;i<8;i++){
      const r=this.ring[i],line=r.buf,phase=r.s;
      r.s=phase*r.cs+r.c*r.sn;r.c=r.c*r.cs-phase*r.sn;
      const d=this.mod*(1+phase),offset=d|0;
      let at=r.head+offset;
      if(at>=line.length)at-=line.length;
      const x0=line[at],x1=line[at+1===line.length?0:at+1];
      r.damp+=(x0+(d-offset)*(x1-x0)-r.damp)*this.dampK;
      v[i]=r.damp;sum+=v[i];
    }
    for(let i=0;i<8;i++){
      const r=this.ring[i];
      r.loss+=(r.targetLoss-r.loss)*this.slew;
      r.buf[r.head]=((i&1)?-feed:feed)*.35355339+r.loss*(.25*sum-v[i]);
      if(++r.head===r.buf.length)r.head=0;
    }
    const late=(v[0]+v[1]-v[2]-v[3]+v[4]-v[5]-v[6]+v[7])*.35355339;
    const width=(v[0]-v[1]+v[2]-v[3]-v[4]+v[5]-v[6]+v[7])*.35355339;
    const duck=1-.29*this.voice;
    const mid=dry+duck*(.293*wet+.279*e)*late;
    const stereo=(.125*wet+.012*e)*early+duck*(.125*wet+.312*e)*width;
    const peak=Math.abs(mid)+Math.abs(stereo);
    const scale=(wet+e===0||peak<.80)?1:(.8+.185*Math.tanh((peak-.8)/.185))/peak;
    this.direct=dry*scale;
    this.side=stereo*scale;
    return mid*scale;
  }
}
