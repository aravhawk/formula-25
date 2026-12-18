import type { DriverInput } from '../sim/physics.ts';

export function stick(x: number) {
  const d = Math.max(0, Math.min(1, (Math.abs(x) - 0.075) / 0.925));
  return d ? Math.sign(x) * (0.46 * d + 0.54 * d * d) : 0;
}
export function devices(signal: AbortSignal) {
  const keys = new Set<string>();
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
      keys.add(e.code);
    },
    { signal },
  );
  window.addEventListener('keyup', (e) => keys.delete(e.code), { signal });
  window.addEventListener('blur', () => keys.clear(), { signal });
  const held = (...codes: string[]) => codes.some((k) => keys.has(k));
  return (): DriverInput => {
    const pad = Array.from(navigator.getGamepads?.() ?? []).find(
      (p) => p?.connected && p.mapping === 'standard',
    );
    const button = (n: number) => pad?.buttons[n]?.value ?? 0;
    const left = held('KeyA', 'ArrowLeft'),
      right = held('KeyD', 'ArrowRight');
    const gas = held('KeyW', 'ArrowUp');
    return {
      steer: left || right ? Number(right) - Number(left) : stick(pad?.axes[0] ?? 0),
      digital: left || right,
      digitalThrottle: gas,
      throttle: gas ? 1 : button(7),
      brake: held('KeyS', 'ArrowDown', 'Space') ? 1 : button(6),
      boost: held('ShiftLeft', 'ShiftRight') || button(0) > 0.5,
      drs: held('KeyE') || button(3) > 0.5,
    };
  };
}
