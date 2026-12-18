import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Circuit } from '../src/sim/circuit.ts';
import { GrandPrix } from '../src/sim/racing.ts';
import { Simulation, Recorder, FIXED_DT, interpolate, slerp } from '../src/sim/snapshot.ts';
const pack = (k) => JSON.parse(readFileSync(new URL('../src/tracks/' + k + '.json', import.meta.url)));
const event = pack('calendar')[10],
  track = new Circuit(pack('11')).bind(event);
test('Frozen samples isolate all 20 cars and latch events at presentation time', () => {
  const g = new GrandPrix(track, event),
    r = new Recorder(),
    a = r.capture(g, 0);
  assert.throws(() => (a.cars[0].wheels[0].values.temp = 0));
  g.state = 'race';
  for (const c of g.players) c.speed = 50;
  g.tick(FIXED_DT, { throttle: 1 });
  g.player.drs = true;
  const b = r.capture(g, FIXED_DT, a);
  const half = interpolate(a, b, 0.5),
    end = interpolate(a, b, 1);
  assert.equal(half.cars.length, 20);
  assert.equal(half.player.gear, 1);
  assert.equal(half.player.drs, false);
  assert.equal(end.player.drs, true);
  assert.equal(end.player.drsAt, FIXED_DT);
  assert(end.player.gear > 1);
  assert.equal(end.player.gearAt, FIXED_DT);
  for (const c of half.cars) {
    assert(c.wheels.every((w) => w.spin < 0 && w.temp > 0 && w.pressure > 0));
    assert.equal(c.speed, end.cars[c.slot].speed / 2);
    assert.equal(a.cars[c.slot].values.speed, 0);
  }
  assert.deepEqual(slerp([0, 0, 0, 1], [0, 0, 0, -1], 0.5), [0, 0, 0, 1]);
});
test('Clamped accumulator samples exactly six ticks after a stall and agrees at equal time', () => {
  const run = (hz) => {
    const sim = new Simulation(new GrandPrix(track, event));
    let ticks = 0,
      state;
    const input = () => {
      ticks++;
      return { throttle: 1, steer: 0.01 };
    };
    sim.advance(99, input);
    assert.equal(ticks, 6);
    for (let i = 0; i < hz * 6; i++) state = sim.advance(1 / hz, input);
    assert.equal(ticks, 726);
    return state;
  };
  assert.deepEqual(run(60), run(120));
  assert.deepEqual(run(120), run(144));
});
