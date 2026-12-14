import type {RaceCar} from './field.ts';
import type {GrandPrix} from './racing.ts';
import type {Drive} from './physics.ts';
import type {Circuit} from './circuit.ts';
import {mod} from './data.ts';
import {HALF_TRACK,AXLES} from './suspension.ts';

// Contact patches follow the body, not the direction of travel. A driver can
// run the outside wheels over a kerb while the inside pair stays on track.
export function outside(track:Circuit,d:Drive){
  const excess=Math.abs(d.offset)-track.width;
  if(excess<=HALF_TRACK)return false;
  const yaw=d.heading+d.bodyYaw,side=Math.sign(d.offset);
  const reach=HALF_TRACK*Math.abs(Math.cos(yaw))+.15;
  const angle=side*Math.sin(yaw);
  return excess>reach+Math.max(angle*AXLES[0],angle*AXLES[1]);
}

export function lapValidity(game:GrandPrix){
  if(game.invalid||game.practice)return;
  const d=game.player;
  if(d.contacts||d.solidContact||d.railContact)game.invalid='Barrier contact';
  else if(outside(game.track,d))game.invalid='Track limits';
  else if(d.distance<-.5||d.reverse)game.invalid='Reversed on track';
  if(game.invalid)game.say('Lap invalid · '+game.invalid,3);
}

// A single trip over the white line only counts once. Allow for recovery
// from contact, spins, or a slow trip through the gravel. Keep the time
// addition separate from the lap clock and the pit strategy rules.
export function trackLimits(game:GrandPrix){
  const d=game.player,t=game.raceTime;
  if(d.pit||d.distance<=0){game.excursion=null;return;}
  if(d.fieldContact||d.solidContact||d.railContact)game.contactTime=t;
  if(outside(game.track,d)){
    const trip=game.excursion??={time:t,distance:d.distance,excused:false};
    if(d.reverse||d.speed<14||Math.abs(d.bodyYaw)>.34||Math.abs(d.heading)>.45||
       t-(game.contactTime??-10)<1.1)trip.excused=true;
    // Crossing the finish line off the road still counts.
    if(d.finishTime===null)return;
  }
  const trip=game.excursion;
  if(!trip)return;
  game.excursion=null;
  if(trip.excused||t-trip.time<.12||d.distance-trip.distance<5||
     t-(game.lastLimit??-10)<2||t-(game.contactTime??-10)<1.1)return;
  game.lastLimit=t;
  const count=++game.warnings;
  if(count>=4&&(count-4)%3===0){
    d.penalties+=5;game.say('Track limits · +5 s penalty',4);
  }else if(count%3===0)game.say('Track limits · Final warning',4);
  else game.say('Track limits · Warning '+count,2.6);
}

// Suppress stalled-car alerts during a normal launch and in the service
// lane. Keep a short tail on the signal as the car gets moving again.
export function updateIncident(game:GrandPrix,car:RaceCar){
  if(car.pit||car.finishTime!==null||game.raceTime<4){
    car.incident=false;car.stoppedAt=null;return;
  }
  const t=game.raceTime;
  if(car.speed<5.5)car.stoppedAt??=t;
  else car.stoppedAt=null;
  const sideways=Math.abs((car.heading||0)+(car.bodyYaw||0))>.85;
  if(car.reverse||sideways||car.stoppedAt!=null&&t-car.stoppedAt>.65)car.yellowUntil=t+.8;
  car.incident=car.yellowUntil!=null&&car.yellowUntil>t;
}

export const yellowDistance=220;
export function obstruction(game:GrandPrix,distance:number,ignore?:RaceCar){
  let closest=Infinity;
  for(const c of game.players){
    if(!c.incident||c===ignore||c.pit)continue;
    const gap=mod(c.distance-distance,game.track.length);
    if(gap<yellowDistance)closest=Math.min(closest,gap);
  }
  return closest;
}
export function beingLapped(car:RaceCar,other:RaceCar,behind:number,length:number){
  return !other.pit&&other.finishTime===null&&other.distance-car.distance>length*.5&&
    behind<Math.min(100,Math.max(12,other.speed*1.25))&&other.speed>car.speed-2;
}
export function updateFlag(game:GrandPrix,hazard:number,blue:RaceCar|null){
  const d=game.player;
  if(d.pit||game.state!=='race'){game.flag='';return;}
  if(Number.isFinite(hazard)){
    game.flag='yellow';game.hazard=Math.max(10,10*Math.ceil(hazard/10));
  }else if(d.incident)game.flag='';
  else if(game.flag==='yellow'){
    game.flag='green';game.greenUntil=game.raceTime+1.35;
  }else if(blue)game.flag='blue';
  else if(game.flag!=='green'||game.raceTime>=game.greenUntil!)game.flag='';
}
export function flagMessage(game:GrandPrix){
  if(game.flag==='yellow')return 'Yellow flag · Slow car in '+game.hazard+' m';
  if(game.flag==='blue')return 'Blue flag · Let faster car by';
  if(game.flag==='green')return 'Green flag · Track clear';
  return '';
}
