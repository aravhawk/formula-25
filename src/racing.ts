import type {Circuit,DRSZone} from './circuit.ts';
import type {RaceCar,StepCar,TrafficCar,PlayerCar,Classification,Splits} from './field.ts';
import type {SceneSolids} from './solids.ts';
import type {GhostRecord} from './time-trial.ts';
import {pitBrake,pitCall,pitSideOverlap,pitSpeed,pitStep,scheduledStop,PIT_ENTRY,PIT_EXIT,mergeLane} from './pit-lane.ts';
import {contain,resolveField} from './contact.ts';
import {Drive,type DriverInput} from './physics.ts';
import {RB21,DRIVER,clamp,mod,points,type RaceEvent,type Entrant,type QualifyingTimes} from './data.ts';
import {clearingPlan,changingPace,updateWeather,type ClearingPlan} from './weather.ts';
import {tyreMargin} from './tyres.ts';
import {paceProfile,flyingEntry,cornerMargin,type PaceProfile} from './pace.ts';
import {conditions,compounds,paceCar,setupFor,treaded,type Setup,type Compound,type Wing} from './setup.ts';
import {startFuel} from './power-unit.ts';
import {recordCrossing,recordSectors,interval,runningOrder,timedDistance} from './timing.ts';
import {detectorLoops,inZone,detect,allowed,updateWing,wingCountdown,moveFlap} from './drs.ts';
import {lapValidity,trackLimits,outside,updateIncident,obstruction,beingLapped,updateFlag} from './race-control.ts';
import {gridStep,holdingClutch,prepareStart,type Launch} from './launch.ts';
import {engineerCall,stopsRequired,STOP_PENALTY} from './strategy.ts';

export type RaceOptions=Partial<Setup> & {manualStart?:boolean};
export type Difficulty='rookie'|'race'|'expert';
export type RaceFlag=''|'yellow'|'green'|'blue';
export type RaceState='grid'|'race'|'finished'|'classifying';

