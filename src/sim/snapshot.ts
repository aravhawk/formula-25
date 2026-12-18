import { clamp, RB21 } from './data.ts';
import type { RaceCar } from './field.ts';
import { Drive, FIXED_STEP, wrap, type DriverInput } from './physics.ts';
import type { GrandPrix } from './racing.ts';
import { consumeFuel, energyFlow, motorRequest } from './power-unit.ts';
import { roadWheelAngle, treadVelocity, AXLES, HALF_TRACK, WHEELBASE } from './suspension.ts';
import { surfaceY } from './circuit.ts';
import { runningOrder } from './timing.ts';

export const FIXED_DT = FIXED_STEP;
type Q = readonly [number, number, number, number];
const freeze = Object.freeze;

// Right handed, Y up, local forward -Z. Compose YXZ in simulation coordinates.
function rotation(yaw: number, pitch: number, roll: number): Q {
  const a = Math.sin(-yaw / 2),
    b = Math.cos(yaw / 2),
    c = Math.sin(pitch / 2),
    d = Math.cos(pitch / 2),
    e = Math.sin(roll / 2),
    f = Math.cos(roll / 2);
  return freeze([b * c * f + a * d * e, a * d * f - b * c * e, b * d * e - a * c * f, b * d * f + a * c * e]);
}
export function slerp(a: Q, b: Q, t: number): Q {
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const theta = Math.acos(Math.min(1, Math.abs(dot))),
    sin = Math.sin(theta);
  const u = sin < 1e-7 ? 1 - t : Math.sin((1 - t) * theta) / sin;
  const v = (dot < 0 ? -1 : 1) * (sin < 1e-7 ? t : Math.sin(t * theta) / sin);
  return [a[0] * u + b[0] * v, a[1] * u + b[1] * v, a[2] * u + b[2] * v, a[3] * u + b[3] * v];
}

