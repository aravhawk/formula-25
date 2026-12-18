import * as T from 'three';
import type { Circuit } from '../sim/circuit.ts';
import type { InterpolatedState } from '../sim/snapshot.ts';
import { DriverFrame } from '../camera/driver.ts';
import { assemble } from '../cockpit/assembly.ts';
import { buildWorld } from '../world/road.ts';
import { field } from './field.ts';

function backdrop() {
  const sphere = new T.SphereGeometry(1200, 96, 48);
  const points = sphere.getAttribute('position'),
    colors = [];
  for (let i = 0; i < points.count; i++) {
    const h = points.getY(i) / 1200;
    const color =
      h < 0
        ? new T.Color(0x768d72)
        : new T.Color(0xe3edf1).lerp(new T.Color(0x5c9bcd), Math.min(1, Math.sqrt(h * 1.65)));
    colors.push(color.r, color.g, color.b);
  }
  sphere.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  return new T.Mesh(sphere, new T.MeshBasicMaterial({ side: T.BackSide, vertexColors: true, fog: false }));
}

export function createView(canvas: HTMLCanvasElement, track: Circuit, first: InterpolatedState) {
  const context = canvas.getContext('webgl2', {
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  if (!context) throw Error('WebGL 2 is required to drive.');
  context.pixelStorei(context.UNPACK_FLIP_Y_WEBGL, false);
  context.pixelStorei(context.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  const renderer = new T.WebGLRenderer({ canvas, context, antialias: true });
  const scene = new T.Scene(),
    driver = new DriverFrame();
  const cockpit = assemble(driver.cockpit),
    sky = backdrop();
  const sun = new T.DirectionalLight(0xfff3de, 2.23);
  sun.position.set(-26, 51, 24);
  scene.fog = new T.FogExp2(0xd6e5ea, 0.00265);
  scene.add(sky, driver, buildWorld(track), new T.HemisphereLight(0xdbefff, 0xaba298, 1.91), sun);
  const cars = field(scene, first);
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    renderer.setSize(w, h, false);
    driver.eye.aspect = w / h;
    driver.eye.updateProjectionMatrix();
  }
  resize();
  function update(s: InterpolatedState) {
    cockpit.update(s);
    cars(s);
    driver.update(s);
    sky.position.copy(driver.position);
  }
  return {
    driver,
    landmarks: cockpit.landmarks,
    resize,
    update,
    draw(s: InterpolatedState) {
      update(s);
      renderer.render(scene, driver.eye);
    },
    dispose() {
      scene.traverse((node) => {
        if (node instanceof T.Mesh) {
          node.geometry.dispose();
          node.material.map?.dispose();
          node.material.dispose();
        }
      });
      renderer.dispose();
    },
  };
}
