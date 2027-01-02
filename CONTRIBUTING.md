# Contributing to Formula 25

## Setup

Use Node.js 26 LTS (see `.nvmrc`) and pnpm 11. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm run dev
```

The repository includes the season data and assets. Python is only needed to regenerate season data.

## Before opening a pull request

Run these checks locally before pushing. CI runs them on non-draft pull requests and pushes to `main`.

```sh
pnpm run typecheck
pnpm test
pnpm run build
```

`pnpm start` serves the production build on port 4173. For a short race simulation at Monaco (round 8), run `pnpm run simulate --laps 3 --weather clearing 8`.

- Keep changes focused. Cover race rules, physics or persistence changes with a regression test when possible.
- Use strict TypeScript with explicit `.ts` extensions for local imports and `import type` for types. Node runs the tests and race simulations directly against the same sources as Vite, so keep TypeScript syntax erasable.
- Commit the lockfile with dependency changes. Leave build output, download caches and secrets out of commits.
- Include upstream notices, source and redistribution terms for contributed data or artwork.

## Reporting bugs

Use the [issue tracker](https://github.com/aravhawk/formula-25/issues). For handling or contact issues, include the venue, position on the lap, assists, inputs and a repeatable driving scenario. For rendering issues, include the browser, graphics mode and cockpit frame timing.

Never report security vulnerabilities in a public issue or pull request. Follow [SECURITY.md](SECURITY.md). Participants are expected to follow the [code of conduct](CODE_OF_CONDUCT.md).

## Optional data rebuild

Install Python 3 with NumPy, SciPy, requests, Pillow, rasterio, pyproj, shapely and mapbox-vector-tile in a virtual environment. Run these commands from the repository root:

```sh
python scripts/season.py
python scripts/qualifying.py
python scripts/sprints.py
python scripts/landscape.py
node scripts/outlines.mjs
```

The generators fetch from upstream services and cache downloads under `data/`. Check changed venue data and attribution before sending a pull request.
