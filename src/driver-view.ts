import type {Drive} from './physics.ts';
import {surfaceY} from './circuit.ts';
import {clamp} from './data.ts';
import {jackHeight} from './pit-lane.ts';

// Vertical angles at the same eye point. A fixed lens keeps distance cues
// consistent when the driver brakes from high speed.
const angles={narrow:53,normal:59,wide:66};
export const displays={full:'Full',compact:'Compact',wheel:'Wheel only'};
export const lenses={narrow:'53°',normal:'59°',wide:'66°'};

export class DriverView {
  motion:boolean;
  fovName:keyof typeof angles;
  vibration=0;
  lateral=0;
  longitudinal=0;
  lookIn=0;
  declare checking?:boolean;
  declare shutter?:number;
  declare station?:number;
  declare x:number;
  declare y:number;
  declare z:number;
  declare yaw:number;
  declare pitch:number;
  declare roll:number;
  declare fov:number;
  declare cellX:number;
  declare cellY:number;
  constructor(motion:boolean,fov='normal'){
    this.motion=motion;
    this.fovName=Object.hasOwn(angles,fov)?fov as keyof typeof angles:'normal';
  }
  update(drive:Drive,dt:number){
    const road=drive.circuit.at(drive.distance),ride=drive.suspension;
    const cut=dt<=0||this.station===undefined||Math.abs(drive.distance-this.station)>30;
    this.station=drive.distance;
    const lateral=this.motion?clamp(drive.lateralG||0,-3.7,3.7):0;
    const longitudinal=this.motion?clamp(drive.longitudinalG||0,-4,1.5):0;
    const blend=cut?1:-Math.expm1(-dt*8);
    this.lateral+=(lateral-this.lateral)*blend;
    this.longitudinal+=(longitudinal-this.longitudinal)*blend;
    const aim=this.motion?clamp(drive.yawRate*.13,-.08,.08):0;
    this.lookIn+=(aim-this.lookIn)*blend;
    const forward=-.42-this.longitudinal*.014,side=-this.lateral*.018;
    const heading=road.yaw+drive.heading,cos=Math.cos(heading),sin=Math.sin(heading);
    const cs=Math.cos(drive.heading),sn=Math.sin(drive.heading);
    const grade=road.grade*cs-road.bank*sn,bank=road.bank*cs+road.grade*sn;
    this.x=road.x+road.nx*drive.offset+sin*forward+cos*side;
    this.z=road.z+road.nz*drive.offset-cos*forward+sin*side;
    this.y=surfaceY(road,drive.offset)+grade*forward-bank*side+.91+
      (this.motion?.57*ride.heave:0)+jackHeight(drive.pit);
    if(this.motion){
      const rpm=drive.engineRPM||0;
      this.vibration=cut?0:(this.vibration+dt*rpm*Math.PI/30)%(2*Math.PI);
      this.y+=Math.sin(this.vibration)*.00032*rpm/12500;
      if(drive.tyres?.surfaces.includes('kerb'))this.y+=.0014*Math.sin(drive.distance*5.7);
    }
    this.yaw=heading+this.lookIn;
    this.pitch=Math.atan(grade)-.048+(this.motion?ride.pitch*.5+this.longitudinal*.003:0);
    this.roll=-Math.atan(bank)*.72+(this.motion?ride.roll*.34:0);
    this.fov=angles[this.fovName];
    this.cellX=this.lateral*.0025-this.lookIn*.28;
    this.cellY=this.longitudinal*.0026+(this.motion?ride.heave*.022:0);
    return this;
  }
}
