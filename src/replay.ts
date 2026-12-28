import type {GrandPrix,RaceFlag} from './racing.ts';
import type {RaceCar,PlayerCar,PitStop} from './field.ts';
import type {Compound} from './setup.ts';
import type {SurfaceType} from './surface.ts';
import {clamp,mod} from './data.ts';
import {updateWeather} from './weather.ts';
import {wrap} from './physics.ts';
import {treadVelocity,WHEEL_RADIUS} from './suspension.ts';

// A rolling record of poses, separate from the durable simulation checkpoint.
// A solo session can keep up to four minutes without recording a field
// of rivals. Races reuse old samples after the first twenty seconds.
const HZ=30;
const chassis=['distance','offset','speed','longitudinalG','hit','harvestKW','wingOpen','turnRate','pitchLoad'] as const;
const driver=['throttle','braking','fuel','deployed','harvested','engineRPM','rpm','shiftCut','energy','damage','lateralG','yawRate','slip','slipR','wheelspin'] as const;
const ride=['pitch','roll','heave','steerAngle','handwheelAngle','brakeHeat'] as const;

type Channels<K extends readonly string[]>=Record<K[number],number>;
type Pose=Channels<typeof chassis> & {
  bodyYaw:number;
  tyre:Compound;
  drs?:boolean;
  incident?:boolean;
  pit:PitStop|null;
};
type Frame=Channels<typeof driver> & Channels<typeof ride> & {
  cars:Pose[];
  position:number;
  ready:boolean;
  drsIn?:number;
  flag:RaceFlag;
  stops:number;
  clutchHeld?:boolean;
  invalid?:string;
  lap:number;
  bias:number;
  requested?:boolean;
  time:number;
  clock:number;
  heading:number;
  gear:number;
  reverse:boolean;
  manual:boolean;
  boost:boolean;
  directWheel?:boolean;
  lock:number;
  wallSide:number;
  temp:number[];
  wear:number[];
  contacts:number[];
  rotation:number[];
  tread:number[];
  surfaces:SurfaceType[];
};

export type PlaybackScene=GrandPrix & {
  position:number;
  player:PlayerCar & {suspension:{tread:number[]}};
};

const copy=<K extends string>(out:Record<K,number>,source:Partial<Record<K,number>>,keys:readonly K[])=>{for(const key of keys)out[key]=source[key]||0;};
const lerp=(a:number,b:number,u:number)=>u===1?b:a+(b-a)*u;
const mix=<K extends string>(out:Partial<Record<K,number>>,a:Record<K,number>,b:Record<K,number>,u:number,keys:readonly K[])=>{for(const key of keys)out[key]=lerp(a[key],b[key],u);};

function makeFrame(game:GrandPrix){
  const storage:Partial<Frame>={
    cars:game.players.map(()=>({} as Pose)),contacts:[],rotation:[],surfaces:[],tread:[],temp:[],wear:[]
  };
  return storage as Frame;
}

function sample(game:GrandPrix,frame:Frame){
  const d=game.player,s=d.suspension;
  frame.position=game.order.indexOf(d)+1;frame.ready=game.drsReady;frame.drsIn=game.drsIn;
  frame.flag=game.flag;frame.stops=d.stops;frame.clutchHeld=d.clutchHeld;frame.invalid=game.invalid;
  frame.lap=d.completed;frame.bias=d.bias;frame.requested=d.requested;
  frame.time=game.raceTime;frame.clock=game.clock;
  for(let i=0;i<game.players.length;i++){
    const car=game.players[i],out=frame.cars[i];
    copy(out,car,chassis);
    out.bodyYaw=car.bodyYaw||0;out.tyre=car.tyre;out.drs=car.drs;out.incident=car.incident;
    out.pit=car.pit?{...car.pit}:null;
  }
  copy(frame,d,driver);copy(frame,s,ride);
  frame.heading=d.heading+d.bodyYaw;
  frame.gear=d.gear;frame.reverse=d.reverse;frame.manual=d.manual;frame.boost=d.boost;frame.directWheel=d.directWheel;
  frame.lock=d.tyres.lock;frame.wallSide=d.wallSide;
  for(let i=0;i<4;i++){
    frame.temp[i]=d.tyres.temp[i];frame.wear[i]=d.tyres.wear[i];
    frame.contacts[i]=s.contacts[i];frame.rotation[i]=s.rotation[i];
    frame.tread[i]=treadVelocity(d,s.steerAngle,i);
    frame.surfaces[i]=d.tyres.surfaces[i];
  }
}

