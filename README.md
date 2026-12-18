# Formula 25

Race Max Verstappen’s No. 1 Oracle Red Bull Racing RB21 on all 24 circuits of the 2025 Formula 1 calendar. Drive from the cockpit in changing weather, fight 19 rivals across a championship with six Sprints, or beat your ghost and review the lap on telemetry.

![Formula 25 garage artwork](public/assets/paddock-day.webp)

## Run locally

Install Node.js 24 LTS and pnpm 11. The circuits, textures and fonts ship with the repository.

```sh
git clone https://github.com/aravhawk/formula-25.git
cd formula-25
pnpm install --frozen-lockfile
pnpm run dev
```

Open the local URL printed by Vite. Choose **First drive** to learn the controls or **Start race** to line up on the grid. The game loads its assets over HTTP.

## Deploy to Vercel

Import the GitHub repository as a new Vercel project. Use the repository root, the **Vite** preset and Node.js **24.x**. The included configuration runs `pnpm install --frozen-lockfile`, builds with `pnpm run build` and serves `dist`. The app needs no API keys, server database or environment variables. Use the same production domain across releases so players keep access to their browser saves. The canonical link, the Open Graph and Twitter card tags and the JSON-LD in `index.html`, plus `public/robots.txt` and `public/sitemap.xml`, name `https://formula.aravhawk.com`. If you deploy under another domain, replace it in those files and in `test/metadata.test.js`. The 1200 by 630 share image is `public/og-image.jpg`, and its source is `scripts/og-image.html`. The apple-touch-icon and favicon are built from `scripts/icons.html` and `scripts/favicon-ico.mjs`. The game has one page and one language, so the sitemap lists one URL and there is no hreflang.

## Autosave and recovery

Choose **Resume race** in the garage to continue on the same device, browser profile and site. Single races, qualifying, Sprints, time trials, first drive and championship sessions share one slot. Personal bests and championship scores are stored separately. Choose **Discard save** to clear the slot. Starting another drive asks before replacing it. **Save and return to garage** keeps the session. Resuming it in another tab transfers saving to that tab.

While driving, the game requests an IndexedDB checkpoint every half second. It records all cars, track positions, speeds, gearing, tyre and suspension state, damage, pit progress, lap and sector clocks, race order, assists and practice prompts. It also records the cockpit view state and available tyre marks. Pause, page hide and exit request an immediate save with a synchronous local-storage backup. On return, the race clock continues from the saved time.

Sudden power loss can recover only the last committed checkpoint. A busy disk, browser eviction, private browsing or clearing site data can reduce or erase recovery. If the browser refuses writes, the cockpit displays a warning. Saves stay on the device. A Vercel preview URL and the production domain have separate storage.

## Driving

**First drive** teaches throttle, steering, braking and ERS in a solo session. For a race, the default is three laps at Melbourne. Hold the throttle on the grid, watch the five lights and brake for traffic as you approach Turn 1. For a wet night race, choose Singapore and Heavy rain. For a tyre strategy challenge, try Clearing over half distance.

### Driver settings

Choose a driving preset in **Settings**. Adjusting an individual control can change the selection to Custom.

| Preset | Steering and pedals | Gearbox and launch | Racing line |
| --- | --- | --- | --- |
| Guided | Steering assist, corner braking assist, ABS, full traction control | Automatic | On |
| Sport (default) | Steering assist, ABS, medium traction control | Automatic | On |
| Simulation | Direct steering, driver controls all braking and traction | Manual gears and clutch start | Off |

Guided still leaves you responsible for traffic, the throttle and steering. On a keyboard, use short taps at speed and hold through tight corners. Steering assistance fades when you release the keys. With assists off, brake firmly in a straight line, ease the pedal as the car slows and wind the steering off as you add power. Overloading the front tyres can lock them and leave flat spots. Too much power in a low gear can spin the rear wheels. Short-shift and squeeze the throttle more gradually on a wet exit.

