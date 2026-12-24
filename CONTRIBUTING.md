# Contributing to Formula 25

Use Node.js 26 LTS. Run `pnpm install --frozen-lockfile` and `pnpm run dev` from the repository root. Run `pnpm run typecheck`, `pnpm test` and `pnpm run build` before opening a pull request. The build is self-contained. Python is only needed to regenerate season data.

The game and Vite config use strict TypeScript. Use explicit `.ts` extensions for local imports and `import type` for types. Node runs the tests and race simulations directly against the same sources as Vite, so keep TypeScript syntax erasable. Run `pnpm run simulate --laps 3 --weather clearing 8` for a short race at Monaco.

For handling or contact issues, include the venue, position on the lap, assists, inputs and a repeatable driving scenario. For rendering issues, include the browser, graphics mode and cockpit frame timing. Report bugs or discuss changes in the [issue tracker](https://github.com/aravhawk/formula-25/issues).

For security issues, follow [SECURITY.md](SECURITY.md). Participants are expected to follow the [code of conduct](CODE_OF_CONDUCT.md).

Keep changes focused. Cover race rules, physics or persistence changes with a regression test when possible. Submit the lockfile for dependency changes. Leave build output, download caches and secrets out of commits. Include upstream notices, source and redistribution terms for contributed data or artwork.

## Optional data rebuild

Install Python 3 with NumPy, SciPy, requests, Pillow, rasterio, pyproj, shapely and mapbox-vector-tile in a virtual environment. Run these commands from the repository root.

```sh
python scripts/season.py
python scripts/qualifying.py
python scripts/sprints.py
python scripts/landscape.py
node scripts/outlines.mjs
```

The generators fetch from upstream services and cache downloads under `data/`. Check changed venue data and attribution before sending a pull request.
