# Driving history / terrain-aware fuel — feature branch checkpoint

Plan: Driving-History-and-Terrain-Fuel-Plan.md. Base: a94ba42, branch feature/driving-history-fuel. Do not merge or deploy until the owner approves. This is a **partial implementation, not a completed rollout**.

## Dependency-order checklist

1. Baseline: repository and lockfile inspected; native app directory explicitly marked obsolete (android/MOVED.md). Web contract in src/trip/nativeApi.ts uses trip.days / trip.day with the existing bot shapes; existing native API/parser tests run in the unit suite. Baseline check reported 226 files / 2,236 tests passing and build passing. The browser suite could not initialize its preview environment.
2. Foundation: migrated flat-road reference in settings, explicit confirmation action, fixed Crr/CdA across load mass and speed changes, shared prior/effective resolver for Fuel now and background simulation/enrichment, calibration complexity assessed on later intervals, consistent conservative unknown-coast policy, fuel-grade simulation, full route/terrain cache key, flat counterfactual cache conditions. Existing trip/ground corrections untouched. **Remaining**: complete interval-specific idle reconciliation across all consumers; profile resolver adoption by every historical call site; automatic active-load recalculation and mass schedule transitions; invalid raw reference preservation and broader regression fixtures.
3. History: derive closed work-trip history from existing compact persisted day facts (no duplicated raw GPS); local exported days now indexed incrementally; shadow evidence selection requires matching vehicle/trailer, directional overlap, prior cutoff and independent trips. **Remaining**: indexed per-trip materialization and affected-only rebuild; true corridor matching for irregular samples; gaps, stop/facility clustering, vehicle/trailer management, correction/removal and reset controls; robust recorded driving mode and dwell coverage; benchmark/import tests.
4. Forecast: hill details derived from cleaned sustained-grade grid and cumulative simulation; stale/off-route/poor terrain suppress precise claims. Shadow behavior selector exists but no personalized simulation is promoted. **Remaining**: integrate shadow lane scenario into worker; stop/idle/arrival budgets, per-hill matched flat runs and map/chart highlights, mass changes and reroute accounting.
5. Validation: local IndexedDB candidate and immutable first-departure record for recognized Telegram identities, background simulation records a moving-only candidate; the work model locks only actual departure evidence, never appointment-only or retroactive candidate. Pure paired scoring rejects incomplete, overlapping, future or unaligned slices. **Remaining**: actual pump-progress alignment, full deadhead/gap/idle coverage, paired generic/personalized curves, automatic interval scoring before training, explicit late and reroute versions, prospective evaluation display. Moving-only originals cannot be used as measured data. No five-percent accuracy claim.
6. UI: Today planned all-mile fuel row; Weeks history filter and original moving-only forecast display; compact next hill; settings fixed-reference confirmation. **Remaining**: cross-screen same-boundary totals, linked Today-to-Fuel viewing, live map/chart selection, deeper history filtering and validation/settings diagnostics, responsive browser screenshots.
7. Verification: check results recorded below. No real Android or iPad device tested. Do not treat blocked E2E cases as passed.

## Test and environment notes

- Baseline: `npm ci --no-audit --no-fund`; `npm run check` reported 2,236 unit tests passing. Initial `npm run e2e -- --trace off` failed in preview startup at `uv_interface_addresses`.
- Initial feature checkpoint: `npm run check` reported 228 test files, 2,241 tests passing, lint/typecheck/build pass.
- Final checkpoint: `npm run check` passed lint, TypeScript, 229 test files / 2,242 tests, production build and service-worker generation.
- E2E retried with an environment-only Node network-interface fallback and `PW_CHROMIUM_PATH=/usr/bin/chromium`. Results: 394 failed to launch Chromium, 62 skipped by existing tests, 2 nonbrowser checks passed. The launcher reported `/usr/lib/chromium/chromium: not found`; no screenshot or physical-device validation possible.
- Tests added for fixed 8 MPG / 70 mph anchor, mass/speed stability, known engine-off vs unknown coast, lane direction, future cutoff, missing/overlap validation, immutable candidate and late departure. All fixtures synthetic. No measured MPG improvement is established.

## Migration and rollback

- Flat calibration stays off for fresh installations. Existing enabled valid measurements are snapshotted once; ordinary weight and speed edits no longer replace the measurement. Settings > Fuel model > Advanced can confirm a new reference.
- Physics / calibration feature versions bumped; existing calibration rows retained but old feature bases are not reused. The existing owner's calibration switch is respected.
- History reuses day facts; departures stored in separate local IndexedDB database ep-departure-forecasts. No new GPS watcher, external service or API key. Account types without an unambiguous owner ID do not save departure forecasts.
- Roll back safely by leaving main unchanged and reverting feature-branch commits. Do not clear trip source data or the new IndexedDB database. The old settings parser ignores the additional reference field; disabling flat mode retains the measurement.
