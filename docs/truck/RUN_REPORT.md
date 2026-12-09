# Truck Optimization: runner report

| Phase | Title | Status | Finished | Minutes | Fix attempts | Turns | API-equivalent $ |
|---|---|---|---|---:|---:|---:|---:|
| T01 | Baseline, integration map & research | done, check passed | 2026-12-09 06:39:51 | 2 | 0 | 25 | 0.4952 |
| T02 | Elevation and grade quality | done, check passed | 2026-12-09 06:43:19 | 3 | 0 | 23 | 0.5516 |
| T03 | Core physics and calibration | done, check passed | 2026-12-09 07:12:58 | 1 | 0 | 13 | 0.3063 |
| T04 | Engine, transmission and vehicle dynamics | done, check passed | 2026-12-09 07:22:11 | 0 | 0 | 5 | 0.0499 |
| T05 | Live prediction and trip tracking | done, check passed | 2026-12-09 07:44:30 | 0 | 0 | 7 | 0.0826 |

## Phase summaries

### T01: Baseline, integration map & research (done, check passed)
  - Persistence and theme: `ep:settings:v1` and `ep:theme`.
  - Layout: `mountLayout` and `elevationExpanded`.
  - A plan for adding the Truck view as a lazily loaded overlay that never re-parents the map, chart or stats strip.
- **`docs/truck/ASSUMPTIONS.md`** has the parameter table, the RPM observations with the 75 mph outlier flagged, the 18.525 and 23.45 RPM/mph coefficients, the 517 rev/mi figure and the effective ratios of about 2.15 and 2.72.
- **`src/truck/config.ts`** holds the `TRUCK` constants, and `tests/unit/truck/config.test.ts` checks them (5 tests).

**Research (5 web requests)**
- I found no public DD15 fuel-consumption map or torque-curve data, and no per-gear DT12 ratios. The spec priors are kept and nothing third-party is bundled.
- EPA's CdA values for high-roof sleepers run 3.90–7.15 m², so the 5.5 m² prior is plausible.
- EPA gives no default rolling-resistance or drivetrain-efficiency numbers in the regulation text I read. Those would be in the GEM User Guide, which I didn't retrieve.

**Things the later phases should know**
- The truck constants are in `src/truck/config.ts`, not `src/config.ts`, because the truck tables would push `src/config.ts` past ~300 lines. This is logged in `docs/DECISIONS.md`.
- There is no route id or version in the app. T07 will need to build a route cache key from provider, distance, duration and coordinates.
- `PROGRESS.md` sub-items are ticked and `NOTES.md` has the hand-off.

### T02: Elevation and grade quality (done, check passed)
Phase T02 is built. `npm run check` passes (lint, typecheck, all 252 tests, build). I didn't commit or push.

- **Audit:** The 25/37/72 % grades should no longer be possible on the existing chart. `computeGrades` takes a median of pairwise slopes over 500 m, `despike` repairs reversed steep steps, and `resampleLine` drops zero-length segments. The old ±25 % clamp is gone. Two things can still bias grades: an unreversed DEM step (a tile seam), and bridges or tunnels longer than about 500 m. No filter can fix either, so the new code flags them instead. The full findings are in `docs/truck/NOTES.md`.
- **New code:** `src/truck/terrain/` holds the pure pipeline. It dedupes, resamples to a 25 m grid, repairs spikes, filters, then computes three grades (75, 175 and 400 m windows). `buildTruckTerrain()` returns a `TruckTerrain` with per-sample distance, elevation, three grades, a quality flag and coverage stats. Constants are in a new `TERRAIN` section of `src/truck/config.ts`.
- **Grades are fractions, not percent.** Unavailable spans are `NaN`, so later phases must skip or label them rather than treat them as zero.
- **Missing data:** Gaps wider than 500 m are never interpolated and are marked `unavailable`. Windows widen automatically when the source is coarse.
- **Tests:** 17 new tests in `tests/unit/truck/terrain.test.ts` cover all the required cases. Tolerances are ±0.5 m on endpoint elevation difference, ±10 % on total climb, and 5.5–6.5 % for the 6 % climb.
- **Existing chart:** I didn't touch it, since I found no real bug.
- **Docs:** I updated NOTES, DECISIONS and PROGRESS. I left the `PHASE COMPLETE` line for the runner.
- **Deferred:** Detecting bridges and tunnels needs road-level data, which we don't have.

