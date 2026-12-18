import type {Circuit} from './circuit.ts';
import type {CarSpec} from './data.ts';
import type {PlayerCar} from './field.ts';
import {wings,wetGrip,compounds} from './setup.ts';
type PaceCar=CarSpec & {water?:number;brakeAero?:number};
export type PaceProfile=(distance:number,elapsed?:number)=>number;
const G=9.80665;
// Share of the car's downforce that the front axle can turn into cornering force. It sets the grip limit at speed.
const AERO_USE=.95;
export const cornerMargin=({damage=0,wear=0,tow=0})=>1-.12*damage-.11*wear-.05*tow;
// Curvature of the racing line, measured over a short span so GPS noise does not read as a corner.
// Same sign as a frame's curvature.
export function lineCurvature(track:Circuit,span=5){
  const n=track.frames.length,points=track.frames.map((f,i)=>track.position(i*track.step,f.line||0));
  const yaw=(i:number)=>{const a=points[(i-span+n)%n],b=points[(i+span)%n];return Math.atan2(b[0]-a[0],b[2]-a[2]);};
  return track.frames.map((_,i)=>{
    const a=points[(i-span+n)%n],b=points[(i+span)%n],turn=yaw((i+span)%n)-yaw((i-span+n)%n);
    return -Math.atan2(Math.sin(turn),Math.cos(turn))/Math.max(1,Math.hypot(b[0]-a[0],b[2]-a[2]));
  });
}
// A speed envelope from the racing line's curvature, road grade and tyre grip.
// It is a driving aid calculated for this model, independent of the real lap time.
export function paceProfile(track:Circuit,car:PaceCar,margin=.88){
  const rain=Math.min(1,3*(car.water||0));
  const lateral=(v:number)=>G*(car.grip+AERO_USE*car.aero*v*v)*margin;
  const longBend=lineCurvature(track),shortBend=lineCurvature(track,2);
  // The long baseline filters GPS jitter but cuts across the two apexes of a tight chicane.
  const bend=longBend.map((k,i)=>{
    const n=shortBend.length,reach=Math.round(34/track.step);
    const before=shortBend[(i+n-reach)%n],after=shortBend[(i+reach)%n];
    const chicane=Math.min(before*shortBend[i],after*shortBend[i])<-.00010;
    // Less grip on the rubbered-in line leaves less room for error in a
    // short bend. Give the local curvature more weight on a wet surface.
    // At a hairpin the long sample spans most of the corner. Trust the
    // shorter arc where the line turns through at least a radian in 40 m.
    const tight=Math.min(1,Math.max(0,(Math.abs(k)-.016)/.009));
    const weight=.72+.20*Math.max(tight,rain);
    return Math.max(Math.abs(k),(chicane?.92:weight)*Math.abs(shortBend[i]));
  });
  const speeds=track.frames.map((_,i,frames)=>{
    const next=frames[(i+1)%frames.length],prev=frames[(i+frames.length-1)%frames.length];
    const crest=Math.min(0,(next.grade-prev.grade)/(2*track.step));
    // Corner speed where the tyres and downforce just hold the curve. A crest unloads the tyres.
    const curvature=Math.max(.00001,Math.abs(bend[i])-G*AERO_USE*car.aero*margin-car.grip*margin*crest);
    const physical=Math.sqrt(G*car.grip*margin/curvature);
    const reference=track.telemetrySpeed?.[i]/3.6;
    return Math.min(Number.isFinite(reference)?reference:Infinity,car.vmax/3.6,physical);
  });
  for(let pass=0;pass<2;pass++)for(let i=speeds.length-1;i>=0;i--){
    const next=speeds[(i+1)%speeds.length],f=track.frames[i];
    // Grip already spent on cornering is not available for braking.
    const cornering=Math.min(.97,next*next*Math.abs(bend[i])/lateral(next));
    const brake=car.brake+(car.brakeAero??.0040)*next*next;
    // In the wet, finish more of the braking before turning. Leave a
    // further margin on street sections with no room to run wide.
    const reserve=rain*.12*(cornering+(f.clearance<7.6?1:0));
    const decel=Math.max(3,brake*(.92-reserve)*Math.sqrt(1-cornering*cornering)+f.grade*G);
    speeds[i]=Math.min(speeds[i],Math.sqrt(next*next+2*decel*track.step));
  }
  return (distance:number)=>{
    const pos=((distance%track.length)+track.length)%track.length/track.step,i=Math.floor(pos)%speeds.length;
    return speeds[i]+(speeds[(i+1)%speeds.length]-speeds[i])*(pos-Math.floor(pos));
  };
}

// Carry the car out of the final corners. The reference speed trace is
// a dry lap. With surface water the previous exit limits how much speed
// the car can build by the timing beam, even on a straight.
export function flyingEntry(track:Circuit,d:PlayerCar,pace:PaceProfile){
  const f=track.at(0),line=f.line;
  let speed=pace(0);
  if(d.water){
    const wing=wings[d.wing],mass=d.car.mass+d.fuel;
    const power=d.car.kw*940/mass;
    const drag=power*wing.drag/(d.car.vmax/3.6)**3;
    const step=5;
    speed=pace(-500);
    for(let s=-500;s<0;s+=step){
      const p=track.at(s),v2=speed*speed;
      const grip=wetGrip(d.tyre,d.water,speed)*compounds[d.tyre].grip;
      const load=(d.car.grip+d.car.aero*wing.load*v2)*9.81*grip;
      const corner=Math.min(1,Math.abs(p.curvature)*v2/load);
      const traction=(10+Math.min(5,v2*.004))*grip*Math.sqrt(1-corner*corner);
      const engine=Math.min(traction,power/Math.max(20,speed));
      const accel=engine-drag*v2-9.81*p.grade-.12-d.water*(.16+.000049*v2);
      speed=Math.min(pace(s+step),Math.sqrt(Math.max(0,v2+2*step*accel)));
    }
  }
  const span=Math.max(6,.12*speed);
  const heading=Math.atan2(track.at(span).line-track.at(-span).line,2*span*(1-f.curvature*line));
  return {distance:0,offset:line,heading,yawRate:f.curvature*speed,speed};
}
