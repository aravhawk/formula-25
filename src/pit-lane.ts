import type {Circuit} from './circuit.ts';
import type {GrandPrix} from './racing.ts';
import type {RaceCar,PitStop} from './field.ts';
import type {Drive} from './physics.ts';
import {clamp,mod,type RaceEvent,type Team} from './data.ts';
import {conditions,treaded} from './setup.ts';
import {consumeFuel} from './power-unit.ts';
import {WHEELBASE} from './suspension.ts';

export const PIT_LIMIT=80/3.6;
export const PIT_ENTRY=265,PIT_LINE=196,PIT_EXIT=139;
const BRAKE_TARGET=226;
export const pitSpeed=(remaining:number,water:number)=>Math.sqrt(PIT_LIMIT**2+2*(15-4*water)*(remaining+PIT_ENTRY-BRAKE_TARGET));
export const pitBay=(track:Circuit)=>track.width+5.18;
const throughLane=(track:Circuit)=>track.width+1.78;
// The driver already alongside on the pit side owns that strip of road.
// A close nose-to-tail follower is still in our lane and must slow down.
export const pitSideOverlap=(gap:number,side:number)=>gap<5.9&&side>1.48;
export function boxStation(event:RaceEvent,team:Team){
  return -154+[...new Set(event.grid.map(car=>car.team))].indexOf(team)*15;
}
const smooth=(t:number)=>t<=0?0:t>=1?1:t*t*(3-2*t);
// Keep the release on the right through the blend line. A fixed lane
// makes the rejoin predictable even on a circuit that bends immediately
// after the timing line. Also used to paint the line in both renderers.
export const mergeLane=(track:Circuit,station:number)=>throughLane(track)-3.38*smooth((station-PIT_EXIT+78)/78);
export const exitStripe=(track:Circuit,station:number)=>mergeLane(track,station)-1.56;

// A late call cannot substitute for the distance needed to slow down
// before the limiter line. Preserve it for another lap if there is one.
function canEnter(game:GrandPrix,remaining:number){
  const d=game.player;
  if(d.distance<0)return true;
  const decel=38-11*game.water;
  return remaining>=222&&d.speed**2<=PIT_LIMIT**2+2*decel*(remaining-PIT_LINE-1);
}
function defer(game:GrandPrix){
  const d=game.player;
  d.requested=d.completed+1<game.laps;
  d.pitAfter=d.completed+1;
  game.say(d.requested?'Stay out · Box next lap':'Too late for pit entry',3);
}
export function pitCall(game:GrandPrix){
  const d=game.player;
  if(d.pit||game.state!=='race')return;
  if(d.requested){
    d.requested=false;game.say('Pit call cancelled');return;
  }
  if(!canEnter(game,game.track.length-mod(d.distance,game.track.length)))return defer(game);
  d.requested=true;d.pitAfter=d.completed;
  game.say('Box this lap · '+game.nextTyre);
}

export function jackHeight(pit:PitStop|null|undefined){
  if(!pit?.hold||pit.serviced)return 0;
  return .072*smooth(pit.hold/.28)*smooth(((pit.duration??2.55)-pit.hold)/.32);
}

// A mechanic draws the old wheel off its spindle before fitting the new one.
export function wheelTravel(pit:PitStop|null|undefined,index:number){
  if(!pit?.hold||pit.serviced)return 0;
  const t=pit.hold-.057*index;
  return .46*smooth((t-.43)/.41)*smooth((1.66-t)/.44);
}

export function scheduledStop(game:GrandPrix,car:RaceCar){
  if(car===game.player||car.completed>=game.laps-1)return false;
  if(game.drying&&treaded(car.tyre)){
    if(car.boxLap===car.completed)return car.boxPlan;
    // Allow for travel down the pit lane and a spread of risk tolerances.
    const risk=Math.sin((car.slot+1)*2.9+game.event.round);
    const remaining=(game.laps-car.completed-1)*game.drying.lap;
    const timeLost=(.108+.037*risk)*remaining;
    const queue=game.players.some(c=>c!==car&&c.team===car.team&&c.pit&&!c.pit.serviced);
    const pitCost=20+(queue?4:0);
    return game.raceTime+18+9*risk>=game.drying.crossover&&timeLost>pitCost;
  }
  return !game.event.sprint&&game.laps>=10&&
    (car.completed>=car.pitLap-1&&car.stops===0||
     game.event.round===8&&car.completed>=Math.floor(game.laps*.72)&&car.stops===1);
}

