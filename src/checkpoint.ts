import type {RaceCar} from './field.ts';
import type {Drive} from './physics.ts';
import type {Session} from './session.ts';
import type {GrandPrix,Difficulty} from './racing.ts';
import {STEP} from './racing.ts';
import {runningOrder} from './timing.ts';
import {RB21} from './data.ts';
// Keep identities and immutable circuit geometry in the running simulation. IndexedDB
// preserves Sets, typed arrays and non-finite sector times through structured cloning.
import {compounds,conditions,wings,type Setup,type Compound} from './setup.ts';
import {updateWeather} from './weather.ts';
import {validTrace} from './time-trial.ts';

export type Mode='gp'|'season'|'trial';
export interface Weekend extends Setup {
  round:number;
  mode:Mode;
  sprint:boolean;
  distance:'1'|'3'|'half'|'full';
  difficulty:Difficulty;
  grid:'race'|'qualify';
  gridSlot:number;
  qualResult:number|null;
  raceTyre:Compound;
  trialTyre:Compound;
}
export interface SessionSetup extends Weekend { kind:'race'|'practice'|'qualify'|'trial' }
export type Checkpoint=ReturnType<typeof captureSession>;
type GameSnapshot=ReturnType<typeof captureGame>;
type SavedCar=GameSnapshot['cars'][number];
type State<T>={[K in keyof T as NonNullable<T[K]> extends (...args:never[])=>unknown?never:K]:T[K]};

const fixedGame=new Set(['track','event','player','players','ai','order','pace','referencePace','guidePace','fullPace','fullGuide','drying','solids','drsZone','ghost'] as const);
const fixedCar=new Set(['car','circuit','tyres','suspension','id','name','team','slot'] as const);
function fields<T extends object,K extends string>(object:T,omit:ReadonlySet<K>){
  return Object.fromEntries(Object.entries(object).filter(([key])=>!omit.has(key as K))) as Omit<State<T>,K>;
}

export function captureGame(game:GrandPrix){
  return {
    race:fields(game,fixedGame),
    cars:game.players.map((car:RaceCar & Partial<Drive>)=>({
      id:car.id,state:fields(car,fixedCar),
      tyres:car.tyres&&{...car.tyres},suspension:car.suspension&&{...car.suspension}
    })),
    order:game.order.map(car=>car.id),
    zone:game.track.zones.indexOf(game.drsZone!)
  };
}

function apply(target:object,values:object,omit?:ReadonlySet<string>){
  for(const [key,value] of Object.entries(values)){
    if(!omit?.has(key)&&!(key in Object.getPrototypeOf(target)))Reflect.set(target,key,value);
  }
}

const finiteFields=(object:object,keys:string[])=>keys.every(key=>Number.isFinite(object&&Reflect.get(object,key)));
const wheelArray=(state:object|undefined,key:string)=>{
  const values:unknown=state&&Reflect.get(state,key);
  return values instanceof Float64Array&&values.length===4&&values.every(Number.isFinite);
};
function validatePlayer(car:SavedCar){
  const {state,tyres,suspension}=car;
  if(!tyres||!suspension||!finiteFields(state,['heading','yawRate','bodyYaw','energy','wear','damage'])||
     state.gear===undefined||!Number.isInteger(state.gear)||state.gear<1||state.gear>RB21.gears||
     (state.fuel!==undefined&&(!Number.isFinite(state.fuel)||state.fuel<0))||
     !['fx','fy','angles'].every(key=>wheelArray(state,key))||
     !['coefficient','locked','spinning'].every(key=>wheelArray(tyres,key))||
     !['flat','disc','wear'].every(key=>!(key in tyres)||wheelArray(tyres,key))||
     !['contacts','sprung','velocity','rotation'].every(key=>wheelArray(suspension,key))||
     !Array.isArray(tyres.temp)||tyres.temp.length!==4||!tyres.temp.every(Number.isFinite)||
     !Array.isArray(tyres.surfaces)||tyres.surfaces.length!==4)
    throw Error('Invalid player checkpoint.');
}

