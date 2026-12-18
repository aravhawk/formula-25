import * as T from 'three';
import type { InterpolatedState } from '../sim/snapshot.ts';
import { colors } from '../sim/data.ts';
import { anchor, box, tyre, solid } from './shapes.ts';

type Car = InterpolatedState['player'];
function rollingStock(parent: T.Object3D, player: boolean) {
  const group = anchor(parent, 'RunningGear');
  const wheels = Array.from({ length: player ? 2 : 4 }, (_, i) => {
    const side = i % 2 ? 1 : -1,
      z = i < 2 ? -1.8 : 1.78;
    const hub = tyre(group, i < 2 ? 0.305 : 0.405);
    hub.position.set(side * 0.81, 0.36, z);
    const links = [];
    const up = new T.Vector3(0, 1, 0);
    for (const h of [0.28, 0.48])
      for (const dz of [-0.29, 0.36]) {
        const root = new T.Vector3(side * (player ? 0.082 : 0.2), h + 0.025, z + dz);
        const upright = new T.Vector3(),
          axis = new T.Vector3();
        const rod = solid(group, new T.CylinderGeometry(0.016, 0.016, 1, 8), 0x15171b);
        links.push((contact: number) => {
          upright.set(side * 0.72, h + contact, z);
          axis.subVectors(upright, root);
          rod.position.lerpVectors(root, upright, 0.5);
          rod.scale.y = axis.length();
          rod.quaternion.setFromUnitVectors(up, axis.normalize());
        });
      }
    return { hub, links };
  });
  return (car: Car) => {
    group.position.set(car.x, car.y, car.z);
    group.quaternion.fromArray(car.roadOrientation);
    wheels.forEach(({ hub, links }, i) => {
      const w = car.wheels[i];
      for (const update of links) update(w.contact);
      hub.position.y = 0.36 + w.contact;
      hub.rotation.y = -w.steer;
      hub.children[0].rotation.x = w.spin;
    });
  };
}
function rival(parent: T.Object3D, car: Car) {
  const group = anchor(parent, car.id),
    body = anchor(group, 'Chassis');
  const wheels = rollingStock(group, false);
  const paint = new T.Color(colors[car.team]).getHex();
  const black = 0x12161b;
  box(body, black, [1.7, 0.076, 3.35], [0, 0.107, 0.06]);
  box(body, paint, [0.93, 0.49, 2.78], [0, 0.34, -0.08], 0.175);
  box(body, paint, [1.49, 0.32, 1.84], [0, 0.285, 0.07], 0.12);
  box(body, black, [0.43, 0.65, 1.36], [0, 0.57, 0.52], 0.17);
  box(body, paint, [0.28, 0.69, 1.58], [0, 0.61, 0.52], 0.13);
  box(body, black, [0.41, 0.31, 1.31], [0, 0.264, 1.65], 0.083);
  box(body, black, [1.86, 0.081, 0.43], [0, 0.164, -2.41]);
  box(body, black, [0.12, 0.58, 0.16], [0, 0.55, 2.04]);
  box(body, black, [1.22, 0.067, 0.38], [0, 0.756, 2.05]);
  const flap = box(body, paint, [1.25, 0.16, 0.075], [0, 0.899, 2.18], 0.025);
  box(body, black, [1.19, 0.14, 0.23], [0, 0.163, 2.21]);
  for (let i = -3; i <= 3; i++) box(body, 0x373942, [0.022, 0.135, 0.28], [i * 0.173, 0.164, 2.2]);
  for (const sign of [-1, 1]) box(body, black, [0.054, 0.36, 0.46], [sign * 0.622, 0.84, 2.04], 0.022);
  box(body, 0xff2323, [0.125, 0.092, 0.02], [0, 0.326, 2.312]);
  const shade = new T.Mesh(
    new T.PlaneGeometry(1.89, 4.82),
    new T.MeshBasicMaterial({ color: 0x10141c, transparent: true, opacity: 0.62, depthWrite: false }),
  );
  shade.rotation.x = -Math.PI / 2;
  shade.position.y = 0.018;
  body.add(shade);
  return (p: Car) => {
    wheels(p);
    body.position.set(p.x, p.y + p.heave, p.z);
    body.quaternion.fromArray(p.orientation);
    flap.rotation.x = p.wingOpen * 1.11;
  };
}
export function field(parent: T.Object3D, state: InterpolatedState) {
  const player = rollingStock(parent, true);
  const cars = state.cars.map((c) => (c === state.player ? null : rival(parent, c)));
  return (s: InterpolatedState) => {
    player(s.player);
    cars.forEach((draw, i) => draw?.(s.cars[i]));
  };
}
