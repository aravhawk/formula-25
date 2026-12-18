import { comparison, status } from './telemetry.ts';
import { formatTime } from '../sim/data.ts';
import type { InterpolatedState } from '../sim/snapshot.ts';

export function hud(root: HTMLElement) {
  root.innerHTML = `<div class="timing"><span id="place"></span><span id="lap"></span><span id="sector"></span><time></time></div>
 <button id="back">Exit <kbd>Esc</kbd></button>
 <div class="dash"><b id="speed"></b> KM/H <strong id="gear"></strong> <span id="rpm"></span> RPM <em id="drs"></em> <span id="ers"></span></div>
 <div id="signal"></div>`;
  const element = (key: string) => root.querySelector<HTMLElement>(key)!;
  const [place, lap, sector, clock, speed, gear, rpm, drs, ers, message] = [
    '#place',
    '#lap',
    '#sector',
    'time',
    '#speed',
    '#gear',
    '#rpm',
    '#drs',
    '#ers',
    '#signal',
  ].map(element);
  return (s: InterpolatedState) => {
    const p = s.player;
    place.textContent = 'P' + p.rank + ' / ' + s.cars.length;
    lap.textContent = 'LAP ' + Math.min(s.laps, p.completed + 1) + ' / ' + s.laps;
    sector.textContent = 'S' + p.sector;
    clock.textContent = formatTime(p.finishTime != null ? p.lastLap : p.lapTime);
    speed.textContent = String(Math.round(p.speed * 3.6));
    gear.textContent = String(p.gear);
    rpm.textContent = String(Math.round(p.rpm));
    drs.textContent = p.drs ? 'DRS ON' : 'DRS';
    drs.classList.toggle('ready', p.drs || s.drsReady);
    ers.textContent = 'ERS ' + Math.round(100 * p.charge) + '%';
    const text =
      s.phase === 'grid'
        ? '●'.repeat(s.lights) + '○'.repeat(5 - s.lights)
        : s.phase === 'finished'
          ? 'FINISH   /   P' +
            p.rank +
            '   ' +
            formatTime(p.finishTime) +
            (s.target ? '  ' + comparison(s) : '')
          : status(s);
    if (message.textContent !== text) message.textContent = text;
    message.className = s.phase === 'grid' ? 'lights' : s.flag;
  };
}