export const STEP=1/120;
const choices=Object.keys(compounds) as Compound[];
export const tyreColor=Object.fromEntries(Object.entries(compounds).map(([id,c])=>[id,c.color]));
export function setupCircuit(track:Circuit,event:RaceEvent){
  track.width=event.round===8?4.9:['city','strip','harbour'].includes(event.land)?6:7.0;
  track.urban=['city','strip','harbour','coast'].includes(event.land);
  track.barrier=track.width+(track.urban?1.1:5.3);
  track.event=event;
  track.detectors=detectorLoops(track,event.round);
  const street=track.urban||event.land==='island';
  const frames=track.frames;
  for(let i=0;i<frames.length;i++){
    const f=frames[i],s=i*track.step;
    if(event.round===15){
      const bank=(center:number,spread:number,angle:number)=>angle*Math.exp(-.5*((s-center)/spread)**2);
      f.bank+=bank(840,40,-.23)+bank(3780,109,.28);
    }
    const curvature=frames[(frames.length+i-9)%frames.length].curvature;
    for(const side of [-1,1]){
      let extra=street?0:clamp(-side*curvature*1100,0,28);
      // Leave clearance where two sections of the circuit pass close together.
      for(let j=0;extra>0&&j<frames.length;j+=6){
        const gap=Math.abs(j-i)*track.step;
        if(Math.min(gap,track.length-gap)<95)continue;
        const p=track.points[i],q=track.points[j],dist=Math.hypot(q[0]-p[0],q[2]-p[2]);
        if(dist<2*(extra+track.barrier+4))extra=Math.max(0,dist*.5-track.barrier-4);
      }
      f[side>0?'rightWall':'leftWall']=track.barrier+extra;
    }
  }

  // Taper the outer pit rail into the shared boundary before entry and exit.
  for(let i=0;i<frames.length;i++){
    const s=mod(i*track.step+320,track.length),blend=clamp(Math.min(s/45,(510-s)/45),0,1);
    frames[i].pitApron=pitStrip(i*track.step,track.length);
    frames[i].rightWall+=(track.width+7.6-frames[i].rightWall)*blend;
  }
  // On the inside of a bend a rail must stay short of the centre of curvature, or it folds across itself.
  for(let i=0;i<frames.length;i++)for(const side of [-1,1]){
    let inside=0;
    for(let j=-3;j<=3;j++)inside=Math.max(inside,side*frames[mod(i+j,frames.length)].curvature);
    const key=side>0?'rightWall':'leftWall';
    if(inside>0)frames[i][key]=Math.min(frames[i][key],Math.max(track.barrier,.74/inside));
  }
  // A rail closes in on the road at no more than 24 degrees, so a car sliding along it meets a taper, not a step.
  const taper=track.step*.45,count=frames.length;
  for(const key of ['leftWall','rightWall'] as const)for(let pass=0;pass<2;pass++){
    // Distance along the rail shrinks on the inside of a bend and grows on the outside.
    const side=key==='leftWall'?-1:1,run=(i:number)=>taper*clamp(1-side*frames[i].curvature*frames[i][key],.25,1.5);
    for(let i=0;i<count;i++)frames[i][key]=Math.min(frames[i][key],frames[mod(i-1,count)][key]+run(i));
    for(let i=count-1;i>=0;i--)frames[i][key]=Math.min(frames[i][key],frames[(i+1)%count][key]+run(i));
  }
  // Round the remaining corners of each rail so a car sliding along it follows a curve.
  for(const key of ['leftWall','rightWall'] as const)for(let pass=0;pass<3;pass++){
    const before=frames.map(f=>f[key]);
    for(let i=0;i<count;i++)frames[i][key]=(before[mod(i-1,count)]+2*before[i]+before[(i+1)%count])/4;
  }
  for(let i=0;i<frames.length;i++){
    let minimum=Infinity;
    for(let j=-2;j<=2;j++){const f=frames[mod(i+j,frames.length)];minimum=Math.min(minimum,f.leftWall,f.rightWall);}
    frames[i].clearance=minimum;
    // The measured path can run very close to a reconstructed street
    // barrier. Ease the guide inwards rather than clipping it at the wall.
    const f=frames[i],edge=(f.line<0?f.leftWall:f.rightWall)-3.18;
    const excess=Math.abs(f.line)-edge;
    if(excess>0)f.line=Math.sign(f.line)*(edge+.37*Math.tanh(excess/.37));
  }
  track.rails={left:[],right:[]};
  for(const [key,side] of [['left',-1],['right',1]] as const){
    track.rails[key]=frames.map((f,i)=>{
      const offset=side*f[key==='left'?'leftWall':'rightWall'],p=track.points[i];
      return {x:p[0]+Math.cos(f.yaw)*offset,z:p[2]+Math.sin(f.yaw)*offset};
    });
  }
  return track;
}
export {inZone};
export const pitStrip=(d:number,l:number)=>inZone(d,[-270,145],l);
function strategy(event:RaceEvent,laps:number,slot:number,weather:(typeof conditions)[keyof typeof conditions]):{tyre:Compound;pitLap:number}{
  const choice=(event.round+slot*7)%10;
  // Short races reward softs. On long stints a hard start lets a car run
  // past the medium runners' stops before switching to the faster set.
  const short=laps<10||event.sprint;
  const tyre=weather.water?weather.tyre:short?(choice<5?'SOFT':'MEDIUM'):
    choice<3?'HARD':choice<5&&laps<40?'SOFT':'MEDIUM';
  const stop=(tyre==='HARD'?.58:tyre==='SOFT'?.30:.43)+.083*Math.sin(slot*3+event.round);
  return {tyre,pitLap:Math.max(1,Math.round(laps*stop))};
}
export type StepField=Omit<GrandPrix,'players'> & {players:StepCar[]};
function beginStep(game:GrandPrix,dt:number):asserts game is StepField{
  for(const c of game.players){
    c.oldDistance=c.distance;c.oldOffset=c.offset;c.hit=(c.hit||0)*Math.exp(-dt*9);
    c.fieldContact=c.railContact=c.solidContact=false;c.laneVelocity=0;
  }
}

