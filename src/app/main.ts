import { startCue } from '../audio/start.ts';
import '../ui/style.css';
import calendar from '../tracks/calendar.json';
import type { RaceEvent } from '../sim/data.ts';
import { Circuit, type CircuitData } from '../sim/circuit.ts';
import { FlyingLap, GrandPrix } from '../sim/racing.ts';
import { Simulation } from '../sim/snapshot.ts';
import { createView } from '../render/forward.ts';
import { hud } from '../ui/hud.ts';
import { devices } from './input.ts';

const events = calendar as RaceEvent[];
const element = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const menu = element('main'),
  overlay = element('aside'),
  canvas = element<HTMLCanvasElement>('canvas');
const select = element<HTMLSelectElement>('select');
const packs = import.meta.glob<CircuitData>('../tracks/[0-9][0-9].json', { import: 'default' });
const pad = (i: number) => String(i).padStart(2, '0');
for (const e of events) select.add(new Option(pad(e.round) + '   /   ' + e.name, String(e.round)));
select.value = '11';
let track: Circuit;
async function choose() {
  const event = events[select.selectedIndex];
  for (const b of menu.querySelectorAll('button')) b.disabled = true;
  try {
    const data = await packs['../tracks/' + pad(event.round) + '.json']();
    if (event !== events[select.selectedIndex]) return;
    track = new Circuit(data).bind(event);
    element('h1').textContent = event.city;
    element('#name').textContent = event.circuit;
    element('.stats').innerHTML =
      `<span>${(event.length / 1000).toFixed(3)} KM</span><span>${track.zones.length} DRS</span><span>3 LAPS</span>`;
    const svg = element<SVGElement>('svg'),
      points = track.frames.map((f) => [f.x, f.z]);
    const x = points.map((p) => p[0]),
      z = points.map((p) => p[1]);
    const l = Math.min(...x),
      t = Math.min(...z);
    svg.setAttribute(
      'viewBox',
      [l - 80, t - 80, Math.max(...x) - l + 160, Math.max(...z) - t + 160].join(' '),
    );
    svg.innerHTML = `<path d="M${points.join('L')}Z" fill="none" stroke="white" stroke-width="5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/><circle cx="${x[0]}" cy="${z[0]}" r="${(Math.max(...x) - l) * 0.019}" fill="#cefc50" stroke="#101316" stroke-width="8"/>`;
    element('figcaption').textContent = 'ROUND ' + pad(event.round) + '   /   ' + event.name.toUpperCase();
    element('#error').textContent = '';
    for (const b of menu.querySelectorAll('button')) b.disabled = false;
  } catch {
    element('#error').textContent = 'Unable to load this circuit. Choose another round.';
  }
}
select.onchange = choose;
void choose();
function start(solo: boolean) {
  const session = new AbortController(),
    { signal } = session;
  const audio = solo || !window.AudioContext ? null : startCue();
  const read = devices(signal),
    show = hud(overlay);
  const sim = new Simulation(solo ? new FlyingLap(track, track.event) : new GrandPrix(track, track.event));
  canvas.hidden = overlay.hidden = false;
  menu.hidden = true;
  let view: ReturnType<typeof createView>;
  let frame = 0,
    last = 0;
  function exit() {
    cancelAnimationFrame(frame);
    session.abort();
    audio?.dispose();
    view?.dispose();
    menu.hidden = false;
    canvas.hidden = overlay.hidden = true;
  }
  try {
    const initial = sim.advance(0, read);
    view = createView(canvas, track, initial);
    view.draw(initial);
    show(initial);
  } catch (e) {
    exit();
    element('#error').textContent = String(e);
    return;
  }
  element('#back').onclick = exit;
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') exit();
    },
    { signal },
  );
  window.addEventListener('resize', view.resize, { signal });
  document.addEventListener(
    'visibilitychange',
    () => {
      last = 0;
    },
    { signal },
  );
  function loop(now: number) {
    const s = sim.advance(last ? (now - last) / 1000 : 0, read);
    last = now;
    view.draw(s);
    show(s);
    audio?.update(s);
    if (s.phase !== 'finished') frame = requestAnimationFrame(loop);
  }
  frame = requestAnimationFrame(loop);
}
element('#race').onclick = () => start(false);
element('#solo').onclick = () => start(true);
