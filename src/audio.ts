import type {MotorState} from './v6.ts';
import type {RaceState} from './racing.ts';
import {gainFor,type Channel} from './levels.ts';
import {clamp,mod} from './data.ts';
import {CYCLE_HZ,pressureWave} from './exhaust.ts';
import {automaticRPM,type Drive} from './physics.ts';
import {shelter,sprayLoad,surfaceWater,thrownWater,type SprayScene,type SpraySource} from './surface.ts';

interface PassingVoice { range:number; pan:number; pitch:number; gain:number }
interface Voice { pitch:AudioParam; gain:AudioParam }
interface AudioScene extends SprayScene {
  ai:(SpraySource & {slot?:number;longitudinalG?:number})[];
  state:RaceState;
  rain?:number;
  drsReady?:boolean;
}

// Pick the closest car on each side of the driver's head. Project onto
// the line of sight for the pitch shift, including across the start line.
export function passingCars(game:AudioScene,d:Drive){
  const voices:(PassingVoice|null)[]=[null,null],L=game.track.length;
  for(const car of game.ai){
    const gap=mod(car.distance-d.distance+L/2,L)-L/2;
    if(Math.abs(gap)>65)continue;
    const dx=car.offset-d.offset,index=dx<0?0:1;
    const range=Math.hypot(gap,dx,1.5);
    if(voices[index]&&voices[index].range<range)continue;
    const closing=clamp((d.speed-car.speed)*gap/range,-75,75);
    const doppler=343/(343-closing);
    const rpm=game.state==='grid'?6400+((car.slot??0)%5)*470:automaticRPM(car.speed);
    voices[index]={range,pan:clamp(2.4*dx/range,-.95,.95),pitch:rpm/120*doppler,
      gain:((car.longitudinalG??0)<-.2?.18:.32)*Math.max(0,1-range/65)**2/(1+range*.087)};
  }
  return voices;
}