export class Replay{
  frames:Frame[]=[];
  size=0;
  cursor=0;
  capacity=0;
  at(i:number){return this.frames[mod(this.cursor-this.size+i,this.capacity)];}
  get duration(){return this.size>1?this.at(this.size-1).time-this.at(0).time:0;}
  // The final frame may be less than one sample period after the last
  // regular frame. Step to a recorded timestamp even after a free seek.
  stepTime(seconds:number,direction:-1|1){
    if(this.size<2)return 0;
    const start=this.at(0).time;
    let lo=0,hi=this.size;
    while(lo<hi){
      const mid=(lo+hi)>>1,t=this.at(mid).time-start;
      if(direction>0?t<=seconds:t<seconds)lo=mid+1;else hi=mid;
    }
    const index=clamp(direction>0?lo:lo-1,0,this.size-1);
    return this.at(index).time-start;
  }
  record(game:GrandPrix){
    if(game.state==='grid'||game.practice)return;
    if(!this.size)this.capacity=(game.qualifying?240:20)*HZ+1;
    if(this.size){
      const dt=game.raceTime-this.at(this.size-1).time;
      if(dt<=0||dt<1/HZ-1e-6&&game.state!=='finished')return;
    }
    // sample fills all scalar channels in place, including on the first use.
    const frame=this.frames[this.cursor]??=makeFrame(game);
    sample(game,frame);
    this.cursor=(this.cursor+1)%this.capacity;this.size=Math.min(this.size+1,this.capacity);
  }
  // The renderer reads the normal car interface. All writable pose values,
  // including the rotating wheels, belong to the playback copy.
  scene(game:GrandPrix):PlaybackScene{
    const players=game.players.map((c):RaceCar=>Object.assign(Object.create(c),{renderDistance:undefined,renderOffset:undefined}));
    const player=players[game.players.indexOf(game.player)];
    Object.assign(player,{suspension:{contacts:[],rotation:[],tread:[]},tyres:{temp:[],wear:[]}});
    return Object.assign(Object.create(game),{replaying:true,players,player,ai:players.filter(c=>c!==player),state:'race',lights:0});
  }
  seek(scene:PlaybackScene,seconds:number){
    const time=this.at(0).time+clamp(seconds,0,this.duration);
    let lo=0,hi=this.size-1;
    while(hi-lo>1){
      const mid=(lo+hi)>>1;
      if(this.at(mid).time<=time)lo=mid;else hi=mid;
    }
    const a=this.at(lo),b=this.at(hi),dt=b.time-a.time,u=dt?clamp((time-a.time)/dt,0,1):0;
    scene.raceTime=time;scene.clock=lerp(a.clock,b.clock,u);
    if(scene.drying)updateWeather(scene,true);
    for(let i=0;i<scene.players.length;i++){
      const p=scene.players[i],x=a.cars[i],y=b.cars[i],snap=u<.5?x:y;
      mix(p,x,y,u,chassis);
      p.bodyYaw=x.bodyYaw+wrap(y.bodyYaw-x.bodyYaw)*u;
      p.tyre=snap.tyre;p.drs=snap.drs;p.pit=snap.pit;p.incident=snap.incident;
    }
    const d=scene.player,s=d.suspension,snap=u<.5?a:b;
    mix(d,a,b,u,driver);mix(s,a,b,u,ride);
    d.heading=a.heading+wrap(b.heading-a.heading)*u;
    scene.position=snap.position;scene.drsReady=snap.ready;scene.drsIn=snap.drsIn;
    scene.flag=snap.flag;d.stops=snap.stops;d.clutchHeld=snap.clutchHeld;scene.invalid=snap.invalid;
    // A new lap resets the two energy budgets immediately. Likewise a
    // fresh set of tyres replaces all four temperatures in one action.
    if(a.lap!==b.lap){d.deployed=snap.deployed;d.harvested=snap.harvested;}
    d.completed=snap.lap;d.bias=snap.bias;d.requested=snap.requested;
    d.gear=snap.gear;d.reverse=snap.reverse;d.manual=snap.manual;d.boost=snap.boost;d.directWheel=snap.directWheel;
    d.tyres.lock=snap.lock;d.tyres.surfaces=snap.surfaces;d.wallSide=snap.wallSide;
    // Resolve turns between samples against the expected rolling speed.
    for(let i=0;i<4;i++){
      const roll=-dt*(a.tread[i]+b.tread[i])/(2*WHEEL_RADIUS);
      d.tyres.temp[i]=a.stops!==b.stops?snap.temp[i]:lerp(a.temp[i],b.temp[i],u);
      d.tyres.wear[i]=a.stops!==b.stops?snap.wear[i]:lerp(a.wear[i],b.wear[i],u);
      s.tread[i]=lerp(a.tread[i],b.tread[i],u);
      s.contacts[i]=lerp(a.contacts[i],b.contacts[i],u);
      s.rotation[i]=a.rotation[i]+(roll+wrap(b.rotation[i]-a.rotation[i]-roll))*u;
    }
    return d;
  }
}
