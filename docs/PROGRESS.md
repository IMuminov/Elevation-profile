# Progress

Tick each box when done. The phase runner reads the `## Phase NN` headings and the `- [x] PHASE COMPLETE` line.

## Phase 00 — Scaffold & CI/CD
- [x] 0.1 Scaffold (Vite + TS, deps pinned)
- [x] 0.2 Config files (tsconfig, vite, vitest, eslint, prettier, playwright)
- [x] 0.3 npm scripts
- [x] 0.4 App shell, store, dom/toast/units/http/debounce utils
- [x] 0.5 Tests (units, store, http, e2e smoke)
- [x] 0.6 CI + deploy workflows
- [x] 0.7 README
- [x] PHASE COMPLETE

## Phase 01 — 3D terrain map
- [x] 1.1 Color ramp + tests
- [x] 1.2 createMap (basemap fetch w/ fallback, controls, error toasts)
- [x] 1.3 Terrain layers (color-relief + hillshade + dimmed landcover, sky, terrain)
- [x] 1.4 Terrain controls (3D toggle, exaggeration, tint, hillshade)
- [x] 1.5 Legend with cursor elevation readout
- [x] 1.6 main.ts wiring, `window.__store`/`__map` via dev or `?debug`
- [x] 1.7 E2E (mocked) + @network Colorado screenshot verified visually
- [x] PHASE COMPLETE

## Phase 02 — Elevation sampling library
- [x] 2.1 terrarium decode
- [x] 2.2 tileMath
- [x] 2.3 tileCache (LRU, dedupe, semaphore, NaN tiles)
- [x] 2.4 sampler (bilinear, sampleMany, chooseDemZoom)
- [x] 2.5 decodeImage
- [x] 2.6 Legend uses sampler; click-to-inspect popup; `window.__sample` in dev/`?debug`
- [x] 2.7 Unit tests
- [x] 2.8 @network sanity test run with real tiles
- [x] PHASE COMPLETE

## Phase 03 — Geocoding & routing
- [x] 3.1 Fixtures (photon, osrm, ors)
- [x] 3.2 Photon geocoder + coordinate parsing
- [x] 3.3 Routing providers (OSRM, ORS HGV) + error mapping
- [x] 3.4 Search box (combobox, debounce, abort, keyboard)
- [x] 3.5 Route panel (stops, swap, provider, summaries, use my location, ep:set-waypoint)
- [x] 3.6 Settings dialog (units, provider, ORS key)
- [x] 3.7 Markers (draggable, pick-on-map) + route layers (alts clickable, fit bounds)
- [x] 3.8 Routing controller (abort, OSRM 1 req/s)
- [x] 3.9 Unit + e2e tests
- [x] PHASE COMPLETE

## Phase 04 — Profile computation
- [ ] PHASE COMPLETE

## Phase 05 — Profile chart & map sync
- [ ] PHASE COMPLETE

## Phase 06 — Live location & look-ahead
- [ ] PHASE COMPLETE

## Phase 07 — Layout & UX polish
- [ ] PHASE COMPLETE

## Phase 08 — Persistence, sharing, GPX, PWA
- [ ] PHASE COMPLETE

## Phase 09 — Hardening & release
- [ ] PHASE COMPLETE
