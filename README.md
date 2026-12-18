# Formula 25 · v2

Milestone 1 is a cockpit-only WebGL 2 build. Choose one of the 24 rounds, then start a three-lap race from P10 against 19 rivals or take a solo flying lap. Spielberg is the initial selection.

| Action | Keyboard | Standard gamepad / DualSense |
| --- | --- | --- |
| Turn | A / D or arrows | Left stick |
| Accelerate | W or up | R2 |
| Brake | S, down or space | L2 |
| Deploy ERS | Hold Shift | Cross |
| Open DRS when eligible | Hold E | Triangle |
| Return to selection | Esc or Exit | |

The gearbox and race start are automatic. Hold throttle through the five lights. The only audio in this milestone is a brief start cue. Mirrors, hands, cars, and surroundings use geometric placeholders.

## Development

Use Node 24 and the pinned pnpm version.

```sh
pnpm install --frozen-lockfile
pnpm dev
pnpm typecheck
pnpm test
pnpm build
pnpm start
```

The Vite build serves static files from `dist`. No account, backend or environment variables are needed.

## Motion and course qualification

Use a clone containing the baseline commit `324fc9c32156e3ce443d56864eac0d2fff0072d6`. The harness creates and removes an isolated Git archive of that revision under the temporary directory. It does not switch branches. Install the matching Playwright Chromium once if missing.

```sh
pnpm exec playwright install chromium
pnpm test:stability
GPU=1 CAPTURE=1 pnpm test:stability
```

The default run uses SwiftShader. GPU=1 requests ANGLE Vulkan. Check the recorded renderer string before interpreting results. CAPTURE=1 needs FFmpeg with libx264. It regenerates two short silent clips. The GPU comparison renders both versions with their own renderer. It uses the same ordered pedal and steering inputs, so different geometry and handling can produce slightly different trajectories.

- [Driver sequence](tools/review/evidence/driver.mp4) shows Spielberg, Monaco and Spa in order.
- [Monza comparison](tools/review/evidence/comparison.mp4) shows main on the left and v2 on the right.
- [Motion measurements](tools/review/evidence/motion.json) report 1080p-equivalent pixels. [Continuity](tools/review/evidence/continuity.json) and [per-channel differences](tools/review/evidence/channels.json) cover the simulation. [Circuit results](tools/review/evidence/circuits.json) include each lap and its three splits.

A 24 s replay starts at rest in Monza, accelerates, brakes and puts the left tyres over the entry kerb into Rettifilo. The browser projects the wheel pivot, halo apex and both outside mirror corners at every simulated presentation time. It also measures their vertical separation from the mathematical horizon at the same screen column. A first difference measures displacement in one frame. A second difference measures the change in displacement between neighbours. These are simulated cadences, not a claim about display FPS.

Main's GPU cockpit applies the same intentional 2D head offset to the whole layer. The baseline uses that measured offset at the same four screen columns, in addition to measuring its camera pitch and roll. Its displacement includes intentional movement. A separate test checks both sides of each simulation boundary, interior samples, shortest-arc orientations and the continuous fields of all cars. Step events use the presentation timestamp.

## Architecture

- `src/sim` owns the four-substep contact model, race decisions, collision response and timing. A 120 Hz accumulator accepts at most 50 ms per call. The two immutable snapshots share no live wheel buffers. Only the interpolated state crosses into the view, HUD and sound. Rival trajectories use the traffic model. Their thermal, suspension and power telemetry follows those trajectories. Pressure is an ideal-gas estimate.
- `src/tracks` supplies one lazy JSON pack per round. The periodic cubic spline in `src/sim/circuit.ts` is parameterised by 3D arc length. Elevation is the second coordinate. The horizontal tangent defines the right axis through inflections. Camber supplies the cross slope. The same samples feed contacts, walls, lane markings and the road batches in `src/world`. The pack controls the pit apron, staggered grid, sensors, sectors and streaming intervals. Profiles, widths, pit geometry and banking are estimates. Suzuka has a raised bridge deck. Opposing Baku lanes are locally separated to clear both rails.
- `src/camera` attaches Eye and Cockpit to DriverFrame. Both child transforms are identity. The fixed lens is 59° vertical. Exact critically damped steps bound side, longitudinal and vertical movement to 34, 35 and 20 mm. Additional pitch, roll and look-in are limited to 0.012, 0.009 and 0.053 rad. No periodic camera terms are present.
- `src/render/forward.ts` owns the MSAA draw and lifecycle. The next renderer can retain previous and current presented transforms at this boundary for motion vectors. The driver transform is evaluated once per presentation. World-space wheel hubs and suspension remain independent. The pack chunk intervals are available for later streaming.
- `src/cockpit/assembly.ts` specifies metre-scale attachment frames, +Y up and −Z forward. Monocoque, Halo, Mirror.L and Mirror.R are children of Cockpit. Each mirror has an outer Corner marker. HaloApex is on the upper hoop. SteeringPivot is the wheel centre and rotates only about local Z with the rack. Glove.L and Glove.R attach there. The sleeves reach from the moving cuffs to fixed elbow points. Replacement meshes can use these anchors without inheriting the running gear transform.

## Data

The calendar, measured racing lines, elevation, qualifying data and reference traces come from the project's 2025 data based on [OpenF1](https://openf1.org/), [Jolpica](https://api.jolpi.ca/ergast/f1/2025.json) and [Tomislav Bacinger's circuit maps](https://github.com/bacinger/f1-circuits). See the [map licence](public/licenses/bacinger-MIT.txt), [DRS estimates](scripts/drs.md), [Three.js notice](public/licenses/three-MIT.txt) and [project licence](LICENSE).
