import { test, expect } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { Circuit } from '../../src/sim/circuit.ts';
import type { RaceEvent } from '../../src/sim/data.ts';
import { GrandPrix, FlyingLap, STEP } from '../../src/sim/racing.ts';
import { Recorder, interpolate, type SimSnapshot } from '../../src/sim/snapshot.ts';
import { wrap } from '../../src/sim/physics.ts';
import { validate } from './validate.ts';
import { drive } from './driver.ts';

const json = (name: string) => JSON.parse(readFileSync('src/tracks/' + name + '.json', 'utf8'));
const events: RaceEvent[] = json('calendar');
const course = (e: RaceEvent) => new Circuit(json(String(e.round).padStart(2, '0'))).bind(e);
const save = (name: string, data: unknown) =>
  writeFileSync('tools/review/evidence/' + name + '.json', JSON.stringify(data, null, 2) + '\n');

test('24 connected ribbons, valid beams and clean driven laps', () => {
  const rows = events.map((e) => {
    const track = course(e);
    const row = validate(track);
    const g = new FlyingLap(track, e);
    for (let i = 0; i < 24000 && g.state !== 'finished'; i++) g.tick(STEP, drive(g));
    const d = g.player,
      splits = d.lapInfo?.[0].splits ?? [];
    expect(g.invalid, e.city).toBe('');
    expect(d.completed).toBe(1);
    expect(d.contacts).toBe(0);
    expect(splits.length).toBe(3);
    expect(splits.every((t) => t != null && t > 0)).toBe(true);
    expect((splits as number[]).reduce((sum, t) => sum + t)).toBeCloseTo(d.lapTimes[0], 7);
    let incidents = 0;
    for (const assisted of [true, false]) {
      const pack = new GrandPrix(track, e);
      for (let tick = 0; tick < 9 / STEP; tick++) {
        pack.tick(STEP, assisted ? drive(pack) : { throttle: 1, digital: true });
        if (pack.players.some((c) => c.fieldContact || c.railContact)) incidents++;
      }
      expect(incidents, e.city + ' launch').toBe(0);
      expect(pack.ai.filter((c) => c.speed > 0)).toHaveLength(19);
    }
    return { ...row, splits, lap: d.lapTimes[0], incidents };
  });
  expect(rows).toHaveLength(24);
  save('circuits', rows);
}, 120000);

// Check the left limit, exact boundary and right limit of every channel.
// Compare interior samples with the two bracketing values as well: an
// accidental read of "latest" passes an endpoint-only check.
let maxResidual = 0,
  probes = 0;
function linear(
  a: Readonly<Record<string, number>>,
  b: Readonly<Record<string, number>>,
  sample: object,
  t: number,
) {
  for (const key of Object.keys(a)) {
    const error = Math.abs(Reflect.get(sample, key) - (a[key] * (1 - t) + b[key] * t));
    if (!Number.isFinite(error) || error > 1e-8) throw Error(key + ' interpolation error ' + error);
    maxResidual = Math.max(maxResidual, error);
    probes++;
  }
}
function check(a: SimSnapshot, b: SimSnapshot, t: number) {
  const s = interpolate(a, b, t);
  linear(a.values, b.values, s, t);
  s.cars.forEach((c, i) => {
    const x = a.cars[i],
      y = b.cars[i];
    linear(x.values, y.values, c, t);
    for (const key of ['yaw', 'heading'] as const) {
      if (Math.abs(wrap(c[key] - x[key] - t * wrap(y[key] - x[key]))) > 1e-10) throw Error(key + ' wrapped');
    }
    for (const key of ['orientation', 'roadOrientation'] as const) {
      const q = c[key],
        r = x[key],
        end = y[key];
      const angle = (b: typeof q) =>
        Math.acos(Math.min(1, Math.abs(r.reduce((sum, v, j) => sum + v * b[j], 0))));
      if (Math.abs(angle(q) - t * angle(end)) > 1e-7 || Math.abs(1 - Math.hypot(...q)) > 1e-10)
        throw Error('slerp');
    }
    c.wheels.forEach((w, j) => {
      const p = x.wheels[j],
        q = y.wheels[j];
      linear(p.values, q.values, w, t);
      if (Math.abs(wrap(w.spin - p.spin - t * wrap(q.spin - p.spin))) > 1e-9) throw Error('wheel wrap');
    });
  });
}
test('all continuous player and AI fields bracket each sample across tick boundaries', () => {
  for (const e of [events[15], events[10]]) {
    const track = course(e),
      solo = e.round === 16;
    const g = solo ? new FlyingLap(track, e) : new GrandPrix(track, e);
    if (g instanceof FlyingLap) g.startPractice();
    const r = new Recorder();
    let a = r.capture(g, 0);
    for (let tick = 1; tick <= (solo ? 2880 : 900); tick++) {
      g.tick(STEP, drive(g, solo));
      const b = r.capture(g, tick * STEP, a);
      for (const alpha of [0, 1e-8, 0.37, 1 - 1e-8, 1]) check(a, b, alpha);
      a = b;
    }
  }
  console.log({ probes, maxResidual });
  save('continuity', { probes, maxResidual });
}, 60000);

// Report physical changes in each channel's own units. Never compare a
// difference in RPM with one in metres or mistake a gear change for a spike.
function channels(a: SimSnapshot, b: SimSnapshot, t: number) {
  const state = interpolate(a, b, t),
    p = state.player;
  const data: Record<string, number> = { time: state.time, yaw: p.yaw, heading: p.heading };
  for (const k in a.values) data[k] = Reflect.get(state, k);
  for (const k in a.cars[0].values) data[k] = Reflect.get(p, k);
  for (const [i, w] of p.wheels.entries()) {
    for (const [k, x] of Object.entries(w)) if (typeof x === 'number') data['w' + i + '.' + k] = x;
  }
  return data;
}
test('measure neighbouring render samples at integer and fractional rates', () => {
  const t = course(events[15]),
    g = new FlyingLap(t, t.event),
    r = new Recorder();
  g.startPractice();
  const samples = [r.capture(g, 0)];
  for (let i = 1; i <= 2880; i++) {
    g.tick(STEP, drive(g, true));
    samples.push(r.capture(g, i * STEP, samples.at(-1)));
  }
  const report = [60, 120, 144].map((hz) => {
    let previous: Record<string, number> | undefined;
    const deltas: Record<string, number> = {};
    const fields: Record<string, { delta: number; second: number }> = {};
    for (let i = 0; i <= 24 * hz; i++) {
      const tick = (i * 120) / hz,
        index = Math.min(samples.length - 2, Math.floor(tick));
      const current = channels(samples[index], samples[index + 1], tick - index);
      if (previous)
        for (const [key, value] of Object.entries(current)) {
          const diff = value - previous[key],
            change = key === 'yaw' || key === 'heading' ? wrap(diff) : diff;
          const second = change - (deltas[key] ?? change);
          const name = key.replace(/^w\d\./, 'wheel.');
          const stats = (fields[name] ??= { delta: 0, second: 0 });
          stats.delta = Math.max(stats.delta, Math.abs(change));
          stats.second = Math.max(stats.second, Math.abs(second));
          if (!Number.isFinite(second)) throw Error(name + ' second difference');
          deltas[key] = change;
        }
      previous = current;
    }
    expect(fields.time.second).toBeLessThan(1e-12);
    expect(fields.distance.delta).toBeLessThan(100 / hz);
    expect(fields['wheel.spin'].delta).toBeLessThan(300 / hz);
    return { hz, fields };
  });
  save('channels', report);
});
