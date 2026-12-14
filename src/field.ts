import type {Entrant} from './data.ts';
import type {Compound} from './setup.ts';
import type {Drive} from './physics.ts';
import type {Suspension} from './suspension.ts';
import type {Tyres} from './tyres.ts';

export interface PitStop {
  entry:number;
  offset:number;
  stopAt:number;
  exit:number;
  hold:number;
  duration:number;
  serviced:boolean;
  compound:Compound;
  moving?:boolean;
  blend?:number;
}

export type Splits=(number|null)[];
export interface LapInfo { splits:Splits; tyre:Compound; pit:boolean; cut:boolean }

// Timing, race control and collision detection see the same field. Only the
// player's car carries the full drivetrain, tyre and suspension simulation.
export interface RaceCar extends Entrant {
  slot:number;
  distance:number;
  offset:number;
  speed:number;
  oldDistance?:number;
  oldOffset?:number;
  heading?:number;
  bodyYaw?:number;
  yawRate?:number;
  reverse?:boolean;
  longitudinalG?:number;
  laneVelocity?:number;
  steerVelocity?:number;
  turnRate?:number;
  pitchLoad?:number;
  renderDistance?:number;
  renderOffset?:number;

  // Traffic estimates are refreshed together at the start of each decision.
  paceScale:number;
  reaction:number;
  targetLane:number;
  targetSpeed:number;
  halfLength?:number;
  halfWidth?:number;
  drift?:number;
  trackSpeed?:number;

  pit:PitStop|null;
  pitLap:number;
  pitAfter?:number;
  boxing?:boolean;
  boxLap?:number;
  boxPlan?:boolean;
  requested?:boolean;
  stops:number;
  tyre:Compound;
  wear:number;
  used:Set<Compound>;
  stintStart?:number;
  tyres?:Tyres;
  suspension?:Suspension;

  drs?:boolean;
  eligible?:boolean;
  zone?:number;
  wingOpen?:number;
  nextLoop?:number;
  loopIndex?:number;
  drsGrants?:number[];
  boost?:boolean;
  harvestKW?:number;
  harvested?:number;
  deployed?:number;

  damage?:number;
  hit?:number;
  fieldContact?:boolean;
  solidContact?:boolean;
  railContact?:boolean;
  wallSide?:number;
  contacts?:number;
  incident?:boolean;
  stoppedAt?:number|null;
  yellowUntil?:number;
  penalties?:number;

  completed:number;
  finishTime:number|null;
  lapTimes:number[];
  lapStart:number;
  lapTyre:Compound;
  lapInfo?:LapInfo[];
  lapSplits?:Splits|null;
  splitAt?:number|null;
  cutLap?:boolean;
  crossings?:Float64Array;
}

// Positions are recorded together before each fixed step. A parked grid
// or a save that predates the first step has no previous position yet.
export type StepCar=RaceCar & Required<Pick<RaceCar,'oldDistance'|'oldOffset'>>;
export type TrafficCar=RaceCar & Required<Pick<RaceCar,'trackSpeed'|'drift'|'halfWidth'|'halfLength'|'boxing'>>;

export type PlayerCar=Drive & RaceCar;
export type Classification=Entrant & {
  time:number;
  penalty:number;
  laps:number;
  atFlag:boolean;
  distance:number;
  position:number;
  points:number;
};
