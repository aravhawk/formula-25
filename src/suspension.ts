import type {Circuit,RoadSample} from './circuit.ts';
import type {Drive} from './physics.ts';
import type {RaceCar} from './field.ts';
import {clamp} from './data.ts';
import {wings} from './setup.ts';
import {surfaceAt,KERB_WIDTH} from './surface.ts';

export const AXLES=[-1.80,1.78],HALF_TRACK=.81,WHEEL_RADIUS=.36;
export const WHEELBASE=AXLES[1]-AXLES[0];
export const ROAD_HALF=6.6;
export {KERB_WIDTH,hasKerb} from './surface.ts';

// The steering rack sets the angle at the axle centre. Both front
// wheels aim around the same point on the extended rear axle.
export function roadWheelAngle(steer:number,wheel:number){
  const tangent=Math.tan(steer);
  return Math.atan2(tangent,1-(wheel?1:-1)*tangent*HALF_TRACK/WHEELBASE);
}

// Longitudinal tread velocity at each hub. The inside wheel turns more
// slowly in a corner and a locked wheel can stop independently of its axle.
export function treadVelocity(drive:Drive,steer:number,wheel:number){
  const beta=drive.bodyYaw||0,speed=drive.speed;
  const along=(drive.reverse?-1:1)*speed*Math.cos(beta);
  const across=drive.reverse?drive.yawRate*AXLES[1]:-speed*Math.sin(beta);
  const side=wheel%2?1:-1,angle=wheel<2?roadWheelAngle(steer,wheel):0;
  const roll=(along-drive.yawRate*side*HALF_TRACK)*Math.cos(angle)+(across-drive.yawRate*AXLES[wheel>>1])*Math.sin(angle);
  return roll*(1-drive.tyres.locked[wheel])+drive.tyres.spinning[wheel]*15;
}

// Contact heights relative to the local road plane, in metres.
function roadHeight(s:number,offset:number,f:RoadSample,circuit:Circuit){
  const material=surfaceAt(circuit,f,offset);
  const grain=.0023*Math.sin(.78*s+offset)+.0017*Math.sin(2.61*s-.8*offset);
  if(material==='track')return grain;
  if(material==='runoff')return 1.6*grain+(f.pitApron&&offset>0?.006:-.012);
  if(material==='kerb'){
    const ramp=(Math.abs(offset)-circuit.width)/KERB_WIDTH;
    return ramp*(.073+.016*Math.cos(2*Math.PI*s/.75));
  }
  return -.045+.024*Math.sin(s*1.19+offset*1.8)+.015*Math.sin(s*2.3-offset);
}

