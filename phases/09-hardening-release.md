# Phase 09 — Hardening, QA, release

**Before starting:** read `CLAUDE.md`, all of `docs/PLAN.md`, `docs/DECISIONS.md`, `docs/PROGRESS.md`. Do only this phase.

## Steps

### 9.1 Code review pass
- Read every file under `src/`. Fix: unused code, `any`, missing error handling on promises (`void` + catch),
  listeners never removed, duplicated constants not in config.ts, modules > 300 lines (split).
- Ensure every network call uses `fetchJson`/tileCache, and all are abortable.
- `npm run lint` with zero warnings.

### 9.2 Performance
- Bundle: `npx vite build` → check chunk sizes; maplibre in its own chunk; lazy-load uPlot + chart modules with
  dynamic `import()` on first profile; lazy-load GPX/settings dialog.
- Map: verify smooth pinch/zoom on a mid-range phone profile (Playwright CPU throttling via CDP `Emulation.setCPUThrottlingRate` 4×
  — measure FPS roughly by counting rAF in 3 s of `map.easeTo` animation; target ≥ 30).
- Profile build: log timing in debug mode; Newark → Milwaukee should build in < 5 s on broadband (tile-bound).
- Tile cache memory: confirm eviction works (`tileCache.size ≤ TILE_CACHE_MAX`) after building 3 long routes.

### 9.3 Robustness checklist (write each as an e2e test with mocks where feasible)
- Routing server returns 429/500/timeout → toast, UI usable, Retry works.
- Terrain tiles 404 for part of the route → profile still built (NaN filled), warning toast "Elevation data missing for X % of route" if > 5 %.
- Very short route (< 200 m) and very long route (Seattle → Miami ≈ 3,300 mi) both work; point count never exceeds
  PROFILE_MAX_POINTS + 1; DEM tile count stays ≤ MAX_TILES_PER_PROFILE.
- Waypoint in the ocean / unroutable → friendly "No route found".
- Rapid repeated routing (change destination 5× quickly) → only the last result shown (aborts work).
- Geolocation denied → clear message; app still works.
- Switching units/route while live mode runs → no exceptions.

### 9.4 Docs
- `docs/QA.md`: manual QA checklist per PLAN §11.3 (devices, routes, expected values, gestures).
- `README.md` final: screenshots (take with Playwright at deviceScaleFactor 2 → `docs/img/*.png`, commit them),
  feature list, how to use (search, pick on map, truck routing + ORS key, live mode, simulator, share, GPX), deploy
  instructions (GitHub Pages one-time setting; Cloudflare alternative), data sources & attribution, known limitations
  (PLAN §15), development workflow.
- Make sure in-app attribution shows: © OpenStreetMap contributors, OpenFreeMap, Mapzen/AWS Terrain Tiles,
  Photon by komoot, OSRM / OpenRouteService (whichever is active).

### 9.5 Lighthouse
- Run Lighthouse against `npm run preview` (Chromium at `/opt/pw-browsers/chromium` in cloud sessions:
  `npx lighthouse http://localhost:4173 --chrome-flags="--headless --no-sandbox" --only-categories=performance,accessibility,best-practices --output=json`)
  — targets: performance ≥ 70 (WebGL map pages score low; document), accessibility ≥ 90, best-practices ≥ 90.
  Fix what's reasonable; log the scores in DECISIONS.md.

### 9.6 Release
- Bump `package.json` version to `1.0.0`; add `CHANGELOG.md` summarizing phases.
- Verify `.github/workflows/deploy.yml` builds from a clean clone (`git clone . /tmp/x && cd /tmp/x && npm ci && npm run build`).
- Final `npm run check` + full e2e (both projects).

## Acceptance
- All gates pass; PROGRESS.md fully ticked; README has screenshots; app deploys when merged to `main`.
