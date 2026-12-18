import * as T from 'three';
import { type Circuit, type RoadSample, surfaceY, type Point3 } from '../sim/circuit.ts';
import { surfaceAt } from '../sim/surface.ts';
import { mergeLane } from '../sim/pit-lane.ts';
import { clamp, mod } from '../sim/data.ts';

const colors = new Map<number, T.Color>();
class Batch {
  positions: number[] = [];
  colors: number[] = [];
  quad(a: Point3, b: Point3, c: Point3, d: Point3, tint: number) {
    let color = colors.get(tint);
    if (!color) {
      color = new T.Color(tint);
      colors.set(tint, color);
    }
    this.positions.push(...a, ...b, ...d, ...b, ...c, ...d);
    for (let i = 0; i < 6; i++) this.colors.push(color.r, color.g, color.b);
  }
  geometry() {
    const result = new T.BufferGeometry();
    result.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3));
    result.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3));
    result.computeBoundingSphere();
    return result;
  }
}
const white = 0xf3f2ea,
  red = 0xea3235;
function vertex(f: RoadSample, x: number, y = 0): Point3 {
  return [f.x + x * f.nx, surfaceY(f, x) + y, f.z + x * f.nz];
}
const grass = 0x74924f;
function section(track: Circuit, batch: Batch, a: RoadSample, b: RoadSample, s: number) {
  const w = track.width,
    k = track.pack.kerb;
  // All seams share the same two cross sections, including the racing line.
  const strip = (l: number, r: number, tint: number, h = 0, y = 0, l2 = l, r2 = r) => {
    batch.quad(vertex(a, l, h), vertex(a, r, y), vertex(b, r2, y), vertex(b, l2, h), tint);
  };
  const line = (f: RoadSample) => clamp(f.line, -w + 1.42, w - 1.42);
  const u = line(a),
    v = line(b);
  strip(-w + 0.15, u - 1.2, 0x484c50, 0, 0, -w + 0.15, v - 1.2);
  for (const side of [-1, 1]) {
    strip(u + side * 1.2, u + side * 0.91, 0x42464b, 0, 0, v + side * 1.2, v + side * 0.91);
    strip(u + side * 0.91, u + side * 0.64, 0x393e43, 0, 0, v + side * 0.91, v + side * 0.64);
    strip(u + side * 0.64, u, 0x404449, 0, 0, v + side * 0.64, v);
    const edge = side * w,
      wall = (f: RoadSample) => (side > 0 ? f.rightWall : -f.leftWall);
    const m = wall(a),
      n = wall(b);
    const pit = side > 0 && a.pitApron;
    const station = s > track.length / 2 ? s - track.length : s;
    const merge = pit && (station < track.pack.pit.limit || station > track.pack.pit.exit - 78);
    strip(edge - side * 0.15, edge, merge ? 0x56595d : white);
    const kerb = surfaceAt(track, a, edge + side * 0.25) === 'kerb';
    const edge2 = edge + side * k.width;
    const stripe = Math.floor(s / 3) % 2;
    const tint = kerb ? (stripe ? red : white) : a.pitApron && side > 0 ? 0x56595d : 0x868886;
    const rise = kerb ? k.height : 0;
    strip(edge, edge2, tint, 0, rise);
    if (kerb) strip(edge2, edge2, 0x86313a, rise, 0);
    const surface = surfaceAt(track, a, m - side * 0.12);
    const ground = surface === 'grass' ? grass : surface === 'gravel' ? 0xc7b193 : 0x777c80;
    if (a.pitApron && side > 0) {
      const rel = station;
      const start = track.pack.pit.entry,
        exit = track.pack.pit.exit;
      const lane = pitPath(track, rel);
      const x = clamp(Math.min((rel - start) / 65, (exit - rel) / 60), 0, 1);
      const outer = Math.min(m - 0.16, n - 0.16, edge2 + 0.02 + (lane + 1.59 - edge2) * x);
      strip(edge2, outer, 0x56595d);
      strip(outer, outer + 0.12, white);
      strip(outer + 0.12, m, 0x656b70, 0, 0, outer + 0.12, n);
    } else strip(edge2, m, ground, 0, 0, edge2, n);
    const alternate = Math.floor(s / 12) % 2;
    const panel = track.urban ? (alternate ? 0xd3d8d6 : 0xb7c2c2) : alternate ? 0xf0f1eb : 0x126e67;
    // Retaining faces close the underside of elevated ribbons. Leave bridge clearance.
    if (!track.pack.bridges.some(([start, end]) => s >= start && s <= end))
      strip(m, m, track.urban ? 0x899297 : 0x607c54, -115, 0, n, n);
    else strip(m, m, 0x5e6266, -0.55, 0, n, n);
    strip(m, m, 0x242d37, 0, 0.14, n, n);
    strip(m, m, panel, 0.14, 1.02, n, n);
    strip(m, m, 0x59636a, 1.02, 1.085, n, n);
    strip(m, m + side * 0.22, 0x939c9f, 1.085, 1.085, n, n + side * 0.22);
  }
  strip(u + 1.2, w - 0.15, 0x484c50, 0, 0, v + 1.2, w - 0.15);
}
function paint(track: Circuit) {
  const batch = new Batch();
  const line = (s: number, x: number, w: number, l: number, color = white) => {
    const p = (z: number, y: number) => track.position(z, y, 0.012);
    batch.quad(p(s, x), p(s, x + w), p(s + l, x + w), p(s + l, x), color);
  };
  for (const { distance: s, offset: o } of track.pack.grid) {
    for (const side of [-1, 1]) line(s - 2.45, o + side * 1.31 - 0.06, 0.12, 5.18);
    line(s + 2.65, o - 1.36, 2.72, 0.12);
    line(s + 0.9, o - 0.25, 0.5, 0.12, 0xffce35);
  }
  for (let j = 0; j < 2; j++)
    for (let i = 0; i < 32; i++) {
      const w = track.width / 16;
      line(track.pack.start + j * 0.36, -track.width + i * w, w, 0.36, (i + j) % 2 ? white : 0x141619);
    }
  return batch.geometry();
}
export function roadGeometry(track: Circuit) {
  return track.chunks.map(({ start, end }) => {
    const batch = new Batch(),
      steps = Math.ceil((end - start) / 1.25);
    let a = track.at(start);
    for (let i = 0; i < steps; i++) {
      const next = start + ((end - start) * (i + 1)) / steps,
        b = track.at(next);
      section(track, batch, a, b, (next + start + ((end - start) * i) / steps) / 2);
      a = b;
    }
    return { start, end, geometry: batch.geometry() };
  });
}
export function brakingZones(track: Circuit) {
  const zones: number[] = [];
  // Local minima in the surveyed speed trace after a meaningful straight.
  const v = track.telemetrySpeed,
    n = v.length;
  for (let i = 0; i < n; i++) {
    if (v.at(i - 1)! <= v[i] || v[(i + 1) % n] < v[i]) continue;
    const upstream = mod(i - Math.round(240 / track.step), n);
    if (v[upstream] - v[i] < 75 || v[upstream] < 215) continue;
    if (zones.some((s) => Math.abs(s - i * track.step) < 340)) continue;
    zones.push(i * track.step);
  }
  return zones;
}
export function pitPath(track: Circuit, s: number) {
  const { entry, limit } = track.pack.pit;
  const t = clamp((s - entry) / (limit - entry), 0, 1);
  const edge = track.width - 1.6;
  return edge + (mergeLane(track, s) - edge) * t * t * (3 - 2 * t);
}
export function buildWorld(track: Circuit) {
  const group = new T.Group();
  const material = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide });
  for (const chunk of roadGeometry(track)) {
    const m = new T.Mesh(chunk.geometry, material);
    m.name = 'Road ' + chunk.start;
    group.add(m);
  }
  const markings = new T.Mesh(
    paint(track),
    new T.MeshBasicMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  group.add(markings);
  for (const distance of [100, 200, 300]) {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#111b23';
    ctx.textAlign = 'center';
    ctx.font = 'bold 116px sans-serif';
    ctx.fillText(String(distance), 128, 106);
    const map = new T.CanvasTexture(canvas);
    map.colorSpace = T.SRGBColorSpace;
    const board = new T.MeshBasicMaterial({ map });
    for (const zone of brakingZones(track)) {
      const s = zone - distance,
        f = track.at(s);
      const m = new T.Mesh(new T.PlaneGeometry(1.7, 0.85), board);
      const side = track.at(zone).curvature > 0 ? -1 : 1;
      m.position.fromArray(track.position(s, side * (track.wallAt(s, side) - 0.22), 1.64));
      m.rotation.y = -f.yaw;
      group.add(m);
    }
  }
  return group;
}