type TrafficField=Omit<GrandPrix,'players'> & {players:TrafficCar[]};
function assessTraffic(game:GrandPrix):asserts game is TrafficField{
  const L=game.track.length,d=game.player;
  // Sideways speed of every car, so a rival can tell when a slower car is drifting into its path.
  for(const car of game.players){
    updateIncident(game,car);
    const course=car.heading||0,body=course+(car.bodyYaw||0),sign=car.reverse?-1:1;
    car.trackSpeed=sign*car.speed*Math.cos(course);
    car.drift=car===d?sign*car.speed*Math.sin(course):(car.laneVelocity||0);
    car.halfWidth=Math.abs(Math.cos(body))+2.55*Math.abs(Math.sin(body));
    car.halfLength=2.55*Math.abs(Math.cos(body))+Math.abs(Math.sin(body));
    const entry=L-PIT_ENTRY-mod(car.distance,L);
    const approach=car.distance>0&&entry>0&&entry<210;
    // Hold a strategy call through the braking zone, even if a team-mate
    // has just entered the pit lane. A late change of lane surprises traffic.
    if(car!==d&&game.drying&&approach&&car.boxLap!==car.completed){
      car.boxPlan=scheduledStop(game,car);car.boxLap=car.completed;
    }
    car.boxing=!!car.pit||!!(approach&&(car.requested||scheduledStop(game,car)));
  }
}

