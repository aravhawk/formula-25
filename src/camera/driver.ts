import { Group, PerspectiveCamera } from 'three';
import type { InterpolatedState } from '../sim/snapshot.ts';
import { clamp } from '../sim/data.ts';

// Exact solution of x'' + 2ωx' + ω²(x - goal) = 0 over one frame.
// Bounded targets and zero initial velocity give a non-overshooting step.
class Spring {
  private x = 0;
  private velocity = 0;
  step(goal: number, limit: number, dt: number, omega = 15) {
    const target = clamp(goal, -limit, limit);
    if (dt < 0) {
      this.velocity = 0;
      return (this.x = target);
    }
    const decay = Math.exp(-omega * dt),
      e = this.x - target,
      v = this.velocity + omega * e;
    this.velocity = (this.velocity - omega * v * dt) * decay;
    this.x = clamp(target + (e + v * dt) * decay, -limit, limit);
    return this.x;
  }
}

export class DriverFrame extends Group {
  readonly eye = new PerspectiveCamera(59, 16 / 9, 0.085, 1800);
  readonly cockpit = new Group();
  private last?: number;
  private readonly lift = new Spring();
  private readonly pitch = new Spring();
  private readonly roll = new Spring();
  private readonly side = new Spring();
  private readonly look = new Spring();
  private readonly fore = new Spring();
  private readonly grade = new Spring();
  private readonly bank = new Spring();
  constructor() {
    super();
    this.name = 'DriverFrame';
    this.eye.name = 'Eye';
    this.cockpit.name = 'Cockpit';
    this.add(this.eye, this.cockpit);
  }
  update(state: InterpolatedState) {
    const p = state.player;
    const dt =
      this.last == null || state.time < this.last || state.time - this.last > 0.1
        ? -1
        : state.time - this.last;
    this.last = state.time;
    const side = this.side.step(-p.lateral * 0.011, 0.034, dt);
    const aft = 0.42 + this.fore.step(p.longitudinal * 0.012, 0.035, dt);
    const height = 0.91 + this.lift.step(0.29 * p.heave, 0.02, dt);
    const grade = this.grade.step(0.84 * p.grade, 0.32, dt, 32);
    const bank = this.bank.step(0.49 * p.bank, 0.16, dt, 23);
    const aim = this.look.step(p.yawRate * 0.058 + p.lateral * 0.003, 0.053, dt);
    const pitch = this.pitch.step(p.pitch * 0.22 + p.longitudinal * 0.001, 0.012, dt);
    const roll = this.roll.step(p.roll * 0.14, 0.009, dt);
    const c = Math.cos(p.yaw),
      s = Math.sin(p.yaw);
    this.position.set(
      p.x + side * c - aft * s,
      p.y + height - p.grade * aft + p.bank * side,
      p.z + side * s + aft * c,
    );
    this.rotation.set(grade - 0.048 + pitch, -p.yaw - aim, bank + roll, 'YXZ');
    this.updateMatrixWorld(true);
  }
}
