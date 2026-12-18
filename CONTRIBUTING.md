# Contributing to Formula 25

Use Node 24, pnpm and strict TypeScript with explicit local file extensions. Keep simulation code independent of browser time and presentation. Cover changed behaviour with a deterministic test.

Run `pnpm typecheck`, `pnpm test` and `pnpm build` before submitting changes. For handling, geometry, camera or rendering changes, run the [motion and course checks](README.md#motion-and-course-qualification). Include the circuit, station, inputs, display cadence and renderer when reporting motion issues.

Include source and redistribution notices with contributed data or artwork. Leave caches, secrets and build output out of commits. See [SECURITY.md](SECURITY.md) for security reports and the [code of conduct](CODE_OF_CONDUCT.md).
