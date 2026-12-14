import type {Circuit} from './circuit.ts';
import type {Weather} from './setup.ts';
import {clamp,read,write,type RaceEvent} from './data.ts';
import {FlyingLap,type RaceOptions,type GrandPrix} from './racing.ts';
import {wrap,type DriverInput} from './physics.ts';
import {targetAt} from './timing.ts';

// One sample every five metres, stored as millisecond, centimetre and
// milliradian triples. Distance gates let the clock compare like for like
// even if the two laps take a different line, or the frame rate changes.
export interface GhostRecord { time:number; trace:number[] }
const spacing=5;
const key=(round:number,weather:Weather)=>'ghost.1.'+round+'.'+weather;
export function validTrace(a:unknown,time:number,length:number,complete:boolean){
  const size=(Math.ceil(length/spacing)+1)*3;
  if(!Number.isFinite(time)||time<0||!Array.isArray(a)||!a.length||a.length%3||
    a.length>size||complete&&a.length!==size)return false;
  for(let i=0;i<a.length;i+=3){
    if(!Number.isSafeInteger(a[i])||!Number.isSafeInteger(a[i+1])||!Number.isSafeInteger(a[i+2])||
      Math.abs(a[i+1])>5000||Math.abs(a[i+2])>3142||(i===0?a[i]!==0:a[i]<=a[i-3]))return false;
  }
  const remaining=time*1000-a.at(-3);
  return remaining>=-1&&(!complete||remaining<=1);
}
export function personalBest(event:RaceEvent,weather:Weather){
  const record=read<GhostRecord|null>(key(event.round,weather),null);
  return record&&validTrace(record.trace,record.time,event.length,true)?record:null;
}
function append(trace:number[],t:number,offset:number,yaw:number){
  trace.push(Math.round(t*1000),Math.round(offset*100),Math.round(wrap(yaw)*1000));
}
export function ghostTime(record:GhostRecord,distance:number,length:number){
  if(distance>=length)return record.time;
  if(distance<=0)return 0;
  const i=Math.floor(clamp(distance,0,length)/spacing),k=i*3;
  if(k+3>=record.trace.length)return record.time;
  const u=(distance-i*spacing)/Math.min(spacing,length-i*spacing);
  return (record.trace[k]+u*(record.trace[k+3]-record.trace[k]))*.001;
}
export const referenceAt=(game:GrandPrix,distance:number)=>game.ghost?
  ghostTime(game.ghost,distance,game.track.length):targetAt(game,distance);
export function lapDelta(game:GrandPrix,station:number,time=game.raceTime){
  const benchmark=referenceAt(game,station);
  return benchmark===null?null:Math.min(game.player.lapTimes[0]??Infinity,time)-benchmark;
}
export function ghostPose(record:GhostRecord|null|undefined,time:number,length:number){
  if(!record||time<0||time>record.time)return null;
  const trace=record.trace,ms=time*1000;
  let lo=0,hi=trace.length/3-1;
  while(hi-lo>1){
    const mid=(lo+hi)>>1;
    if(trace[3*mid]>ms)hi=mid;else lo=mid;
  }
  const k=lo*3,dt=trace[k+3]-trace[k],t=clamp((ms-trace[k])/dt,0,1);
  const ds=Math.min(spacing,length-lo*spacing);
  return {distance:lo*spacing+ds*t,offset:(trace[k+1]+t*(trace[k+4]-trace[k+1]))*.01,
    bodyYaw:trace[k+2]*.001+t*wrap((trace[k+5]-trace[k+2])*.001),speed:ds*1000/dt};
}
export class TimeTrial extends FlyingLap{
  declare ghost:GhostRecord|null;
  declare trace:number[];
  constructor(track:Circuit,event:RaceEvent,options?:RaceOptions){
    super(track,event,options);
    this.trial=true;
    this.ghost=personalBest(event,this.setup.weather);
    if(this.ghost){
      const ghost=this.ghost;
      const [s1,s2]=track.sectors.map(s=>ghostTime(ghost,s,track.length));
      this.bestSectors=[s1,s2-s1,this.ghost.time-s2];
    }
    this.trace=[];
    append(this.trace,0,this.player.offset,this.player.heading);
  }
  override tick(dt:number,input:DriverInput={}){
    if(this.state==='finished')return;
    const d=this.player,t=this.raceTime,from=d.distance,offset=d.offset,yaw=d.heading+d.bodyYaw;
    super.tick(dt,input);
    if(this.invalid)return;
    let station=Math.min(this.track.length,this.trace.length/3*spacing);
    while(d.distance>=station&&d.distance>from){
      const u=clamp((station-from)/(d.distance-from),0,1);
      append(this.trace,t+dt*u,offset+(d.offset-offset)*u,yaw+u*wrap(d.heading+d.bodyYaw-yaw));
      if(station===this.track.length)break;
      station=Math.min(station+spacing,this.track.length);
    }
  }
  saveBest(){
    const time=this.player.lapTimes[0];
    if(this.state!=='finished'||this.invalid)return null;
    if(!validTrace(this.trace,time,this.track.length,true))return 'failed';
    // Compare against storage again in case another tab improved the time.
    const best=personalBest(this.event,this.setup.weather);
    if(best&&best.time<=time)return 'kept';
    return write(key(this.event.round,this.setup.weather),{time,trace:this.trace})?'saved':'failed';
  }
}
