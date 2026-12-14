import type {Drive,DriverInput} from './physics.ts';
import type {GrandPrix} from './racing.ts';
import {clamp} from './data.ts';

export interface Launch {
  armedAt:number|null;
  released:boolean;
  jumped:boolean;
  rearm:boolean;
  reaction?:number;
}

export const launchPending=(game:GrandPrix):game is GrandPrix & {launch:Launch}=>!!game.launch&&!game.launch.released;
export function prepareStart(game:GrandPrix){
  game.launch={armedAt:null,released:false,jumped:false,rearm:false};
  game.player.clutchHeld=true;
}

// A save or a pause releases all physical buttons. Do not mistake that for
// the driver's clutch release, particularly with the lights already on.
export function resumeStart(game:GrandPrix){
  if(launchPending(game)&&game.launch.armedAt!==null&&!game.launch.jumped)game.launch.rearm=true;
}

function freeRev(d:Drive,input:DriverInput,dt:number){
  // A digital pedal cannot be feathered. Hold the launch revs until the
  // clutch is released. An analogue trigger controls the full range.
  const digital=input.digitalThrottle??input.digital;
  const throttle=clamp(Number(input.throttle||0),0,1)*(digital?.68:1);
  d.throttle+=(throttle-d.throttle)*(1-Math.exp(-dt*18));
  d.engineRPM=3900+8400*d.throttle;d.rpm=d.engineRPM/13350;
}
export function gridStep(game:GrandPrix,input:DriverInput,dt:number){
  const launch=game.launch,d=game.player;
  let elapsed=game.clock;
  if(launch){
    freeRev(d,input,dt);
    if(input.clutch)launch.armedAt??=game.clock;
    else if(!game.lights)launch.armedAt=null;
    else if(!launch.jumped&&d.throttle>.12&&!input.brake){
      launch.jumped=true;
      d.penalties+=5;
    }
    if(launch.armedAt===null)return;
    elapsed-=launch.armedAt;
  }else{
    const pedal=clamp(Number(input.throttle||0),0,1);
    d.throttle+=(pedal-d.throttle)*(1-Math.exp(-dt*28));
    d.updateGear();
  }
  game.lights=Math.min(5,Math.floor(elapsed/.62));
  if(elapsed>=game.startDelay){game.state='race';game.lights=0;}
}

export function holdingClutch(game:GrandPrix,input:DriverInput,dt:number){
  if(!launchPending(game))return false;
  const d=game.player,a=game.launch;
  if(input.clutch){freeRev(d,input,dt);return true;}
  a.released=true;a.reaction=game.raceTime;d.clutchHeld=false;
  d.engagement={age:0,rpm:d.engineRPM};
  game.say(a.jumped?'Jump start · +5 s penalty':'Reaction  '+a.reaction.toFixed(3)+' s',a.jumped?4:2.3);
  return false;
}

// Transmitted torque grows from the bite point as the clutch closes.
// Low revs bog the engine. Dumping the clutch near the limiter asks the
// rear axle for more torque than the tyres can use.
export function clutchTorque(d:Drive,dt:number){
  const clutch=d.engagement;
  if(!clutch)return 1;
  clutch.age+=dt;
  const slip=clamp((clutch.rpm-3900)/8400,0,1);
  const bite=.28+.18*slip+.62*slip**3;
  const u=Math.min(1,clutch.age/(1.32-.54*slip));
  if(u>=1||d.gear>1||d.reverse){d.engagement=null;return 1;}
  return bite+(1-bite)*u*u;
}

export function startPrompt(game:GrandPrix,button:string){
  const a=game.launch!;
  if(a.rearm)return 'Hold '+button+' to resume';
  if(a.jumped)return 'Jump start · +5 s penalty';
  if(a.armedAt===null)return button==='Clutch'?'Hold Clutch and THR':'Hold '+button+' for clutch';
  if(game.state==='race')return 'GO · Release '+button;
  const rpm=Math.round(game.player.engineRPM/100)*100;
  const prompt=rpm<8300?'Raise revs':rpm>10400?'Ease throttle':'Release at lights out';
  return rpm+' RPM · '+prompt;
}
