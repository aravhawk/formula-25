import type {RaceCar,StepCar} from './field.ts';
import type {GrandPrix,Difficulty} from './racing.ts';
import type {Circuit} from './circuit.ts';
import type {PaceProfile} from './pace.ts';
import {mod,type QualifyingTimes} from './data.ts';

// With closely matched cars the speed at this instant tells very little
// about the interval, especially under braking. Time crossings every 10 m.
const step=10;
export function recordCrossing(car:StepCar,now:number,dt:number,length=0){
  const gate=Math.floor(car.distance/step),previous=Math.floor(car.oldDistance/step);
  if(gate<=previous)return;
  // Keep a whole circuit of transponder times so a leader braking at
  // one end of a straight doesn't change the gap at the other end.
  const samples=Math.max(32,Math.ceil(length/step)+2);
  if(car.crossings?.length!==samples)car.crossings=new Float64Array(samples).fill(-1);
  for(let k=Math.max(previous+1,gate-samples+1);k<=gate;k++){
    car.crossings[mod(k,samples)]=now-dt*(car.distance-step*k)/(car.distance-car.oldDistance);
  }
}
type Transponder=Pick<RaceCar,'distance'|'speed'|'crossings'>;
export function interval(car:Transponder,ahead:Transponder,now:number,length:number){
  const gap=mod(ahead.distance-car.distance,length);
  if(car.crossings&&ahead.crossings&&gap<(ahead.crossings.length-1)*step){
    const station=car.distance+Math.floor((ahead.distance-car.distance)/length)*length;
    const gate=Math.floor(station/step);
    const behind=car.crossings[mod(Math.floor(car.distance/step),car.crossings.length)];
    const leader=ahead.crossings[mod(gate,ahead.crossings.length)];
    if(behind>=0&&leader>=0&&behind>=leader)return (now-behind<1.5?behind:now)-leader;
  }
  return gap/Math.max(12,(car.speed+ahead.speed)*.5);
}

// A car's cool-down lap is never part of its classified distance. Lapped
// finishers can cross the line before the cars fighting for second place.
export const timedDistance=(car:RaceCar,length:number)=>car.finishTime==null?car.distance:car.completed*length;
export function timedInterval(car:RaceCar,ahead:RaceCar,now:number,length:number){
  const timed=(c:RaceCar)=>c.finishTime==null?c:{distance:timedDistance(c,length),speed:c.speed,crossings:c.crossings};
  return interval(timed(car),timed(ahead),car.finishTime??now,length);
}
export const runningOrder=(length:number)=>(a:RaceCar,b:RaceCar)=>timedDistance(b,length)-timedDistance(a,length)||
  (a.finishTime??Infinity)-(b.finishTime??Infinity)||a.slot-b.slot;

// Keep each sector once, even if the car spins across a timing loop and
// then crosses it again. An older checkpoint may lack earlier sectors.
export function recordSectors(game:GrandPrix,car:StepCar,dt:number){
  const {track,player}=game,base=car.completed*track.length;
  const s=car.distance-base,old=car.oldDistance-base;
  if(s<=old||s<track.sectors[0])return;
  const end=s>=track.length,index=end?2:s>=track.sectors[1]?1:0;
  const gate=end?track.length:track.sectors[index];
  if(old>=gate||car.lapSplits?.[index]!=null)return;
  const stamp=game.raceTime-dt*(s-gate)/(s-old);
  const splits=car.lapSplits??=[];
  const last=index===0?car.lapStart:car.splitAt??(car===player?game.sectorTime:null);
  const split=last==null?null:stamp-last;
  splits[index]=split;car.splitAt=stamp;
  if(car===player){
    game.sectorTime=stamp;game.sector=end?1:index+2;
    const previous=game.targetTime?
      targetAt(game,gate)!-targetAt(game,track.sectors[index-1]??0)!:game.bestSectors[index];
    game.splits[index]=split;
    game.sectorDelta[index]=Number.isFinite(previous)&&split!=null?split-previous:null;
    if(split!=null&&!car.cutLap){
      game.bestSectors[index]=Math.min(game.bestSectors[index],split);
      const delta=Number.isFinite(previous)?'   '+(split<previous?'−':'+')+Math.abs(split-previous).toFixed(3):'';
      game.say('S'+(index+1)+'   '+split.toFixed(3)+delta,2);
    }
  }
  if(!end)return;
  const info=car.lapInfo??=[];
  info[car.completed]={splits,tyre:car.lapTyre??car.tyre,pit:!!car.pit,cut:!!car.cutLap};
  car.lapTyre=car.tyre;car.lapSplits=null;car.splitAt=null;car.cutLap=false;
}

export function bestLap(car:RaceCar){
  let best=Infinity;
  for(let i=0;i<car.lapTimes.length;i++){
    if(!car.lapInfo?.[i]?.cut)best=Math.min(best,car.lapTimes[i]);
  }
  return best;
}

// Integrate the same lap used to set the field's times. Cache the splits
// by pace function so the live delta and telemetry do no re-integration.
const profiles=new WeakMap<PaceProfile,{track:Circuit;times:Float64Array}>();
function qualifyingProfile(track:Circuit,pace:PaceProfile){
  const cached=profiles.get(pace);
  if(cached?.track===track)return cached.times;
  const times=new Float64Array(track.frames.length+1);
  let v=pace(0),seconds=0;
  for(let i=1;i<=track.frames.length;i++){
    const acceleration=Math.min(14,715/Math.max(10,v))*(1-(v/95)**3);
    const exit=Math.min(pace(i*track.step,seconds),Math.sqrt(v*v+2*acceleration*track.step));
    const tight=track.frames[i-1].clearance<7.5;
    seconds+=2*track.step*(tight?1.035:1)/(v+exit);
    times[i]=seconds;v=exit;
  }
  profiles.set(pace,{track,times});
  return times;
}

// Observed qualifying gaps give the spread. Difficulty and weather set
// the pole time. Normalize the whole trace to the fastest actual rival.
export function qualifyingField(track:Circuit,pace:PaceProfile,times:QualifyingTimes,difficulty:Difficulty,water:number){
  const entries=Object.entries(times||{}).filter(([,time])=>Number.isFinite(time)&&time>0);
  if(!entries.length)return null;
  const seconds=qualifyingProfile(track,pace).at(-1)!;
  const pole=seconds*({rookie:1.16,race:1.04,expert:.997}[difficulty]??1.04)*(1+.06*water);
  const fastest=Math.min(...entries.map(([,time])=>time));
  return Object.fromEntries(entries.map(([id,time])=>[id,pole*time/fastest]));
}

export function targetAt(game:GrandPrix,distance:number){
  const {track,targetTime,referencePace}=game;
  if(!targetTime)return null;
  if(distance<=0)return 0;
  if(distance>=track.length)return targetTime;
  const times=qualifyingProfile(track,referencePace);
  const k=distance/track.step,i=Math.min(times.length-2,Math.floor(k));
  return (times[i]+(times[i+1]-times[i])*(k-i))*targetTime/times.at(-1)!;
}

export function qualifyingBest(game:GrandPrix){
  const lap=game.player.lapTimes[0],previous=game.previousBest;
  if(game.invalid||!Number.isFinite(lap))return previous??null;
  return previous==null?lap:Math.min(previous,lap);
}