// Brake through the normal tyre model on approach. The painted speed line
// is inside the entry chute, before the first garage.
export function pitBrake(game:GrandPrix){
  const {player:d,track}=game,L=track.length;
  const remaining=L-mod(d.distance,L)-PIT_ENTRY;
  if(d.reverse||d.distance<0||(d.pitAfter??0)>d.completed||remaining<0||remaining>300)return 0;
  let limit=pitSpeed(remaining,game.water);
  for(const other of game.players){
    if(other===d)continue;
    const gap=mod(other.distance-d.distance,L);
    if(gap>90||gap<.001)continue;
    // Give way to through traffic already between us and the pit entrance.
    const across=remaining<60&&other.offset>d.offset+.8;
    if(!across&&!(other.pit||other.requested||scheduledStop(game,other)))continue;
    limit=Math.min(limit,Math.max(0,other.speed+1.25*(gap-10)));
  }
  return clamp((d.speed-limit)/3,0,1);
}

function enter(game:GrandPrix,car:RaceCar){
  const {track,event}=game,L=track.length;
  const station=mod(car.distance,L)-L;
  if(car.reverse||car.distance<0||station< -PIT_ENTRY||station> -222||
     !(car.requested||scheduledStop(game,car)))return false;
  if(car===game.player){
    if((car.pitAfter??0)>car.completed)return false;
    if(!canEnter(game,-station)){defer(game);return false;}
  }
  const slick=car.tyre==='HARD'||car.tyre==='SOFT'?'MEDIUM':game.laps-car.completed<12?'SOFT':'HARD';
  car.pit={
    entry:car.distance,offset:car.offset,stopAt:boxStation(event,car.team)-station,exit:PIT_EXIT-station,
    hold:0,duration:2.55+(car.slot%4)*.09+(car.damage||0)*4,serviced:false,
    compound:car===game.player?game.nextTyre:game.water&&!game.drying?conditions[game.setup.weather].tyre:slick
  };
  car.requested=false;car.drs=false;car.wingOpen=0;
  car.drsGrants?.fill(-1);car.eligible=false;
  if(car===game.player){car.boost=false;game.drsReady=false;game.drsIn=0;game.say('Pit entry · '+car.pit.compound+' tyres');}
  return true;
}

// The through lane has priority. A stationary team-mate queues in the same
// bay. Drivers who have stopped wait for a gap before pulling out.
function clearToLeave(game:GrandPrix,car:RaceCar){
  const {track}=game,L=track.length;
  for(const other of game.players){
    if(other===car||!other.pit||other.offset>track.width+4.35&&!other.pit.moving)continue;
    const gap=mod(other.distance-car.distance+L/2,L)-L/2;
    // A compressed queue can stop closer than the release margin. The
    // teammate waiting for this same bay cannot move until we leave.
    if(car.team===other.team&&(gap< -5.8||gap<0&&!other.pit.serviced&&other.speed===0))continue;
    if(gap<7&&gap>-(5.8+other.speed*1.5))return false;
  }
  return true;
}

function advance(game:GrandPrix,car:RaceCar,dt:number,progress:number){
  const {track}=game,pit=car.pit!,L=track.length;
  const remaining=pit.stopAt-progress;
  let space=pit.serviced?Infinity:Math.max(0,remaining);
  let limit=pit.serviced?PIT_LIMIT:Math.min(PIT_LIMIT,Math.sqrt(29*space));
  let wait=false;
  for(const other of game.players){
    if(other===car)continue;
    const gap=mod(other.distance-car.distance,L);
    if((pit.blend??progress/68)<1&&!other.pit&&!other.boxing&&other.offset>car.offset&&
       (gap<6.6||pitSideOverlap(L-gap,other.offset-car.offset))){
      // The nose of a slower car on our right can still overlap the
      // rear tyres. Keep pulling ahead in our lane until it clears.
      wait=true;
      if(gap<6.6||other.speed>=car.speed)limit=Math.min(limit,Math.max(0,other.speed-6));
    }
    if(gap>90||gap<.001)continue;
    const otherPit=other.pit,sameBox=car.team===other.team&&otherPit;
    if(!sameBox){
      if(otherPit&&other.offset>track.width+4.55&&!otherPit.moving)continue;
      if(!otherPit&&Math.abs(other.offset-car.offset)>2.7)continue;
    }
    // A rolling queue can keep moving even inside the desired headway.
    // Match its speed first and open the missing gap over the next second.
    const room=gap-6.35;
    space=Math.min(space,Math.max(0,gap-5.5)+other.speed*dt);
    limit=Math.min(limit,Math.sqrt(other.speed**2+24*Math.max(0,room)),Math.max(0,other.speed+room*1.4));
  }
  // The limiter takes over in the entry chute, then brake to the painted
  // mark. Clamp the final centimetres so a long frame cannot skip the box.
  const chute=Math.max(1,L-mod(car.distance,L)-BRAKE_TARGET);
  const decel=car.speed>PIT_LIMIT?clamp((car.speed**2-PIT_LIMIT**2)/(2*chute),16,42):16;
  car.speed=Math.min(space/dt,car.speed+clamp(limit-car.speed,-decel*dt,9*dt));
  car.distance+=car.speed*dt;
  // A late call may already have put two cars side by side. Keep the
  // current steering line until the other car clears our front wing.
  if(wait||pit.blend!==undefined&&pit.blend<1){
    const blend=pit.blend??progress/68;
    const reach=Math.max(68-progress,(1-blend)*40);
    pit.blend=wait?blend:Math.min(1,blend+(1-blend)*car.speed*dt/reach);
  }
}