export class GrandPrix{
  readonly track:Circuit;
  readonly event:RaceEvent;
  readonly laps:number;
  readonly difficulty:Difficulty;
  readonly setup:Setup;
  water:number;
  referencePace:PaceProfile;
  guidePace:PaceProfile;
  clock:number;
  state:RaceState;
  lights:number;
  flag:RaceFlag;
  warnings:number;
  startDelay:number;
  readonly player:PlayerCar;
  players:RaceCar[];
  ai:RaceCar[];
  order:RaceCar[];
  sector:number;
  sectorTime:number;
  bestSectors:number[];
  splits:Splits;
  sectorDelta:Splits;
  drsReady:boolean;
  nextTyre:Compound;
  message:string;
  messageUntil:number;
  raceTime:number;
  tactics:number;
  declare rain?:number;
  declare dryLine?:number;
  declare intervalAhead?:number;
  declare drsIn?:number;
  declare hazard?:number;
  declare greenUntil?:number;
  declare contactTime?:number;
  declare lastLimit?:number;
  declare nextCheck?:number;
  declare damageCall?:number;
  declare tyreCall?:number;
  declare windowCall?:number;
  declare targetTime?:number;
  declare previousBest?:number|null;
  declare targets?:QualifyingTimes|null;
  declare invalid?:string;
  declare chequered?:boolean;
  declare qualifying?:boolean;
  declare trial?:boolean;
  declare practice?:boolean;
  declare replaying?:boolean;
  declare position?:number;
  declare trace?:number[];
  declare drying?:ClearingPlan;
  declare fullPace?:PaceProfile;
  declare fullGuide?:PaceProfile;
  declare launch?:Launch;
  declare solids?:SceneSolids;
  declare drsZone?:DRSZone;
  declare drsLog?:{id:string;time:number}[];
  declare zoneCaution?:boolean[]|null;
  declare excursion?:{time:number;distance:number;excused:boolean}|null;
  declare ghost?:GhostRecord|null;
  constructor(track:Circuit,event:RaceEvent,laps=3,difficulty:Difficulty='race',gridSlot=9,options:RaceOptions={}){
    this.track=track;this.event=event;this.laps=laps;this.difficulty=difficulty;
    this.setup=setupFor(options);
    const {weather,wing,bias,tyre}=this.setup,air=conditions[weather];
    this.water=air.water;
    if(weather==='clearing')this.drying=clearingPlan(track,laps);
    const profile=(wing:Wing,fuel=0)=>{
      const first=paceProfile(track,paceCar(RB21,{weather,wing},fuel));
      return this.drying?changingPace(this.drying,first,paceProfile(track,paceCar(RB21,{weather:'dry',wing},fuel))):first;
    };
    // The baseline is a short stint. Precompute the two extremes of fuel
    // load and interpolate during the race, without rebuilding the curve.
    this.referencePace=profile('balanced');
    this.guidePace=wing==='balanced'?this.referencePace:profile(wing);
    const fuel=startFuel(track.length,laps);
    if(fuel>10){
      this.fullPace=profile('balanced',99);
      this.fullGuide=wing==='balanced'?this.fullPace:profile(wing,99);
    }
    this.clock=0;this.state='grid';this.lights=0;this.flag='';this.warnings=0;
    this.startDelay=3.65+((event.round*17+gridSlot*7+laps*3)%19)*.075;
    const rivals=event.grid.filter(x=>x.id!==DRIVER.code);
    const slot=clamp(Math.trunc(gridSlot)||0,0,Math.min(19,rivals.length));
    const lineUp=<T extends Entrant>(entry:T,i:number):T & RaceCar=>{
      const plan=strategy(event,laps,i,air),start=i===slot?tyre:plan.tyre;
      return Object.assign(entry,{distance:-8*(i+1),offset:(i%2?1:-1)*2.45,speed:0,slot:i,wear:0,tyre:start,stops:0,
        pit:null,lapTimes:[],lapTyre:start,used:new Set([start]),lapStart:0,completed:0,finishTime:null,
        paceScale:(difficulty==='expert'?1.02:difficulty==='rookie'?.83:.93)-i*.0025+.008*Math.sin(i*13+event.round),
        reaction:.155+i*.022+.04*(1+Math.sin(event.round*11+i*17)),targetLane:(i%2?1:-1)*2.45,targetSpeed:0,pitLap:plan.pitLap});
    };
    const driver=Object.assign(new Drive(track,RB21),{id:DRIVER.id,name:DRIVER.name,team:DRIVER.team});
    this.player=lineUp(driver,slot);
    if(options.manualStart)prepareStart(this);
    this.players=rivals.map((r,i)=>lineUp({...r},i<slot?i:i+1));
    this.players.splice(slot,0,this.player);
    Object.assign(this.player,{water:this.water,trackTemp:air.temperature,wing,bias,fuel});
    if(treaded(tyre))this.player.tyres.temp.fill(64);
    this.ai=this.players.filter(c=>c!==this.player);
    this.order=this.players.slice();this.sector=1;this.sectorTime=0;this.bestSectors=[Infinity,Infinity,Infinity];
    this.splits=[null,null,null];this.sectorDelta=[null,null,null];
    this.drsReady=false;this.nextTyre=this.water?air.tyre:tyre==='MEDIUM'?'HARD':'MEDIUM';this.message='';this.messageUntil=0;this.raceTime=0;this.tactics=0;
    if(this.drying){this.nextTyre=laps<12?'SOFT':'HARD';updateWeather(this,true);}
  }
  pace(distance:number){
    let speed=this.guidePace(distance);
    if(this.fullGuide&&this.player.fuel>10)speed+=(this.fullGuide(distance)-speed)*clamp((this.player.fuel-10)/99,0,1);
    return speed*tyreMargin(this);
  }
  say(text:string,seconds=2){this.message=text;this.messageUntil=this.clock+seconds;}
  adjustBias(step?:number){
    const d=this.player;
    d.bias=step?clamp(d.bias+step,56,65):d.bias>=65?56:Math.min(65,d.bias+3);
    this.say('Front brake bias · '+d.bias+'%',1.6);
  }
  requestPit(){pitCall(this);}
  pickTyre(){if(!this.player.pit&&!this.qualifying){this.nextTyre=choices[(choices.indexOf(this.nextTyre)+1)%choices.length];this.say('Next set · '+this.nextTyre);}}
  gap(a:RaceCar,b:RaceCar){return mod(b.distance-a.distance,this.track.length);}
  standings(){return this.order;}
  decide(){
    const L=this.track.length,d=this.player;
    assessTraffic(this);
    if(d.pit&&this.state!=='classifying')this.flag='';
    const hazard=this.players.some(c=>c.incident);
    this.zoneCaution=hazard?this.track.zones.map(zone=>this.players.some(c=>c.incident&&inZone(c.distance,zone,L))):null;
    for(const car of this.players){
      if(car.pit||(car===d&&car.finishTime!==null))continue;
      const warning=hazard?obstruction(this,car.distance,car):Infinity;
      let blue=null;
      let ahead=null,gap=Infinity,aligned=null,clear=Infinity,aheadLow=0,aheadHigh=0,trafficLimit=Infinity;
      const maxLane=this.track.width-1.28;
      let leftEdge=-maxLane,rightEdge=maxLane,alongside=null;
      for(const other of this.players){
        if(other===car)continue;
        const g=this.gap(car,other);
        if(!car.boxing&&beingLapped(car,other,L-g,L))blue=other;
        // Where the other car will be, sideways, by the time this one reaches it.
        const closing=car.trackSpeed-other.trackSpeed;
        const room=g-car.halfLength-other.halfLength;
        // Look through the blend line before an 80 km/h car comes across
        // the edge of the track. Allow it to accelerate on the exit side.
        const exiting=car!==d&&!car.boxing&&other.pit?.moving&&
          other.pit.entry+(other.pit.exit??404)-other.distance<155&&
          (g<Math.max(32,car.speed*2.35)||g>L-12);
        if(exiting)rightEdge=Math.min(rightEdge,mergeLane(this.track,PIT_EXIT)-2.72);
        // Keep a lane for an overlapping car, including one coming from
        // behind. Anticipate sideways motion before committing to an apex.
        // An automatic pit entry can still be on the racing surface
        // waiting for an overlapping car to clear. Preserve its lane.
        const blending=other.pit&&!other.pit.serviced&&other.offset<this.track.width+1.25;
        if(car!==d&&(!other.pit||blending)&&(g<16||g>L-16)){
          const along=g>L/2?g-L:g,side=car.offset-other.offset;
          const future=along-closing*.35;
          const overlap=car.halfLength+other.halfLength+.85;
          if(Math.abs(side)>1.48&&Math.min(Math.abs(along),Math.abs(future),along*future<=0?0:Infinity)<overlap){
            const margin=car.halfWidth+other.halfWidth+.58;
            const drift=clamp(other.drift*.4,-1.28,1.28);
            if(side>0)leftEdge=Math.max(leftEdge,other.offset+margin+Math.max(0,drift));
            else rightEdge=Math.min(rightEdge,other.offset-margin+Math.min(0,drift));
            if(along>.35&&along<overlap&&Math.abs(side)<4.3)alongside=other;
          }
        }
        const reach=car!==d&&g<180?clamp(room/Math.max(4,closing),0,1.3):0;
        const future=other.offset+other.drift*reach;
        // Leave space for the turn into the pits. When already alongside
        // on the right, the faster car clears the entry first. At equal
        // speeds the through car leads so the pair cannot stall each other.
        const changesLane=other.boxing&&!car.boxing&&car!==d&&
          !(closing>=0&&pitSideOverlap(g,car.offset-other.offset));
        const low=(exiting?mergeLane(this.track,PIT_EXIT):Math.min(other.offset,future))-other.halfWidth;
        const high=changesLane?this.track.width+2:Math.max(other.offset,future)+other.halfWidth;
        if(g<gap){ahead=other;gap=g;aheadLow=low;aheadHigh=high;}
        const ownFuture=car.offset+clamp((car.targetLane??car.offset)-car.offset,-3*reach,3*reach);
        if(Math.max(car.offset,ownFuture)<low-1.25||Math.min(car.offset,ownFuture)>high+1.25)continue;
        if(g<clear){aligned=other;clear=g;}
        if(car===d||g>=180)continue;
        // Reserve the distance used while the driver reacts and the leader brakes.
        const safeRoom=Math.max(0,room-1.2-Math.max(0,closing)*.32);
        const lead=Math.max(0,other.trackSpeed+clamp(other.longitudinalG||0,-4,0)*9.81*.36);
        trafficLimit=Math.min(trafficLimit,Math.sqrt(lead*lead+28*safeRoom));
      }
      if(car===d){
        updateFlag(this,warning,blue);
        this.intervalAhead=ahead&&!ahead.pit?interval(d,ahead,this.raceTime,L):Infinity;
        d.tow=aligned?clamp(1-clear/85,0,1)*clamp((aligned.speed-18)/32,0,1)*clamp(1-Math.abs(aligned.offset-d.offset)/3,0,1):0;
        updateWing(this);
        this.drsIn=wingCountdown(this);
        continue;
      }
      const f=this.track.at(car.distance+car.speed*.32);
      let lane=car.distance<100?(car.slot%2?1:-1)*2.45:f.line+Math.sin(car.slot*8.4)*.37;
      const zone=this.water||warning!==Infinity||car.incident?-1:this.track.zones.findIndex((z,i)=>!this.zoneCaution?.[i]&&inZone(car.distance,z,L));
      if(zone!==car.zone){
        car.zone=zone;
        car.eligible=allowed(this,car,zone,!!(ahead&&!ahead.pit&&interval(car,ahead,this.raceTime,L)<=1));
      }
      const straight=clamp(1-Math.abs(f.curvature)*280,0,1);
      const draft=aligned&&!aligned.pit?clamp(1-clear/85,0,1)*clamp((aligned.speed-18)/32,0,1):0;
      let grip=car.tyre==='SOFT'?1.016:car.tyre==='HARD'?.991:1;
      if(this.drying){
        if(treaded(car.tyre))grip*=1-.13*clamp(1-this.water/.24,0,1)**2;
        else grip*=1-.44*Math.max(0,this.water-.07);
      }
      car.drs=car.eligible&&car.speed>23&&car.longitudinalG!=null&&car.longitudinalG>-.2&&straight>.36;
      const aero=1+draft*(straight*.055-.026)+.045*(car.wingOpen||0);
      // After the flag a rival slows to a cool-down lap and still drives round the cars it meets.
      const look=car.distance+car.speed*.23;
      let pace=this.referencePace(look);
      if(this.fullPace){
        const fuel=startFuel(L,this.laps)-.00031*car.distance;
        if(fuel>10)pace+=(this.fullPace(look)-pace)*clamp((fuel-10)/99,0,1);
      }
      let target=pace*car.paceScale*grip*aero*(1-car.wear*.16)*(1-.12*(car.damage||0))*(car.finishTime!==null?.62:1);
      if(warning!==Infinity)target=Math.min(.86*target,Math.sqrt(22**2+29*warning));
      const toPits=L-PIT_ENTRY-mod(car.distance,L),entering=car.boxing;
      if(entering){
        lane=maxLane-.4;
        target=Math.min(target,pitSpeed(toPits,this.water));
        if(ahead&&(ahead.requested||ahead.pit||scheduledStop(this,ahead))){
          const speed=Math.max(0,ahead.speed+Math.min(0,ahead.longitudinalG||0)*2);
          target=Math.min(target,Math.max(0,speed+(gap-9)*1.45));
        }
      }
      // A much slower car ahead is seen from further back, in time to go round it or stop.
      if(!entering&&ahead&&gap<Math.max(17,car.speed*.73,(car.speed-ahead.speed)*1.7)&&car.distance>45){
        const left=aheadLow-1.65,right=aheadHigh+1.65;
        const open=(x:number)=>Math.abs(x)<maxLane&&!this.players.some(o=>o!==car&&o!==ahead&&!o.pit&&Math.abs(o.offset-x)<2.2&&
          Math.abs(mod(o.distance-car.distance+L/2,L)-L/2)<7);
        const preferRight=car.offset>=(aheadLow+aheadHigh)/2;
        if(open(preferRight?right:left))lane=preferRight?right:left;
        else if(open(preferRight?left:right))lane=preferRight?left:right;
      }
      if(aligned&&clear<5.7+car.speed*.31)target=Math.min(target,Math.max(0,aligned.speed+(clear-5.8)*1.7));
      target=Math.min(target,trafficLimit);
      if(!entering){
        // A backmarker lifts and holds a predictable side of the next
        // straight. The usual overlap checks below still take priority.
        if(blue&&straight>.56&&!alongside&&!ahead?.incident&&warning===Infinity){
          const side=car.offset-blue.offset;
          const line=car.offset-f.line;
          lane=Math.sign(Math.abs(side)>.7?side:line||1)*(maxLane-.35);
          target=Math.min(target*.95,Math.max(18,blue.speed-5));
        }
        // With less than a car width left, a trailing driver has to lift.
        // Even on a wide road the longer, outside line costs corner speed.
        if(alongside){
          const outside=f.curvature*(alongside.offset-car.offset)>0;
          if(leftEdge>rightEdge)target=Math.min(target,Math.max(0,alongside.trackSpeed-5));
          else if(outside)target*=1-.11*clamp(Math.abs(f.curvature)*95,0,1);
        }
        lane=leftEdge<=rightEdge?clamp(lane,leftEdge,rightEdge):(leftEdge+rightEdge)*.5;
      }
      car.targetSpeed=target;car.targetLane=clamp(lane,-maxLane,maxLane);
    }
  }
  tick(dt:number,input:DriverInput={}){
    if(this.state==='finished')return;
    if(this.launch?.rearm){
      if(!input.clutch)return;
      this.launch.rearm=false;
    }
    this.clock+=dt;
    if(this.state==='grid')return gridStep(this,input,dt);
    this.raceTime+=dt;
    if(this.drying)updateWeather(this);
    const d=this.player,L=this.track.length;
    this.tactics-=dt;if(this.tactics<=0){this.decide();engineerCall(this);this.tactics=.09;}
    beginStep(this,dt);
    for(const car of this.players){
      // A lapped finisher must complete its pit exit before starting the cool-down lap.
      if((car.finishTime!==null&&!car.pit)||!pitStep(this,car,dt)){
        if(car===d){
          if(holdingClutch(this,input,dt))continue;
          const assist=Math.max(d.requested?pitBrake(this):0,d.assists.brake&&!d.reverse&&!this.practice?this.brakeAssist():0);
          d.brakeAssist=assist;
          updateWing(this);
          d.drs=!!input.drs&&this.drsReady&&!input.brake&&!assist&&d.speed>23;
          d.step(dt,assist?{...input,brake:Math.max(input.brake||0,assist),throttle:0}:input);
        }else if(this.raceTime>car.reaction){
          const terminal=99+4*moveFlap(car,dt);
          const traction=Math.min(15,9.65+.0064*car.speed**2)*(1-.28*this.water);
          const accel=Math.min(traction,775/Math.max(18,car.speed))*(1-(car.speed/terminal)**3);
          const change=clamp(car.targetSpeed-car.speed,-dt*(16+.0040*car.speed**2)*(1-.28*this.water),accel*dt);
          car.longitudinalG=change/(dt*9.81);
          car.speed+=change;
          car.distance+=car.speed*dt;
          const maxDrift=Math.min(4.8,car.speed*.24);
          const desiredDrift=clamp((car.targetLane-car.offset)*3.6,-maxDrift,maxDrift);
          car.steerVelocity=(car.steerVelocity||0)+clamp(desiredDrift-(car.steerVelocity||0),-13*dt,13*dt);
          car.steerVelocity=clamp(car.steerVelocity,-maxDrift,maxDrift);
          const next=car.offset+dt*car.steerVelocity;
          const blocked=this.players.some(o=>{
            if(o===car||Math.abs(o.offset-next)>=Math.abs(o.offset-car.offset))return false;
            const gap=mod(o.distance-car.distance+L/2,L)-L/2;
            const future=gap+((o.trackSpeed??o.speed)-car.speed)*.35;
            return Math.min(Math.abs(gap),Math.abs(future),gap*future<=0?0:Infinity)<2.8+(o.halfLength??2.55)&&
              Math.abs(o.offset-next)<1.32+(o.halfWidth??1);
          });
          if(blocked)car.steerVelocity=0;
          else car.offset=next;
        }
      }
      if(car!==d){
        car.laneVelocity=(car.offset-car.oldOffset)/dt;
        // Rival speed is measured along the track. Face the resultant path during a pass.
        const yaw=Math.atan2(car.laneVelocity,Math.max(4,car.speed));
        const turn=(yaw-(car.bodyYaw||0))*(1-Math.exp(-dt*10));
        car.bodyYaw=(car.bodyYaw||0)+turn;
        const response=1-Math.exp(-dt*12);
        car.turnRate=(car.turnRate||0)+(turn/dt-(car.turnRate||0))*response;
        car.pitchLoad=(car.pitchLoad||0)+((car.longitudinalG||0)-(car.pitchLoad||0))*response;
      }
      // Hold the car inside its own rail first, so its nose cannot reach a neighbouring section's barrier through it.
      contain(this.track,car,dt);
      if(this.solids?.resolve(this.track,car))contain(this.track,car,dt);
    }
    resolveField(this,dt);
    if(!this.qualifying)detect(this,dt);
    if(this.state==='race'&&!this.qualifying&&!d.pit&&d.distance>0&&outside(this.track,d))d.cutLap=true;
    let crossings:RaceCar[]|undefined,flagTime=this.chequered?-Infinity:Infinity;
    for(const car of this.players){
      if(car.finishTime!==null)continue;
      const old=car.oldDistance;
      if(!this.qualifying)recordCrossing(car,this.raceTime,dt,L);
      recordSectors(this,car,dt);
      if(car!==d){
        const heat=treaded(car.tyre)?3*Math.max(0,1-this.water*4):0;
        car.wear=clamp(car.wear+Math.max(0,car.distance-old)/5000*compounds[car.tyre].wear*(1+heat),0,1);
      }
      const lap=Math.floor(car.distance/L);
      if(lap>car.completed){
        const cross=this.raceTime-dt*(car.distance-lap*L)/Math.max(.0001,car.distance-old);
        car.lapTimes.push(cross-car.lapStart);car.lapStart=cross;car.completed=lap;
        if(car===d)car.harvested=car.deployed=0;
        (crossings??=[]).push(car);
        if(lap>=this.laps)flagTime=Math.min(flagTime,cross);
      }
    }
    // A lapped car can cross just before the winner within the same tick.
    // lapStart now holds each crossing's interpolated time, independent of grid order.
    if(crossings&&flagTime<Infinity){
      this.chequered=true;
      for(const car of crossings)if(car.lapStart>=flagTime){
        car.finishTime=car.lapStart;
        if(car===d)this.state='finished';
      }
    }
    if(this.state==='classifying')return;
    if(this.qualifying)lapValidity(this);
    else{
      trackLimits(this);
      // The HUD, wheel and replay sample after physics. An overtake can
      // happen between AI decisions, including on the last step of a race.
      this.order.sort(runningOrder(L));
    }
  }
  brakeAssist(){
    const d=this.player,track=this.track;
    const frame=track.frames[Math.floor(mod(d.distance,track.length)/track.step)%track.frames.length];
    const room=frame.clearance<7.5?.965:1;
    const offLine=clamp((Math.abs(d.offset-frame.line)-1.5)/3.5,0,1);
    const edge=clamp((Math.abs(d.offset)/track.width-.65)/.35,0,1);
    const slide=clamp((Math.abs(d.bodyYaw)-.035)/.10,0,1);
    const margin=cornerMargin(d)*(.94-.04*this.water)*room*
      (1-.015*offLine-.02*edge-.04*slide);
    const limit=this.pace(d.distance+d.speed*(.35+.065*this.water))*margin;
    return clamp((d.speed-limit)/3.5,0,1);
  }
  settle(){
    if(this.state!=='finished')return;
    // Only the rest of the field continues to the flag. Keep the player's
    // final pose, damage, timers and radio exactly as they crossed the line.
    const field:GrandPrix=Object.assign(Object.create(this),{state:'classifying',players:this.ai,order:this.ai.slice(),drsLog:this.drsLog?.slice()});
    for(let i=0;i<400/STEP&&this.ai.some(c=>c.finishTime===null);i++)field.tick(STEP);
    this.order=this.classification().map(row=>this.players.find(c=>c.id===row.id)!);
  }
  classification():Classification[]{
    // Start from the order across the line. Stable sorting keeps that order
    // on equal adjusted times, regardless of movement on the cool-down lap.
    const result=this.players.slice().sort(runningOrder(this.track.length)).map(c=>{
      const penalty=(c.penalties||0)+(stopsRequired(this,c)?STOP_PENALTY:0);
      const time=(c.finishTime??this.raceTime)+penalty;
      return {id:c.id,name:c.name,team:c.team,time,penalty,laps:c.completed,atFlag:c.finishTime!==null,distance:timedDistance(c,this.track.length)};
    });
    result.sort((a,b)=>b.laps-a.laps||Number(b.atFlag)-Number(a.atFlag)||(a.atFlag?a.time-b.time:0));
    return result.map((c,i)=>({...c,position:i+1,points:this.event.sprint?Math.max(0,8-i):(points[i]||0)}));
  }
}