function engineBuffer(ctx:AudioContext,intake=false){
  const data=pressureWave(ctx.sampleRate,intake),buffer=ctx.createBuffer(1,data.length,ctx.sampleRate);
  buffer.copyToChannel(data,0);
  return buffer;
}
function voice(ctx:AudioContext,to:AudioNode,buffer?:AudioBuffer,offset=0){
  const source=buffer?ctx.createBufferSource():ctx.createOscillator(),level=ctx.createGain();
  level.gain.value=0;
  source.connect(level).connect(to);
  if('playbackRate' in source){
    source.buffer=buffer!;source.loop=true;source.start(0,offset);
    return {pitch:source.playbackRate,gain:level.gain};
  }
  source.start();return {pitch:source.frequency,gain:level.gain};
}
function filter(ctx:AudioContext,type:BiquadFilterType,freq:number,q:number){
  const node=ctx.createBiquadFilter();
  node.type=type;node.frequency.value=freq;node.Q.value=q;
  return node;
}
function noise(ctx:AudioContext,source:AudioNode,to:AudioNode,type:BiquadFilterType,freq:number,q:number){
  const f=filter(ctx,type,freq,q),level=ctx.createGain();level.gain.value=0;
  source.connect(f).connect(level).connect(to);
  return {pitch:f.frequency,gain:level.gain};
}
const set=(p:AudioParam,value:number,t:number,time=.032)=>p.setTargetAtTime(value,t,time);
function note(node:Voice,hz:number,volume:number,t:number,attack=.034){
  set(node.pitch,hz,t,.016);set(node.gain,volume,t,attack);
}
export class MotorAudio {
  muted=false;
  declare lastReady:boolean;
  declare ctx:AudioContext;
  declare output:DynamicsCompressorNode;
  declare out:GainNode;
  declare echo:GainNode;
  declare exhaust:BiquadFilterNode;
  declare buses:Record<'engine'|'surface'|'traffic',GainNode>;
  declare unit?:AudioWorkletNode;
  declare motor:Voice;
  declare intake:Voice;
  declare turbo:Voice;
  declare gears:Voice;
  declare hybrid:Voice;
  declare dogRing:Voice;
  declare drsSignal:Voice;
  declare charge:Voice;
  declare wind:Voice;
  declare rain:Voice;
  declare road:Voice;
  declare skid:Voice;
  declare chirp:Voice;
  declare scrape:Voice;
  declare impact:Voice;
  declare pop:Voice;
  declare dump:Voice;
  declare service:Voice;
  declare rivals:(Voice & {pan:AudioParam})[];
  declare lastGear?:number|null;
  declare last?:number|null;
  declare lastLoad?:number|null;
  declare spool?:number|null;
  declare blip:number;
  applyMix(){
    if(!this.buses)return;
    for(const [key,bus] of Object.entries(this.buses))set(bus.gain,gainFor(key as Channel),this.ctx.currentTime,.018);
  }
  create(ctx:AudioContext){
    const master=ctx.createGain(),compressor=ctx.createDynamicsCompressor();
    master.gain.value=0;
    compressor.threshold.value=-12;compressor.knee.value=9;compressor.ratio.value=4;
    compressor.attack.value=.004;compressor.release.value=.16;
    master.connect(compressor).connect(ctx.destination);
    this.output=compressor;
    const bus=(key:Channel)=>{
      const gain=ctx.createGain();gain.gain.value=gainFor(key);
      gain.connect(master);return gain;
    };
    const engine=bus('engine'),traffic=bus('traffic'),surface=bus('surface');
    this.buses={engine,traffic,surface};
    this.exhaust=filter(ctx,'lowpass',3200,.65);this.exhaust.connect(engine);
    // Unequal path lengths to the gallery and the solid wall give the
    // exhaust two distinct early reflections and a short, damped tail.
    this.echo=ctx.createGain();this.echo.gain.value=0;
    this.exhaust.connect(this.echo);
    for(const side of [-1,1]){
      const delay=ctx.createDelay(.1),bounce=ctx.createGain(),pan=ctx.createStereoPanner();
      delay.delayTime.value=side<0?.047:.031;bounce.gain.value=.33;pan.pan.value=side*.72;
      const damp=filter(ctx,'lowpass',2800,.58);
      this.echo.connect(delay).connect(damp).connect(pan).connect(engine);
      damp.connect(bounce).connect(delay);
    }
    const pulse=engineBuffer(ctx),induction=engineBuffer(ctx,true);
    this.motor=voice(ctx,this.exhaust,pulse);
    const airbox=filter(ctx,'lowpass',425,.82);
    airbox.connect(this.exhaust);
    this.intake=voice(ctx,airbox,induction);
    this.turbo=voice(ctx,engine);
    this.gears=voice(ctx,engine);
    this.hybrid=voice(ctx,engine);
    this.dogRing=voice(ctx,engine);
    this.drsSignal=voice(ctx,engine);
    this.rivals=[0,1].map(i=>{
      const pan=ctx.createStereoPanner();pan.connect(traffic);
      return {...voice(ctx,pan,pulse,i?.317:.822),pan:pan.pan};
    });
    // A single decorrelated stereo buffer feeds different resonant bands.
    const buffer=ctx.createBuffer(2,Math.round(ctx.sampleRate*2.71),ctx.sampleRate);
    for(let k=0;k<2;k++){
      const data=buffer.getChannelData(k);
      for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;
    }
    const source=ctx.createBufferSource();source.buffer=buffer;source.loop=true;source.start();
    this.charge=noise(ctx,source,this.exhaust,'bandpass',1430,.74);
    this.wind=noise(ctx,source,surface,'lowpass',1150,.7);
    this.rain=noise(ctx,source,surface,'bandpass',3300,.66);
    this.road=noise(ctx,source,surface,'bandpass',140,1.22);
    this.skid=noise(ctx,source,surface,'bandpass',890,5);
    this.chirp=voice(ctx,surface);
    this.scrape=noise(ctx,source,surface,'bandpass',1800,.86);
    this.impact=noise(ctx,source,surface,'lowpass',290,1.3);
    this.pop=noise(ctx,source,this.exhaust,'bandpass',970,.92);
    this.dump=noise(ctx,source,engine,'highpass',2480,.7);
    this.service=noise(ctx,source,surface,'bandpass',1550,4.2);
    this.out=master;
  }
  async installUnit(ctx:AudioContext){
    if(!ctx.audioWorklet)return;
    try{
      const {default:url}=await import('./v6.worklet.ts?worker&url');
      await ctx.audioWorklet.addModule(url);
      const unit=new AudioWorkletNode(ctx,'formula-v6',{numberOfInputs:0,outputChannelCount:[1]});
      unit.onprocessorerror=()=>{unit.disconnect();this.unit=undefined;};
      unit.connect(this.exhaust);this.unit=unit;
    }catch{
      // Offline upgrades and insecure LAN origins can lack the worklet.
      // The pressure loops stay connected for instant fallback.
    }
  }
  async arm(){
    try{
      if(!this.ctx){this.ctx=new AudioContext();this.create(this.ctx);void this.installUnit(this.ctx);}
      await this.ctx.resume();
    }catch{/* The race is playable without audio. */}
  }
  silence(){
    if(this.out)set(this.out.gain,0,this.ctx.currentTime,.018);
    this.unit?.port.postMessage(null);
    this.lastGear=null;this.last=null;this.lastLoad=null;this.spool=null;this.blip=0;
    this.lastReady=false;
  }
  update(d:Drive,game:AudioScene,rate=1){
    if(!this.out)return;
    const t=this.ctx.currentTime;
    if(this.muted){if(this.last!=null)this.silence();return;}
    if(this.last!=null&&t-this.last<.013)return;
    const dt=this.last==null?0:Math.min(.1,t-this.last);this.last=t;
    const v=d.speed,pace=clamp(v/92,0,1),rpm=d.engineRPM;
    const pitchScale=rate,volume=.275*gainFor('master');
    const load=d.shiftCut>0?0:d.throttle*(1-d.braking),wet=thrownWater(game,d);
    const spray=sprayLoad(game,d);
    set(this.echo.gain,.39*shelter(game.track,d.distance),t,.06);
    const lift=Math.max(0,(this.lastLoad??load)-load);
    const down=this.lastGear&&this.lastGear>d.gear;
    this.blip=down?1:(this.blip||0)*Math.exp(-dt/.047);
    const fuel=Math.max(load,this.blip*.92);
    const steady=game.state==='grid'&&load>.6;
    const jitter=.0028*Math.sin(t*36)+.0021*Math.sin(t*89)+(steady?.015*Math.sin(t*92):0);
    const base=rpm/120*pitchScale*(1+jitter+.077*this.blip);
    const cut=rpm>13320&&Math.sin(t*93)<0?.25:steady&&Math.sin(t*92)<0?.69:1;
    this.unit?.port.postMessage({rpm,load,gear:d.gear,rate,cut:d.shiftCut>0||cut<.4,
      electric:pace*(d.boost?1:-Math.min(1,(d.harvestKW||0)/120))} satisfies MotorState);
    const backing=this.unit?.21:1;
    note(this.motor,base/CYCLE_HZ,backing*(.19+.50*fuel+.10*d.rpm)*cut,t,.008);
    note(this.intake,base/CYCLE_HZ,(this.unit?.46:1)*(.45+.37*fuel+.11*d.rpm)*cut,t,.016);
    set(this.exhaust.frequency,1400+1300*d.rpm+load*3150,t,.024);
    const spool=d.rpm*(.28+.72*load);
    this.spool=(this.spool??spool)+(spool-(this.spool??spool))*(1-Math.exp(-dt*6));
    note(this.turbo,(620+this.spool*1580)*pitchScale,backing*(.023*this.spool+.027*Math.max(0,this.spool-spool)),t,.09);
    note(this.gears,(140+v*15.8)*pitchScale,.066*pace*(1.3-load*.5),t);
    if(game.drsReady&&!this.lastReady&&dt){
      const signal=this.drsSignal;
      signal.pitch.setValueAtTime(1175,t);
      set(signal.gain,.155,t,.003);set(signal.gain,0,t+.077,.009);
    }
    this.lastReady=!!game.drsReady;
    note(this.hybrid,(365+rpm*.112)*pitchScale,backing*(d.boost?.036:.00031*(d.harvestKW||0))*pace,t);
    note(this.dump,2300+this.spool*1520,Math.max(0,this.spool-spool)*.31,t,.046);
    if(this.lastGear&&this.lastGear!==d.gear){
      // Unload the gearbox, then seat the next dog ring. On downshifts
      // the engine blips above the rear wheel speed before it settles.
      const ring=this.dogRing;
      ring.pitch.setValueAtTime(168*pitchScale,t);
      set(ring.pitch,52*pitchScale,t,.023);
      ring.gain.setValueAtTime(down?.45:.60,t);
      set(ring.gain,0,t+.005,.021);
      this.pop.gain.setValueAtTime(down?.98:1.44,t);
      set(this.pop.gain,0,t+.008,.027);
    }
    this.lastGear=d.gear;this.lastLoad=load;
    note(this.charge,770+d.rpm*1430,.036+fuel*.32+.10*d.rpm,t,.018);
    note(this.wind,680+pace*2300,.03+pace*pace*.98,t,.10);
    const hiss=surfaceWater(game.track,d.distance,game.rain??game.water)*.18+wet*.61*pace;
    note(this.rain,2600+pace*1050-spray*1050,hiss+spray*.78+lift*.16,t,.065);
    const tyres=d.tyres,surface=tyres.surfaces;
    const kerb=surface.includes('kerb');
    const uneven=surface.includes('gravel')?.78:surface.includes('grass')?.52:kerb?.64+.21*Math.cos(d.distance*4.7):.07;
    const [fl,fr,rl,rr]=d.suspension.contacts;
    const rough=Math.min(.7,Math.max(Math.abs(fl),Math.abs(fr),Math.abs(rl),Math.abs(rr))*9);
    note(this.road,94+v*1.85,(uneven+rough)*Math.min(v/22,1),t,.024);
    const slip=d.pit?0:Math.max(d.slip,tyres.lock,.23*clamp((Math.abs(d.lateralG)-2.5)/2,0,1));
    const pitch=725+slip*195+45*Math.sin(t*26)+24*Math.sin(t*63);
    note(this.skid,pitch,slip*.75,t,.043);
    note(this.chirp,pitch*1.08,slip**2*.065*(1-.62*wet),t,.052);
    note(this.scrape,1740+v*6,d.wallSide?Math.min(.75,v*.019):0,t,.018);
    note(this.impact,180+140*(d.hit||0),(d.hit||0)*2.5,t,.006);
    const service=d.pit?.hold||0;
    const pulse=service>.14&&service<.58||service>1.57&&service<2.04;
    note(this.service,1590+300*Math.sin(15*service),pulse?.37+.25*Math.sin(191*service):0,t,.013);
    const cars=passingCars(game,d);
    this.rivals.forEach((node,i)=>{
      const car=cars[i];
      if(!car){set(node.gain,0,t,.07);return;}
      set(node.pan,car.pan,t,.07);note(node,car.pitch/CYCLE_HZ*pitchScale*(i?1.011:.997),car.gain,t,.047);
    });
    set(this.out.gain,volume,t,.04);
  }
}

export const audio=new MotorAudio();
