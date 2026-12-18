import { clamp, mod, type RaceEvent } from './data.ts';
import { detectorLoops } from './drs.ts';

export type Point3 = [number, number, number];
export type DRSZone = [number, number];
export interface CircuitData {
  round: number;
  points: Point3[];
  line: number[];
  speed: number[];
  elapsedMs: number[];
  length: number;
  sectors: number[];
  zones: DRSZone[];
  detection: number[];
  halfWidth: number;
  camber: number;
  banks: [number, number, number][];
  street: boolean;
  surface: 'track';
  runoff: 'grass' | 'gravel' | 'runoff';
  kerb: { width: number; height: number; inside: number; outside: number };
  pit: { entry: number; limit: number; exit: number; lane: number; bay: number };
  grid: { distance: number; offset: number }[];
  start: number;
  chunkSize: number;
  bridges: [number, number][];
  biome: string;
  light: string;
}
type Scalar = [number, number, number, number];
type Segment = [Scalar, Scalar, Scalar];
// Uniform periodic cubic B-spline in power form. No special seam segment.
function cubic(a: number, b: number, c: number, d: number): Scalar {
  return [(a + 4 * b + c) / 6, (c - a) / 2, (a - 2 * b + c) / 2, (d - a + 3 * (b - c)) / 6];
}
function value(p: Scalar, t: number) {
  return p[0] + t * (p[1] + t * (p[2] + t * p[3]));
}
function derivative(p: Scalar, t: number) {
  return p[1] + t * (2 * p[2] + 3 * t * p[3]);
}
function curve(p: Point3[]): Segment[] {
  return p.map((b, i) => {
    const a = p.at(i - 1)!,
      c = p[(i + 1) % p.length],
      d = p[(i + 2) % p.length];
    return b.map((v, k) => cubic(a[k], v, c[k], d[k])) as Segment;
  });
}
function point(s: Segment, t: number): Point3 {
  return [value(s[0], t), value(s[1], t), value(s[2], t)];
}
const mix = (a: number, b: number, t: number) => a + t * (b - a);
function blur(input: number[], passes: number) {
  let a = input;
  for (let pass = 0; pass < passes; pass++)
    a = a.map((v, i) => (a.at(i - 1)! + 2 * v + a[(i + 1) % a.length]) / 4);
  return a;
}
function arcLengths(src: Segment[]) {
  const distances = [0];
  let last = point(src[0], 0);
  for (const seg of src)
    for (let j = 1; j <= 8; j++) {
      const p = point(seg, j / 8);
      distances.push(distances.at(-1)! + Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]));
      last = p;
    }
  return distances;
}
// Integrate in 3D, then invert the distance table once when loading a pack.
// The calendar lap length calibrates the survey scale, including the vertical axis.
function stations(data: CircuitData) {
  const src = curve(data.points),
    n = src.length,
    L = data.length;
  const distances = arcLengths(src);
  const scale = L / distances.at(-1)!;
  const mapped = (s: number) => {
    const k = (s / L) * n * 8,
      i = Math.floor(k);
    return scale * mix(distances[i], distances[i + 1] ?? distances[i], k - i);
  };
  let j = 0;
  const line: number[] = [],
    speed: number[] = [],
    ms: number[] = [];
  const controls = data.points.map((_, i) => {
    const s = (i * L) / n / scale;
    while (distances[j + 1] < s) j++;
    const k = (j + (s - distances[j]) / (distances[j + 1] - distances[j])) / 8,
      h = Math.floor(k);
    const sample = (a: number[]) => mix(a[h], a[h + 1] ?? a[0], k - h);
    line.push(sample(data.line));
    speed.push(sample(data.speed));
    ms.push(sample(data.elapsedMs));
    return point(src[h], k - h).map((v) => v * scale) as Point3;
  });
  ms.push(data.elapsedMs.at(-1)!);
  return { controls, line: blur(line, 12), speed, ms, mapped };
}
export interface RoadSample {
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
  yaw: number;
  grade: number;
  bank: number;
  curvature: number;
  line: number;
  leftWall: number;
  rightWall: number;
  pitApron: boolean;
  clearance: number;
}
export const surfaceY = (f: Pick<RoadSample, 'y' | 'bank'>, lateral: number) => f.y - lateral * f.bank;

