'use strict';
// Relative bursts in a low/mid band. These events are not classifications.
const clamp=(x,lo=0,hi=1)=>Math.max(lo,Math.min(hi,x));
class Detector {
  constructor(ctx){
    this.node=ctx.createAnalyser();
    this.node.fftSize=2048;
    this.node.smoothingTimeConstant=0.12;
    this.bins=new Float32Array(this.node.frequencyBinCount);
    this.hz=ctx.sampleRate/this.node.fftSize;
    this.floor=-75; this.base=[]; this.armed=true; this.last=-1;
  }
  read(t,sensitivity,learning){
    this.node.getFloatFrequencyData(this.bins);
    let power=0,weighted=0;
    for(let i=Math.ceil(65/this.hz);i*this.hz<1250;i++){
      const p=10**(this.bins[i]/10);
      power+=p; weighted+=i*this.hz*p;
    }
    const db=10*Math.log10(power+1e-13);
    if(learning){
      this.base.push(db);
      const sorted=this.base.slice().sort((a,b)=>a-b);
      this.floor=clamp(sorted[Math.floor(sorted.length*0.5)],-100,-12);
    }
    const gate=clamp(this.floor+22-sensitivity*.19,-103,-4);
    let hit=null;
    if(!learning){
      if(db<gate-1.8)this.armed=true;
      if(this.armed && db>gate && t-this.last>.23){
        const gap=t-this.last;
        this.last=t; this.armed=false;
        hit={brightness:clamp(Math.log2(Math.max(75,weighted/power)/75)/4),
             force:clamp((db-gate+6)/28,.18,1),gap};
      }
      // Follow changes in room noise slowly. Hold the baseline during bursts.
      if(db<gate || t-this.last>1.4){
        this.floor=clamp(this.floor+(db-this.floor)*(db>gate?.009:.018),-100,-12);
      }
    }
    return {db,gate,hit};
  }
}
// Convert timing, spectral centre and energy to a pitch and a gesture.
// Only performance events survive an observation period.
function gesture(hit,elapsed,previous){
  const scale=[0,3,5,7,10,12,15,17,19,22,24,27,29];
  let k=clamp(Math.round(hit.brightness*9+hit.force*2)+(Math.floor(hit.gap*13)%3)-1,0,scale.length-1);
  if(previous && scale[k]===previous.pitch)k=k===scale.length-1?k-1:k+1;
  return {at:elapsed,pitch:scale[k],strength:hit.force,answer:hit.gap>1.1 && hit.force>.36};
}
class Instrument {
  constructor(context,volume){
    const c=this.c=context;
    this.output=c.createGain();
    this.output.gain.value=volume;
    const limiter=c.createDynamicsCompressor();
    limiter.threshold.value=-14; limiter.ratio.value=6;
    this.output.connect(limiter).connect(c.destination);
    const delay=c.createDelay(); delay.delayTime.value=.31;
    const echo=c.createGain(); echo.gain.value=.18;
    this.output.connect(delay).connect(echo).connect(limiter);
  }
  play(e,voice){
    const ctx=this.c, start=ctx.currentTime+.012;
    const f=146.8324*2**(e.pitch/12);
    const presets={
      glass:[[1,1,2.3],[2.01,.28,1.4],[3.98,.09,.45]],
      wood:[[1,1,.74],[2,.34,.26],[3.93,.12,.13]],
      air:[[1,.72,2.9],[1.005,.44,3.1],[.5,.4,2.65],[2,.2,2.2]]
    };
    const tone=(hz,a,decay,at)=>{
      const osc=ctx.createOscillator(),gain=ctx.createGain();
      osc.frequency.value=hz;
      gain.gain.setValueAtTime(.00001,at);
      gain.gain.linearRampToValueAtTime(a*(.19+.29*e.strength),at+(voice==='air'?.145:.009));
      gain.gain.exponentialRampToValueAtTime(.00001,at+decay);
      osc.connect(gain).connect(this.output);
      osc.start(at); osc.stop(at+decay+.02);
      osc.onended=()=>{osc.disconnect();gain.disconnect()};
    };
    for(const [ratio,a,d] of presets[voice])tone(f*ratio,a,d,start);
    if(e.answer)tone(f*.75,.46,1.65,start+.21);
  }
}
