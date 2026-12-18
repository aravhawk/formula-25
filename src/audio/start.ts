import type { InterpolatedState } from '../sim/snapshot.ts';

// One start cue, armed by the user gesture. No continuous engine voice in M1.
export function startCue() {
  const audio = new AudioContext();
  let staged = false;
  return {
    update(s: InterpolatedState) {
      if (s.phase === 'grid') staged = true;
      if (!staged || s.phase !== 'race') return;
      staged = false;
      const pulse = audio.createOscillator(),
        level = audio.createGain();
      const now = audio.currentTime;
      pulse.frequency.value = 880;
      level.gain.setValueAtTime(0, now);
      level.gain.linearRampToValueAtTime(0.06, now + 0.01);
      level.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      pulse.connect(level).connect(audio.destination);
      pulse.start(now);
      pulse.stop(now + 0.23);
    },
    dispose() {
      void audio.close();
    },
  };
}
