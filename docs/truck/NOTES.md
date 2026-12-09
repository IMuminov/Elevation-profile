# Truck Optimization — hand-off notes between phase sessions

Each phase appends ≤ 10 lines: built, key files, decisions, blockers. Keep it short: every later session reads it.

## T01 (baseline, integration, research)
- Baseline: `npm run check` passed on a clean tree (lint, typecheck, tests, build; no pre-existing failures).
- Built: `docs/truck/INTEGRATION.md` (store keys, route/profile/live interfaces, layout, how to add the Truck view as an overlay), `docs/truck/ASSUMPTIONS.md`, `src/truck/config.ts` (`TRUCK`), `tests/unit/truck/config.test.ts`.
- Research (5 web requests): no public DD15 BSFC/torque data or DT12 per-gear ratios found; spec priors kept. EPA CdA bins for high-roof sleepers: 3.90–7.15 m² (prior 5.5 fits).
- No route id exists: T07 must build a `routeKey()`; truck settings should use their own key `ep:truck:v1`.
- Config is in `src/truck/config.ts` (logged in DECISIONS.md).

## T02 (elevation and grade quality)
- Audit of existing pipeline (`buildProfile/filters/grades`): 25/37/72 % grades are no longer possible on the *chart*: `computeGrades` takes the median of 21 pairwise slopes over `GRADE_WINDOW_M`=500 m (an isolated spike hits <1/3 of slopes), `despike` repairs reversed ≥12 % steps, `resampleLine` skips zero-length segments (no duplicate points, step ≥25 m so no short-distance divisions), all units are m/%. The old ±25 % clamp is gone. Residual risks: an *unreversed* DEM step (tile seam) or a long bridge/tunnel (>500 m, terrain ≠ road level) still yields a few-% bias that no filter can fix; 25 m step < DEM resolution (~30 m at z12) so don't over-read 100 m grades. Minor: zero-width `route.elevations` segment yields NaN, which `fillNaN` then interpolates (benign).
- Built `src/truck/terrain/` (pure; import from `index.ts`): `gradeMath` (fraction/percent/angle/inclined distance/`horizontalDistances`), `clean` (`dedupe`, `resampleFixed`), `spikes` (`repairSpikes`: reversed steep step → linear repair; unreversed → discontinuity flag, never clamped), `filter` (median+mean, `windowedGrade`), `buildTerrain` (`buildTruckTerrain(raw, opts)` → `TruckTerrain`). Constants in `TERRAIN` in `src/truck/config.ts`.
- Input `{d: horizontal m, e: m|NaN, lengthM?}` (e.g. map `Profile.points` d/eRaw, or `route.elevations`; pass eRaw so truck filtering is independent of chart smoothing). Output on a 25 m grid: `distance`, `elevation`, `responsiveGrade` (75 m), `fuelGrade` (175 m), `sustainedGrade` (400 m), all **fractions** (physics: use directly as tanθ; NaN when unavailable), `quality[]`, `coverage`, `windowsM` (widened to ≥3× source spacing).
- Quality: unavailable = no data / gap >500 m / grade window crossing a gap / run shorter than window; estimated = bridged gap >150 m or repaired spike nearby; low = within 200 m of a discontinuity or |sustained| >12 %; else reliable. Consumers must skip/label NaN grades, not treat as 0.
- Tolerances tested: endpoint Δelevation ±0.5 m, total climb ±10 % vs truth (and below noisy raw), 6 % climb sustained grade within 5.5–6.5 %. Existing chart code untouched.

## T03 (core physics and calibration)
- Built `src/truck/physics/`: `units` (SI + conversions, `mpgFrom` → null), `profile` (`TruckProfile`, `defaultProfile()`, `validateProfile()` → string[], `TRUCK_MODEL` priors/ranges, `Calibration` provenance), `roadResistance` (`roadForces` → null on bad input; roll×cosθ, aero, m·g·sinθ, accel with `effectiveMass`), `fuelModel` (`evaluateFuel(profile, {speedMps, gradeFraction, accelMps2?, massKg?, rpm?, drivetrainEngaged?, maxEnginePowerW?})` → state/gal/h/mpg/powers, nulls never NaN; `aggregateTrip`), `calibration` (`calibrateMeasuredFlat`, `isFlatReference`).
- Grades are fractions (match T02). Fuel never negative; coasting burns idle fuel unless `drivetrainEngaged: true` (→ possibleCutoff, 0 fuel). Power cap = rated power (T04 should pass `maxEnginePowerW` from the torque curve).
- Historical 8 MPG/7,000 mi is stored as evidence only (`isFlatReference: false`); flat fixture 8 MPG @ 70 mph = 8.75 gal/h round-trips in tests.
- Tests: `tests/unit/truck/physics.test.ts` (21). Decisions in DECISIONS.md.