// Traffic decisions and collision response own the rival's trajectory. Integrate
// its wheel, thermal and power systems against that path without moving it twice.
class Follower extends Drive {
  stintStart = 0;
}
function follow(g: GrandPrix, c: RaceCar, d: Follower) {
  const f = g.track.at(c.distance);
  if (c.tyre !== d.tyre || (c.stintStart ?? 0) > d.stintStart) {
    d.tyres.reset(c.tyre);
    d.tyre = c.tyre;
    d.stintStart = c.stintStart ?? 0;
  }
  d.distance = c.distance;
  d.offset = c.offset;
  d.speed = c.speed;
  d.bodyYaw = c.bodyYaw ?? 0;
  d.longitudinalG = c.longitudinalG ?? 0;
  d.yawRate = c.speed * f.curvature + (c.turnRate ?? 0);
  d.lateralG = (d.yawRate * c.speed) / 9.81;
  d.water = g.water;
  d.dryLine = g.dryLine;
  d.delta = clamp(Math.atan2(WHEELBASE * d.yawRate, Math.max(4, d.speed)) + 0.012 * d.lateralG, -0.4, 0.4);
  d.steer = d.delta / 0.4;
  d.throttle = clamp(d.longitudinalG + 0.2, 0, 1);
  d.braking = clamp(-d.longitudinalG / 4, 0, 1);
  for (let i = 0; i < 4; i++) {
    const v = d.speed - (i % 2 ? 1 : -1) * HALF_TRACK * d.yawRate;
    const side = (c.laneVelocity ?? 0) - d.speed * Math.sin(d.bodyYaw) - AXLES[i >> 1] * d.yawRate;
    d.angles[i] = Math.atan2(side, Math.max(4, v)) - (i < 2 ? roadWheelAngle(d.delta, i) : 0);
    d.fx[i] = (d.longitudinalG * 9.81) / 4;
    d.tyres.locked[i] = clamp(-d.fx[i] * 0.009, 0, 0.12);
    d.tyres.spinning[i] = i < 2 ? 0 : clamp(d.fx[i] * 0.015, 0, 0.12);
  }
  d.shiftCut = Math.max(0, d.shiftCut - FIXED_DT);
  d.updateGear();
  if (g.state === 'grid') return;
  if (d.elapsed < c.lapStart) {
    d.harvested = 0;
    d.deployed = 0;
  }
  d.elapsed = g.raceTime;
  const motor = motorRequest(d, FIXED_DT, d.speed > 40);
  energyFlow(d, FIXED_DT, motor, d.fx[2] * 2 * d.speed * 0.8);
  consumeFuel(d, FIXED_DT);
  d.tyres.update(d, FIXED_DT);
  d.suspension.step(d, FIXED_DT);
}
function captureCar(
  g: GrandPrix,
  c: RaceCar,
  d: Drive,
  rank: number,
  time: number,
  previous?: { gear: number; gearAt: number; drs: boolean; drsAt: number },
) {
  const r = d.suspension,
    ty = d.tyres,
    road = g.track.at(c.distance);
  const heading = wrap((c.heading ?? 0) + (c.bodyYaw ?? 0)),
    yaw = road.yaw + heading;
  const cs = Math.cos(heading),
    sn = Math.sin(heading);
  const pitch = Math.atan(road.grade * cs - road.bank * sn),
    roll = -Math.atan(road.bank * cs + road.grade * sn);
  const gear = d.reverse ? -1 : d.gear,
    drs = !!c.drs;
  const wheels = Array.from(ty.temp, (temp, i) => {
    const slipRatio = (ty.spinning[i] * 15) / Math.max(3, d.speed) - ty.locked[i];
    return freeze({
      surface: ty.surfaces[i],
      spin: r.rotation[i],
      values: freeze({
        tread: treadVelocity(d, d.delta, i),
        travel: r.sprung[i],
        velocity: r.velocity[i],
        contact: r.contacts[i],
        steer: i < 2 ? roadWheelAngle(d.delta, i) : 0,
        slipAngle: d.angles[i],
        slipRatio,
        temp,
        wear: ty.wear[i],
        pressure: ((i < 2 ? 36.5 : 34.5) * (temp + 273.15)) / 355.15 - 14.7,
        disc: ty.disc[i],
        flat: ty.flat[i],
        locked: ty.locked[i],
        spinning: ty.spinning[i],
      }),
    });
  });
  return freeze({
    id: c.id,
    team: c.team,
    slot: c.slot,
    rank,
    gear,
    drs,
    tyre: c.tyre,
    clutchHeld: !!d.clutchHeld,
    incident: !!c.incident,
    pit: c.pit ? freeze({ ...c.pit }) : null,
    gearAt: previous?.gear === gear ? previous.gearAt : time,
    drsAt: previous?.drs === drs ? previous.drsAt : time,
    lapStart: c.lapStart,
    sectorStart: c.splitAt ?? c.lapStart,
    completed: c.completed,
    sector: (c.lapSplits?.length ?? 0) + 1,
    splits: freeze([...(c.lapSplits ?? [])]),
    lastSplits: freeze([...(c.lapInfo?.at(-1)?.splits ?? [])]),
    lastLap: c.lapTimes.at(-1) ?? null,
    finishTime: c.finishTime,
    heading,
    yaw,
    orientation: rotation(yaw, pitch + r.pitch, roll + r.roll),
    roadOrientation: rotation(yaw, pitch, roll),
    wheels: freeze(wheels),
    values: freeze({
      x: road.x + road.nx * c.offset,
      y: surfaceY(road, c.offset),
      z: road.z + road.nz * c.offset,
      distance: c.distance,
      offset: c.offset,
      speed: c.speed,
      grade: pitch,
      bank: roll,
      heave: r.heave,
      pitch: r.pitch,
      roll: r.roll,
      steer: d.steer,
      steeringAngle: d.delta * 4.8,
      bias: d.bias,
      frontSteer: d.delta,
      wingOpen: c.wingOpen ?? 0,
      charge: d.energy,
      deploy: d.deployKW,
      harvest: d.harvestKW,
      rpm: d.engineRPM,
      longitudinal: d.longitudinalG,
      lateral: d.lateralG,
      vertical: r.verticalG,
      yawRate: d.yawRate,
      fuel: d.fuel,
      wear: c.wear,
      damage: c.damage ?? 0,
      throttle: d.throttle,
      brake: d.braking,
      slip: d.slip,
      tow: d.tow,
      water: g.water,
    }),
  });
}
type CarSnapshot = ReturnType<typeof captureCar>;