export function qualifyingSlot(grid:Entrant[],times:QualifyingTimes|null|undefined,lap:number|null){
  const rivals=grid.filter(driver=>driver.id!==DRIVER.code)
    .map(driver=>times?.[driver.id]).filter((time):time is number=>Number.isFinite(time));
  if(!rivals.length||lap==null||!Number.isFinite(lap))return null;
  return rivals.filter(time=>time<lap).length;
}

export class FlyingLap extends GrandPrix{
  constructor(track:Circuit,event:RaceEvent,options:RaceOptions={}){
    super(track,event,1,'race',9,{...options,manualStart:false,tyre:options.tyre??(!options.weather||options.weather==='dry'?'SOFT':undefined)});
    this.qualifying=true;this.invalid='';this.players=[this.player];this.order=[this.player];this.ai=[];this.state='race';
    Object.assign(this.player,flyingEntry(track,this.player,s=>this.pace(s)));
    this.player.updateGear();
  }
  startPractice(){
    this.practice=true;
    Object.assign(this.player,{speed:0,yawRate:0,gear:1,manual:false});
    this.player.updateGear();
  }
  override decide(){updateWing(this);this.drsIn=wingCountdown(this);}
  override settle(){}
  override requestPit(){this.say('Flying lap in progress');}
}
