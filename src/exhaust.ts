// Build a circulating pressure waveform at 9,600 rpm. At this speed
// there are 80 four-stroke cycles per second, six firings per cycle.
// The playback rate follows the measured rear-axle / clutch speed.
export const CYCLE_HZ=80;
export function pressureWave(sampleRate:number,intake=false){
  const cycles=intake?109:97,period=sampleRate/(6*CYCLE_HZ);
  const samples=new Float32Array(Math.round(cycles*6*period));
  const delay=intake?[.06,.34,.02,.27,.085,.37]:[.035,.24,.15,.33,.02,.18];
  let seed=intake?1447:1193;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296-.5;
  // Successive cylinders on opposite banks have different path lengths
  // and radiated levels. A little combustion variation breaks perfect
  // periodicity without changing the interval of the crank itself.
  for(let pulse=0;pulse<cycles*6;pulse++){
    const bank=pulse%2===0,level=(intake?(bank?1:.22):(bank?.83:1))*(1+.79*random());
    const start=(pulse+delay[pulse%6]+.11*random())*period;
    const first=Math.ceil(start),duration=period*(intake?3.2:2.2);
    const width=(intake?1.65:1)*(1+random()*.24);
    let hiss=0;
    for(let i=first;i<start+duration;i++){
      const x=(i-start)/(period*width);
      // Valve opening, blowdown, the negative reflection from the
      // collector and a damped pressure ripple behind the leading wave.
      const attack=1-Math.exp(-x*85),pressure=attack*Math.exp(-x*5.4);
      const back=x>.27?(1-Math.exp((.27-x)*16))*Math.exp((.27-x)*3.2):0;
      const ring=Math.sin(19*x)*Math.exp(-4.5*x)+.38*Math.sin(34*x)*Math.exp(-6*x);
      hiss=hiss*.61+random();
      samples[i%samples.length]+=level*(pressure-.73*back+.36*ring+.56*pressure*hiss);
    }
  }
  let mean=0,energy=0;
  for(const v of samples)mean+=v;
  mean/=samples.length;
  for(const v of samples)energy+=(v-mean)**2;
  const gain=.41/Math.sqrt(energy/samples.length);
  for(let i=0;i<samples.length;i++)samples[i]=(samples[i]-mean)*gain;
  return samples;
}
