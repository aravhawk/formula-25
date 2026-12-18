import type {RaceCar} from './field.ts';
import type {Drive} from './physics.ts';
import type {GrandPrix} from './racing.ts';
import {compounds,wings} from './setup.ts';
import {updateWeather} from './weather.ts';
import {validTrace} from './time-trial.ts';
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
  if(!tyres||!suspension||!finiteFields(state,['heading','yawRate','gear','energy','wear','damage'])||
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
    if(!finiteFields(car.state,['distance','offset','speed','completed'])||!(car.state.used instanceof Set)||
      !Array.isArray(car.state.lapTimes)||!Object.hasOwn(compounds,car.state.tyre)||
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
}
