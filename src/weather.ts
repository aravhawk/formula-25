import type {Circuit} from './circuit.ts';
import type {GrandPrix} from './racing.ts';
import type {PaceProfile} from './pace.ts';
import {conditions,treaded} from './setup.ts';

export type ClearingPlan=ReturnType<typeof clearingPlan>;
const damp=conditions.clearing;
const smooth=(x:number)=>x<=0?0:x>=1?1:x*x*(3-2*x);

// Compress a shower to the chosen event length. Use the circuit reference
// rather than the player's pace so a pit stop costs time but the road
// continues to dry. No frame-rate dependent accumulation or random draws.
export function clearingPlan(track:Circuit,laps:number){
  const lap=(track.referenceTime(track.length)||track.length/60)*1.12;
  const crossover=lap*(laps===1?.69:Math.max(1.08,laps*.395));
  const span=lap*(laps===1?.58:Math.min(5,.52+.086*laps));
  const start=crossover-.60*span;
  return {lap,start,crossover,span,rainEnd:start-.055*span,end:start+span};
}
export const waterAt=(plan:ClearingPlan,t:number)=>damp.water*(1-smooth((t-plan.start)/plan.span));
export function updateWeather(game:GrandPrix,silent=false){
  const plan=game.drying;
  if(!plan)return;
  const t=game.raceTime,water=waterAt(plan,t),progress=1-water/damp.water;
  const rain=damp.water*smooth((plan.rainEnd-t)/(.25*plan.span));
  const oldRain=game.rain,oldWater=game.water;
  game.rain=rain;game.water=water;game.dryLine=progress;
  if(game.state==='classifying')return;
  game.player.water=water;game.player.dryLine=progress;game.player.trackTemp=damp.temperature+7*progress;
  if(silent||game.practice||game.replaying)return;
  if(oldRain!=null&&oldRain>0&&!rain)game.say('Rain has stopped · Track still wet',3.5);
  if(t>=plan.crossover&&oldWater>waterAt(plan,plan.crossover)){
    const box=!game.qualifying&&game.player.completed<game.laps-1&&treaded(game.player.tyre)&&!game.player.pit&&!game.player.requested;
    game.say(box?'Slicks are quicker · Check pit strategy':'Dry line forming · Watch the edges',4);
  }
  if(oldWater&&!water)game.say('Track dry · DRS enabled',3);
}

// Offset relative to the rubbered-in line, measured in metres. Kept in
// sync with the wet asphalt shader. Each wheel samples the local film.
export function laneWater(water:number,progress:number|undefined,offset:number){
  if(!progress)return water;
  const line=1-smooth((Math.abs(offset)-.85)/1.65);
  return water*(1+progress*(.52-1.25*line));
}

export function strategyNote(game:GrandPrix){
  const p=game.drying;
  if(!p)return '';
  const until=Math.ceil(p.crossover-game.raceTime);
  if(until>0)return (game.rain?'Rain easing':'Rain has stopped')+' · Slicks in about '+
    (until>=90?Math.round(until/60)+' min':until+' s');
  return game.water?'Slicks on the dry line · Damp off line':'Dry track · Slick tyres';
}

export function changingPace(plan:ClearingPlan,wet:PaceProfile,dry:PaceProfile){
  // The qualifying comparison passes predicted time. Live driving, replay
  // and the finishing field each use their own current surface state.
  return function(this:{water:number}|void,distance:number,elapsed?:number){
    const water=elapsed==null?this?.water??damp.water:waterAt(plan,elapsed);
    if(water<=0)return dry(distance);
    if(water>=damp.water)return wet(distance);
    const weight=water/damp.water,limit=dry(distance);
    return limit+weight*(wet(distance)-limit);
  };
}
