import type { GrandPrix } from '../../src/sim/racing.ts';
import { clamp } from '../../src/sim/data.ts';
import type { DriverInput } from '../../src/sim/physics.ts';
// The ported reference driver is shared with the dry/wet physics qualification.
// @ts-expect-error node:test fixture is plain JavaScript
import { control } from '../../test/driver.js';
export function drive(game: GrandPrix, stress = false): DriverInput {
  const input: DriverInput = control(game, { skill: stress ? 0.9 : 1 });
  if (!stress) return input;
  const d = game.player,
    t = game.track,
    v = d.speed,
    reach = Math.max(6, v * 0.32),
    s = d.distance + reach;
  // Carry the left tyres onto the entry kerb at Rettifilo. Only the
  // requested steering changes. No teleport, contact injection or camera cue.
  if (s > 710 && s < 938) {
    const ramp = Math.min(1, (s - 710) / 90, (938 - s) / 53);
    const goal = t.at(s).line * (1 - ramp) - 6.75 * ramp;
    input.steer = clamp(
      ((goal - d.offset) / reach + (v * 0.32 * t.at(d.distance).curvature) / 5.8) /
        (0.25 + 1.4 / (1 + v * 0.12)),
      -1,
      1,
    );
  }
  return input;
}
