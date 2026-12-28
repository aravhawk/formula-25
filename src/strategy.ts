import type {RaceCar} from './field.ts';
import type {GrandPrix} from './racing.ts';
import {clamp,mod} from './data.ts';
import {compounds,treaded} from './setup.ts';
import {PIT_ENTRY} from './pit-lane.ts';

export const STOP_PENALTY=30;

export function stopsRequired(game:GrandPrix,car:RaceCar){
  if(game.qualifying||game.event.sprint||game.laps!==game.event.laps)return 0;
  const change=car.used.size===1&&!car.used.has('INTER')&&!car.used.has('WET');
  return Math.max(change?1:0,game.event.round===8?2-car.stops:0);
}

// Plan for the normal entry point. A late manual call may still be
// accepted in the chute, but the engineer shouldn't rely on that.
function nextPitLap({player:d,track}:GrandPrix){
  const lap=d.completed+1;
  const missed=d.distance>lap*track.length-PIT_ENTRY;
  return Math.max(missed?lap+1:lap,(d.pitAfter??0)+1);
}

// Minimise the combined time spent on worn rubber over the remaining
// distance. The current slope follows the most worn corner once enough
// laps have been observed. Future sets use their nominal wear rates.
export function pitWindow(game:GrandPrix){
  const {player:d,track,laps}=game;
  if(game.qualifying||d.pit||game.state==='finished'||game.chequered)return null;
  const first=nextPitLap(game);
  if(first>=laps)return null;
  const required=stopsRequired(game,d);
  const lap=Math.max(0,d.distance/track.length),remaining=laps-lap;
  const stint=Math.max(0,lap-(d.stintStart||0)/track.length);
  const wear=Math.max(...d.tyres.wear),perLap=track.length/5000;
  let slope=compounds[d.tyre].wear*perLap;
  if(stint>0)slope+=(wear/stint-slope)*clamp(stint/3,0,1);
  const endWear=wear+slope*remaining;
  if(d.damage>.35||wear>.68||Math.max(...d.tyres.flat)>.33)return {first,last:first,required};
  if(game.drying&&treaded(d.tyre)){
    if(laps<3)return null;
    const until=game.drying.crossover-game.raceTime;
    const ideal=Math.max(first,Math.round(lap+(until-12)/game.drying.lap));
    return ideal<laps?{first:ideal,last:Math.min(laps-1,ideal+1),required}:null;
  }
  if(!required&&(endWear<.68||remaining<3))return null;
  const next=compounds[game.nextTyre].wear*perLap/Math.max(1,required);
  const balance=(next*remaining-wear)/Math.max(.0001,slope+next);
  const safe=(.62-wear)/Math.max(.0001,slope);
  const last=Math.max(first,Math.min(laps-Math.max(1,required),Math.ceil(lap+safe)));
  const target=clamp(Math.round(lap+balance),first,last);
  const width=Math.min(3,Math.floor(remaining/15));
  return {first:Math.max(first,target-width),last:Math.min(last,target+width),required};
}

export function pitAdvice(game:GrandPrix){
  const d=game.player;
  if(game.qualifying||d.pit||game.state==='finished')return '';
  if(d.requested){
    const deferred=(d.pitAfter??0)>d.completed;
    if(deferred&&game.chequered)return '';
    return (deferred?'Box next lap':'Box this lap')+' · '+game.nextTyre;
  }
  const window=pitWindow(game);
  if(!window)return '';
  const span=window.first===window.last?'Lap '+window.first:'Laps '+window.first+'–'+window.last;
  return 'Pit window · '+span+' · '+game.nextTyre;
}

// Give a short heads-up once per stint, away from sector calls and flags.
// The driver always chooses the tyres and confirms the stop.
export function engineerCall(game:GrandPrix){
  const d=game.player;
  if(game.state!=='race'||game.qualifying||d.pit||d.requested||game.flag||
     game.clock<game.messageUntil||game.clock<(game.nextCheck||0))return;
  game.nextCheck=game.clock+1;
  if(game.chequered||d.completed>=game.laps-1||nextPitLap(game)>d.completed+1)return;
  let text;
  if(d.damage>.35&&game.damageCall!==d.stops){
    game.damageCall=d.stops;text='Wing damage · Box for repairs';
  }else if((Math.max(...d.tyres.wear)>.68||Math.max(...d.tyres.flat)>.33)&&game.tyreCall!==d.stops){
    game.tyreCall=d.stops;text='Tyre damage · Box for fresh tyres';
  }else if(game.windowCall!==d.stops&&d.distance>0&&mod(d.distance,game.track.length)<game.track.length*.68){
    const window=pitWindow(game);
    if(window&&window.first<=d.completed+1){
      game.windowCall=d.stops;
      const change=window.required&&d.used.size===1&&d.used.has(game.nextTyre)&&!treaded(game.nextTyre);
      text=change?'Pit window · Choose a different compound':'Pit window open · '+game.nextTyre;
    }
  }
  if(text){game.say(text,3.5);game.nextCheck=game.clock+15;}
}