With **Clutch** starts, hold the clutch to arm the lights and feed in throttle. Aim for about 9,500 rpm. A digital pedal holds launch revs for you. Release the clutch when all five lights go out. Releasing under power during the lights adds five seconds. The same button operates DRS once the clutch is released.

All views stay in the cockpit. The **Field of view** setting changes the vertical lens angle (53°, 59° or 66°). Head motion follows load transfer, suspension travel and turn-in. Device reduced-motion preferences take precedence. Choose a solid halo pillar for the full frame or the translucent centre for better visibility on one screen.

### Controls

| Action | Keyboard | Xbox / PlayStation |
| --- | --- | --- |
| Throttle, brake, steer | W, S, A / D or arrows | RT / R2, LT / L2, left stick |
| ERS overtake | Hold Shift | Hold A / ✕ |
| Start clutch or DRS | Hold Space | Hold B / ○ |
| Shift down, up | Q, E | LB / L1, RB / R1 |
| More rear, more front brake bias | Comma, period | D-pad left cycles bias outside time trials |
| Call or cancel pit stop, cycle next tyres | B, T | X / □, Y / △ |
| Reverse or first at a standstill | R | D-pad down |
| Racing line, cycle HUD | L, V | D-pad up, right |
| Cycle steering wheel display | M | Press left stick |
| Magnify both mirrors | Hold C | Hold right stick |
| Restart time trial | Y | D-pad left |
| Show control guide, pause | H, Esc | View / Create, Menu / Options |
| Fullscreen | F | Open Settings |

Using a paddle switches to manual shifting. Restore automatic shifting from pause. To navigate menus use the arrows, Enter and Esc or the controller. In the garage Q and E switch screens. Open Controls for input diagrams and wheel assignments.

**Touch.** Slide across the steering arrows to turn, including through centre without lifting. A tap gives full pedal pressure. Slide up to ease off, then back down to press harder. Hold Clutch with your left thumb for a manual start. Manual gears add shift buttons. Tap the steering wheel display to change its page. Hold the mirror button to check behind. Pit calls, tyres, bias and reverse are available from pause.

**Controllers.** Pair by Bluetooth or USB and press a button in the game. Vibration has Strong, Standard, Light and Off settings. Effects include engine load, shifts, braking, slides, kerbs and impacts. Trigger support depends on the controller, operating system and browser. For DualSense adaptive triggers in a browser with WebHID, choose **Settings → Controller → Connect**, select the controller and use **Test triggers**. Brake resistance rises under load and pulses on lock-up. Throttle feedback includes wheelspin, shifts and the limiter.

**Wheel and pedals.** If your hardware appears through the browser’s [Gamepad API](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/getGamepads), open **Settings → Wheel & pedals**. Press a button on each unit and fully cycle both pedals before recording the centre. Follow the prompts with a mouse or keyboard. Each side of the rim has a separate endpoint. For a match to the cockpit animation, record 110° either side of centre and turn steering assist off. This also gives you a fixed steering ratio at every speed.

Check the live steering, throttle and brake bars. Select a function, then press a paddle or button to assign it. The game recognises inverted, shared and separate pedal axes, including pedals on a second device. Save the calibration, then use **Controls → Wheel** to review the bindings. Calibration stays in this browser. Disconnecting the wheel or pedals pauses the race. Browser support varies and the game does not send steering force feedback to the wheel.

### Audio

Open **Audio mix** in Settings or from pause. Change the master level, engine and gearbox, rivals, road and weather or menu sounds. Use the sliders, arrow keys or D-pad. **Preview** in the garage simulates a pass using the selected circuit’s recorded speeds. Once you have driven for a few seconds, Preview from pause plays back up to eight seconds of your own drive without advancing the race. Levels are saved as you change them.

