# Phase 01 — 3D terrain map of the US with elevation colors

**Before starting:** read `CLAUDE.md`, `docs/PLAN.md` §4 and §9, and look at what Phase 00 produced. Do only this phase.

## Goal
A full-screen MapLibre map of the US: pinch/zoom/rotate/tilt, real 3D terrain, hillshading, hypsometric color tint
(low = green → high = brown → peaks = white), a legend, and a terrain control panel (3D toggle, exaggeration,
tint opacity, hillshade on/off). Works on phone and desktop.

## Steps

### 1.1 Color ramp — `src/map/colorRamp.ts`
- Export `COLOR_RAMP` exactly as PLAN §4.4 table (meters → hex).
- Export `colorReliefExpression(): ExpressionSpecification` → `['interpolate', ['linear'], ['elevation'], -100, '#1f4e79', 0, '#2b7a3d', ...]`.
- Export `rampToCssGradient(direction = 'to top')` for the legend (stops positioned by elevation fraction from -100 to 4400).
- Unit test `tests/unit/colorRamp.test.ts`: stops strictly increasing; expression shape; gradient string contains all colors.

### 1.2 Map creation — `src/map/createMap.ts`
- `export async function createMap(container: HTMLElement, store: Store): Promise<maplibregl.Map>`.
- Fetch basemap style JSON from `BASEMAP_STYLE_URL` (via `fetchJson`, timeout 8 s). On failure use
  `fallbackStyle()` = `{ version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf', sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#dfe6e9' } }] }`
  and show a toast "Basemap unavailable — showing terrain only".
- Construct `new maplibregl.Map({ container, style, bounds: US_BOUNDS, fitBoundsOptions: { padding: 20 }, maxPitch: 85, attributionControl: false, pixelRatio: Math.min(devicePixelRatio, 2) })`.
- Add controls per PLAN §4.1 (Navigation with visualizePitch, Fullscreen, Scale imperial/metric based on store.units, compact Attribution).
- On `load`: call `addTerrainLayers(map, store.get().terrain)` (1.3), then apply terrain/3D state.
- Handle `map.on('error')`: log via console.warn; if the error concerns the terrarium source, show a single
  (de-duplicated) toast "Terrain tiles failed to load".
- Import `maplibre-gl/dist/maplibre-gl.css` in main.ts.

### 1.3 Terrain layers — `src/map/layers.ts`
- `addDemSources(map)`: three raster-dem sources (`dem-terrain`, `dem-hillshade`, `dem-relief`) per PLAN §4.2.
- `findInsertBeforeId(map)`: first layer id that matches `/^(road|highway|transportation|tunnel|bridge)/` or type
  `symbol`; return undefined if none.
- `addTerrainLayers(map, terrainSettings)`: add `elevation-tint` (type `color-relief`) and `hillshade` (type `hillshade`)
  before that id, paint per PLAN §4.3. Then dim landcover/landuse/park fill layers: for every `fill` layer whose
  id matches `/landcover|landuse|park|wood|grass|forest|sand|ice|glacier/`, multiply `fill-opacity` by 0.3
  (if paint value is a number; if it's an expression, set it to 0.15).
- `applyTerrainSettings(map, settings)`: sets `color-relief-opacity`, hillshade visibility, and terrain on/off:
  - enabled3d → `map.setTerrain({ source: 'dem-terrain', exaggeration })`; else `map.setTerrain(null)`.
  - Sky per PLAN §4.3 step 5 (guarded).
- **Verification step (important):** confirm `color-relief` renders. If MapLibre rejects the layer type (check
  `map.on('error')` / a thrown error during `addLayer`), implement the fallback described in `docs/DECISIONS.md`
  (custom protocol `tint://{z}/{x}/{y}` via `maplibregl.addProtocol` that fetches the Terrarium PNG, decodes,
  maps through COLOR_RAMP, re-encodes to PNG via OffscreenCanvas.convertToBlob, used as a `raster` source) and log it.

### 1.4 Terrain controls — `src/map/terrainControls.ts`
- A class implementing `maplibregl.IControl` placed `top-right` under navigation:
  - "3D" toggle button (aria-pressed). Turning on: enable terrain + `map.easeTo({ pitch: 60, duration: 800 })`.
    Turning off: `easeTo({ pitch: 0 })` then `setTerrain(null)`.
  - A "⚙︎ Terrain" button that opens a small popover with: exaggeration range input (1.0–3.0, 0.1), tint opacity
    range input (0–1, 0.05), hillshade checkbox. Each change → `store.set({ terrain: {...} })`.
- Subscribe to store `terrain` → `applyTerrainSettings`.

### 1.5 Legend — `src/map/legend.ts`
- Collapsible card bottom-left (above scale control, `bottom: 36px`): title "Elevation", vertical gradient bar
  (CSS `linear-gradient` from `rampToCssGradient`), labels at 0, 1000, 2000, 3000, 4000 m converted to current units
  (e.g. "0 ft", "3,281 ft", …) — re-render on `units` change. Collapse state persisted in localStorage.
- Under the legend: "Cursor: 1,234 ft" readout. In this phase use `map.queryTerrainElevation(e.lngLat)` when terrain is
  enabled (divide by current exaggeration — verify in this MapLibre version whether the returned value already
  includes exaggeration; log what you found in DECISIONS.md). If terrain disabled, show "—" (phase 2 replaces with sampler).
  Throttle mousemove to 50 ms; on touch devices update on `click`.

### 1.6 Wire up — `src/main.ts`
- Create store (loadSettings), `await createMap(...)`, mount terrain control & legend.
- Mobile: ensure the page doesn't scroll/zoom (CSS: `html, body { overscroll-behavior: none; touch-action: manipulation; }`,
  `#map { touch-action: none; }`).

### 1.7 E2E check
- `tests/e2e/map.spec.ts`: mock network with `page.route`:
  - basemap style URL → return the fallback style JSON,
  - terrarium tile URLs → serve a fixture PNG `tests/fixtures/tiles/terrarium-flat-300m.png` (generate it in a small
    node script `scripts/make-fixture-tiles.mjs` using `pngjs` dev-dependency OR commit a pre-generated PNG; a 256×256
    tile where every pixel encodes 300 m: R=129, G=44, B=0 (129*256+44-32768 = 300)). Also generate a gradient tile
    `terrarium-ramp.png` (elevation = x*10 m) for later phases.
- Test: map canvas exists; legend visible; clicking the 3D button sets aria-pressed=true; no uncaught page errors.
- Take a screenshot (deviceScaleFactor 1) **with real network** (no mocks, separate test tagged `@network`, skipped
  unless `E2E_NETWORK=1`) and look at it yourself to verify the colors visually: zoom to Colorado
  (`map.jumpTo({ center: [-105.6, 39.6], zoom: 8, pitch: 60 })`) and check mountains are brown/white, plains yellow/green.
  Save to `test-results/terrain-colorado.png` (not committed).

## Acceptance
- `npm run check` passes; `npm run e2e -- --trace off` passes.
- Manual/visual: US map shows green coasts, tan Great Plains, brown/white Rockies; tilting shows 3D mountains;
  exaggeration slider visibly changes relief; legend values switch between ft and m when `store.set({units:'metric'})`
  is invoked from the console (`window.__store` exposed in dev only: `if (import.meta.env.DEV) window.__store = store`).
- Update PROGRESS.md / DECISIONS.md.