export function restoreGame(game:GrandPrix,saved:GameSnapshot){
  const roster=new Map(game.players.map(c=>[c.id,c]));
  const sameField=(ids:string[])=>ids.length===roster.size&&new Set(ids).size===roster.size&&ids.every(id=>roster.has(id));
  if(!sameField(saved.cars.map(c=>c.id))||!sameField(saved.order))throw Error('Saved grid does not match this event.');
  if(game.trial){
    const r=saved.race,finished=r.state==='finished'&&!r.invalid;
    const clock=finished?saved.cars[0].state.lapTimes?.[0]:r.raceTime;
    if(!r.trial||!validTrace(r.trace,clock,game.track.length,finished))throw Error('Invalid time trial recording.');
  }
  for(const car of saved.cars){
    const target=roster.get(car.id)!;
    if(!finiteFields(car.state,['distance','offset','speed','completed','lapStart','targetSpeed','targetLane'])||!(car.state.used instanceof Set)||
      !Array.isArray(car.state.lapTimes)||!car.state.lapTimes.every(Number.isFinite)||!Object.hasOwn(compounds,car.state.tyre)||
      (car.state.pit&&!Object.hasOwn(compounds,car.state.pit.compound))||
      (car.state.wing!==undefined&&!Object.hasOwn(wings,car.state.wing)))throw Error('Invalid car checkpoint.');
    if(target===game.player)validatePlayer(car);
    apply(target,car.state,fixedCar);
    if(target===game.player){
      apply(game.player.tyres,car.tyres!);apply(game.player.suspension,car.suspension!);
      // An earlier v1 checkpoint recorded just the average tyre wear.
      if(!car.tyres!.wear)game.player.tyres.wear.fill(target.wear);
    }
  }
  apply(game,saved.race,fixedGame);
  if(game.drying)updateWeather(game,true);
  game.drsZone=game.track.zones[saved.zone];
  game.order=saved.order.map(id=>roster.get(id)!);
  // Older saves sampled positions before the last group of physics steps.
  if(game.state==='race')game.order.sort(runningOrder(game.track.length));
}

export function captureSession(session:Session,setup:SessionSetup){
  const {before,acc,line,help,eye,training,phase}=session;
  return {version:1,setup,game:captureGame(session.game),
    cockpit:{before,acc,line,help,countdown:session.countdown,eye:{lateral:eye.lateral,longitudinal:eye.longitudinal,lookIn:eye.lookIn},
      training:training&&{...training},phase,marks:session.world.marks?.snapshot()}};
}

export function restoreSession(session:Session,saved:Checkpoint){
  const {before,acc,line,help,eye,training,phase,marks}=saved.cockpit;
  Object.assign(session,{before,acc,line,help,phase});
  session.countdown=saved.cockpit.countdown??0;
  apply(session.eye,eye);
  if(training&&session.training)apply(session.training,training);
  if(marks)session.world.marks?.restore(marks);
}

export function validateCheckpoint(snapshot:Checkpoint){
  const s=snapshot?.setup,r=snapshot?.game?.race,c=snapshot?.cockpit;
  if(snapshot?.version!==1||!s||!Number.isInteger(s.round)||s.round<1||s.round>24||
    !['gp','season','trial'].includes(s.mode)||!['race','qualify','practice','trial'].includes(s.kind)||
    (s.weather!==undefined&&!Object.hasOwn(conditions,s.weather))||
    (s.tyre!==undefined&&!Object.hasOwn(compounds,s.tyre))||
    (s.wing!==undefined&&!Object.hasOwn(wings,s.wing))||
    (s.kind==='trial'&&(!r?.trial||!Array.isArray(r.trace)||!r.trace.length||r.trace.length%3||!r.trace.every(Number.isSafeInteger)))||
    !['1','3','half','full'].includes(s.distance)||!['rookie','race','expert'].includes(s.difficulty)||
    !Number.isInteger(s.gridSlot)||s.gridSlot<0||s.gridSlot>19||
    snapshot.game?.cars?.length!==(s.kind==='race'?20:1)||!Array.isArray(snapshot.game.order)||
    !finiteFields(r,['clock','raceTime','laps','sectorTime'])||!Array.isArray(r.bestSectors)||r.bestSectors.length!==3||
    !['grid','race','finished'].includes(r.state)||!['driving','briefing','results'].includes(c?.phase)||
    !finiteFields(c,['acc'])||c.acc<0||(r.state!=='finished'&&c.acc>=STEP)||
    (c.countdown!=null&&!(Number.isFinite(c.countdown)&&c.countdown>=0&&c.countdown<=3))||
    !finiteFields(c.before,['heading','distance','offset'])||
    !finiteFields(c.eye,['lateral','longitudinal','lookIn']))
    throw Error('This saved session cannot be read by this version of Formula 25.');
  return snapshot;
}