export class Circuit {
  readonly pack: CircuitData;
  readonly length: number;
  readonly step: number;
  readonly width: number;
  readonly barrier: number;
  readonly urban: boolean;
  readonly sectors: number[];
  readonly zones: DRSZone[];
  readonly detectors: ReturnType<typeof detectorLoops>;
  readonly frames: RoadSample[];
  readonly rails: { left: { x: number; z: number }[]; right: { x: number; z: number }[] };
  readonly telemetrySpeed: number[];
  readonly referenceMs: number[];
  readonly chunks: { start: number; end: number }[];
  private readonly segments: Segment[];
  private readonly parameter: number[] = [0];
  event!: RaceEvent;
  constructor(data: CircuitData) {
    this.pack = data;
    this.length = data.length;
    this.width = data.halfWidth;
    this.urban = data.street;
    this.barrier = this.width + (this.urban ? 1.1 : 5.3);
    const { controls, line, speed, ms, mapped } = stations(data);
    this.segments = curve(controls);
    const n = controls.length,
      L = this.length;
    this.step = L / n;
    // Fitting the second curve trims a little arc at hairpins. Invert that
    // final curve too, so the only approximation at runtime is sub-metre LUT interpolation.
    const lengths = arcLengths(this.segments);
    const scale = L / lengths.at(-1)!;
    for (const seg of this.segments) for (const axis of seg) for (let i = 0; i < 4; i++) axis[i] *= scale;
    let cursor = 0;
    for (let i = 1; i < n * 8; i++) {
      const goal = (i * this.step) / (scale * 8);
      while (lengths[cursor + 1] < goal) cursor++;
      this.parameter.push((cursor + (goal - lengths[cursor]) / (lengths[cursor + 1] - lengths[cursor])) / 8);
    }
    this.parameter.push(n);
    this.telemetrySpeed = speed;
    this.referenceMs = ms;
    this.sectors = data.sectors.map(mapped);
    // Unroll crossing zones for the physics actuator. Storage uses lap-local gates.
    this.zones = data.zones.map(([a, b]) => [mapped(a), mapped(b) + (b < a ? L : 0)]);
    this.detectors = detectorLoops(this);
    this.chunks = Array.from({ length: Math.ceil(L / data.chunkSize) }, (_, i) => ({
      start: i * data.chunkSize,
      end: Math.min(L, (i + 1) * data.chunkSize),
    }));
    const frames = (this.frames = controls.map((_, i) => {
      const s = i * this.step,
        rel = s > L / 2 ? s - L : s;
      return {
        ...this.geometry(i, 0),
        line: line[i],
        bank: 0,
        leftWall: this.barrier,
        rightWall: this.barrier,
        clearance: this.barrier,
        pitApron: rel >= data.pit.entry - 5 && rel <= data.pit.exit + 6,
      };
    }));
    const camber = blur(
      frames.map((f) => clamp(data.camber * f.curvature, -0.045, 0.045)),
      14,
    );
    for (const [i, f] of frames.entries()) {
      f.bank = camber[i];
      for (const [at, spread, height] of data.banks) {
        const gap = mod(i * this.step - at + L / 2, L) - L / 2;
        f.bank += height * Math.exp(-0.5 * (gap / spread) ** 2);
      }
    }
    this.fitRails();
    const edge = (side: number) =>
      frames.map((f) => {
        const d = side < 0 ? -f.leftWall : f.rightWall;
        return { x: f.x + d * f.nx, z: f.z + d * f.nz };
      });
    this.rails = { left: edge(-1), right: edge(1) };
  }
  bind(event: RaceEvent) {
    if (event.round !== this.pack.round || event.length !== this.length)
      throw Error('Circuit metadata mismatch');
    this.event = event;
    return this;
  }
  private geometry(i: number, t: number) {
    const key = (i + t) * 8,
      base = Math.min(this.parameter.length - 2, Math.floor(key));
    const u = mix(this.parameter[base], this.parameter[base + 1], key - base);
    i = Math.floor(u);
    t = u - i;
    const [a, b, c] = this.segments[i % this.segments.length],
      dx = derivative(a, t),
      dz = derivative(c, t),
      h = Math.sqrt(dx * dx + dz * dz);
    // Project the tangent onto the horizontal plane. Unlike Frenet normals,
    // the right axis never changes sign at an inflection or straight.
    const ddx = 2 * a[2] + 6 * t * a[3],
      ddz = 2 * c[2] + 6 * t * c[3];
    return {
      x: value(a, t),
      y: value(b, t),
      z: value(c, t),
      nx: -dz / h,
      nz: dx / h,
      yaw: Math.atan2(dx, -dz),
      grade: derivative(b, t) / h,
      curvature: (dx * ddz - dz * ddx) / (h * h * h),
    };
  }
  private fitRails() {
    const f = this.frames,
      n = f.length,
      L = this.length;
    for (const side of [-1, 1]) {
      const key = side < 0 ? 'leftWall' : 'rightWall';
      const target = f.map((v, i) => {
        const rel = mod(i * this.step + L / 2, L) - L / 2;
        const apron =
          side > 0
            ? clamp(Math.min(rel - this.pack.pit.entry + 55, this.pack.pit.exit + 51 - rel) / 45, 0, 1)
            : 0;
        const bend = f.at(i - 9)!.curvature;
        const extra = this.urban || this.pack.biome === 'island' ? 0 : clamp(-side * bend * 1050, 0, 24);
        let limit = mix(this.barrier + extra, this.pack.pit.bay + 2.42, apron);
        if (side * v.curvature > 0) limit = Math.min(limit, 0.79 / (side * v.curvature));
        if (limit > this.barrier) {
          for (let j = 0; j < n; j += 3) {
            const gap = Math.abs(i - j) * this.step;
            if (Math.min(gap, L - gap) < 90) continue;
            const dx = f[j].x - v.x,
              dz = f[j].z - v.z;
            if (dx * dx + dz * dz < (2 * limit + 4) ** 2)
              limit = Math.min(limit, Math.sqrt(dx * dx + dz * dz) / 2 - 2);
          }
        }
        return Math.max(this.width + 0.9, limit);
      });
      // Bound the approach angle in both directions, including across the seam.
      for (const dir of [1, -1])
        for (let j = 0; j < 2 * n; j++) {
          const i = mod(dir * j, n);
          target[i] = Math.min(target[i], target[mod(i - dir, n)] + this.step * 0.38);
        }
      blur(target, 2).forEach((v, i) => (f[i][key] = v));
    }
    for (const v of f) {
      v.clearance = Math.min(v.leftWall, v.rightWall);
      const limit = (v.line < 0 ? v.leftWall : v.rightWall) - 3.18;
      if (Math.abs(v.line) > limit)
        v.line = Math.sign(v.line) * (limit + 0.37 * Math.tanh((Math.abs(v.line) - limit) / 0.37));
    }
  }
  at(distance: number): RoadSample {
    const s = mod(distance, this.length) / this.step,
      k = Math.floor(s),
      i = k % this.frames.length,
      t = s - k;
    const a = this.frames[i],
      b = this.frames[(i + 1) % this.frames.length];
    return {
      ...this.geometry(i, t),
      line: mix(a.line, b.line, t),
      bank: mix(a.bank, b.bank, t),
      leftWall: mix(a.leftWall, b.leftWall, t),
      rightWall: mix(a.rightWall, b.rightWall, t),
      clearance: mix(a.clearance, b.clearance, t),
      pitApron: a.pitApron,
    };
  }
  position(s: number, d = 0, h = 0): Point3 {
    const v = this.at(s);
    return [v.x + d * v.nx, surfaceY(v, d) + h, v.z + d * v.nz];
  }
  wallAt(s: number, side: number) {
    const f = this.at(s);
    return side < 0 ? f.leftWall : f.rightWall;
  }
  curvatureAt(s: number) {
    return this.at(s).curvature;
  }
  referenceTime(s: number) {
    const k = clamp(s, 0, this.length) / this.step,
      i = Math.min(this.frames.length - 1, Math.floor(k));
    return mix(this.referenceMs[i], this.referenceMs[i + 1], k - i) / 1000;
  }
}
