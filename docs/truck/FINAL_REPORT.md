# Truck Optimization: final report

Branch `claude/laughing-mayer-l6uhqb`. Left unmerged for the repository owner. **Nothing in this report is a real-world validation.** The model has never been compared with measured fuel data from the user's truck. No iPad or phone testing happened. Every example uses synthetic terrain.

## 1. What was delivered

A separate **Truck fuel** page (button in the route-panel header, loaded on demand as its own chunk) with:

- six primary metrics: current MPG, trip MPG, trip fuel, fuel remaining, trip fuel cost, terrain impact, plus one small quality indicator and an "Estimated" label
- one cruising-speed slider (default range 55–75 mph, 1 mph steps, normal speed 70) with MPG, cost and time deltas and one plain-language sentence
- four ordinary settings: weight, typical MPG (historical evidence only), normal cruising speed, diesel price (no default price)
- collapsed sections: speed comparison (table plus uPlot chart, MPG/cost/time toggle, best-by mode, optional time value), Advanced settings, Diagnostics (hp, gal/h, rpm, gear, forces, data quality)
- tracked-trip fuel (opt-in), using the position the existing GPS controller already writes (no second watcher)

The page uses the real engine (terrain, physics, drivetrain, simulator, optimizer, worker). There is no mock data. Switching to and from the page never reloads or unmounts the map, route, GPS, caches or trip estimates; the page is an overlay that is hidden when closed.

## 2. Branch and commit IDs

| Phase | Commit |
|---|---|
| T01 baseline, integration map, research | `f5058e0` |
| T02 elevation and grade quality | `6cd3de9` |
| T03 core physics and calibration | `b9798d4` (WIP checkpoint `5bd398d`) |
| T04 engine, transmission, vehicle dynamics | `e658cdf` (checkpoint `fcdb5df`) |
| T05 live prediction and trip tracking | `8b94867` (checkpoint `ff3e6f9`) |
| T06 route simulation | `6ce25df` (checkpoint `d7eef76`) |
| T07 speed optimization, cache, worker | `9c43e23` |
| T08 minimal UI | `1b1d783` |
| T09 integration, report | this commit |

Phases T01–T05 ran under `scripts/run-truck-phases.sh`. That background runner was killed repeatedly (the container went idle or was recycled), so T06–T09 were done in an interactive session instead. The WIP checkpoints are the commits made when the runner died.

## 3. Files changed

65 files, about 6,500 lines added since the runner commit `29ddfea`; only three existing app files were touched.

- Existing files edited: `src/main.ts` (lazy import and tracked-trip resume), `src/ui/routePanel.ts` (optional `openTruck` button), `README.md`, `CHANGELOG.md`.
- New, all under `src/truck/`: `terrain/` (T02), `physics/` (T03–T04), `live/`, `state/` (T05, T08), `simulation/` (T06–T07), `worker/` (T07), `ui/` (T08), `config.ts`; plus `src/styles/truck.css`.
- Tests: `tests/unit/truck/` (config, terrain, physics, drivetrain, tracking, live controller, simulation, optimizer, ui, examples) and `tests/e2e/truck.spec.ts`.
- Docs: `docs/truck/` (SPEC, INTEGRATION, ASSUMPTIONS, NOTES, PROGRESS, RUN_REPORT, this report, `generated/EXAMPLES.md`) and `docs/DECISIONS.md`.

## 4. Architecture

```
GPS controller (existing) ──► app store (position, progress, profile, routes)
                                   │
        terrainFromProfile ──► TruckTerrain (25 m grid, grades as fractions, quality flags)   [terrain/]
                                   │
        TruckProfile + Drivetrain ─► stepVehicle / evaluateFuel                               [physics/]
                                   │
        simulateRoute (carried speed + gear, sub-steps ≤ 0.5 s)                               [simulation/]
                                   │
        computeScenarios (LRU cache, only missing speeds) ◄─ SimulationClient ◄─ Web Worker  [worker/]
                                   │
        evaluateScenarios / financials (pure; price changes never re-run physics)
                                   │
        forecast.ts → page.ts → six metrics, slider, collapsed panels                         [ui/]
live path: updateLive (≈1 Hz, only while the page is open or tracking) → tripTracker → truckStore
```

