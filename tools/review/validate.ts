import { Circuit, type Point3 } from '../../src/sim/circuit.ts';
import { pitPath, brakingZones, roadGeometry } from '../../src/world/road.ts';
import { mod } from '../../src/sim/data.ts';

function check(ok: unknown, reason: string): asserts ok {
  if (!ok) throw Error(reason);
}
type Segment = { a: Point3; b: Point3; s: number; edge: number };
function crossing(u: Segment, v: Segment) {
  const { a, b } = u,
    { a: c, b: d } = v;
  const x = b[0] - a[0],
    z = b[2] - a[2],
    dx = d[0] - c[0],
    dz = d[2] - c[2];
  const det = x * dz - z * dx;
  if (Math.abs(det) < 1e-10) return;
  const rx = c[0] - a[0],
    rz = c[2] - a[2],
    t = (rx * dz - rz * dx) / det,
    h = (rx * z - rz * x) / det;
  if (t < 0 || t >= 1 || h < 0 || h >= 1) return;
  return Math.abs(a[1] + t * (b[1] - a[1]) - c[1] - h * (d[1] - c[1]));
}
export function validate(track: Circuit) {
  const { length: L, width: w, pack } = track;
  const name = track.event.city;
  const segments: Segment[] = [];
  let arc = 0,
    clearance = Infinity,
    maxTurn = 0;
  for (let s = 0; s < L; s++) {
    const a = track.at(s),
      b = track.at(s + 1);
    const ds = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    arc += ds;
    const angle = Math.acos(Math.min(1, a.nx * b.nx + a.nz * b.nz));
    maxTurn = Math.max(maxTurn, angle);
    check(
      Number.isFinite(a.curvature) &&
        angle < 0.16 &&
        Math.abs(a.bank - b.bank) < 0.02 &&
        Math.abs(a.grade - b.grade) < 0.04 &&
        Math.abs(b.curvature - a.curvature) < 0.025,
      name + ' frame ' + s,
    );
    const ends = [-a.leftWall, -w, 0, w, a.rightWall],
      next = [-b.leftWall, -w, 0, w, b.rightWall];
    for (const [i, edge] of ends.entries()) {
      const p = track.position(s, edge),
        q = track.position(s + 1, next[i]);
      check((q[0] - p[0]) * a.nz - (q[2] - p[2]) * a.nx > 0, name + ' folded ribbon ' + s);
      segments.push({ a: p, b: q, s, edge: i });
    }
  }
  // Sweep every 1 m segment on both barriers, both asphalt edges and centre.
  segments.sort((a, b) => Math.min(a.a[0], a.b[0]) - Math.min(b.a[0], b.b[0]));
  for (let i = 0; i < segments.length; i++) {
    const u = segments[i];
    for (let j = i + 1; j < segments.length; j++) {
      const v = segments[j];
      if (Math.min(v.a[0], v.b[0]) > Math.max(u.a[0], u.b[0])) break;
      if (Math.abs(u.a[2] - v.a[2]) > 5) continue;
      const gap = Math.abs(u.s - v.s);
      if (u.edge === v.edge && Math.min(gap, L - gap) <= 1) continue;
      const height = crossing(u, v);
      if (height === undefined) continue;
      check(height > 4.5, name + ' overlap ' + [u.s, u.edge, v.s, v.edge, height]);
      clearance = Math.min(clearance, height);
    }
  }
  check(Math.abs(arc - L) < 0.001 * L, name + ' arc length');
  const chunks = roadGeometry(track);
  for (const { geometry } of chunks) {
    for (const a of Object.values(geometry.attributes))
      check(a.array.every(Number.isFinite), name + ' invalid geometry');
    check(geometry.boundingSphere!.radius > 0, name + ' empty chunk');
    geometry.dispose();
  }
  const { grid, pit } = pack;
  check(
    grid.length === 20 &&
      grid.every(
        ({ distance, offset }, i) =>
          distance < 0 && Math.abs(offset) + 1 < w && (!i || grid[i - 1].distance - distance > 5.5),
      ),
    name + ' grid',
  );
  check(
    pack.start === 0 && track.sectors[0] > 160 && track.sectors[0] < track.sectors[1] && track.sectors[1] < L,
    name + ' gates',
  );
  check(
    track.zones.length > 0 &&
      pack.zones.every(([a, b]) => a >= 0 && b >= 0 && a < L && b < L && a !== b) &&
      track.detectors.every((d) => d.at > 0 && d.at < L),
    name + ' DRS',
  );
  check(
    pit.entry < pit.limit &&
      pit.limit < 0 &&
      pit.exit > 0 &&
      pitPath(track, pit.entry) < w &&
      pitPath(track, pit.exit) < w,
    name + ' pit junctions',
  );
  for (let s = pit.entry; s < pit.exit; s++) {
    const d = pitPath(track, s);
    check(d + 1 < track.at(s).rightWall && Math.abs(d - pitPath(track, s + 1)) < 0.13, name + ' pit ' + s);
  }
  const brakes = brakingZones(track);
  check(brakes.length && brakes.every((s) => mod(s - 300, L) < L), name + ' boards');
  return {
    city: name,
    metres: L,
    chunks: chunks.length,
    zones: track.zones.length,
    clearance: Number.isFinite(clearance) ? clearance : null,
    maxTurn,
    arc,
  };
}
