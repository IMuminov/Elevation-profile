# Truck Optimization: runner report

| Phase | Title | Status | Finished | Minutes | Fix attempts | Turns | API-equivalent $ |
|---|---|---|---|---:|---:|---:|---:|
| T01 | Baseline, integration map & research | done, check passed | 2026-12-09 06:39:51 | 2 | 0 | 25 | 0.4952 |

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