One physics model serves both the live estimate and the route simulation. Pure logic has unit tests; network and canvas dependencies are injectable. Cancellation terminates the worker and a version number drops stale results; a main-thread fallback exists when Workers are unavailable.

## 5. Sources, calibration and assumptions

Full tables are in `docs/truck/ASSUMPTIONS.md`. Summary:

- **No public DD15 fuel map, torque curve or per-gear DT12 ratios were found** (5 web requests, T01). The spec's priors are used and are **unverified engineering estimates**: Crr 0.0055, CdA 5.5 m² (consistent with EPA GEM high-roof sleeper bin IV, 5.40), drivetrain efficiency 0.95, auxiliary load 4 kW, idle 0.7 gal/h, diesel 135 MJ/gal, air density 1.225 kg/m³ (no altitude correction).
- **Calibration choice:** the user's 8 MPG over 7,000 miles is stored as historical evidence only. It is never treated as a flat-road reference and fits nothing by default. An opt-in Advanced toggle calibrates road load to a stated steady (speed, MPG, mass); that mode reproduces 8 MPG at 70 mph on level road by construction (tested), and says nothing about accuracy elsewhere.
- **Fuel model:** Willans line (idle term plus power over efficiency) with a small RPM penalty; fuel is integrated as a rate, never averaged from MPG. Coasting burns idle fuel unless drivetrain engagement is known.
- No wind, weather, traffic, road-surface or engine-temperature effects. No stops or launches are simulated: the truck starts at cruising speed.

## 6. Drivetrain assumptions

- The only measured data are the user's RPM observations. Effective overall ratios of about 2.15 (12th) and 2.72 (11th) reproduce them within about 10 rpm. The 75 mph / 12th observation (1,300 rpm) conflicts with a fixed ratio (the model predicts about 1,389) and is excluded.
- **Gears 10 down to 1 are approximate** (step factors between neighbouring gears), not DT12 data. A reduced-fidelity flag is raised when the fallback is used.
- The torque curve is an approximate shape through 455 hp / 1,650 lb-ft. Gear choice has hysteresis, dwell time and a 1 s torque interrupt per shift. There is no regenerative braking, and downhill braking demand is reported with no claim of safe descent.
- No traction limit is modelled: a 40 % grade is a slow power-limited crawl in this model, not a stall.

## 7. Gradient fixes (T02)

The existing chart pipeline already used a median of pairwise slopes over 500 m and a spike repair, so the old 25/37/72 % grade artefacts were not reproducible there. The truck path adds its own `TruckTerrain`:

- fixed 25 m resampling from raw elevation, de-duplication, spike repair that never clamps, and three grade windows (75 m responsive, 175 m fuel, 400 m sustained), all as fractions
- per-sample quality (reliable, estimated, low, unavailable); unavailable grades are **never treated as flat**
- tolerances tested: endpoint elevation within 0.5 m, total climb within 10 %, a 6 % climb recovered within 5.5–6.5 %

Known residual risk: an unreversed DEM step (tile seam) or a long bridge or tunnel can bias grade by a few percent, and no filter can repair that. The existing chart code was not changed.

## 8. Model equations

- Road load: `F = Crr·m·g·cosθ + ½·ρ·CdA·v² + m·g·sinθ + m_eff·a`, with `θ = atan(grade)` and `m_eff = m(1 + rotating-mass fraction)`.
- Wheel power `P = F·v`; engine power `P_eng = P/η_drivetrain + P_aux`, capped by the torque curve (`P = T·ω`, `hp = lb-ft·rpm/5252`).
- Fuel power `F_fuel = F0 + P_eng·rpmFactor/slope` (Willans); gallons per hour `= F_fuel·3600/J_per_gal`; `MPG = mph / (gal/h)`.
- Engine speed: wheel rpm `= mph × revolutions per mile / 60`, engine rpm `= wheel rpm × effective ratio`.
- Terrain impact `= fuel(actual terrain) − fuel(flat road, same distance, speed, start and end conditions)`.
- Savings: `fuelSaved = reference − selected`; `moneySaved = fuelSaved × dieselPrice`; `savingsPerExtraHour = moneySaved / extraHours` (reported only when the selected run is at least 60 s slower); `balancedCost = fuelCost + hours × timeValue`.

