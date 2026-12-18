import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Point3 } from '../sim/circuit.ts';

export function anchor(parent: T.Object3D, name: string, x = 0, y = 0, z = 0) {
  const node = new T.Group();
  node.name = name;
  node.position.set(x, y, z);
  parent.add(node);
  return node;
}
export function solid(parent: T.Object3D, g: T.BufferGeometry, color: number, x = 0, y = 0, z = 0) {
  const m = new T.Mesh(g, new T.MeshStandardMaterial({ color, roughness: 0.54, metalness: 0.17 }));
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}
export function box(parent: T.Object3D, color: number, size: Point3, at: Point3, r = 0) {
  return solid(parent, r ? new RoundedBoxGeometry(...size, 2, r) : new T.BoxGeometry(...size), color, ...at);
}
export function tube(parent: T.Object3D, color: number, r: number, ...points: Point3[]) {
  const path = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)));
  return solid(parent, new T.TubeGeometry(path, Math.max(1, (points.length - 2) * 9), r, 12), color);
}
export function tyre(parent: T.Object3D, width: number) {
  const hub = anchor(parent, 'Hub'),
    rubber = anchor(hub, 'Tyre');
  const strip = [
    [0.17, -0.5],
    [0.31, -0.5],
    [0.345, -0.48],
    [0.36, -0.39],
    [0.36, 0.39],
    [0.345, 0.48],
    [0.31, 0.5],
    [0.17, 0.5],
  ];
  const shape = new T.LatheGeometry(
    strip.map(([r, x]) => new T.Vector2(r, x * width)),
    48,
  );
  solid(rubber, shape, 0x16171b).rotation.z = Math.PI / 2;
  solid(rubber, new T.CylinderGeometry(0.185, 0.185, width + 0.004, 32), 0x303037).rotation.z = Math.PI / 2;
  for (const side of [-1, 1]) {
    solid(rubber, new T.TorusGeometry(0.275, 0.005, 6, 48), 0xf6c245, side * (width / 2 + 0.001)).rotation.y =
      Math.PI / 2;
  }
  return hub;
}