### T03: Core physics and calibration (done, check passed)
Phase T03 is finished: `npm run check` passes, and the 21 new physics tests pass.

An earlier attempt had already written the five modules in `src/truck/physics/` (`units`, `profile`, `roadResistance`, `fuelModel`, `calibration`). I kept them and added what was missing.

- **Tests:** `tests/unit/truck/physics.test.ts` covers every item in the phase list. Among them:
  - +1 % and +2 % grade at 55,000 lb and 70 mph give about 102.7 and 205.3 wheel hp.
  - The flat fixture reproduces 8 MPG and 8.75 gal/h.
  - The historical 8 MPG trip is not treated as a flat reference.
  - 100 mi at 4 MPG plus 100 mi at 12 MPG gives 33.333 gal and 6 MPG.
- **Lint fix:** `NM_PER_LBFT` in `units.ts` had a literal with too many digits, which failed lint. I shortened it to `1.3558179483314`.
- **Docs:** I ticked the T03 items in `docs/truck/PROGRESS.md` and left the `PHASE COMPLETE` line for the runner. I logged the model priors in `docs/DECISIONS.md`. Those are the 3 % rotating mass, 200 kW engine-brake capacity, 10 % low-load threshold, 35 % rolling share and the efficiency curve. I appended the hand-off to `docs/truck/NOTES.md`.
- **Deferred:** nothing. Nothing is committed or pushed.

### T04: Engine, transmission and vehicle dynamics (done, check passed)
Phase T04 was already fully implemented by an earlier attempt, so I made no code changes. I re-verified it instead.

- **Check:** `npm run check` passes. Lint, typecheck, tests and build are all green.
- **Tests:** the truck unit tests pass, 57 in total. The 17 drivetrain tests are in `tests/unit/truck/drivetrain.test.ts`, and they cover every item in the phase's test list.
- **Docs:** `docs/truck/PROGRESS.md` has all T04 sub-items ticked, and the `PHASE COMPLETE` line is left for the runner. `docs/truck/NOTES.md` has the T04 hand-off. `docs/DECISIONS.md` has a T04 entry.
- **Deferred:** nothing.
- **Git:** I did not commit or push.

### T05: Live prediction and trip tracking (done, check passed)
Phase T05 is finished. `npm run check` passes (lint, typecheck, 318 tests, build), and I did not commit.

An earlier attempt had already written the code, so I kept it and checked it against the phase spec. The Truck tests (85) cover every case the phase lists, plus a few extras: stale and out-of-order fixes, missing grade, and persistence round-trips.

- **State:** `src/truck/state/truckStore.ts` persists the profile and the trip under a persistent trip id. It also holds a bounded LRU cache.
- **Prediction:** `src/truck/live/livePrediction.ts` is pure. It takes acceleration from filtered speed over real elapsed time and rejects stale, duplicate, inaccurate and jump fixes. A missing grade gives no estimate rather than being treated as flat.
- **Trip tracker:** `src/truck/live/tripTracker.ts` is a pure reducer. It integrates fuel rate with the trapezoid rule, and trip MPG is total distance over total fuel.
  - **Gaps and suspension:** they add no fuel and lower coverage. Reopening the app counts the closed time as a gap.
  - **Reroute and reset:** a reroute keeps the totals. A reset issues a new trip id.
- **Controller:** `src/truck/live/liveController.ts` subscribes to the existing store position updates, so there is no new GPS watcher. It throttles to about 1 Hz and runs only when the Truck page or tracking is active.
- **Docs:** I ticked the T05 sub-items in `docs/truck/PROGRESS.md`, logged the decisions in `docs/DECISIONS.md`, and added hand-off notes to `docs/truck/NOTES.md`.

Nothing was deferred.