## 9. Bug found and fixed along the way

The T06 simulator exposed a T04 gear-chooser bug: when demand exceeded every gear (hard acceleration) it re-picked the strongest gear each step, and each shift interrupts torque, so a truck accelerating on flat road stalled at about 19 m/s. Fixed in `chooseGear` (hold the current in-window gear until its dwell elapses or it delivers under 90 % of the best force). The T08 e2e run exposed a UI bug: a forecast that stopped early was shown as if it covered the whole route. Incomplete forecasts now show dashes and a message.

## 10. Test and build results

- `npm run check` (lint, typecheck, unit tests, build): **passes**: 49 test files, 392 tests, 0 lint errors. One `NATIVE_IGNORE_WARNING` notice from Vite config loading predates this work.
- `npm run e2e` (Playwright, desktop and mobile Chromium, network mocked): **72 passed, 20 skipped, 0 failed.** The 20 skipped are the `@network` tests that need the real network and were not run. Truck specs cover: page switch preserves the route, six metrics, the slider updates the sentence, four settings persist after reload, no `NaN`/`Infinity` text, an incomplete forecast shows no misleading numbers, axe (no serious violations) and 44 px targets.
- In this container the default Playwright config looks for a headless shell that is not installed; the run used `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium`.
- Pre-existing failures: none found.

## 11. Performance (this container, not an iPad)

4 × Intel Xeon @ 2.1 GHz, 16 GB RAM, Node 22, single thread. From `tests/unit/truck/examples.test.ts`:

- 2,500 mi synthetic route (40,234 nodes at 100 m) × 5 scenarios: **about 2.4 s total (about 0.47 s per scenario)**
- live update: about 1 µs per call, against a 10 ms target
- holding five 2,500 mi results: about 5 MB of heap; the scenario cache is a 24-entry LRU (tested)
- browser timing and main-thread blocking were **not benchmarked**; the simulator runs in a Web Worker so the page stays responsive

## 12. Calculated examples

Full tables: `docs/truck/generated/EXAMPLES.md` (regenerate with `TRUCK_REPORT=1 npx vitest run tests/unit/truck/examples.test.ts`). **All synthetic.** Highlights:

- Measured-flat mode, level road: 55 mph 9.9, 60 mph 9.2, 65 mph 8.6, 70 mph 8.0, 75 mph 7.4 MPG. At +2 % grade: 4.2 to 3.8 MPG.
- At +4 % the truck is **power-limited**: the highest sustainable speed is about 55 mph. At +6 % it is about 42 mph. The tables show that state rather than an MPG.
- At −2 % grade the truck is coasting (idle fuel 0.7 gal/h) rather than showing a huge MPG.
- Synthetic 120 mi rolling route at 70 mph: 15.6 gal, 7.70 MPG, 1 h 43 min. The flat-road counterfactual is 15.0 gal, so terrain adds 0.58 gal (3.9 %), even though climbs and descents partly cancel.
- Speed comparison on that route ($4.00/gal is an illustrative input): 55 mph saves $9.76 for 28 more minutes ($20.88 per extra hour); 75 mph costs $4.25 more and saves 7 minutes. Every scenario is hypothetical: the app has no speed-limit data.

## 13. Known limits and incomplete work

- **Not validated against real data.** The aspirational under-5 % trip error is unproven. Instantaneous estimates are sensitive to grade, speed and acceleration errors.
- No speed-limit source, so all scenarios are labelled hypothetical and are not driving recommendations.
- Engineering parameters are shown read-only under Advanced rather than editable (spec §11 lists them as configurable); logged in DECISIONS.md.
- Lower gears and the torque curve are approximate; DT12 variant and axle ratio are unknown.
- The page has not been checked on a real iPad or phone, only Chromium (desktop and Pixel 7 emulation).
- No automatic self-calibration (by design).
- Alternative-route comparison is not implemented; the simulation API takes a terrain and options, so it could be added later.
- The tracked-trip feature starts the truck chunk in the background on load when tracking was left on.
