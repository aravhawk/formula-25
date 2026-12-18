import * as T from 'three';
import type { InterpolatedState } from '../sim/snapshot.ts';
import { anchor, box, solid, tube } from '../render/shapes.ts';

const black = 0x11141b,
  carbon = 0x202632,
  navy = 0x172841,
  ice = 0xe3e8e4,
  lime = 0xc7fc45;
function glove(parent: T.Group, side: number) {
  const hand = anchor(parent, side < 0 ? 'Glove.L' : 'Glove.R', side * 0.146, 0, 0.005);
  hand.rotation.z = -side * 0.14;

  box(hand, ice, [0.079, 0.078, 0.075], [side * 0.007, -0.022, 0.02], 0.022);
  box(hand, black, [0.079, 0.025, 0.082], [side * 0.009, -0.062, 0.031], 0.01).rotation.x = -0.37;
  box(hand, lime, [0.079, 0.007, 0.082], [side * 0.01, -0.069, 0.035], 0.003).rotation.x = -0.37;
  for (let i = 0; i < 4; i++) {
    const y = 0.033 - i * 0.018;
    const digit = box(
      hand,
      ice,
      [0.063 - i * 0.003, 0.02, 0.067],
      [side * (0.001 + i * 0.001), y, 0.02],
      0.009,
    );
    digit.rotation.z = -side * 0.12;
  }
  box(hand, ice, [0.03, 0.066, 0.034], [-side * 0.026, 0.004, 0.05], 0.014).rotation.z = side * 0.54;
  box(hand, navy, [0.032, 0.027, 0.004], [side * 0.012, -0.018, 0.059], 0.002);
  for (let i = -1; i <= 1; i++)
    box(hand, lime, [0.004, 0.015, 0.002], [side * 0.012 + i * 0.007, -0.018, 0.062]).rotation.z = -0.37;
  // Anchor the forearm at the cuff and below the lower frustum. A rotating
  // fixed-length stub would expose its open end in a hairpin.
  const sleeve = solid(parent.parent!, new T.CylinderGeometry(0.043, 0.063, 1, 24), navy);
  const elbow = new T.Vector3(side * 0.208, -0.375, -0.195);
  const wrist = new T.Vector3(),
    up = new T.Vector3(0, 1, 0),
    axis = new T.Vector3();
  hand.updateMatrix();
  return () => {
    wrist
      .set(side * 0.01, -0.062, 0.037)
      .applyMatrix4(hand.matrix)
      .applyMatrix4(parent.matrix);
    sleeve.position.lerpVectors(elbow, wrist, 0.5);
    axis.subVectors(wrist, elbow);
    sleeve.scale.y = axis.length() + 0.012;
    sleeve.quaternion.setFromUnitVectors(up, axis.normalize());
  };
}
function rim(parent: T.Group) {
  const sleeves = [] as (() => void)[];
  const wheel = anchor(parent, 'SteeringPivot', 0, -0.207, -0.535);
  box(wheel, black, [0.242, 0.16, 0.05], [0, -0.012, 0], 0.022);
  box(wheel, carbon, [0.217, 0.141, 0.012], [0, -0.01, 0.027], 0.012);
  box(wheel, 0x04070c, [0.129, 0.075, 0.008], [0, 0.008, 0.036], 0.004);
  for (const side of [-1, 1]) {
    tube(
      wheel,
      black,
      0.019,
      [side * 0.086, 0.044, 0],
      [side * 0.144, 0.043, 0],
      [side * 0.152, -0.02, 0],
      [side * 0.136, -0.07, 0],
      [side * 0.086, -0.067, 0],
    );
    for (let i = 0; i < 4; i++) {
      const x = side * (0.081 + 0.012 * (i % 2)),
        y = 0.037 - i * 0.023;
      solid(
        wheel,
        new T.CylinderGeometry(0.009, 0.009, 0.009, 20),
        [0xed3439, 0x088dff, 0xffcb38, 0x04c591][i],
        x,
        y,
        0.038,
      ).rotation.x = Math.PI / 2;
    }
    for (const x of [0.036, 0.072]) {
      const knob = anchor(wheel, 'Rotary', side * x, -0.054, 0.038);
      solid(knob, new T.CylinderGeometry(0.014, 0.014, 0.012, 18), 0x101218).rotation.x = Math.PI / 2;
      box(knob, x > 0.05 ? 0xe83e45 : lime, [0.005, 0.022, 0.004], [0, 0, 0.007], 0.002).rotation.z =
        side * 0.4;
    }
    sleeves.push(glove(wheel, side));
  }
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!,
    map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const panel = new T.Mesh(new T.PlaneGeometry(0.12, 0.061), new T.MeshBasicMaterial({ map }));
  wheel.add(panel);
  panel.position.set(0, 0.008, 0.041);
  let last = '';
  return (s: InterpolatedState) => {
    const p = s.player;
    wheel.rotation.z = -p.steeringAngle;
    wheel.updateMatrix();
    for (const align of sleeves) align();
    const speed = Math.round(p.speed * 3.6),
      lights = Math.round(p.rpm / 810),
      charge = Math.round(p.charge * 100);
    const key = [p.gear, speed, lights, charge, p.drs].join('/');
    if (last === key) return;
    last = key;
    ctx.fillStyle = '#05090f';
    ctx.fillRect(0, 0, 384, 192);
    for (let i = 0; i < 15; i++) {
      ctx.fillStyle = i >= lights ? '#25323a' : i < 5 ? '#65ffaa' : i < 10 ? '#ff5149' : '#59baff';
      ctx.fillRect(7 + i * 25, 6, 19, 13);
    }
    ctx.fillStyle = '#e5f2f5';
    ctx.font = 'bold 141px monospace';
    ctx.fillText(String(p.gear), 148, 152);
    ctx.font = 'bold 53px monospace';
    ctx.fillText(String(speed).padStart(3), 15, 106);
    ctx.fillStyle = '#caff51';
    ctx.fillText(String(charge).padStart(3), 265, 106);
    ctx.font = 'bold 24px monospace';
    ctx.fillText('KM/H', 31, 143);
    ctx.fillText(p.drs ? 'DRS' : 'ERS', 299, 143);
    ctx.fillRect(8, 175, 3.68 * charge, 9);
    map.needsUpdate = true;
  };
}
export function assemble(parent: T.Group) {
  const tub = anchor(parent, 'Monocoque'),
    halo = anchor(parent, 'Halo');
  box(tub, black, [0.87, 0.41, 0.34], [0, -0.447, -0.59], 0.09);
  box(tub, navy, [0.54, 0.28, 0.91], [0, -0.385, -1.06], 0.11);
  box(tub, black, [0.47, 0.24, 0.55], [0, -0.343, -0.89], 0.08);
  box(tub, navy, [0.32, 0.2, 1.67], [0, -0.397, -1.91], 0.095);
  box(tub, lime, [0.027, 0.006, 1.03], [0, -0.296, -1.89]);
  const apex = anchor(halo, 'HaloApex', 0, 0.278, -0.76);
  tube(halo, black, 0.011, [0, -0.243, -0.965], [0, -0.032, -0.905], [0, 0.185, -0.822], [0, 0.278, -0.76]);
  tube(
    halo,
    black,
    0.017,
    [-0.518, 0.023, -0.128],
    [-0.422, 0.204, -0.466],
    [-0.257, 0.264, -0.696],
    [0, 0.278, -0.76],
    [0.257, 0.264, -0.696],
    [0.422, 0.204, -0.466],
    [0.518, 0.023, -0.128],
  );
  for (const side of [-1, 1]) {
    const x = side * 0.33;
    tube(
      tub,
      navy,
      0.079,
      [side * 0.52, -0.225, -0.1],
      [side * 0.352, -0.229, -0.56],
      [x * 0.88, -0.24, -0.83],
      [side * 0.17, -0.265, -1.06],
    );
    tube(
      tub,
      carbon,
      0.026,
      [side * 0.452, -0.188, -0.16],
      [x, -0.176, -0.58],
      [x * 0.85, -0.191, -0.8],
      [side * 0.158, -0.21, -0.955],
    );
    tube(
      tub,
      lime,
      0.004,
      [side * 0.488, -0.16, -0.23],
      [side * 0.371, -0.154, -0.574],
      [x * 0.96, -0.171, -0.818],
      [side * 0.18, -0.203, -1],
    );
    tube(
      tub,
      black,
      0.012,
      [x, -0.224, -0.764],
      [side * 0.476, -0.166, -0.759],
      [side * 0.594, -0.142, -0.769],
    );
    const mirror = anchor(parent, side < 0 ? 'Mirror.L' : 'Mirror.R', side * 0.588, -0.112, -0.78);
    box(mirror, navy, [0.179, 0.075, 0.067], [0, 0, 0], 0.019);
    box(mirror, black, [0.168, 0.066, 0.014], [0, 0, 0.03], 0.006);
    box(mirror, 0x647889, [0.152, 0.051, 0.003], [0, 0, 0.039], 0.001);
    box(mirror, 0x334252, [0.152, 0.021, 0.002], [0, -0.014, 0.041]);
    anchor(mirror, 'Corner', side * 0.076, 0.025, 0.041);
  }
  const update = rim(parent);
  return {
    update,
    landmarks: [
      parent.getObjectByName('SteeringPivot')!,
      apex,
      ...['Mirror.L', 'Mirror.R'].map((name) => parent.getObjectByName(name)!.getObjectByName('Corner')!),
    ],
  };
}
