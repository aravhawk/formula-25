import type {GrandPrix} from './racing.ts';
import type {Drive} from './physics.ts';
import {clamp} from './data.ts';
import {laneWater} from './weather.ts';
import {HALF_TRACK,AXLES} from './suspension.ts';
import {surfaceAt,surfaceWater,waterFilm,type SurfaceType} from './surface.ts';
import {compounds,wetGrip,treaded,conditions,type Compound} from './setup.ts';

export {surfaceAt};
const friction={track:1,kerb:.92,runoff:.89,grass:.53,gravel:.46};
const resistance={track:0,kerb:.05,runoff:.09,grass:1.4,gravel:3.8};
// Estimate a safe approach speed on the fitted rubber. The field's pace
// profile assumes the recommended compound near its operating window.
export function tyreMargin(game:GrandPrix){
  const d=game.player,weather=conditions[game.setup.weather];
  const water=laneWater(game.water,game.dryLine,0);
  // Match the same continuous wet/dry blend as the reference speed curve.
  const start=wetGrip(weather.tyre,weather.water,70)*compounds[weather.tyre].grip;
  const reference=start+(1-start)*(game.dryLine||0);
  const tyre=compounds[d.tyre],temp=d.tyres.temp;
  const excess=Math.max(0,Math.max(...temp)-tyre.peak-8);
  const heat=Math.max(.76,1-.000056*excess**2);
  const contact=wetGrip(d.tyre,water,70)*tyre.grip;
  // The slower corner entry costs downforce as well as mechanical grip.
  const tread=treaded(d.tyre)&&water<.18?1-.045*(1-water/.18):1;
  return Math.min(1,(heat*contact/reference)**.68*tread);
}

export class Tyres{
  readonly coefficient=new Float64Array(4);
  readonly locked=new Float64Array(4);
  readonly spinning=new Float64Array(4);
  readonly wear=new Float64Array(4);
  readonly flat=new Float64Array(4);
  readonly disc=new Float64Array(4).fill(360);
  temp:number[]=[82,82,82,82];
  surfaces:SurfaceType[]=['track','track','track','track'];
  grip=1;
  front=1;
  rear=1;
  rolling=0;
  lock=0;
  reset(tyre:Compound){
    this.temp.fill(treaded(tyre)?60:72);this.locked.fill(0);this.spinning.fill(0);
    this.flat.fill(0);this.wear.fill(0);this.lock=0;
  }
  update(d:Drive,dt:number){
    const v=d.speed,yaw=d.heading+(d.bodyYaw||0),sin=Math.sin(yaw),cos=Math.cos(yaw);
    const lateral=clamp(d.lateralG||0,-5,5),longitudinal=clamp(d.longitudinalG,-5,2);
    const compound=d.tyre??'MEDIUM',tyre=compounds[compound]||compounds.MEDIUM,ambient=d.trackTemp||32;
    const tread=treaded(compound),run=v*dt/5000;
    let grip=0,rolling=0,frontGrip=0,rearGrip=0,totalWear=0;
    for(let i=0;i<4;i++){
      const axle=i<2?0:1,side=i%2?1:-1;
      const o=d.offset-AXLES[axle]*sin+side*HALF_TRACK*cos;
      const station=d.distance-AXLES[axle]*cos-side*HALF_TRACK*sin;
      const frame=d.circuit.at(station),surface=surfaceAt(d.circuit,frame,o);
      const local=laneWater(d.water,d.dryLine,o-frame.line);
      const water=local?waterFilm(frame.x+o*frame.nx,frame.z+o*frame.nz,surfaceWater(d.circuit,station,local)):0;
      const wet=wetGrip(compound,water,v);
      const dryHeat=tread?Math.max(0,1-water*(d.tyre==='WET'?1.65:4)):0;
      this.surfaces[i]=surface;
      const load=clamp(1-side*lateral*.095+(axle===0?-1:1)*longitudinal*.11,.23,1.8);
      const locked=this.locked[i],spinning=this.spinning[i],scrub=clamp(Math.abs(d.angles[i])/.105,0,2);
      // Brake energy heats the disc first. Airflow and water cool it, with
      // some heat conducted across the rim even after the driver lifts.
      // Rear brake blending diverts work into the battery before heating
      // the discs. Convert kW back to the mass-normalised wheel power.
      const recovered=axle===1?d.harvestKW*500/(d.car.mass+d.fuel):0;
      const braking=Math.max(0,-d.fx[i]*v*(1-locked)-recovered);
      const cooling=(this.disc[i]-ambient)*(.019+v*.0014)*(1+.35*water);
      this.disc[i]=clamp(this.disc[i]+dt*(braking*.37-cooling),ambient,1250);
      const heat=(.54*Math.abs(lateral)+.48*scrub+d.braking*(axle===0?2.35:1.3)+
        d.throttle*(axle===1?.76:.23)+10*locked+7*spinning+1.38*dryHeat)*load;
      const air=(this.temp[i]-ambient)*(.011+.00016*v)*(1+.55*water);
      // Hot tread loses energy faster through the surface and into the
      // carcass. A grooved tyre scrubs its blocks on dry asphalt.
      const hot=Math.max(0,this.temp[i]-tyre.peak-16);
      const loss=hot*hot*(tread?.00085:.00038);
      this.temp[i]+=dt*(heat*Math.min(1,v/17)+.00043*(this.disc[i]-this.temp[i])-air-loss);
      const drift=this.temp[i]-tyre.peak;
      const thermal=clamp(1-.000044*drift**2,.73,1);
      const rough=surface==='gravel'||surface==='grass';
      const work=(.66+.57*scrub+.12*d.braking+3.2*spinning+7*locked+Math.max(0,drift-14)*.016);
      this.wear[i]=clamp(this.wear[i]+run*tyre.wear*work*(.62+.38*load)*(1+3*dryHeat+(rough?.63:0)),0,1);
      this.flat[i]=clamp(this.flat[i]+(rough?0:locked*locked*v*dt/145),0,1);
      totalWear+=this.wear[i];
      // The polished line and painted kerbs are especially slippery in rain.
      const rubber=surface==='track'?clamp(1-Math.abs(o-frame.line)/2.1,0,1):0;
      const surfaceGrip=friction[surface]*(1-water*(surface==='kerb'?.26:rough?.19:.045*rubber));
      const contact=thermal*surfaceGrip*wet*tyre.grip*(1-.22*this.wear[i]-.07*this.flat[i]);
      grip+=contact*load**.88;
      // The chassis transfers load between axles. Here only the
      // side-to-side transfer and rubber condition enter each axle's share.
      const share=contact*clamp(1-side*lateral*.095,.23,1.8)**.88*.5;
      this.coefficient[i]=share;
      if(axle===0)frontGrip+=share;else rearGrip+=share;
      rolling+=resistance[surface]+water*(.16+.000049*v*v);
    }
    d.wear=totalWear*.25;
    this.grip=grip*.25;this.front=frontGrip;this.rear=rearGrip;this.rolling=rolling*.25;
  }
}