export class Recorder {
  private readonly instruments = new Map<string, Follower>();
  capture(g: GrandPrix, time: number, previous?: { cars: readonly CarSnapshot[] }) {
    const order = g.players.slice().sort(runningOrder(g.track.length));
    const cars = g.players.map((c, i) => {
      let d = g.player as Drive;
      if (c !== g.player) {
        let follower = this.instruments.get(c.id);
        if (!follower) {
          follower = new Follower(g.track, RB21);
          follower.fuel = d.fuel;
          follower.tyre = c.tyre;
          this.instruments.set(c.id, follower);
        }
        d = follower;
        follow(g, c, follower);
      }
      return captureCar(g, c, d, order.indexOf(c) + 1, time, previous?.cars[i]);
    });
    return freeze({
      time,
      playerIndex: g.players.indexOf(g.player),
      cars: freeze(cars),
      phase: g.state,
      lights: g.lights,
      flag: g.flag,
      drsReady: g.drsReady,
      invalid: g.invalid ?? '',
      target: g.targetTime ?? null,
      laps: g.laps,
      values: freeze({ raceTime: g.raceTime, rain: g.rain ?? 0, dryLine: g.dryLine ?? 0, water: g.water }),
    });
  }
}
export type SimSnapshot = ReturnType<Recorder['capture']>;
function mix<T extends Record<string, number>>(a: T, b: T, t: number): T {
  const out = { ...a };
  for (const k in a) out[k] = (a[k] + (b[k] - a[k]) * t) as T[typeof k];
  return out;
}
const angle = (a: number, b: number, t: number) => a + wrap(b - a) * t;
function interpolateCar(a: CarSnapshot, b: CarSnapshot, t: number, time: number, raceTime: number) {
  const { values: _, ...sample } = t === 1 ? b : a;
  const gear = time >= b.gearAt ? b : a,
    wing = time >= b.drsAt ? b : a;
  const timing = b.sectorStart !== a.sectorStart && raceTime >= b.sectorStart ? b : sample;
  return {
    ...sample,
    ...mix(a.values, b.values, t),
    pit: a.pit && b.pit ? { ...sample.pit!, hold: a.pit.hold + (b.pit.hold - a.pit.hold) * t } : sample.pit,
    gear: gear.gear,
    gearAt: gear.gearAt,
    drs: wing.drs,
    drsAt: wing.drsAt,
    completed: timing.completed,
    sector: timing.sector,
    splits: timing.splits,
    lastSplits: timing.lastSplits,
    lastLap: timing.lastLap,
    lapStart: timing.lapStart,
    sectorStart: timing.sectorStart,
    lapTime: raceTime - timing.lapStart,
    sectorTime: raceTime - timing.sectorStart,
    heading: angle(a.heading, b.heading, t),
    yaw: angle(a.yaw, b.yaw, t),
    orientation: slerp(a.orientation, b.orientation, t),
    roadOrientation: slerp(a.roadOrientation, b.roadOrientation, t),
    wheels: a.wheels.map((w, i) => {
      const next = b.wheels[i];
      return {
        ...mix(w.values, next.values, t),
        surface: sample.wheels[i].surface,
        // Continuous encoder angles preserve complete turns in sparse replays.
        spin: w.spin + (next.spin - w.spin) * t,
      };
    }),
  };
}
export function interpolate(prev: SimSnapshot, curr: SimSnapshot, alpha: number) {
  const t = clamp(alpha, 0, 1),
    time = prev.time + (curr.time - prev.time) * t;
  const { cars: _, values: __, ...events } = t === 1 ? curr : prev;
  const values = mix(prev.values, curr.values, t);
  const cars = prev.cars.map((c, i) => interpolateCar(c, curr.cars[i], t, time, values.raceTime));
  return { ...events, ...values, time, cars, player: cars[events.playerIndex] };
}
export type InterpolatedState = ReturnType<typeof interpolate>;
export class Simulation {
  private readonly game: GrandPrix;
  private readonly recorder = new Recorder();
  private ticks = 0;
  private remainder = 0;
  private prev: SimSnapshot;
  private curr: SimSnapshot;
  constructor(game: GrandPrix) {
    this.game = game;
    this.prev = this.curr = this.recorder.capture(game, 0);
  }
  advance(dt: number, sample: () => DriverInput) {
    this.remainder += clamp(dt, 0, 0.05);
    while (this.remainder + 1e-12 >= FIXED_DT) {
      this.game.tick(FIXED_DT, sample());
      this.prev = this.curr;
      this.curr = this.recorder.capture(this.game, ++this.ticks * FIXED_DT, this.prev);
      this.remainder = Math.max(0, this.remainder - FIXED_DT);
    }
    if (this.remainder < 1e-12) this.remainder = 0;
    return interpolate(this.prev, this.curr, this.remainder / FIXED_DT);
  }
}
