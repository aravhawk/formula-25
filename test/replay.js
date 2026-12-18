import { Recorder, interpolate } from '../src/sim/snapshot.ts';
// Physics fixtures record sparse, irregularly spaced samples. Exercise the
// same production interpolation used by the live two-snapshot buffer.
export class Replay {
  recorder = new Recorder();
  frames = [];
  get duration() {
    return this.frames.at(-1).time - this.frames[0].time;
  }
  record(game) {
    this.frames.push(this.recorder.capture(game, game.raceTime, this.frames.at(-1)));
  }
  scene() {
    return {};
  }
  seek(scene, t) {
    const time = this.frames[0].time + t;
    const index = this.frames.findLastIndex((f) => f.time <= time);
    const a = this.frames[index],
      b = this.frames[index + 1] ?? a;
    const state = interpolate(a, b, a === b ? 1 : (time - a.time) / (b.time - a.time));
    Object.assign(scene, state, { ai: state.cars.filter((c) => c !== state.player) });
    return state.player;
  }
}

export function present(game) {
  const s = new Recorder().capture(game, game.raceTime);
  return interpolate(s, s, 1);
}
