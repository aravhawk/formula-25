import type {Circuit} from './circuit.ts';
import type {PitStop} from './field.ts';
import type {Assists} from './driving.ts';
import {clamp,type CarSpec} from './data.ts';
import {Tyres} from './tyres.ts';
import {wings,type Wing,type Compound} from './setup.ts';
import {consumeFuel,energyFlow,motorRequest} from './power-unit.ts';
import {clutchTorque} from './launch.ts';
import {moveFlap} from './drs.ts';
import {Suspension,ROAD_HALF,HALF_TRACK,WHEELBASE,roadWheelAngle,treadVelocity} from './suspension.ts';
export {ROAD_HALF};
export const BARRIER_LIMIT = 8.65;
const G=9.80665;
// Median engine rpm per km/h for the eight forward ratios in the 2025 car traces.
const RPM_PER_KMH=[116.77,95.11,76.48,61.85,51.79,44.99,39.69,35.44];
const SHIFT_RPM=12100,LIMITER_RPM=13350;
export function automaticRPM(speed:number){
  const kmh=speed*3.6;
  let index=0;
  while(index<RPM_PER_KMH.length-1&&kmh*RPM_PER_KMH[index]>SHIFT_RPM)index++;
  return clamp(kmh*RPM_PER_KMH[index],3900,LIMITER_RPM);
}
export const FIXED_STEP=1/120;
// Four contact patches. Distances in metres from the centre of mass; GYRATION is yaw inertia over mass.
const CG_FRONT=1.93,CG_REAR=1.65,CG_HEIGHT=.27,GYRATION=1.5,AERO_FRONT=.44,BRAKE_MAX=46;
// The wider rear tyres hold a little more than the fronts, so the car pushes wide before the rear lets go.
const REAR_GRIP=1.075;
const PEAK_SLIP=.105,ROLL_FLOOR=3,SUBSTEPS=4,STIFFNESS=Math.tan(Math.PI/2.8)/PEAK_SLIP;
// Lateral force against slip angle: peaks at PEAK_SLIP, then falls to about 80% when fully sliding.
const curve=(slip:number)=>Math.sin(1.4*Math.atan(STIFFNESS*slip));
export const wrap=(angle:number)=>Math.atan2(Math.sin(angle),Math.cos(angle));
// Full lock asks for a little more than the tyres can give at the current speed.
export const steerLock=(car:CarSpec,v:number)=>Math.min(.40,1.1*Math.atan(WHEELBASE*(car.grip+car.aero*v*v)*G/Math.max(v,7)**2)+1.3*PEAK_SLIP);
// Inputs sampled at the start of a fixed physics step. Pedals are 0–1,
// steering is signed, and an absent control is at rest.
export interface DriverInput {
  steer?:number;
  left?:boolean;
  right?:boolean;
  throttle?:number;
  brake?:number;
  boost?:boolean;
  drs?:boolean;
  clutch?:boolean;
  wheel?:boolean;
  digital?:boolean;
  digitalThrottle?:boolean;
}