function service(game:GrandPrix,car:RaceCar,dt:number){
  const pit=car.pit!;
  car.speed=0;pit.hold+=dt;
  if(pit.hold<(pit.duration??2.55+(car.slot%4)*.09+(car.damage||0)*4))return;
  car.wear=car.damage=0;car.tyres?.reset(pit.compound);
  car.tyre=pit.compound;car.stops++;car.used.add(car.tyre);pit.serviced=true;car.stintStart=car.distance;
  if(car===game.player)game.nextTyre=game.water&&!game.drying?conditions[game.setup.weather].tyre:car.tyre==='HARD'?'MEDIUM':'HARD';
}

function telemetry(d:Drive,dt:number,previous:number,sideways:number){
  const acceleration=(d.speed-previous)/dt,heading=d.heading;
  d.heading+=(clamp(Math.atan2(sideways,Math.max(.02,d.speed*dt)),-.4,.4)-d.heading)*(1-Math.exp(-dt*15));
  d.bodyYaw*=Math.exp(-dt*9);
  // The driver's hands, front wheels and chassis follow the path into the
  // box, even though speed control and steering are automatic in the lane.
  const turn=d.speed>.3?d.circuit.at(d.distance).curvature*d.speed+(d.heading-heading)/dt:0;
  d.yawRate+=(clamp(turn,-1.25,1.25)-d.yawRate)*(1-Math.exp(-dt*17));
  d.delta=clamp(Math.atan2(WHEELBASE*d.yawRate,Math.max(4,d.speed)),-.4,.4);
  d.longitudinalG=clamp(acceleration/9.81,-5,1);d.lateralG=clamp(d.speed*d.yawRate/9.81,-2.5,2.5);
  d.steer=d.fyF=d.fyR=d.slipF=d.slipR=d.ax=0;
  d.throttle=d.speed<.1?0:clamp(.10+acceleration/12,0,.9);
  d.braking=clamp(-acceleration/40,0,1);d.brakeAssist=0;
  d.harvestKW=d.deployKW=0;d.fx.fill(Math.min(0,acceleration)*.25);d.angles.fill(0);
  d.tyres.locked.fill(0);d.tyres.spinning.fill(0);
  d.slip=d.wheelspin=d.tyres.lock=0;d.tyres.update(d,dt);
  d.shiftCut=Math.max(0,d.shiftCut-dt);d.updateGear();consumeFuel(d,dt);
  d.suspension.step(d,dt);d.elapsed+=dt;
}

export function pitStep(game:GrandPrix,car:RaceCar,dt:number){
  if(!car.pit&&!enter(game,car))return false;
  const pit=car.pit!,{track}=game,exit=pit.exit??404;
  const progress=car.distance-pit.entry,previous=car.speed,offset=car.offset;
  if(!pit.serviced&&progress>=pit.stopAt-.001)service(game,car,dt);
  else{
    if(pit.serviced&&!pit.moving&&clearToLeave(game,car)){
      pit.moving=true;
      if(car===game.player)game.say('Released · '+car.tyre+' tyres');
    }
    if(!pit.serviced||pit.moving)advance(game,car,dt,progress);
    else car.speed=0;
  }
  const at=car.distance-pit.entry,lane=throughLane(track),start=pit.offset??0;
  const bay=smooth((at-pit.stopAt+12)/11)*(1-smooth((at-pit.stopAt)/11));
  const entry=start+(lane-start)*smooth(pit.blend??at/68);
  car.offset=entry+(pitBay(track)-lane)*bay+mergeLane(track,PIT_EXIT+at-exit)-lane;
  if(car===game.player)telemetry(game.player,dt,previous,car.offset-offset);
  else car.longitudinalG=clamp((car.speed-previous)/(9.81*dt),-5,1);
  if(at>=exit)car.pit=null;
  return true;
}