## T04 (engine, transmission, dynamics)
- Built `src/truck/physics/`: `engineModel` (approx torque curve, `availablePowerW`=min(rated,Tω), hp=lbft·rpm/5252), `transmissionModel` (`defaultDrivetrain()`, `tractiveForce`, `chooseGear` with hysteresis/dwell), `vehicleDynamics` (`stepVehicle` explicit step, `sustainableSpeed(dt, profile, grade, {massKg})`). Constants in `DRIVETRAIN` (src/truck/config.ts).
- Observed 12th/11th ratios 2.150/2.721 reproduce RPM within ~10; 75 mph point stays excluded (predicts ~1389). Lower gears and torque curve are approximate (DECISIONS.md).
- `stepVehicle` returns null on invalid input; result has `powerLimited`, `brakeN`, `serviceBrakeRequired`, `reducedFidelity`, `rpm`. Pass `tractive` max power into fuel via `maxEnginePowerW` (use `availablePowerW(rpm, rated)`) in T05+.
- Sustainable speed 55,000 lb: scan 0.1 m/s from 38 m/s down; ~O(400×12) per call: cache by grade/mass in T06/T07.
- Tests: `tests/unit/truck/drivetrain.test.ts` (17).

## T05 (live prediction and trip tracking)
- Built `src/truck/live/` (`livePrediction` pure estimator, `tripTracker` pure reducer, `liveController` ~1 Hz store subscriber, active only if Truck page or tracking on) and `src/truck/state/truckStore.ts` (persisted profile + trip with persistent trip id, bounded LRU cache). Constants in `src/truck/config.ts`.
- Fuel integrated as rate (trapezoid); gaps/suspension add no fuel and lower coverage; reroute keeps totals; reset issues new trip id.
- Tests: `tracking.test.ts`, `liveController.test.ts`. T08 UI should call `truckStore.setPageActive`/tracking toggles and read `live`/`trip` from the truck store.

## T06 (route simulation)
- Built `src/truck/simulation/`: `simulateRoute(terrain, profile, drivetrain, opts)` (carried speed/gear, sub-steps <= maxDtS cut at nodes, guards, coverage, power/brake spans), `speedProfile` (backward-pass caps), `terrainComparison` (cached flat counterfactual; `terrainImpact` = actual - flat), `tripAggregator` (`remainingForecast`, `updatedForecast`, original forecast kept separate), `lookup.simAt`.
- Fuel = integral of rate; ETA is moving time only; target labelled hypothetical when no speed-limit data.
- Fixed T04 `chooseGear` gear hunting under power-limited demand (DECISIONS.md). Flat 500 mi fixture: 62.5 gal, 8 MPG, ~7 h 9 min.
- Tests: `simulation.test.ts` (34). Use `TRUCK_SIM.maxDtS` as the default step.

## T07 (speed optimisation, cache, worker)
- Built in `src/truck/simulation/`: `speedOptimizer` (`computeScenarios` with injected `run`, `evaluateScenarios` pure, `speedRange`), `financials` (`compareScenarios`, `bestScenario`, `describeComparison`), `simulationCache` (`simKey`, `hashOf`, `SimulationCache` LRU). Config: `TRUCK_OPT`.
- Built in `src/truck/worker/`: `SimulationClient(factory|null)` (versioned, `cancel()`, main-thread fallback), `createRouteWorker()` (Vite module worker; import only from UI code), `handleScenarioRequest` shared by worker and fallback.
- UI (T08): `computeScenarios({keyBase, speedsMph, cache, run: (s) => client.run({terrain, profile, drivetrain, base, speedsMph: s})})`; then `evaluateScenarios(scenarios, {dieselPricePerGal, hourlyTimeValue})`. Price/time changes only call `evaluateScenarios`. Debounce intermediate slider speeds by `TRUCK_OPT.sliderDebounceMs`. A null result means superseded: ignore it.
- Measured: 2,000 mi (32,187 nodes at 100 m) x 5 scenarios = ~2.1 s in Node (this container, single thread).
- Tests: `optimizer.test.ts` (22).

## T08 (minimal UI)
- `src/truck/ui/`: `mount.ts` (`mountTruck`, singleton; creates truck store, settings store, worker client, live estimator, page), `page.ts` (wiring/render), `forecast.ts` (scenario controller: phase 1 reference+cached speeds+flat counterfactual, phase 2 debounced slider speed; stale results dropped), `metricsView`, `speedPanel`, `comparisonPanel`, `settingsPanel`, `diagnostics`, pure `format.ts` and `viewModel.ts`. Styles `src/styles/truck.css`. Settings in `state/truckSettings.ts`.
- Hook: `openTruck` dep on `mountRoutePanel`; `main.ts` lazy-imports `./truck/ui/mount`.
- E2E: `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium npx playwright test --trace off` (default config looks for a headless shell that is not installed here). Full suite: 68 passed, 20 skipped (@network). Truck specs use the flat tile; the ramp tile makes the forecast incomplete (tested).
- Screenshots: test-results/truck-*-{light,dark}.png.

## T09 (integration and report)
- `docs/truck/FINAL_REPORT.md` is the deliverable; `tests/unit/truck/examples.test.ts` regenerates `docs/truck/generated/EXAMPLES.md` with `TRUCK_REPORT=1`.
- Results: `npm run check` green (392 tests); e2e 72 passed / 20 skipped (@network) with `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium`.
- 2,500 mi x 5 scenarios about 2.4 s in Node; live update about 1 us. No iPad testing.
