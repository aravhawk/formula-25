import type { InterpolatedState } from '../sim/snapshot.ts';

export function status(state: InterpolatedState) {
  if (state.flag === 'yellow') return 'YELLOW';
  if (state.player.clutchHeld) return 'CLUTCH';
  if (state.invalid) return 'Lap invalid';
  return state.flag.toUpperCase();
}
export function comparison(state: InterpolatedState, digits = 3) {
  const { player: p, target } = state;
  if (state.invalid) return 'Lap invalid';
  if (!target || !p.lastLap) return 'BB ' + p.bias + '%';
  const delta = p.lastLap - target;
  return 'P1 ' + (delta < 0 ? '−' : '+') + Math.abs(delta).toFixed(digits);
}
