import type {Drive} from './physics.ts';
import {clamp} from './data.ts';

// Energy is in kJ, power in kW. The driver controls the additional MGU-K
// deployment. Exhaust heat recovery and engine mapping are abstracted.
export const STORE=4000,RECOVERY_LIMIT=2000,MOTOR=120;
export function startFuel(length:number,laps:number){
  return Math.min(109,1.6+.00035*length*laps);
}
export function motorRequest(d:Drive,dt:number,requested?:boolean){
  const available=Math.min(d.energy*STORE,STORE-d.deployed);
  const open=requested&&!d.reverse&&d.throttle>.55&&d.braking<.08&&d.shiftCut<=0&&d.engineRPM<13350;
  return open&&available>1e-8?Math.min(available/dt,MOTOR*clamp(d.speed/16,0,1)*d.throttle):0;
}

// rearKW is the signed work rate through both driven wheels after tyre
// saturation, wheel lock, traction control and anti-lock intervention.
export function energyFlow(d:Drive,dt:number,motor:number,rearKW:number){
  const out=Math.min(motor,Math.max(0,rearKW)/.94);
  const demand=Math.max(d.braking*1.65,(1-d.throttle)*clamp((d.speed-4)/12,0,1)*.13);
  const intake=out>0||d.reverse?0:Math.max(0,Math.min(-rearKW*.83,
    MOTOR*clamp(d.speed/35,0,1)*Math.min(1,demand),(RECOVERY_LIMIT-d.harvested)/dt,(1-d.energy)*STORE/dt));
  d.deployKW=out;d.harvestKW=intake;
  d.boost=out>0;
  d.deployed=clamp(d.deployed+out*dt,0,STORE);
  d.harvested=clamp(d.harvested+intake*dt,0,RECOVERY_LIMIT);
  d.energy=clamp(d.energy+(intake-out)*dt/STORE,0,1);
}
export function consumeFuel(d:Drive,dt:number){
  // Reserve fuel is part of the player's automatic race strategy. Keep the
  // last litre equivalent aboard, even during an exceptionally long session.
  const flow=Math.min(100,.009*d.engineRPM+5.5);
  const load=d.shiftCut>0?.1:d.throttle*(1-d.braking);
  d.fuel=Math.max(.8,d.fuel-dt*(2+(flow-2)*load)/3600);
}