export class Drive {
  readonly circuit:Circuit;
  readonly car:CarSpec;
  distance=0;
  offset=0;
  speed=0;
  heading=0;
  yawRate=0;
  steer=0;
  elapsed=0;
  contacts=0;
  wallSide=0;
  penalties=0;
  slip=0;
  finished=false;
  gear=1;
  reverse=false;
  rpm=.45;
  throttle=0;
  braking=0;
  readonly fx=new Float64Array(4);
  readonly fy=new Float64Array(4);
  readonly angles=new Float64Array(4);
  readonly tyres=new Tyres();
  damage=0;
  hit=0;
  bodyYaw=0;
  assists:Omit<Assists,'brake'> & {brake?:boolean}={tc:.5,abs:true,steer:true};
  fyF=0;
  fyR=0;
  slipF=0;
  slipR=0;
  ax=0;
  lateralG=0;
  delta=0;
  wheelspin=0;
  fuel=1.6;
  water=0;
  trackTemp=32;
  bias=62;
  wing:Wing='balanced';
  deployKW=0;
  harvestKW=0;
  deployed=0;
  harvested=0;
  tow=0;
  energy=1;
  boost=false;
  drs=false;
  wear=0;
  manual=false;
  shiftCut=0;
  longitudinalG=0;
  readonly suspension=new Suspension();
  engineRPM!:number; // Computed by updateGear during construction.
  declare neutralTime?:number;
  declare support?:number;
  declare dryLine?:number;
  declare wingOpen?:number;
  declare brakeAssist?:number;
  declare directWheel?:boolean;
  declare clutchHeld?:boolean;
  declare tyre?:Compound;
  declare pit?:PitStop|null;
  declare engagement?:{age:number;rpm:number}|null;
  constructor(circuit:Circuit, car:CarSpec) {
    this.circuit=circuit;this.car=car;this.updateGear();
  }
  updateGear(){
    const kmh=this.speed*3.6,previous=this.gear;
    if((!this.manual||this.pit)&&!this.reverse){
      while(this.gear<8&&kmh*RPM_PER_KMH[this.gear-1]>SHIFT_RPM)this.gear++;
      while(this.gear>1&&kmh*RPM_PER_KMH[this.gear-2]<SHIFT_RPM*.88)this.gear--;
      if(this.gear>previous)this.shiftCut=.040;
    }
    const bite=this.engagement?this.engagement.rpm*(.69+.31*Math.exp(-this.engagement.age*5)):0;
    // The gearbox follows the differential carrier. A rear wheel can
    // spin up the engine or lock under braking without changing road
    // speed. The automatic shift map still keys off road speed so it
    // doesn't hunt between ratios over a slippery kerb.
    const driven=this.reverse?kmh:1.8*(treadVelocity(this,0,2)+treadVelocity(this,0,3));
    const idle=3900+this.throttle*Math.max(0,1-kmh/90)*5000;
    this.engineRPM=clamp(Math.max(bite,idle,driven*RPM_PER_KMH[this.gear-1]),3900,LIMITER_RPM);
    this.rpm=this.engineRPM/LIMITER_RPM;
  }
  toggleReverse(){
    if(this.speed>.65||this.pit||this.clutchHeld)return false;
    this.reverse=!this.reverse;this.gear=1;this.speed=0;this.heading=wrap(this.heading+this.bodyYaw);this.bodyYaw=0;this.yawRate=0;this.shiftCut=.10;this.updateGear();
    return true;
  }
  shift(direction:number){
    if(this.car.gears===1||this.clutchHeld||this.pit||this.shiftCut>0||Math.abs(direction)!==1)return false;
    if(this.reverse)return direction===1&&this.toggleReverse();
    if(direction===-1&&this.gear===1)return this.toggleReverse();
    const next=this.gear+direction;
    if(next<1||next>this.car.gears)return false;
    const redline=LIMITER_RPM/RPM_PER_KMH[next-1]/3.6;
    if(direction<0&&this.speed>redline*.99)return false;
    this.manual=true;this.gear=next;this.shiftCut=.075;
    this.updateGear();
    return true;
  }
  step(dt:number,input:DriverInput={}) {
    if(this.finished)return;
    const f=this.circuit.at(this.distance),car=this.car,v=this.speed;
    this.tyres.update(this,dt);
    const wing=wings[this.wing],mass=car.mass+this.fuel,massRatio=car.mass/mass;
    // The front wing is the first surface to lose authority in dirty air.
    const flap=moveFlap(this,dt);
    const downforce=car.aero*v*v*wing.load*massRatio*(1-.33*this.damage)*(1-.13*this.tow)*(1-.15*flap);
    const aeroFront=AERO_FRONT-.024*this.tow-.019*this.damage+.025*flap;
    const normalLoad=1+clamp(this.suspension.verticalG,-.48,.50);
    const demand=clamp(input.steer ?? (Number(!!input.right)-Number(!!input.left)),-1,1);
    this.directWheel=!!input.wheel&&!this.assists.steer;
    // Keyboard lock builds progressively. A quick lift or countersteer unloads the tires.
    const reversing=this.steer*demand<0;
    // Short digital taps need finer control at speed. Preserve fast corrections
    // and the full analogue response of a stick.
    const keyRate=(this.assists.steer?11.8:9.5)-2*clamp((v-20)/60,0,1);
    const rate=this.directWheel?20:demand===0||reversing?(input.digital?14:16):input.digital?keyRate:8.5;
    this.steer+=clamp(demand-this.steer,-rate*dt,rate*dt);
    const throttle=clamp(Number(input.throttle||0),0,1),brake=clamp(Number(input.brake||0),0,1);
    this.throttle+=clamp(throttle-this.throttle,-32*dt,22*dt);
    this.braking+=clamp(brake-this.braking,-30*dt,34*dt);
    const motor=motorRequest(this,dt,input.boost);
    consumeFuel(this,dt);
    if(this.reverse){
      energyFlow(this,dt,0,0);
      this.tyres.locked.fill(0);this.tyres.spinning.fill(0);this.tyres.lock=0;this.wheelspin=0;this.angles.fill(0);
      this.boost=false;this.drs=false;this.shiftCut=Math.max(0,this.shiftCut-dt);
      const drive=this.shiftCut>0?0:3.8*this.throttle*(1-this.braking);
      const braking=16*this.braking;
      // The next tyre update reads brake work per wheel, even in reverse.
      this.fx.fill(-braking/4);
      this.speed=clamp(v+dt*(drive-braking-this.tyres.rolling-.28+G*(f.grade*Math.cos(this.heading)-f.bank*Math.sin(this.heading))),0,5);
      // Reverse changes the direction of travel, not the steering rack.
      // At walking speed roll about the rear axle without tyre slip.
      this.longitudinalG=(v-this.speed)/(dt*G);this.delta=this.steer*.40;
      this.yawRate=-this.speed*Math.tan(this.delta)/WHEELBASE;
      this.lateralG=-this.speed*this.yawRate/G;
      const cs=Math.cos(this.heading),sn=Math.sin(this.heading),across=this.yawRate*CG_REAR;
      const ds=(-this.speed*cs-across*sn)*dt/Math.max(.72,1-f.curvature*this.offset);
      this.heading=wrap(this.heading+this.yawRate*dt-f.curvature*ds);
      this.offset+=(-this.speed*sn+across*cs)*dt;this.distance+=ds;
      this.slip=0;this.elapsed+=dt;this.updateGear();this.suspension.step(this,dt);
      return;
    }
    // Wheel force is torque-limited at low speed and power-limited at high speed.
    const maxSpeed=car.vmax/3.6,power=((car.kw-46)*this.throttle+motor)*1000*.94/mass;
    const dragK=car.kw*1000*.92/mass/(maxSpeed**3)*wing.drag*(1-.20*flap)*(1-.14*this.tow)*(1+.055*this.damage);
    const delivery=this.shiftCut>0||this.engineRPM>=LIMITER_RPM?0:this.gear===1?1:clamp(this.rpm/.66,.18,1);
    this.shiftCut=Math.max(0,this.shiftCut-dt);
    const available=(15.4*this.throttle+.009*motor)*massRatio;
    const clutch=clutchTorque(this,dt);
    // Below the torque plateau the mechanical advantage of the selected
    // gear limits wheel force. Short shifting can settle the car in rain.
    const baseSpeed=9000/(3.6*RPM_PER_KMH[this.gear-1]);
    const driveDemand=delivery*Math.min(available,clutch<1?15.4*clutch*massRatio:Infinity,power/Math.max(v,baseSpeed))*(1-this.braking);
    // Closed-throttle compression acts on the driven axle. Fade it out
    // near idle, through shifts and as the brake pedal takes over.
    const overrun=this.shiftCut>0?0:1.65*this.rpm**2*clamp((v-4)/10,0,1)
      *Math.max(0,1-5*this.throttle)*(1-this.braking);
    const brakeDemand=this.braking*BRAKE_MAX*massRatio,bias=this.bias/100,{tc,abs}=this.assists;
    // A calibrated wheel sets the road wheels mechanically in direct
    // mode. The same rim angle gives the same lock at every road speed.
    const lock=this.directWheel?.40:steerLock(car,v);
    let delta=this.steer*lock;
    if(this.assists.steer){
      // The assist steers toward a course angle set by the input, follows part of the road's curve and catches a large slide.
      const pressure=input.digital?.77*Math.abs(this.steer)**.2:1;
      let targetHeading=this.steer*pressure*(.25+1.4/(1+v*.12));
      if(input.digital&&v>7){
        // A key press cannot ask for a fine correction near a wall.
        // Leave a steering response time to unwind before the nose reaches it.
        const reach=v*.32,projected=this.offset+Math.sin(this.heading)*reach,side=Math.sign(projected);
        const room=this.circuit.wallAt(this.distance+reach,side)-Math.abs(projected);
        const ease=clamp((3-room)/1.8,0,1);
        targetHeading-=side*ease*(.084+.38*Math.max(0,side*targetHeading));
      }
      // Let a driver link short taps through a corner. With the wheel
      // centred, fade out the extra steering help over half a second.
      this.neutralTime=Math.abs(demand)>.02?0:(this.neutralTime??1)+dt;
      const support=this.support=Math.min((this.support||0)+dt*20,clamp(2-2*this.neutralTime,0,1));
      // Look through the yaw response time. Two samples prevent a short
      // change in curvature from jerking the rim at a chicane.
      const reach=v*.27;
      const path=this.circuit.curvatureAt(this.distance+reach*.5)*.66+this.circuit.curvatureAt(this.distance+reach)*.34;
      const bend=v>6?f.curvature+(path-f.curvature)*.94:f.curvature;
      const follow=bend*v/Math.max(.72,1-f.curvature*this.offset);
      const desiredYaw=follow*(.48+support*.45)+wrap(targetHeading-this.heading)*7.9*(.65+support*.35);
      const slide=this.bodyYaw-clamp(this.bodyYaw,-.09,.09);
      delta=clamp(Math.atan(WHEELBASE*desiredYaw/Math.max(v,6))-.8*slide,-lock,lock);
      // Past their peak angle the front tyres only scrub, so the assist holds them just beyond it.
      // When the rear steps out it takes lock off, then steers into the slide.
      if(v>4){
        const flow=Math.atan2(CG_FRONT*this.yawRate-v*Math.sin(this.bodyYaw),Math.max(v*Math.cos(this.bodyYaw),ROLL_FLOOR)),limit=1.15*PEAK_SLIP;
        const over=clamp((Math.abs(this.slipR)-.9*PEAK_SLIP)/(.7*PEAK_SLIP),0,1.7),inside=limit*(1-over);
        delta=this.slipR>0?clamp(delta,flow-inside,flow+limit):clamp(delta,flow-limit,flow+inside);
      }
    }
    this.delta=clamp(delta,-.4,.4);
    const left=roadWheelAngle(this.delta,0),right=roadWheelAngle(this.delta,1);
    const cl=Math.cos(left),sl=Math.sin(left),cr=Math.cos(right),sr=Math.sin(right);
    const staticF=car.grip*normalLoad*CG_REAR/WHEELBASE+downforce*aeroFront,staticR=car.grip*normalLoad*CG_FRONT/WHEELBASE+downforce*(1-aeroFront);
    // A limited-slip differential biases a portion of the axle torque to
    // the more loaded rear tyre. Neither wheel can take the whole demand.
    const rearShare=clamp(this.tyres.coefficient[2]/this.tyres.rear,.25,.75);
    const leftDrive=.5+(rearShare-.5)*.25;
    const slope=Math.sqrt(1+f.grade*f.grade),h=dt/SUBSTEPS,rolling=.12+this.tyres.rolling*Math.min(v/3,1);
    // Calibrated against the 2025 braking zones. The high-speed aero load
    // falls away quickly. At low speed more of the static grip is usable.
    const lowSpeed=clamp(1-v/36,0,1);
    const brakeGrip=.62+.25*clamp((v-65)/15,0,1)**2+.35*lowSpeed;
    // Longitudinal grip on the driven axle builds more slowly than
    // lateral capacity at low speed, before aero load comes in.
    const traction=.81+.19*Math.min(1,(v/26)**2);
    let psi=this.heading+this.bodyYaw,u=v*Math.cos(this.bodyYaw),w=-v*Math.sin(this.bodyYaw),r=this.yawRate;
    const transferBlend=1-Math.exp(-h*28);
    let sumX=0,sumY=0,rearWork=0,slipF=this.slipF,slipR=this.slipR;
    for(let i=0;i<SUBSTEPS;i++){
      // Braking moves load to the front axle and acceleration to the rear.
      const transfer=car.grip*clamp(this.ax/G,-6,2.5)*CG_HEIGHT/WHEELBASE;
      const front=Math.max(.1,staticF-transfer)*G,rear=Math.max(.1,staticR+transfer)*G*REAR_GRIP;
      const moving=clamp(v/8,0,1);
      let ax=0,ay=0,moment=0;
      for(let wheel=0;wheel<4;wheel++){
        const steerable=wheel<2,fore=steerable?CG_FRONT:-CG_REAR,side=(wheel%2?1:-1)*HALF_TRACK;
        // Contact-patch velocity includes rotation about the centre of mass.
        const c=wheel===0?cl:wheel===1?cr:1,s=wheel===0?sl:wheel===1?sr:0;
        const forward=u-r*side,lateral=w+r*fore;
        const along=forward*c+lateral*s;
        const angle=Math.atan2(lateral*c-forward*s,Math.max(Math.abs(along),ROLL_FLOOR));
        this.angles[wheel]=angle;
        const cap=(steerable?front:rear)*this.tyres.coefficient[wheel];
        const corner=curve(angle);
        const lateralUse=Math.abs(angle)>=PEAK_SLIP?.98:Math.min(.98,Math.abs(corner));
        // The tyre's longitudinal and cornering limits differ. Braking
        // shares a friction ellipse with the corner load on this wheel.
        const looseSurface=this.tyres.surfaces[wheel]==='grass'||this.tyres.surfaces[wheel]==='gravel';
        const longitudinal=cap*(looseSurface?.77+.17*lowSpeed:brakeGrip);
        const reserve=Math.sqrt(1-lateralUse*lateralUse);
        const fade=1-.17*clamp((this.tyres.disc[wheel]-1000)/250,0,1);
        let brake=.5*brakeDemand*(steerable?bias:1-bias)*fade;
        if(!steerable)brake+=overrun*.5*clamp(1-Math.abs(angle)/PEAK_SLIP,0,1);
        let drive=steerable?0:(wheel===2?leftDrive:1-leftDrive)*driveDemand;
        if(abs&&brake>0){
          const loose=Math.min(1,Math.abs(slipR)/PEAK_SLIP);
          // Release the loaded front brake progressively while turning
          // in. At high slip the contact patch is providing mostly
          // lateral force. Reapply when the rear is already sliding.
          const turn=.89*Math.min(1,Math.abs(angle)/PEAK_SLIP)*(1-loose**3);
          brake=Math.min(brake,longitudinal*(steerable?.97*Math.sqrt(1-turn*turn):reserve*.86));
        }
        // The low-speed launch correction applies to rolling rubber.
        // A tyre ploughing through gravel or sliding backwards already
        // has its own surface-limited friction budget.
        const driveGrip=looseSurface||along<0?cap:cap*traction;
        if(tc&&drive>0)drive=Math.min(drive,driveGrip*(tc>=1?reserve*.88:Math.min(.9,reserve+.30*(1-reserve))));
        const capacity=brake>drive?longitudinal:driveGrip;
        const demand=drive-brake*(along<-.2?-1:1),use=Math.abs(demand)/capacity;
        const fx=use<=1?demand:Math.sign(demand)*capacity*(.92-.14*Math.min(1,(use-1)*2));
        const lateralFloor=brake>drive?.08:.16;
        const fy=-cap*corner*(use<1?Math.max(lateralFloor,Math.sqrt(1-use*use)):lateralFloor);
        const x=fx*c-fy*s,y=fx*s+fy*c;
        this.fx[wheel]=fx;this.fy[wheel]=fy;
        this.tyres.locked[wheel]=brake>drive?clamp((use-1)*2.5,0,1)*moving:0;
        // Wheel inertia carries a little overspeed through a lift or
        // torque cut. A braking wheel can go straight into a lock.
        const spin=drive>brake?clamp((use-1)*2.5,0,1):0;
        const previous=this.tyres.spinning[wheel];
        this.tyres.spinning[wheel]=brake>.1?0:previous+(spin-previous)*Math.min(1,h*(spin>previous?15:24));
        if(!steerable)rearWork+=fx*Math.max(0,along)*(1-this.tyres.locked[wheel]);
        ax+=x;ay+=y;moment+=fore*y-side*x;
      }
      slipF=(this.angles[0]+this.angles[1])*.5;slipR=(this.angles[2]+this.angles[3])*.5;
      this.fyF=this.fy[0]+this.fy[1];this.fyR=this.fy[2]+this.fy[3];
      const speed=Math.hypot(u,w),resist=speed>.05?(dragK*speed*speed+rolling)/speed:0;
      this.ax+=(ax-this.ax)*transferBlend;sumX+=ax-resist*u;sumY+=ay;
      const before=u;
      const cs=Math.cos(psi),sn=Math.sin(psi);
      u+=h*(ax-resist*u+w*r+G*(f.bank*sn-f.grade*cs));
      w+=h*(ay-resist*w-before*r+G*(f.bank*cs+f.grade*sn));
      r+=h*moment/GYRATION;
      // Brakes and drag bring the car to rest. They cannot push it the other way.
      if(driveDemand<.05&&Math.hypot(u,w)<.45&&(before*u<=0||Math.hypot(u,w)<.3)){u=0;w=0;if(Math.abs(r)<.4)r=0;}
      // Rotate body velocity directly into the road frame.
      const ds=(u*cs-w*sn)*h/(slope*Math.max(.72,1-f.curvature*this.offset));
      this.offset+=(u*sn+w*cs)*h;this.distance+=ds;psi+=r*h-f.curvature*ds;
    }
    energyFlow(this,dt,motor,rearWork*mass/(1000*SUBSTEPS));
    let speed=Math.hypot(u,w);
    if(speed>maxSpeed*1.075){u*=maxSpeed*1.075/speed;w*=maxSpeed*1.075/speed;speed=maxSpeed*1.075;}
    const beta=speed>.25?Math.atan2(w,u):0;
    this.slipF=slipF;this.slipR=slipR;this.speed=speed;this.yawRate=r;this.heading=wrap(psi+beta);this.bodyYaw=wrap(-beta);
    this.longitudinalG=sumX/(SUBSTEPS*G);this.lateralG=sumY/(SUBSTEPS*G);
    const moving=clamp(speed/8,0,1);
    this.tyres.lock=Math.max(...this.tyres.locked);
    this.wheelspin=Math.max(this.tyres.spinning[2],this.tyres.spinning[3]);
    const slide=clamp((Math.max(Math.abs(slipF),Math.abs(slipR))-1.3*PEAK_SLIP)/(2*PEAK_SLIP),0,1)*moving;
    this.slip=Math.max(this.tyres.lock*.83,this.wheelspin*.7,slide);
    this.elapsed+=dt;
    this.updateGear();
    this.suspension.step(this,dt);
  }
}
