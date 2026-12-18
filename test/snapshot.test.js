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

test('Gamepad mapping has a quiet centre, progressive throw and full lock', async () => {
  const { stick } = await import('../src/app/input.ts');
  for (const x of [0, 0.074, -0.075]) assert.equal(stick(x), 0);
  for (const x of [0.15, 0.4, 0.7, 1]) assert.equal(stick(-x), -stick(x));
  assert(stick(0.5) < 0.5 && stick(0.5) > stick(0.25));
  assert.equal(stick(1), 1);
});

test('Lap and sector clocks change at the interpolated transponder crossing', () => {
  const game = new GrandPrix(track, event),
    r = new Recorder();
  const c = game.player;
  game.raceTime = 15;
  const a = r.capture(game, 15);
  c.splitAt = 15.005;
  c.lapSplits = [c.splitAt];
  game.raceTime += FIXED_DT;
  const b = r.capture(game, game.raceTime, a);
  const before = interpolate(a, b, 0.5).player,
    after = interpolate(a, b, 0.75).player;
  assert.equal(before.sector, 1);
  assert.equal(after.sector, 2);
  assert(Math.abs(after.sectorTime - 0.00125) < 1e-10);
  assert.equal(after.splits[0], 15.005);
});

test('A slow-motion seek tracks wrapped yaw, complete wheel turns and independent lock-up', async () => {
  const { FlyingLap } = await import('../src/sim/racing.ts');
  const g = new FlyingLap(track, event),
    d = g.player,
    r = new Recorder();
  const turn = 90 / 30 / 0.36;
  Object.assign(d, { heading: Math.PI - 0.04, bodyYaw: 0, yawRate: 0, speed: 90, gear: 7 });
  d.tyres.locked[0] = 1;
  const a = r.capture(g, 0);
  d.heading = -Math.PI + 0.04;
  d.gear = 8;
  d.suspension.contacts[0] = 0.052;
  d.suspension.rotation.fill(-turn, 1);
  const b = r.capture(g, 1 / 30, a);
  const p = interpolate(a, b, 0.5).player;
  assert(Math.abs(p.heading - Math.PI) < 1e-10);
  assert.equal(p.wheels[0].contact, 0.026);
  assert.equal(p.wheels[0].spin, 0);
  assert.equal(p.wheels[0].tread, 0);
  for (const w of p.wheels.slice(1)) {
    assert.equal(w.spin, -turn * 0.5);
    assert.equal(w.tread, 90);
  }
  assert.equal(p.gear, 7);
  assert.equal(interpolate(a, b, 1).player.gear, 8);
});

test('Pit telemetry and all contact patches are isolated from subsequent service', () => {
  const g = new GrandPrix(track, event),
    d = g.player,
    r = new Recorder();
  g.state = 'race';
  d.pit = { hold: 1.3, serviced: false };
  g.ai[0].pit = { hold: 0.6, serviced: false };
  const a = r.capture(g, 0);
  d.pit.serviced = true;
  g.ai[0].pit.hold = 2;
  d.pit = null;
  d.tyre = 'HARD';
  const b = r.capture(g, 1 / 30, a);
  const first = interpolate(a, b, 0),
    last = interpolate(a, b, 1);
  assert.equal(first.player.pit.serviced, false);
  assert.equal(first.player.tyre, 'MEDIUM');
  assert.equal(first.cars[0].pit.hold, 0.6);
  assert.equal(last.player.pit, null);
  assert.equal(last.player.tyre, 'HARD');
  assert.equal(last.cars[0].pit.hold, 2);
  first.player.wheels[0].contact = 123;
  first.player.wheels[2].spin = 123;
  first.cars[0].offset = 600;
  assert.equal(d.suspension.contacts[0], 0);
  assert.equal(d.suspension.rotation[2], 0);
  assert.notEqual(g.ai[0].offset, 600);
  assert.equal(interpolate(a, b, 0).player.wheels[0].contact, 0);
});
test('Flying laps remain invalid after cutting the course or touching a wall', async () => {
  const { FlyingLap } = await import('../src/sim/racing.ts');
  for (const reason of ['track', 'wall']) {
    const g = new FlyingLap(track, event);
    if (reason === 'track') g.player.offset = track.width + 1;
    else g.player.contacts = 1;
    g.tick(FIXED_DT);
    assert(g.invalid);
    assert.equal(new Recorder().capture(g, 0).invalid, g.invalid);
  }
});

test('The eye stays clamped under extreme loads, settles identically and cuts cleanly on seek', async () => {
  const { DriverFrame } = await import('../src/camera/driver.ts');
  const a = new Recorder().capture(new GrandPrix(track, event), 0);
  const settle = (hz) => {
    const frame = new DriverFrame(),
      s = interpolate(a, a, 0);
    const p = s.player;
    Object.assign(p, { x: 0, y: 0, z: 0, grade: 0, bank: 0, yaw: 0 });
    frame.update(s);
    Object.assign(p, { lateral: 55, longitudinal: -45, pitch: -5, roll: 5, heave: 8, yawRate: 5 });
    for (let i = 1; i <= hz / 2; i++) {
      s.time = i / hz;
      frame.update(s);
      assert(Math.abs(frame.position.x) <= 0.034 && Math.abs(frame.position.z - 0.42) <= 0.035001);
      assert(Math.abs(frame.position.y - 0.91) <= 0.020001);
      assert(
        Math.abs(frame.rotation.x + 0.048) <= 0.012001 &&
          Math.abs(frame.rotation.z) <= 0.009001 &&
          Math.abs(frame.rotation.y) <= 0.053001,
      );
    }
    const result = frame.matrixWorld.clone();
    s.time = 0;
    frame.update(s);
    assert.equal(frame.position.x, -0.034);
    assert.deepEqual(frame.eye.matrix.elements, frame.cockpit.matrix.elements);
    return result.elements;
  };
  const reference = settle(60);
  for (const hz of [30, 120, 144]) settle(hz).forEach((v, i) => assert(Math.abs(reference[i] - v) < 1e-12));
});