export class Suspension {
  springRate=285;
  readonly contacts=new Float64Array(4);
  readonly sprung=new Float64Array(4);
  readonly velocity=new Float64Array(4);
  pitch=0;
  roll=0;
  heave=0;
  steerAngle=0;
  handwheelAngle=0;
  readonly rotation=new Float64Array(4);
  brakeHeat=0;
  verticalG=0;
  declare tread?:number[];
  impact(side:number,normalSpeed:number){
    const impulse=side*Math.min(.65,.11*normalSpeed);
    for(let i=0;i<4;i++)this.velocity[i]+=(i%2===0?1:-1)*impulse;
  }
  step(drive:Drive,dt:number){
    const {circuit,distance,offset,speed,car}=drive,heading=drive.heading+(drive.bodyYaw||0);
    const cosine=Math.cos(heading),sine=Math.sin(heading);
    const front=circuit.at(distance-AXLES[0]*cosine),rear=circuit.at(distance-AXLES[1]*cosine);
    const lateralG=clamp(drive.lateralG||0,-3.5,3.5),longG=clamp(drive.longitudinalG,-2.6,1.6);
    // A compressed hollow adds wheel load, while a crest unloads both axles.
    const verticalG=clamp((front.grade-rear.grade)*cosine*speed*speed/(WHEELBASE*9.81),-1.2,2.5);
    this.verticalG+=(verticalG-this.verticalG)*(1-Math.exp(-dt*14));
    const downforce=Math.min(.040,car.aero*speed*speed*.012*wings[drive.wing].load);
    for(let i=0;i<4;i++){
      const axle=i<2?0:1,z=AXLES[axle],side=i%2===0?-1:1,x=side*HALF_TRACK;
      const f=axle===0?front:rear,station=distance-z*cosine-x*sine;
      const wheelOffset=offset-z*sine+x*cosine;
      const flat=drive.tyres.flat[i]*Math.max(0,Math.cos(this.rotation[i]))**10;
      const road=roadHeight(station,wheelOffset,f,circuit)-flat*.013;
      // A short tire response filters sharp edges before they reach the damper.
      this.contacts[i]+=(road-this.contacts[i])*(1-Math.exp(-dt*62));
      const target=this.contacts[i]-downforce-verticalG*.022+side*lateralG*.024-z*longG*.024;
      const travel=target-this.sprung[i],v=this.velocity[i];
      const damping=v*travel>=0?18:21;
      this.velocity[i]+=dt*(travel*this.springRate-v*damping);
      this.sprung[i]=clamp(this.sprung[i]+dt*this.velocity[i],-.17,.18);
    }
    const [fl,fr,rl,rr]=this.sprung;
    this.heave=(fl+fr+rl+rr)/4;
    this.pitch=Math.atan2(fl+fr-rl-rr,2*WHEELBASE);
    this.roll=Math.atan2(fr+rr-fl-rl,4*HALF_TRACK);
    this.steerAngle=clamp(drive.delta||0,-.5,.5);
    // Assist corrections and digital taps can ask for full lock in one
    // step. Limit hand speed without delaying the actual tyre response.
    // A calibrated rim already follows the driver's hands directly.
    const lock=1.92;
    if(drive.directWheel)this.handwheelAngle=lock*clamp(this.steerAngle/.40,-1,1);
    else{
      const target=lock*Math.tanh(this.steerAngle*9.2/lock);
      this.handwheelAngle+=clamp(target-this.handwheelAngle,-12*dt,12*dt);
    }
    for(let wheel=0;wheel<4;wheel++){
      const tread=treadVelocity(drive,this.steerAngle,wheel);
      this.rotation[wheel]=(this.rotation[wheel]-tread*dt/WHEEL_RADIUS)%(2*Math.PI);
    }
    this.brakeHeat=clamp((Math.max(drive.tyres.disc[0],drive.tyres.disc[1])-300)/700,0,1);
  }
}

export interface RivalRide {
  contacts:number[];
  steer:number[];
  heave:number;
  roll:number;
  pitch:number;
}

// Resolve the short travel visible on nearby rivals from their motion.
// The chassis pitches and rolls about the road plane. Each upright stays
// with its contact patch, even if only one side has climbed onto a kerb.
export function rivalRide(track:Circuit,car:RaceCar,f:RoadSample,ride:RivalRide){
  const station=car.renderDistance??car.distance,offset=car.renderOffset??car.offset;
  const sin=Math.sin(car.bodyYaw||0),cos=Math.cos(car.bodyYaw||0);
  const v=car.speed,curve=f.curvature/Math.max(.65,1-f.curvature*offset)+(car.turnRate||0)/Math.max(7,v);
  const lateral=clamp(curve*v*v/9.81,-4,4);
  for(let i=0;i<4;i++){
    const x=(i%2?1:-1)*(i<2?.84:HALF_TRACK),z=AXLES[i>>1];
    const s=station-z*cos-x*sin,o=offset-z*sin+x*cos;
    ride.contacts[i]=roadHeight(s,o,f,track);
    if(i<2)ride.steer[i]=v<1?0:clamp(Math.atan2(WHEELBASE*curve,1-x*curve),-.40,.40);
  }
  const [fl,fr,rl,rr]=ride.contacts;
  ride.heave=(fl+fr+rl+rr)*.25-Math.min(.03,v*v*.000005);
  ride.roll=(fr+rr-fl-rl)/(4*HALF_TRACK)+lateral*.006;
  ride.pitch=(fl+fr-rl-rr)/(2*WHEELBASE)+clamp(car.pitchLoad||0,-4,2)*.005;
  return ride;
}