The onboard audio is synthesised. An AudioWorklet generates six firing events per two crank revolutions, turbo spool, wastegate release and electric drive or regeneration. Intake and exhaust pressure loops provide additional texture and take over if the worklet cannot load. Listen for the rev blip on downshifts, the turbo when you lift, spray and tyre scrub, a rival drawing alongside and the sound reflecting back from the Monaco tunnel walls.

### Reading the cockpit

- The wheel cycles between driving data, four tyre readings and strategy. The three HUD levels are Full, Compact and Wheel only. The last leaves the wheel, start lights, radio and touch controls available.
- The map marks your car with a red arrow, rivals in team colours, sector lines in yellow and dry DRS zones in green. Side arrows turn yellow as a rival closes and red when you overlap. Hold the mirror control to see the gap behind.
- The coloured line and braking cue account for the car setup, fuel, track conditions, tyre wear, damage and dirty air. Leave space around slower cars. Pause for four tyre and brake temperatures, remaining tyre life, wing condition, fuel, charge, sector times and pit advice.
- Braking and lifting recover energy. Use ERS on exits and straights. The simulation allows 4 MJ of deployment and 2 MJ of recovery per lap, with a 120 kW motor. In a dry race, cross the [detection point](scripts/drs.md) within one second of the car ahead to earn DRS from lap two. A single reading can unlock two straights. Watch the wheel for the distance to activation and listen for the tone, then hold DRS. Braking closes the flap. Flying laps allow free use in dry zones.
- A yellow signal warns of a slow car ahead. Leave room and slow down. Green marks a clear track. A blue signal asks you to let a faster car lap you. Repeated unexcused cuts add five seconds on the fourth infringement and every third one thereafter.

### Race weekend and strategy

Choose a **Single race** or a saved **Championship**. Pick one lap, three laps, half distance or full distance. Rivals have Club, Race and Expert pace settings. The six Sprint weekends have separate grids and scores. Championship ties use countback on Grand Prix results.

Use the recorded grid or select **Qualify**. The fastest simulated rival sets the P1 target. The wheel and HUD compare your time with that target at the same point on the circuit. A negative gap means you are ahead. Check your three sector gaps after the lap and choose **Another lap** to try again. Your best valid attempt in that session sets your grid position. With no valid time you can retry or start at the back.

**Car setup** lets you choose starting tyres, front brake bias and a low-drag, balanced or high-downforce wing. Qualifying uses soft tyres in the dry and the recommended treaded tyre in rain. Your selected race tyres are kept for the grid.

- Soft, medium and hard slicks trade peak grip for longevity. Use intermediates in light rain and full wets in heavy rain. In Clearing, the rain eases, the racing line dries first and the edges stay slippery longer. The engineer estimates when slicks will be faster. DRS returns when the track dries.
- Select the next compound, then call the pit before the entry. A late call rolls to the next lap when possible. Entry, the 80 km/h limiter, tyre changes, wing repairs and release into traffic are automatic. Manual shifting resumes after service. The suggested window changes with tyre wear, damage, weather and the compound selected for the next stint.
- Full Grands Prix require a compound change if you run only slicks. Full Monaco races also require two stops. The game adds 30 seconds at classification for an unmet strategy requirement.
- Open **Race timing** from pause or the results. Compare gaps to the leader, intervals to the car ahead, places gained, tyre age in laps, stops and best times. Select any driver for their lap history, then a lap to compare sectors. Purple marks the fastest lap in the field. A cut lap still counts toward race distance but cannot set the fastest time.

### Time trial and replay

**Time trial** starts on a flying lap. Keep at least one tyre on track, avoid the barriers and stay in forward gear. Your fastest clean lap at each circuit in each weather setting becomes a local ghost. The delta compares the same point on the road. Tyres, setup and assists share that record.

Open **Instant replay** or **Lap replay** from pause or **Watch replay** after a finish. The rolling buffer holds 20 seconds of racing or up to four minutes in qualifying and time trials. It starts fresh after reloading a save. Space plays or pauses, left and right jump one second, Shift with an arrow steps one frame, and Esc returns. The speed button cycles 1×, ½× and ¼×.

