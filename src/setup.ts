import {clamp,type CarSpec} from './data.ts';

// Fractions of the usable dry contact patch, and wear per representative 5 km lap.
// Wet compounds trade tread movement on dry asphalt for water clearance at speed.
export const compounds={
  MEDIUM:{color:'#ffd547',peak:94,grip:1,wear:.024},
  HARD:{color:'#f5f5f2',peak:98,grip:.975,wear:.015},
  SOFT:{color:'#ff4949',peak:91,grip:1.04,wear:.039},
  INTER:{color:'#4fe592',peak:78,grip:.94,wear:.027},
  WET:{color:'#529fff',peak:68,grip:.86,wear:.022}
};
export type Compound=keyof typeof compounds;
export const conditions={
  dry:{label:'Dry',water:0,tyre:'MEDIUM',temperature:32},
  damp:{label:'Light rain',water:.39,tyre:'INTER',temperature:24},
  rain:{label:'Heavy rain',water:.88,tyre:'WET',temperature:19},
  clearing:{label:'Clearing',water:.46,tyre:'INTER',temperature:23}
} as const;
export const wings={
  speed:{label:'Low drag',load:.88,drag:.925},
  balanced:{label:'Balanced',load:1,drag:1},
  grip:{label:'High downforce',load:1.12,drag:1.08}
};
export type Weather=keyof typeof conditions;
export type Wing=keyof typeof wings;
export interface Setup { weather:Weather; wing:Wing; bias:number; tyre:Compound }

export const treaded=(tyre:Compound)=>tyre==='WET'||tyre==='INTER';
export function setupFor(options:Partial<Setup>={}):Setup{
  const weather=options.weather!==undefined&&Object.hasOwn(conditions,options.weather)?options.weather:'dry';
  const wing=options.wing!==undefined&&Object.hasOwn(wings,options.wing)?options.wing:'balanced';
  const bias=options.bias!==undefined&&Number.isInteger(options.bias)&&options.bias>=56&&options.bias<=65?options.bias:62;
  const tyre=options.tyre!==undefined&&Object.hasOwn(compounds,options.tyre)?options.tyre:conditions[weather].tyre;
  return {weather,wing,bias,tyre};
}
export function wetGrip(tyre:Compound,water:number,v:number){
  if(!water)return 1;
  const fast=clamp((v-35)/55,0,1)**2;
  if(tyre==='WET')return 1-water*(.14+.045*fast);
  if(tyre==='INTER')return 1-water*.20-Math.max(0,water-.48)*(.27+.32*fast);
  return 1-water*(.64+.18*fast);
}
// Keep the reference line, with earlier braking and lower apex speeds for a wet track.
export function paceCar(car:CarSpec,setup:Pick<Setup,'weather'|'wing'>,extraFuel=0){
  const water=conditions[setup.weather].water;
  const tyre=conditions[setup.weather].tyre;
  const grip=wetGrip(tyre,water,70)*compounds[tyre].grip;
  const wing=wings[setup.wing]??wings.balanced,mass=car.mass/(car.mass+extraFuel);
  // The tyre's static load rises with fuel weight. The aero load at the
  // same road speed does not. Earlier braking follows from the new apex.
  const aero=grip*wing.load*mass;
  return {...car,water,grip:car.grip*grip,aero:car.aero*aero,brake:car.brake*grip*Math.sqrt(mass),brakeAero:.004*aero,
    vmax:car.vmax*(1-.09*water)/Math.cbrt(wing.drag)};
}
