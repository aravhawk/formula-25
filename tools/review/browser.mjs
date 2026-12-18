import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, symlinkSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const baseline = '324fc9c32156e3ce443d56864eac0d2fff0072d6';
const root = mkdtempSync(join(tmpdir(), 'formula25-'));
const evidence = 'tools/review/evidence';
const capture = process.env.CAPTURE === '1';
const servers = [];
let browser;
async function serve(path) {
  const server = await createServer({
    root: path,
    configFile: false,
    logLevel: 'error',
    cacheDir: join(root, 'cache' + servers.length),
    server: { host: '127.0.0.1', port: 0, hmr: false },
  });
  servers.push(server);
  await server.listen();
  return server.resolvedUrls.local[0];
}
const errors = [];
async function visit(url) {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (['warning', 'error'].includes(m.type())) errors.push(m.text());
  });
  await page.goto(url);
  return page;
}
// The isolated baseline uses the real 324fc9c camera, physics and track.
// Both revisions see the very same ordered list of 120 Hz input packets.
async function run({ main, hz, tape, initial, film, round = 16 }) {
  const load = (path) => import(path);
  const base = main ? '/src/' : '/src/sim/';
  const [{ Circuit }, { FlyingLap, setupCircuit }] = await Promise.all([
    load(base + 'circuit.ts'),
    load(base + 'racing.ts'),
  ]);
  const dir = main ? '/season/' : '/src/tracks/';
  const json = async (k) => (await fetch(dir + k + '.json')).json();
  const event = (await json('calendar'))[round - 1];
  const track = setupCircuit(new Circuit(await json(String(round).padStart(2, '0'))), event);
  const game = new FlyingLap(track, event),
    live = game.player;
  if (round === 16) game.startPractice();
  const dt = 1 / hz,
    recorded = [];
  let tick = 0,
    kerbs = 0,
    minG = 0,
    peak = 0,
    render,
    advance,
    project,
    dispose;
  let cockpit, world;
  if (main) {
    const { DriverView } = await load('/src/driver-view.ts');
    const eye = new DriverView(true);
    if (film) {
      const [{ World }, { Cockpit }] = await Promise.all([load('/src/world.ts'), load('/src/cockpit.ts')]);
      document.querySelector('#garage').hidden = true;
      document.querySelector('#race').hidden = false;
      for (const n of document.querySelectorAll('#race > :not(#viewport,#cockpit)')) n.hidden = true;
      cockpit = await Cockpit.create();
      world = await World.create(document.querySelector('#viewport'), game);
      world.resize(innerWidth, innerHeight);
      cockpit.resize(innerWidth, innerHeight);
    }
    const pose = Object.create(live);
    let before;
    advance = (frame) => {
      const target = (frame * 120) / hz;
      while (tick < Math.floor(target + 1e-9)) {
        before = { distance: live.distance, offset: live.offset, heading: live.heading + live.bodyYaw };
        game.tick(1 / 120, tape[tick++]);
        sample();
      }
      const alpha = Math.max(0, target - tick);
      for (const key of ['distance', 'offset', 'heading']) {
        const v = live[key] + (key === 'heading' ? live.bodyYaw : 0),
          from = before?.[key] ?? v;
        const delta = v - from;
        pose[key] = from + alpha * (key === 'heading' ? Math.atan2(Math.sin(delta), Math.cos(delta)) : delta);
      }
      eye.update(pose, frame ? dt : 0);
    };
    render = () => cockpit.draw(pose, eye, world.render(pose, eye, false, dt), game, world);
    project = () => ({
      pitch: eye.pitch,
      roll: eye.roll,
      points: initial.map(([x, y]) => [x + eye.cellX * 1080, y + eye.cellY * 1080]),
    });
    dispose = () => world?.dispose();
  } else {
    const [{ Simulation }, { createView }, { drive }] = await Promise.all([
      load('/src/sim/snapshot.ts'),
      load('/src/render/forward.ts'),
      load('/tools/review/driver.ts'),
    ]);
    const sim = new Simulation(game);
    let state = sim.advance(0, () => ({}));
    const canvas = document.querySelector('canvas');
    const view = createView(canvas, track, state);
    const { driver, landmarks } = view;
    advance = (frame) => {
      state = sim.advance(frame ? dt : 0, () => {
        const input = tape?.[tick] ?? drive(game, round === 16);
        if (live.tyres.surfaces.includes('kerb')) kerbs++;
        if (!tape) recorded.push(input);
        tick++;
        return input;
      });
      sample();
      view.update(state);
    };
    render = () => view.draw(state);
    project = () => ({
      pitch: driver.rotation.x,
      roll: driver.rotation.z,
      points: landmarks.map((node) => {
        const v = node.getWorldPosition(node.position.clone()).project(driver.eye);
        return [(1 + v.x) * 960, (1 - v.y) * 540];
      }),
    });
    dispose = () => view.dispose();
  }
  function sample() {
    if (main && live.tyres.surfaces.includes('kerb')) kerbs++;
    minG = Math.min(minG, live.longitudinalG);
    peak = Math.max(peak, live.speed);
  }
  if (film) {
    let frame = 0;
    window.nextImage = (steps) => {
      for (let i = 0; i < steps; i++) advance(frame++);
      render();
      return live.distance;
    };
    return;
  }
  const frames = [];
  for (let i = 0; i <= 24 * hz; i++) {
    advance(i);
    if (!main && i % hz === 0) render();
    frames.push(project());
  }
  dispose();
  return { frames, recorded, kerbs, minG, peak, tick, distance: live.distance, contacts: live.contacts };
}
function measures({ frames, kerbs, minG, peak, tick, distance, contacts }) {
  assert.equal(tick, 2880);
  assert(
    kerbs > 0 && minG < -2 && peak > 65 && distance > 1000,
    'replay must brake, hit kerb and clear chicane',
  );
  const f = 540 / Math.tan((59 * Math.PI) / 360);
  let drift = 0,
    delta = 0,
    second = 0,
    horizonDelta = 0,
    horizonSecond = 0;
  const byPoint = frames[0].points.map(([x0, y0], j) => {
    const samples = frames.map(({ points, pitch, roll }) => {
      const [x, y] = points[j];
      // Intersect the world horizontal plane at infinity with this screen column.
      const horizon = 540 + (f * Math.tan(pitch)) / Math.cos(roll) + (x - 960) * Math.tan(roll);
      return [x - x0, y - y0, y - horizon];
    });
    let worst = 0;
    for (let i = 0; i < samples.length; i++) {
      const a = samples[i],
        b = samples[i - 1] ?? a,
        c = samples[i - 2];
      worst = Math.max(worst, Math.hypot(a[0], a[1]));
      delta = Math.max(delta, Math.hypot(a[0] - b[0], a[1] - b[1]));
      horizonDelta = Math.max(horizonDelta, Math.abs(a[2] - b[2]));
      if (!c) continue;
      second = Math.max(second, Math.hypot(a[0] - 2 * b[0] + c[0], a[1] - 2 * b[1] + c[1]));
      horizonSecond = Math.max(horizonSecond, Math.abs(a[2] - 2 * b[2] + c[2]));
    }
    drift = Math.max(drift, worst);
    return worst;
  });
  return {
    drift,
    delta,
    second,
    horizonDelta,
    horizonSecond,
    byPoint,
    kerbs,
    minG,
    peak,
    distance,
    contacts,
  };
}
async function film(url, main, round, tape) {
  const page = await visit(url);
  await page.evaluate(run, { main, hz: 120, round, tape, film: true });
  const dir = join(root, main ? 'main' : String(round));
  mkdirSync(dir);
  const start = { 8: 1.7, 11: 3.5, 13: 3.1, 16: 15.6 }[round];
  for (let i = 0; i < 96; i++) {
    await page.evaluate((n) => window.nextImage(n), i ? 4 : Math.round(start * 120) + 1);
    await page.screenshot({
      path: join(dir, String(i).padStart(3, '0') + '.jpg'),
      quality: 88,
      type: 'jpeg',
    });
  }
  await page.close();
}
function encode(inputs, filter, name) {
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-y',
    ...inputs.flatMap((k) => ['-framerate', '30', '-i', join(root, String(k), '%03d.jpg')]),
    '-filter_complex',
    filter,
    '-pix_fmt',
    'yuv420p',
    '-c:v',
    'libx264',
    '-crf',
    '23',
    '-movflags',
    '+faststart',
    evidence + '/' + name + '.mp4',
  ]);
}
try {
  const reference = join(root, 'reference');
  mkdirSync(reference);
  const archive = execFileSync('git', ['archive', baseline, 'src', 'public', 'index.html', 'package.json'], {
    maxBuffer: 64 * 1024 * 1024,
  });
  execFileSync('tar', ['-x', '-C', reference], { input: archive });
  symlinkSync(resolve('node_modules'), join(reference, 'node_modules'), 'dir');
  const html = join(reference, 'index.html');
  writeFileSync(
    html,
    readFileSync(html, 'utf8').replace(
      '<script type="module" src="./src/main.ts"></script>',
      '<link rel="stylesheet" href="/src/style.css"><link rel="stylesheet" href="/src/interface.css"><link rel="stylesheet" href="/src/race.css">',
    ),
  );
  const url = await serve(process.cwd()),
    before = await serve(reference);
  const args =
    process.env.GPU === '1'
      ? [
          '--enable-gpu',
          '--ignore-gpu-blocklist',
          '--use-angle=vulkan',
          '--enable-features=Vulkan',
          '--disable-vulkan-surface',
        ]
      : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  browser = await chromium.launch({ args });
  const p = await visit(url);
  await p.click('#race', { timeout: 10000 });
  await p.waitForSelector('#track:visible');
  const gpu = await p.evaluate(() => {
    const gl = document.querySelector('canvas').getContext('webgl2');
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
  });
  console.log(gpu);
  await p.keyboard.press('Escape');
  for (let round = 1; round <= 24; round++) {
    await p.selectOption('#round', String(round));
    await p.click('#solo', { timeout: 15000 });
    await p.waitForSelector('#track:visible', { timeout: 10000 });
    assert.equal(await p.locator('#place').textContent(), 'P1 / 1');
    assert.equal(await p.evaluate(() => document.querySelector('canvas').getContext('webgl2').getError()), 0);
    await p.keyboard.press('Escape');
  }
  await p.close();
  const results = [];
  let tape;
  for (const hz of [60, 120, 144]) {
    const v = await visit(url + 'tools/review/driver.html');
    const data = await v.evaluate(run, { main: false, hz, tape });
    tape ??= data.recorded;
    await v.close();
    const b = await visit(before);
    const original = await b.evaluate(run, { main: true, hz, tape, initial: data.frames[0].points });
    await b.close();
    const row = { hz, main: measures(original), v2: measures(data) };
    console.log(row);
    results.push(row);
  }
  for (const { main, v2 } of results) {
    assert(v2.drift < 1e-8 && v2.delta < 1e-8 && v2.second < 1e-8);
    assert(
      v2.drift <= main.drift + 1e-8 &&
        v2.horizonDelta <= main.horizonDelta &&
        v2.horizonSecond <= main.horizonSecond,
    );
    assert.equal(v2.contacts, 0);
  }
  if (capture) {
    for (const round of [11, 8, 13, 16])
      await film(url + 'tools/review/driver.html', false, round, round === 16 ? tape : null);
    await film(before, true, 16, tape);
    encode([11, 8, 13], '[0:v][1:v][2:v]concat=n=3:v=1:a=0,scale=800:450', 'driver');
    encode(['main', 16], '[0:v][1:v]hstack,scale=1536:432', 'comparison');
  }
  assert.deepEqual(errors, []);
  writeFileSync(evidence + '/motion.json', JSON.stringify({ baseline, gpu, results }, null, 2) + '\n');
} finally {
  if (errors.length) console.error(errors.slice(0, 5));
  await browser?.close();
  for (const server of servers) await server.close();
  rmSync(root, { recursive: true, force: true });
}