Open **Telemetry** with T, X / □ or the graph button. Drag through the trace to examine speed, throttle, brake and sector transitions. The blue speed trace compares the same distance on the P1 target lap in qualifying or your previous best in time trial. Replaying leaves the live race and its clock untouched.

## Build and test the source

Use Node.js 24 LTS and pnpm 11. Run these commands in the source directory.

    pnpm install --frozen-lockfile
    pnpm run typecheck
    pnpm test
    pnpm run build
    pnpm start

The production preview listens on port 4173. The build in `dist` can also be served with `python3 -m http.server 8080 --directory dist`. The build writes `sw.js`, which caches every file for offline play.

Run `pnpm run simulate` for full-length races at all 24 circuits. The reference driver uses DRS and ERS. Add `--passive` to leave both off. For a shorter run, `pnpm run simulate --laps 3 --weather clearing 8 18 21` checks three rounds as the track dries. The script runs the simulation without graphics or browser saves and checks classification and sector timing for the whole field.

## Data and simulation

### Circuits and opponents

The racing line, elevation, sector splits and observed DRS usage follow 2025 OpenF1 sessions. Baku and Las Vegas use practice data. The recorded lines are aligned to geographic circuit maps, with the driven path taking precedence where the layout diverges. The pace model uses the recorded speed trace, curvature, elevation and an estimate of available grip. Qualifying preserves recorded rival gaps relative to the fastest time and scales the field to weather, difficulty and the simulated car. Calendar, grid and qualifying data come from Jolpica. Miami’s qualifying times use OpenF1’s Q1–Q3 session results because Jolpica omits those times. [OpenF1](https://openf1.org/) · [Jolpica](https://api.jolpi.ca/ergast/f1/2025.json)

Each venue has a terrain grid, a georeferenced 2025 Sentinel-2 mosaic and nearby OpenStreetMap building footprints. Building heights depend on map coverage. Road widths, roofs, facades, grandstands and kerbs are reconstructed. [Geographic data and imagery credits](public/licenses/landscape.txt)

The original trackside models draw on architectural references for the [Austin observation tower](https://www.mirorivera.com/observation-tower), [Las Vegas Sphere](https://www.severud.com/icons/sphere/) and [Yas Marina hotel](https://www.dewan-architects.com/projects/w-abu-dhabi-yas-island/).

### RB21 and race rules

The 120 Hz simulation resolves braking, traction and cornering at four contact patches, with four tyre-force substeps per tick. Gear spacing follows measured engine RPM and road speed. Each wheel samples surface grip, water, rolling resistance, heat and wear. Tyre slip and load transfer share a friction budget between cornering and longitudinal force. Engine speed follows both driven wheels. Fuel burn changes mass, while wing settings, DRS, slipstream and wake affect drag and downforce. Swept contact checks account for the chassis angle at the rails. Impacts affect aero efficiency and pit service time. Vehicle forces, battery capacity, pit paths and opponent behavior are gameplay approximations. [RB21 reference specifications](https://global.honda/en/F1/machine/2025_RedBullRB21/)

The steering model uses Ackermann geometry. The inside front wheel takes a tighter angle, and each wheel turns at its own speed. Lock-ups can make flat spots that vibrate through the suspension until the next tyre change. The setup approximates the car using public specifications and racing data. [2025 technical regulations](https://www.fia.com/system/files/documents/fia_2025_formula_1_technical_regulations_-_issue_02_-_2025-02-26.pdf) · [Brembo braking data](https://www.brembo.com/en/motorsport/formula1/2025-numbers)

The player car has the detailed physics model. AI cars follow a speed and lane model with braking, slipstream, overtaking, flag and pit decisions. Race rules are simplified. The simulation uses a shared pit layout, an automatic fuel reserve and a weather timeline scaled to event length.

### Graphics

WebGL 2 draws the cockpit and track from the same driver eye point. The wheel, gloves and paddles rotate together. Each forearm follows its wrist while its elbow stays beside the seat. Press **M** to cycle OLED pages. The two mirrors use outward crops of one live rear capture. The lightweight Canvas view still works when WebGL 2 is unavailable.

Auto selects Mobile / Low on coarse pointers and software renderers, or High on other devices. Every tier adapts resolution to measured frame time. The Graphics settings can override Auto.

| Quality | Pixel budget | Sun map | Local paint probe | HDR AA |
| --- | ---: | ---: | ---: | --- |
| Mobile / Low | 1.6 MP | Off | Off | Off |
| Medium | 2.5 MP | 1024 | Off | Temporal |
| High | 4.2 MP | 2048 | 64 | Temporal |
| Ultra | 8.3 MP | 3840 | 128 | Temporal + 2× MSAA |
| Extreme | 14.7 MP | 3840 | 256 | Temporal + 4× MSAA |

Hardware support limits HDR and multisampling. Night and heavy rain omit direct sun shadows. The software renderer caps Low at 285,000 pixels. High-refresh displays cap Medium and High at 2.5 MP.

### Rebuild the models and textures

The game ships the generated files. To regenerate them, use Blender 4.5 LTS with its bundled glTF exporter, NumPy and a system `libwebp`. Run from the checkout root.

    blender -b --python-exit-code 1 -P tools/blender/garage.py
    blender -b --python-exit-code 1 -P tools/blender/bake.py

The generator uses metres, Y up and negative Z forward. The driver, rival and circuit GLBs use Draco compression. Three adds the liveries, moving parts and telemetry at runtime. The bake selects OptiX, CUDA or CPU in that order. Cycles bakes occlusion from a periodic weave. Its height field supplies slopes and curvature. The WebP channels store linear data, including seeded radial brake wear.

The small pnpm patch removes the second copy of WebGPU global declarations imported by the Three loader types. TypeScript 7 supplies these through the DOM library. Declaration checking stays enabled.

### Check the production renderer

    pnpm exec playwright install chromium
    pnpm build
    F25_BENCH=1 node scripts/showcase.mjs

The script starts a local Vite preview and drives a standing start, a dry corner at Spa and a wet start in Austria using the reference driver. It checks WebGL 2, browser errors and worklet output. It saves JPEGs in `/tmp/f25-verify` by default. Pass `grid`, `corner` or `rain` to capture one scene. Set `F25_OUT` for a different directory, `F25_SIZE=3840x2160` for 4K or `F25_QUALITY=extreme` for Extreme. On a working Linux Vulkan stack use `F25_VULKAN=1` and check the reported GPU. The optional benchmark warms up 60 frames and times 240 more at the browser's presentation cadence.

[Menu](docs/screenshots/menu.jpg) · [Starting grid](docs/screenshots/grid.jpg) · [Spa](docs/screenshots/corner.jpg) · [Rain](docs/screenshots/rain.jpg)

## Project layout

| Directory | Contents |
| --- | --- |
| `src/` | Strict TypeScript for the simulation, rendering, input and menus |
| `public/season/` | Event grids, circuits, reference laps and mapped buildings |
| `public/assets/` | Cockpit and garage artwork, flags, fonts, textures and environment maps |
| `scripts/` | Optional data generation and local release launchers |
| `test/` | Regression tests and the reference driver |

## Contributing and license

See [CONTRIBUTING.md](CONTRIBUTING.md) for development and bug reporting. Project code uses the [MIT license](LICENSE). Fonts, maps, datasets and third-party assets have their own [notices](public/licenses), including [circuit-specific imagery credits](public/licenses/landscape.txt). See also the [flag-icons license](public/assets/flags/LICENSE.txt), [Saira license](public/assets/saira-OFL.txt) and [garage artwork notes and generation prompts](scripts/artwork.md).

Formula 25 is an independent fan project. Formula 1, team and driver marks belong to their respective owners.
