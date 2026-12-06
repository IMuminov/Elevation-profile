# Phase 03 — Geocoding, waypoints, routing

**Before starting:** read `CLAUDE.md`, `docs/PLAN.md` §6 and §9. Do only this phase.

## Goal
User can type a start and destination (autocomplete), or pick them on the map / use current location, add up to 3
stops, and get a driving route (OSRM default, OpenRouteService truck/HGV optional) drawn on the map with distance and
duration. Alternatives shown and selectable.

## Steps

### 3.1 Fixtures first (tests/fixtures)
Create realistic-but-small JSON fixtures by hand (do NOT call live APIs from tests):
- `photon-newark.json` (GeoJSON FeatureCollection, 3 features: Newark NJ city, Newark DE city, a Canadian result to be filtered out).
- `photon-reverse.json`.
- `osrm-route-2alts.json` (code "Ok", 2 routes, each with a short geojson LineString of ~10 coords, distance, duration, legs[].summary).
- `osrm-error.json` (`{ "code": "NoRoute", "message": "Impossible route between points" }`).
- `ors-hgv.json` (FeatureCollection with 1 feature; `properties.summary.distance/duration`).
If network is available you MAY fetch one real response from each API once to shape the fixtures (trim coordinates).

### 3.2 `src/geocode/photon.ts`
- `searchPlaces(q, { near?: LngLat, signal? }): Promise<Place[]>` with `Place = { label: string; lngLat: LngLat; kind: string }`.
- `reverseGeocode(lngLat, signal?): Promise<string>`.
- `parseCoordinateQuery(q): LngLat | null` — accepts `"40.7357, -74.1724"` (lat, lng order as users type it) and
  `"40.7357 -74.1724"`; validates ranges.
- `formatPhotonLabel(props)` per PLAN §6.1; exported for tests.
- Tests: `tests/unit/photon.test.ts` (filtering US only, label formatting, dedupe, coordinate parsing) — mock `fetch`.

### 3.3 Routing — `src/routing/{types,osrm,ors,index}.ts`
- Implement per PLAN §6.4. `RoutingError extends Error { code: string; userMessage: string }`.
- `osrm.ts`: build URL with coordinates `lng,lat` joined by `;` and fixed to 6 decimals.
- `ors.ts`: POST JSON; if the response errors with alternative routes enabled (ORS returns 400/2004 etc. for long
  routes with alternatives), retry once without `alternative_routes`.
- `index.ts`: `getRouter(state): RoutingProvider` — throws `RoutingError('NO_KEY', 'Add your free OpenRouteService key in Settings to use truck routing')` if ors-hgv without key.
- Tests: `tests/unit/routing.test.ts` — URL building, parsing both fixtures, error mapping (NoRoute, 429, 401).

### 3.4 Search box — `src/ui/searchBox.ts`
- `createSearchBox({ label, placeholder, role: 'start'|'via'|'end', onSelect(place), onClear(), onPickOnMap(), onUseMyLocation? })` → `{ el, setValue(label), focus(), setLoading(bool) }`.
- Behavior per PLAN §6.2 (debounce 250 ms, min 3 chars, abort previous, keyboard nav, ARIA combobox).
- Bias results to map center (`near`).
- When `parseCoordinateQuery` matches, show a single suggestion "📍 lat, lng".

### 3.5 Route panel — `src/ui/routePanel.ts`
- Mount into `#ui-root` as a card (top-left desktop; top full-width on mobile — final responsive layout comes in phase 7,
  keep CSS simple now).
- Contents: Start box (with "use my location" button), via boxes (0–3, each removable), End box, row of buttons:
  "+ Stop", "⇅ Swap", "Route" (primary; disabled until start+end set), provider select (`Car (OSRM)` / `Truck (OpenRouteService)`),
  "⚙︎" settings button.
- Route summary area: for each route (primary + alternatives): distance, duration ("14 h 05 m"), summary text;
  click to make active.
- Auto-route when both start and end are set and whenever waypoints change (debounced 400 ms) — the Route button
  re-runs manually.
- "Use my location" → `navigator.geolocation.getCurrentPosition` (timeout 10 s) → reverse geocode → set start.
- Listen to `window` `ep:set-waypoint` events from the inspect popup (phase 2).

### 3.6 Settings dialog (basic) — `src/ui/settingsDialog.ts`
- `<dialog>` with: units radio (Imperial/Metric), routing provider radio, ORS API key `<input type="password">` with
  show/hide, link "Get a free key" (https://openrouteservice.org/dev/#/signup), Save/Cancel. Values persisted via store.
- (Vehicle dimension fields and other settings come in phase 7.)

### 3.7 Map: markers & route — `src/map/markers.ts`, `src/map/routeLayer.ts`
- Markers per PLAN §6.3 (custom HTML elements: colored circles with "A", "B", "1", "2"…), draggable; `dragend` →
  update waypoint lngLat, reverse geocode label (fire-and-forget), re-route.
- Pick-on-map mode: `store` gets a transient `pickTarget: { role, index } | null` (add to AppState) → map cursor
  crosshair, next click sets that waypoint; Esc cancels; while picking, the inspect popup is disabled.
- `routeLayer.ts`: `setRoutes(map, routes, activeIndex)`: sources `route` (lineMetrics: true) & `route-alts`;
  layers per PLAN §6.5 added on top of terrain layers but below labels (`findInsertBeforeId` symbol variant).
  Clicking an alternative → `store.set({ activeRouteIndex })`. Fit bounds after a new route.
- Route line must stay visible in 3D: MapLibre drapes lines on terrain automatically; verify.

### 3.8 Orchestration — `src/routing/controller.ts`
- Subscribes to `waypoints`, `routingProvider`, `orsApiKey`; when ≥ 2 waypoints → `routeStatus: 'loading'`, abort
  previous `AbortController`, call provider, then `store.set({ routes, activeRouteIndex: 0, routeStatus: 'ready' })`;
  on error → `routeStatus: 'error'`, toast `err.userMessage ?? 'Routing failed'`.
- Respect OSRM ≤ 1 req/s: keep a timestamp; delay if needed.

### 3.9 Tests
- Unit tests as above.
- `tests/e2e/route.spec.ts`: mock Photon/OSRM/tiles/style with fixtures; type "Newark" → pick first; type "Milwaukee" →
  (fixture `photon-milwaukee.json`) pick first; assert route summary shows distance from fixture; route layer exists
  (`page.evaluate(() => window.__map.getSource('route') != null)` — expose `__map` in DEV/`?debug=1`).

## Acceptance
- `npm run check` and `npm run e2e -- --trace off` pass.
- With real network (manual, if available): Newark NJ → Milwaukee WI with OSRM returns ≈ 880–900 mi, ≈ 13–14 h.
- PROGRESS.md / DECISIONS.md updated.
