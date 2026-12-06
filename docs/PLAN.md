# US Elevation Profile — Master Plan

> This is the single source of truth for the project. Each phase prompt in `/phases` references sections of this
> document by number (e.g. "see PLAN §5.3"). Any implementing agent MUST read this file and `CLAUDE.md` first.

---

## 1. Product summary

A static web app (no backend) deployed to **GitHub Pages** that provides:

1. **3D elevation map of the entire United States** – pan / pinch-zoom / rotate / tilt, with terrain relief
   (real 3D mesh), hillshading, and **hypsometric color tinting** (colors change with elevation: low = green,
   mid = yellow/tan, high = brown, very high = grey/white). A legend explains the colors. Accuracy target:
   "reasonable" — ~30–150 m horizontal DEM resolution depending on zoom. Not survey-grade.
2. **Route elevation profile** – user picks a start and end (and optional via points) by search or by
   tapping the map. The app computes a driving route (with an optional **truck / HGV** profile), draws it on the
   map, and renders an **interactive elevation-profile chart** (distance on X, elevation on Y, segments colored
   by grade). Hovering/scrubbing the chart moves a marker on the map and vice-versa.
3. **Live location** – uses the device GPS (browser Geolocation API), snaps the position to the route, shows
   "you are here" on both the map and the chart, and a **"What's ahead"** panel: upcoming climbs, descents,
   steepest grade, net elevation change over the next N miles, and steep-grade warnings (truck oriented).

Primary use-case example: a truck driver going from New Jersey to Milwaukee, WI, wants to see the Appalachian
climbs (PA Turnpike / I‑80) before reaching them.

Non-goals (v1): turn-by-turn navigation, offline maps for the entire US, user accounts, a server.

---

## 2. Key technical decisions (do not change without reason)

| Concern | Choice | Why |
|---|---|---|
| Build tool | **Vite** + **TypeScript** (vanilla TS, no React) | Fast, zero-config static output, easy for agents. No framework keeps bundle small and code simple. |
| Map engine | **MapLibre GL JS v6** (`maplibre-gl`) | Free/open, WebGL, supports 3D terrain (`setTerrain`), `hillshade`, and the native **`color-relief`** layer for hypsometric tint. Pinch/zoom/rotate built-in. |
| Terrain / DEM data | **AWS Open Data "Terrain Tiles"** (Mapzen Terrarium encoding) `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`, max zoom 15, 256 px tiles | Free, no API key, CORS enabled, global (covers all 50 states). Same tiles power the 3D map AND our own route elevation sampling → map and chart always agree. |
| Basemap (roads, labels) | **OpenFreeMap** vector style `https://tiles.openfreemap.org/styles/liberty` (fallback: `.../styles/positron`) | Free, no key, no usage limits for reasonable use. |
| Geocoding (search boxes) | **Photon** `https://photon.komoot.io/api/` (autocomplete) | Free, no key, typo tolerant, fast. Bias to US. |
| Reverse geocoding (label for map taps / "my location") | Photon `/reverse` | Same. |
| Routing (default, no key) | **OSRM public demo** `https://router.project-osrm.org/route/v1/driving/...` | Free, no key. Car profile only, rate-limited (≈1 req/s), "demo" SLA. |
| Routing (truck, optional) | **OpenRouteService** `driving-hgv` profile, `https://api.openrouteservice.org/v2/directions/driving-hgv/geojson` | Real truck routing (height/weight restrictions). Requires a **free API key**, entered by the user in Settings and stored in `localStorage` (never committed). |
| Elevation along route | **Client-side sampling of Terrarium tiles** (decode PNG pixels in a canvas / `OffscreenCanvas`) | No elevation API limits, no keys, works for 2,000+ mile routes. |
| Chart | **uPlot** (`uplot`) | Tiny (~45 kB), very fast with 10k+ points, has cursor/hooks/zoom; we draw grade colors with a custom draw hook. |
| Geo math | Small hand-written utilities (haversine, interpolation, nearest-point-on-polyline). Optionally `@turf/*` single-function packages. | Keep bundle small; functions are easily unit tested. |
| Tests | **Vitest** (unit, jsdom env where needed) + **Playwright** (e2e smoke, uses pre-installed Chromium) | Standard. |
| Lint/format | ESLint (flat config, typescript-eslint) + Prettier | Standard. |
| Deploy | **GitHub Actions → GitHub Pages** (`actions/upload-pages-artifact` + `actions/deploy-pages`) | User preference. Vite `base: './'` so it works at `https://<user>.github.io/Elevation-profile/`. Cloudflare Pages also works with the same `dist/` (documented in README). |
| Units | Imperial default (mi, ft), toggle to metric | US trucking. Store all internal values in **meters**; convert only for display. |

### 2.1 Version policy
- Use the newest stable versions npm resolves at scaffold time, then **pin exact versions** in `package.json`
  (no `^`) so later phases are reproducible.
- `maplibre-gl` must be ≥ 5.6 (first version with `color-relief`). v6.x is current; use it.
- If the newest TypeScript major causes tooling breakage (e.g. ESLint/typescript-eslint peer conflicts), fall back
  to the newest TypeScript version that typescript-eslint supports. Record the decision in `docs/DECISIONS.md`.

---

## 3. Architecture

### 3.1 Folder structure (final state)

```
/
├─ index.html                 # single page; app shell markup
├─ public/
│  ├─ favicon.svg
│  ├─ manifest.webmanifest    # PWA (phase 8)
│  └─ icons/…                 # PWA icons (phase 8)
├─ src/
│  ├─ main.ts                 # bootstrap: create store, map, UI, wire modules
│  ├─ config.ts               # ALL URLs, constants, thresholds (single place)
│  ├─ types.ts                # shared domain types (LngLat, Route, Profile, …)
│  ├─ state/
│  │  └─ store.ts             # tiny typed pub/sub store (no library)
│  ├─ util/
│  │  ├─ units.ts             # m↔ft, m↔mi, formatters
│  │  ├─ geo.ts               # haversine, bearing, interpolate, cumulative distance
│  │  ├─ polyline.ts          # resample, nearest point on polyline, slice by distance
│  │  ├─ http.ts              # fetchJson with timeout, abort, retry, typed errors
│  │  ├─ debounce.ts
│  │  └─ urlState.ts          # read/write route to URL query (phase 8)
│  ├─ elevation/
│  │  ├─ terrarium.ts         # decode RGB → meters
│  │  ├─ tileMath.ts          # lng/lat ↔ tile x/y/pixel at zoom z
│  │  ├─ tileCache.ts         # LRU cache of decoded Float32Array tiles, request dedupe, concurrency limit
│  │  └─ sampler.ts           # sample elevation for 1 point or N points (bilinear)
│  ├─ map/
│  │  ├─ createMap.ts         # Map construction, sources, terrain, controls
│  │  ├─ colorRamp.ts         # hypsometric ramp definition (used by map + legend)
│  │  ├─ layers.ts            # add/remove hillshade, color-relief, route, markers
│  │  ├─ legend.ts            # DOM legend for color ramp
│  │  ├─ terrainControls.ts   # 2D/3D toggle, exaggeration slider, tint opacity
│  │  ├─ routeLayer.ts        # route line (grade-colored), alternatives
│  │  └─ markers.ts           # start/end/via/hover/you-are-here markers
│  ├─ geocode/
│  │  └─ photon.ts            # search(q), reverse(lngLat)
│  ├─ routing/
│  │  ├─ types.ts             # RoutingProvider interface
│  │  ├─ osrm.ts
│  │  ├─ ors.ts
│  │  └─ index.ts             # pick provider from settings
│  ├─ profile/
│  │  ├─ buildProfile.ts      # route → resampled points → elevations → Profile
│  │  ├─ filters.ts           # median, moving average, despike
│  │  ├─ grades.ts            # grade per segment, grade classes, steep sections
│  │  └─ stats.ts             # ascent/descent (hysteresis), min/max, climbs list
│  ├─ chart/
│  │  ├─ profileChart.ts      # uPlot wrapper: create, setData, setCursorAt, setWindow
│  │  └─ gradePaint.ts        # custom draw of grade-colored fill
│  ├─ live/
│  │  ├─ geolocation.ts       # watchPosition wrapper → store
│  │  ├─ tracker.ts           # snap to route, distanceAlong, off-route detection
│  │  ├─ lookahead.ts         # compute "what's ahead" summary
│  │  ├─ simulator.ts         # fake GPS driving along the route
│  │  └─ wakeLock.ts
│  ├─ ui/
│  │  ├─ layout.ts            # responsive shell: map + bottom sheet / side panel
│  │  ├─ searchBox.ts         # autocomplete input component
│  │  ├─ routePanel.ts        # from/to/via inputs, provider select, Go button, summary
│  │  ├─ profilePanel.ts      # chart container, stats, window buttons
│  │  ├─ aheadPanel.ts        # live look-ahead cards
│  │  ├─ settingsDialog.ts    # units, provider, ORS key, exaggeration, etc.
│  │  ├─ toast.ts             # transient messages / errors
│  │  └─ dom.ts               # tiny h() helper for creating elements
│  └─ styles/
│     ├─ base.css             # CSS variables, reset, typography
│     ├─ layout.css
│     └─ components.css
├─ tests/
│  ├─ unit/…                  # *.test.ts (Vitest)
│  ├─ fixtures/…              # sample tiles (PNG), sample OSRM/ORS JSON responses
│  └─ e2e/…                   # *.spec.ts (Playwright)
├─ docs/
│  ├─ PLAN.md                 # this file
│  ├─ DECISIONS.md            # running log of deviations / choices
│  └─ PROGRESS.md             # phase checklist (updated by each phase)
├─ phases/                    # agent prompts, one per phase
├─ scripts/run-phases.sh      # orchestrator for headless Sonnet runs
├─ .github/workflows/
│  ├─ ci.yml                  # lint + typecheck + unit tests + build on PR/push
│  └─ deploy.yml              # build + deploy to GitHub Pages on push to main
├─ CLAUDE.md                  # rules for any agent working in this repo
├─ vite.config.ts
├─ vitest.config.ts
├─ playwright.config.ts
├─ eslint.config.js
├─ .prettierrc
├─ tsconfig.json
└─ package.json
```

### 3.2 Data flow

```
 SearchBox/MapTap ──► store.waypoints ──► routing provider ──► store.route (GeoJSON LineString, distance, duration)
                                                                     │
                                                                     ▼
                                           profile/buildProfile (resample → sampler → filters → grades → stats)
                                                                     │
                                                                     ▼
                                                    store.profile ──► chart, routeLayer (grade colors), stats UI
 Geolocation/Simulator ──► store.position ──► live/tracker (snap) ──► store.progress {distanceAlong, offRoute}
                                                                     │
                                                                     ▼
                                           live/lookahead ──► aheadPanel ; chart marker ; map "you" marker
 Chart hover ◄──► map hover marker (via store.hoverDistance)
```

### 3.3 Store (src/state/store.ts)

Minimal, dependency-free, typed:

```ts
export interface AppState {
  units: 'imperial' | 'metric';
  routingProvider: 'osrm' | 'ors-hgv';
  orsApiKey: string | null;
  terrain: { enabled3d: boolean; exaggeration: number; tintOpacity: number; hillshade: boolean };
  waypoints: Waypoint[];                 // ordered: [start, ...via, end]; Waypoint = { id, lngLat, label }
  routeStatus: 'idle' | 'loading' | 'ready' | 'error';
  routes: Route[];                       // primary first, then alternatives
  activeRouteIndex: number;
  profileStatus: 'idle' | 'loading' | 'ready' | 'error';
  profile: Profile | null;
  hoverDistance: number | null;          // meters along route, shared by chart & map
  position: GeoFix | null;               // raw GPS fix
  progress: RouteProgress | null;        // snapped result
  liveMode: 'off' | 'gps' | 'sim';
  followMode: boolean;                   // map+chart auto-follow position
  lookaheadMeters: number;               // window for "what's ahead"
}
export function createStore(initial: AppState): {
  get(): AppState;
  set(patch: Partial<AppState>): void;           // shallow merge, notify
  subscribe<K extends keyof AppState>(keys: K[], fn: (s: AppState) => void): () => void;
};
```
Persist `units`, `routingProvider`, `orsApiKey`, `terrain`, `lookaheadMeters` to `localStorage` key `ep:settings:v1`.

### 3.4 Core domain types (src/types.ts)

```ts
export type LngLat = [number, number];                 // [lng, lat] ALWAYS in this order (GeoJSON order)
export interface Waypoint { id: string; lngLat: LngLat; label: string }
export interface Route {
  coordinates: LngLat[];          // full geometry
  distance: number;               // meters (from provider)
  duration: number;               // seconds (from provider)
  provider: 'osrm' | 'ors-hgv';
  summary?: string;               // e.g. "I-78 W, I-80 W"
}
export interface ProfilePoint {
  d: number;      // distance along route, meters
  lng: number; lat: number;
  eRaw: number;   // sampled elevation, meters
  e: number;      // smoothed elevation, meters
  grade: number;  // percent, signed, smoothed over window (+ = uphill in travel direction)
}
export interface Profile {
  points: ProfilePoint[];          // evenly spaced by `step`
  step: number;                    // meters between points
  demZoom: number;                 // zoom level of DEM tiles used
  stats: ProfileStats;
  climbs: Segment[];               // significant climbs
  descents: Segment[];             // significant descents
  steepSections: Segment[];        // |grade| over threshold for min length
}
export interface ProfileStats {
  totalDistance: number; ascent: number; descent: number;
  minElev: number; maxElev: number; minElevAt: number; maxElevAt: number;
  maxGrade: number; maxGradeAt: number; minGrade: number; minGradeAt: number;
}
export interface Segment {
  startD: number; endD: number;     // meters along route
  startE: number; endE: number;     // meters
  gain: number;                     // signed meters
  avgGrade: number; maxGrade: number;  // percent (signed)
}
export interface GeoFix { lngLat: LngLat; accuracy: number; heading: number | null; speed: number | null; timestamp: number }
export interface RouteProgress {
  distanceAlong: number;  // meters
  offsetMeters: number;   // perpendicular distance from route
  segmentIndex: number;   // index into profile.points
  offRoute: boolean;
  snapped: LngLat;
}
```

---

## 4. Map & terrain specification (Phase 1)

### 4.1 Map setup
- Container: full-viewport `#map`.
- Initial view: CONUS — `bounds: [[-125.0, 24.4], [-66.9, 49.4]]`, `fitBoundsOptions: { padding: 20 }`, pitch 0.
- `maxPitch: 85`, `hash: false` (URL state is handled by us in phase 8).
- Controls: `NavigationControl({ visualizePitch: true, showCompass: true })` top-right, `ScaleControl({ unit: 'imperial' })`
  bottom-left (switch unit with settings), `GeolocateControl` NOT used (we implement our own live mode),
  `FullscreenControl` top-right, `AttributionControl({ compact: true })`.
- Touch: MapLibre default handlers already support pinch zoom, two-finger rotate, two-finger vertical drag = pitch.
  Ensure `touchPitch` and `touchZoomRotate` remain enabled. Add CSS `touch-action: none` on map container only.
- `cooperativeGestures: false` (full-screen app).

### 4.2 Sources
```js
'dem-terrain': { type: 'raster-dem', tiles: [TERRARIUM_URL], tileSize: 256, maxzoom: 15, encoding: 'terrarium',
                 attribution: 'Terrain: Mapzen/AWS Terrain Tiles (USGS 3DEP, SRTM, GMTED, ETOPO1)' }
'dem-hillshade': same definition, separate source id (MapLibre recommends separate sources for terrain vs. hillshade
                 to avoid resolution conflicts)
'dem-relief':   same definition, used by color-relief layer
```

### 4.3 Style composition
1. Load the OpenFreeMap "liberty" style JSON via `fetch` and pass the object to `new Map({ style })`
   (lets us insert our layers below roads/labels). If fetch fails → fallback to a minimal inline style with just a
   background + our DEM layers (the app must still work without the basemap).
2. Insert below the first `symbol` layer AND below road layers if possible (find the first layer whose id starts with
   `road` / `highway` / `transportation`; if none, below first symbol layer):
   - `color-relief` layer `elevation-tint` on `dem-relief`, paint:
     `color-relief-color: ['interpolate', ['linear'], ['elevation'], ...RAMP]`, `color-relief-opacity: 0.55` (configurable).
   - `hillshade` layer `hillshade` on `dem-hillshade`, paint: `hillshade-exaggeration: 0.5`,
     `hillshade-shadow-color: '#473B24'`, `hillshade-highlight-color: '#FFFFFF'`, `hillshade-illumination-anchor: 'map'`.
3. Reduce/hide basemap landcover/landuse fill layers' opacity (multiply by 0.3) so the tint reads clearly — keep water.
4. Terrain: `map.setTerrain({ source: 'dem-terrain', exaggeration: 1.5 })` when 3D enabled. Default: 3D ON
   with pitch 45° once the user zooms past z5 is NOT required — keep simple: start pitch 0, 3D enabled,
   user tilts. Provide a "3D" toggle button that animates pitch to 60° and enables terrain, or to 0° and disables.
5. Sky / atmosphere: `map.setSky({ 'sky-color': '#88C6FC', 'horizon-color': '#f0f8ff', 'fog-color': '#ffffff', 'sky-horizon-blend': 0.5, 'horizon-fog-blend': 0.5, 'fog-ground-blend': 0.5 })` (if API available; guard with `typeof map.setSky === 'function'`).

### 4.4 Hypsometric color ramp (src/map/colorRamp.ts) — meters
Exported as `COLOR_RAMP: Array<[elevMeters: number, color: string]>` and used by both map and legend.

| m | ft (approx) | color | meaning |
|---|---|---|---|
| -100 | -330 | `#1f4e79` | below sea level (Death Valley) |
| 0 | 0 | `#2b7a3d` | sea level |
| 100 | 330 | `#3f9142` | coastal plain |
| 300 | 1,000 | `#8bb83f` | low hills |
| 600 | 2,000 | `#d7d36b` | uplands |
| 1000 | 3,300 | `#e2b866` | high plains |
| 1500 | 4,900 | `#c98d4a` | plateau |
| 2000 | 6,600 | `#a8693a` | mountains |
| 2500 | 8,200 | `#8a5a44` | high mountains |
| 3000 | 9,800 | `#9b8f8a` | alpine |
| 3700 | 12,100 | `#d9d4d0` | high alpine |
| 4400 | 14,400 | `#ffffff` | peaks |

Legend: vertical or horizontal gradient bar with tick labels in current units (ft default), collapsible, bottom-left
above scale bar. Also show "Elevation under cursor: 1,234 ft" (desktop: mousemove, throttled 50 ms; mobile: on tap)
using `map.queryTerrainElevation(lngLat)` when terrain is on, else our `sampler` (phase 2). NOTE:
`queryTerrainElevation` returns exaggerated meters in some versions — divide by exaggeration if needed; prefer our
sampler for correctness and use it always once phase 2 exists.

### 4.5 Terrain controls (custom MapLibre `IControl`)
- 3D toggle (button "3D"/"2D").
- Exaggeration slider 1.0–3.0 step 0.1 (default 1.5).
- Tint opacity slider 0–1 (default 0.55).
- Hillshade on/off checkbox.
All persist via the store → localStorage.

### 4.6 Performance
- `map.setMaxTileCacheSize?.(…)` not needed; default ok.
- Set `fadeDuration: 0` for snappier relief on mobile? Keep default; revisit in phase 9.
- `pixelRatio: Math.min(window.devicePixelRatio, 2)`.

---

## 5. Elevation sampling library (Phase 2)

### 5.1 Terrarium decode
`elevation = (R * 256 + G + B / 256) - 32768` (meters). Implement `decodeTerrarium(r,g,b): number` and
`decodeTerrariumImage(data: Uint8ClampedArray, width, height): Float32Array`.

### 5.2 Tile math (Web Mercator, 256 px tiles)
```
n = 2^z
xTile = (lng + 180) / 360 * n
latRad = lat * π/180
yTile = (1 - ln(tan(latRad) + 1/cos(latRad)) / π) / 2 * n
tileX = floor(xTile), tileY = floor(yTile)
px = (xTile - tileX) * 256, py = (yTile - tileY) * 256   // fractional pixel inside the tile
```
Clamp lat to ±85.05112878. Functions: `lngLatToTilePixel(lng, lat, z) → { x, y, px, py }`,
`tileKey(z,x,y) → "z/x/y"`, `metersPerPixel(lat, z) = 156543.03392 * cos(lat) / 2^z`.

### 5.3 Tile cache (src/elevation/tileCache.ts)
- `getTile(z, x, y): Promise<Float32Array>` (256×256 decoded meters).
- Fetch PNG → `createImageBitmap(blob)` → draw to `OffscreenCanvas` (fallback `document.createElement('canvas')`)
  → `getImageData` → decode. Use `willReadFrequently: true` context option.
- In-flight dedupe: `Map<key, Promise<Float32Array>>`.
- LRU limit 400 tiles (~400 × 256 KB = 100 MB worst case Float32 → use **Int16Array? no** – keep Float32 but limit
  to 300 tiles; make limit a config constant).
- Concurrency limiter: max 8 simultaneous fetches (simple semaphore).
- Retry once on network error; on 404 or decode failure return a tile filled with `NaN` (sampler treats NaN as missing
  and interpolates from neighbors along the route).
- The fetch function and image decode function are **injectable** (constructor params) so unit tests can supply
  fixtures without network/canvas.

### 5.4 Sampler (src/elevation/sampler.ts)
- `sampleElevation(lngLat, z = 12): Promise<number>` – bilinear interpolation of 4 nearest pixels. When the 2×2
  neighborhood crosses a tile edge, use the neighbor tile (fetch it) — or simpler & acceptable: clamp to the tile
  edge (error < 1 pixel). **Choose clamp** for v1; document in DECISIONS.md.
- `sampleMany(points: LngLat[], z): Promise<Float32Array>` – group points by tile key, fetch each tile once (in
  parallel with limiter), fill results. Report progress via optional `onProgress(doneTiles, totalTiles)` callback.
- `chooseDemZoom(stepMeters, lat): number` — highest z in [8, 13] such that `metersPerPixel(lat, z) >= stepMeters / 2`
  is NOT necessary; rule: pick the smallest z whose metersPerPixel ≤ stepMeters, clamped to [9, 13]. With
  `MAX_TILES_PER_PROFILE = 600`, if the estimated tile count (route length / tile width × 1.5) exceeds it, decrease z.

### 5.5 Click-to-inspect (UI)
Tap/click on map (when not in "set waypoint" mode) shows a small popup: elevation (ft & m), lat/lng, with a
"Route from here" / "Route to here" buttons (phase 3 wires them).

---

## 6. Geocoding & routing (Phase 3)

### 6.1 Photon search
- `GET https://photon.komoot.io/api/?q={q}&limit=6&lang=en&lat={mapCenterLat}&lon={mapCenterLng}&bbox=-179.2,18.9,-66.9,71.4`
  (bbox covers all 50 states; it's lon_min,lat_min,lon_max,lat_max). Filter results to `properties.countrycode === 'US'`.
- Label format: `name, city, state` with sensible fallbacks (`street housenumber`, `postcode`); dedupe identical labels.
- Debounce 250 ms, min 3 chars, abort previous request with `AbortController`.
- Reverse: `GET https://photon.komoot.io/reverse?lat={lat}&lon={lng}&lang=en` → label; on failure label =
  `"40.7128, -74.0060"`.
- Also accept raw coordinates typed as `lat, lng` (regex) without calling the API.

### 6.2 Search box component (src/ui/searchBox.ts)
- `<input>` + dropdown `<ul role="listbox">`. Keyboard: ↑/↓ navigate, Enter select, Esc close. Mouse/touch select.
- Buttons beside input: "📍 use my location" (start box only), "🗺 pick on map" (enters pick mode: next map tap sets
  this waypoint; cursor crosshair; Esc cancels), "✕ clear".
- ARIA: `role="combobox"`, `aria-expanded`, `aria-activedescendant`.

### 6.3 Waypoints
- Start (A, green marker), End (B, red marker), up to 3 via points (numbered, blue). "+ Add stop" button inserts
  before End. Markers are draggable; on `dragend` → reverse geocode label → re-route.
- "Swap" button reverses waypoints.

### 6.4 Routing provider interface
```ts
export interface RoutingProvider {
  id: 'osrm' | 'ors-hgv';
  route(waypoints: LngLat[], opts: { alternatives: boolean; signal?: AbortSignal }): Promise<Route[]>;
}
```
**OSRM**: `GET {OSRM_URL}/route/v1/driving/{lng,lat;lng,lat;...}?overview=full&geometries=geojson&alternatives={true|false}&steps=false`
- Alternatives only supported with exactly 2 waypoints; otherwise false.
- Parse `routes[i].geometry.coordinates`, `distance`, `duration`, summary from `routes[i].legs.map(l => l.summary).join(', ')`.
- Errors: `code !== 'Ok'` → `RoutingError(code, message)`. HTTP 429 → "Routing server busy, try again in a few seconds".

**ORS HGV**: `POST https://api.openrouteservice.org/v2/directions/driving-hgv/geojson`, headers
`Authorization: <key>`, `Content-Type: application/json`, body:
`{ "coordinates": [[lng,lat],...], "instructions": false, "preference": "recommended", "units": "m",
   "alternative_routes": { "target_count": 2, "weight_factor": 1.4, "share_factor": 0.6 } }`
(alternative_routes only with 2 waypoints; ORS limits alt routes to shorter distances — on error retry without).
- Parse `features[i].geometry.coordinates`, `features[i].properties.summary.distance|duration`.
- Missing key → UI prompts to open Settings. 401/403 → "Invalid OpenRouteService key".
- Optional vehicle params (Settings, advanced): `options: { profile_params: { restrictions: { height, weight, length, width } } }`
  — default unset. (Height in meters, weight in tonnes.)

### 6.5 Route display (src/map/routeLayer.ts)
- GeoJSON source `route` with `lineMetrics: true` (needed for `line-gradient`).
- Layers: `route-casing` (white, width 9), `route-line` (width 5, initially solid `#1565c0`; after profile ready →
  `line-gradient` by grade, see §7.6). Alternatives: separate source `route-alts`, grey `#7a7a7a` width 4, clickable
  to make active.
- After routing: `map.fitBounds(bbox(route), { padding: {top: 60, bottom: panelHeight + 20, left: 20, right: 20} })`.
- Route summary in panel: distance (mi), duration (h m), provider label, summary text.

### 6.6 Fault tolerance
- All HTTP via `util/http.ts`: `fetchJson(url, { timeoutMs = 15000, signal, retries = 1 })`, throws `HttpError` with
  status. Every user-visible failure ends in a toast with a clear message and the UI returns to a usable state.
- A new routing request aborts the previous one.

---

## 7. Profile computation & chart (Phases 4–5)

### 7.1 Resampling
- `step = max(PROFILE_MIN_STEP, routeLength / PROFILE_MAX_POINTS)` meters → never more than ~6,000 points.
  (NJ→Milwaukee ≈ 1,430 km → step ≈ 238 m; Seattle→Miami ≈ 5,300 km → step ≈ 880 m; a 20 km route → 25 m.)
- `resampleLine(coords: LngLat[], step): { d: number[]; pts: LngLat[] }` — walk the polyline using haversine,
  emit a point every `step` meters (interpolating linearly in lng/lat within each segment — fine at this scale),
  always include the final point.

### 7.2 Elevation sampling
- `z = chooseDemZoom(step, midLat)`. Sample all resampled points with `sampleMany`. Progress → profile panel shows
  "Loading elevation… 45%".
- Missing values (NaN) → linear interpolation from nearest valid neighbors; if all missing → error.

### 7.3 Filtering (src/profile/filters.ts)
1. `despike(e, step, maxGradePct = 12, maxLen = 500)`: DEM samples on bridges/overpasses/cuts produce dips/spikes.
   Detect runs where the local grade exceeds `maxGradePct` going in and the reverse grade coming out within
   `maxLen` meters, replace the run by linear interpolation between its edges.
2. `median(e, window=3)` then `movingAverage(e, windowMeters = max(step*3, 150))` → `e` (smoothed).
Keep `eRaw` for the "raw" toggle in the chart.

### 7.4 Grade (src/profile/grades.ts)
- `grade[i] = 100 * (e[i+h] - e[i-h]) / (d[i+h] - d[i-h])` with `h = max(1, round(gradeWindowMeters / 2 / step))`,
  `gradeWindowMeters = 300`. Edges use one-sided differences. Clamp to ±25 %.
- Grade classes (absolute value, used for colors everywhere):

| class | |grade| | color | label |
|---|---|---|---|
| 0 | < 2 % | `#2e7d32` | flat |
| 1 | 2–4 % | `#9ccc65` | gentle |
| 2 | 4–6 % | `#fbc02d` | moderate |
| 3 | 6–8 % | `#f57c00` | steep |
| 4 | ≥ 8 % | `#c62828` | very steep |

- `steepSections`: contiguous runs where |grade| ≥ 5 % for ≥ 0.5 mi (805 m) OR ≥ 4 % for ≥ 1 mi (1609 m)
  (constants in config). Merge runs separated by < 200 m.

### 7.5 Stats (src/profile/stats.ts)
- Ascent/descent with **hysteresis** threshold 3 m on smoothed elevation (only count a change once the running delta
  exceeds the threshold) — avoids noise inflating totals.
- min/max elevation and their distances; max/min grade and distances.
- `climbs`: segments where cumulative gain ≥ 60 m (≈200 ft) with average grade ≥ 2 %, using a "start at local min,
  end at local max, allow dips ≤ 10 m" algorithm. `descents`: mirror. Constants in config.

### 7.6 Route line coloring by grade
`line-gradient` expression built from profile: `['interpolate', ['linear'], ['line-progress'], p0, c0, p1, c1, ...]`
where `p = d / totalDistance` (must be strictly increasing; collapse consecutive same-class points — emit a stop
only when the class changes, using two stops at the boundary (p-ε, prevColor) and (p, newColor) to get crisp edges;
cap at ~2,000 stops; if more, coarsen by merging sections shorter than total/2000).
NOTE: line-progress is based on the source geometry; use the **resampled** coordinates as the route source geometry
once the profile is ready so progress ≈ distance fraction.

### 7.7 Chart (uPlot) (src/chart/profileChart.ts)
- Container: profile panel; height 180 px mobile / 240 px desktop; width responsive (ResizeObserver → `u.setSize`).
- Data: `[x = distance in display units (mi/km), y = elevation in display units (ft/m)]`, optional series 2: raw elevation (thin grey, hidden by default).
- Axes: x label "Distance (mi)", y label "Elevation (ft)"; y range = [min − 5 % span, max + 10 % span].
- Fill: custom `drawSeries`/`draw` hook (src/chart/gradePaint.ts): for each consecutive pair of points, fill the
  trapezoid down to the bottom of the plot with the grade-class color (batch by color: build one `Path2D` per class,
  then fill 5 paths — fast). Stroke the elevation line dark grey 1.5 px on top.
- Overlays (drawn in the same hook): steep sections as translucent red bands at the top of plot; start/end labels.
- Cursor: vertical line; tooltip (custom DOM div positioned at cursor) shows: distance, elevation, grade (signed,
  with ▲/▼), and "+X ft over next 1 mi". Sync: `setCursor` hook → `store.set({ hoverDistance })` (throttled via rAF).
- Touch: uPlot cursor works with touch move; add explicit `touchstart/touchmove` handlers on `u.over` translating to
  `u.setCursor({ left, top })` so scrubbing with a finger works on phones.
- Zoom: drag-select on X (desktop). Buttons: "Full", "Next 10 mi", "Next 50 mi", "Next 100 mi" (relative to current
  position if live, else to start), "−"/"+" zoom, and a range slider/scrollbar to pan the window. Double-click/tap = full.
- Click on chart → map `flyTo` that point (zoom 12, pitch 60 if 3D).
- Map hover over route line (desktop) → nearest profile point → `hoverDistance` → chart cursor moves.
- Live position: a vertical blue line + dot at `progress.distanceAlong` drawn in the draw hook; the region behind
  the position is drawn with 40 % opacity ("already driven").
- Public API:
```ts
createProfileChart(el: HTMLElement, opts): {
  setProfile(p: Profile, units): void;
  setHover(dMeters: number | null): void;
  setPosition(dMeters: number | null): void;
  setWindow(startM: number, endM: number): void;  // x range
  resetWindow(): void;
  destroy(): void;
}
```

### 7.8 Stats UI (src/ui/profilePanel.ts)
Row of compact stat tiles: Distance · Total climb ▲ · Total descent ▼ · Highest (with location) · Lowest · Max grade.
List "Steep grades on this route" (collapsible): each item "▲ 5.8 % for 2.3 mi near mile 187 (2,140 → 2,830 ft)";
click → chart window + map flyTo.

---

## 8. Live location & look-ahead (Phase 6)

### 8.1 Geolocation (src/live/geolocation.ts)
- `navigator.geolocation.watchPosition(onFix, onErr, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 })`.
- Errors: PERMISSION_DENIED → toast with instructions ("Allow location in browser settings"); POSITION_UNAVAILABLE /
  TIMEOUT → toast + keep watching.
- Requires HTTPS (GitHub Pages is HTTPS; `localhost` also works for dev).
- "Start live" button in profile panel; "Stop" ends watch. Show GPS accuracy badge (±X ft) and stale indicator if no
  fix in 15 s.

### 8.2 Tracker / snapping (src/live/tracker.ts)
- Project the fix onto the **resampled profile polyline** (`profile.points`), computing for each segment the
  nearest point using an equirectangular local projection (x = Δlng·cos(lat)·R, y = Δlat·R) — accurate enough.
- Performance: if previous `segmentIndex` known, search window [idx − 50, idx + 400] first; if best offset > 1 km or
  no previous index, do a full scan (6,000 segments — cheap).
- Monotonic bias: when two candidates are within 30 m offset of each other (route doubles back / parallel), prefer the
  one closest *ahead* of the previous distanceAlong.
- `offRoute = offset > 250 m for 3 consecutive fixes` (constants in config). When off-route, show banner
  "Off route — X mi from route" with a "Re-route from here" button (sets start = current position, keeps end).
- Output `RouteProgress`; store it.
- Speed/ETA: use `fix.speed` if present else derive from last fixes (EMA); remaining distance & simple ETA.

### 8.3 Look-ahead (src/live/lookahead.ts)
`computeLookahead(profile, distanceAlong, windowMeters) → Lookahead`:
```ts
interface Lookahead {
  currentElevation: number; currentGrade: number;
  windowEnd: number;                         // meters along route
  netChange: number;                         // e(end) - e(now)
  totalClimb: number; totalDescent: number;  // within window (hysteresis)
  highest: { e: number; d: number }; lowest: { e: number; d: number };
  steepest: { grade: number; d: number };    // max |grade| (keep sign)
  nextSteep: Segment | null;                 // first steepSection with startD > now (or currently inside)
  distanceToNextSteep: number | null;
  nextClimb: Segment | null; nextDescent: Segment | null;
  insideSteep: Segment | null;               // if currently on a steep section, its remaining length
}
```
Window presets: 5, 10, 25, 50 mi (default 10 mi).

### 8.4 "What's ahead" panel (src/ui/aheadPanel.ts)
Large-type, glanceable cards (designed for a phone on a dashboard mount):
- **Now**: elevation, current grade (colored by class, ▲/▼).
- **Next 10 mi**: net change "+820 ft", climb/descent totals.
- **Next steep grade**: "▼ 6.1 % downgrade in 3.4 mi — 4.2 mi long" (red border if ≤ 2 mi away). This is the most
  important card for trucks.
- **Highest point ahead**: "2,450 ft in 7.8 mi".
- Optional voice/vibration alert (Settings, default off): `navigator.vibrate([200,100,200])` and
  `speechSynthesis.speak("Steep downgrade in 2 miles")` once per steep section when it comes within 2 mi.
- Follow mode: map camera `easeTo({ center: snapped, bearing: heading ?? routeBearing, pitch: 60, zoom: 12.5 })`
  every fix (skip if user interacted within the last 10 s); chart window = [now − 0.1·W, now + W].
- Safety notice on first start: "Do not operate the app while driving." (dismissable, remembered).

### 8.5 Simulator (src/live/simulator.ts)
- "Simulate drive" button (visible when route ready; always visible in dev or with `?sim=1`).
- Emits `GeoFix` every 1 s moving along the route at a configurable speed (default 60 mph) × time-multiplier
  (1×, 10×, 60×), adds ±5 m random jitter, heading from route bearing. Uses the exact same pipeline as GPS
  (store.position) so everything downstream is tested.
- Can also simulate off-route (button "Detour") to test the off-route banner.

### 8.6 Wake lock
`navigator.wakeLock.request('screen')` while live mode is on; re-acquire on `visibilitychange`; silently ignore if
unsupported.

---

## 9. Layout & UX (Phases 1, 3, 5, 8)

- **Mobile (< 768 px)**: map full screen; a **bottom sheet** with 3 snap heights: collapsed (route summary 72 px),
  half (chart + stats, ~45 % vh), full (everything incl. steep list). Drag handle + tap to cycle. Search panel at the
  top as a collapsible card. All touch targets ≥ 44 px.
- **Desktop (≥ 768 px)**: left side panel 380 px (route inputs + stats + steep list); chart docked at the bottom
  across the map (height 240 px, collapsible).
- Theme: light by default; respect `prefers-color-scheme: dark` for panels (map style stays light).
- Settings dialog (`<dialog>`): units, routing provider, ORS key (password field + "get a free key" link to
  `https://openrouteservice.org/dev/#/signup`), vehicle dimensions (ORS only), DEM smoothing level (low/med/high),
  alerts on/off, clear cache.
- Toasts for errors/info, `aria-live="polite"`.
- Loading states: route spinner on Go button; profile progress bar; skeleton chart.
- Empty state: profile panel says "Choose a start and destination to see the elevation profile."

---

## 10. Persistence, sharing, PWA (Phase 8)

- URL: `?r=<lng,lat;lng,lat;...>&p=osrm|ors-hgv&u=i|m`. On load, if `r` present → restore waypoints, reverse-geocode
  labels lazily, compute route. "Share" button → `navigator.share` or copy link.
- `localStorage`: settings (§3.3), last route (waypoints only), dismissed notices.
- **GPX**: import a `.gpx` track (use `<trk><trkseg><trkpt>` or `<rte><rtept>`) as a route (provider "gpx") — the
  profile pipeline works on any LineString. Export the current route as GPX.
- **PWA**: `manifest.webmanifest` + service worker via `vite-plugin-pwa` (generateSW). Cache app shell; runtime cache
  terrain tiles with `CacheFirst`, max 2,000 entries, 30 days; OSM style/tiles `StaleWhileRevalidate`. Do NOT cache
  routing/geocoding responses. "Pre-cache route" button (optional): fetch DEM tiles along the route at the profile zoom
  so the chart works with poor signal (the profile itself is kept in memory/localStorage anyway).

---

## 11. Testing strategy

### 11.1 Unit (Vitest) — required coverage
| Module | Tests |
|---|---|
| terrarium | decode known RGB triples: (128,0,0) → 0 m; (128,100,0) → 100; (127,255,128) → −0.5; round trip |
| tileMath | lng/lat ↔ tile for known points (e.g. NYC z12 → x=1205,y=1539), metersPerPixel |
| geo | haversine NYC→LA ≈ 3,936 km ±0.5 %; cumulative distance; interpolation |
| polyline | resample spacing within 1 %; last point included; nearest point on polyline (perpendicular, endpoints, before start) |
| tileCache | dedupes concurrent requests; LRU eviction; NaN tile on 404 (injected fetch) |
| sampler | bilinear on synthetic tile (plane `e = x + 2y`) returns exact values; sampleMany groups by tile |
| filters | despike removes a synthetic 30 m bridge dip; moving average preserves linear ramp |
| grades | constant 5 % ramp → grade ≈ 5; class thresholds; steepSections detection + merging |
| stats | hysteresis ascent on noisy flat line ≈ 0; on ramp = exact gain; climbs detection |
| osrm/ors | parse fixtures (tests/fixtures/*.json), error mapping |
| photon | label formatting, US filtering, coordinate parsing |
| tracker | snapping on synthetic L-shaped route, off-route after 3 fixes, monotonic preference |
| lookahead | net change/next steep on synthetic profile |
| units | conversions & formatting (1,234 ft; 12.3 mi) |
| urlState | encode/decode round-trip |

### 11.2 E2E (Playwright, Chromium, mobile + desktop projects)
Network is mocked with `page.route()` for Photon, OSRM and terrain tiles (serve fixture PNGs) so tests are
deterministic and offline:
1. App loads, map canvas visible, legend visible, no console errors.
2. Type "Newark" → choose suggestion → type "Milwaukee" → choose → route drawn → chart visible with stats.
3. Hover/scrub chart → map hover marker appears.
4. Simulator start → "What's ahead" panel shows values; chart position line moves.
5. Settings → switch to metric → labels show m/km.
6. Mobile viewport: bottom sheet opens/closes.

### 11.3 Manual QA checklist (docs/QA.md, phase 9)
Real routes: Newark NJ → Milwaukee WI (expect max elevation ~2,200–2,400 ft in central PA on I‑80; total ≈ 890 mi);
Denver → Salt Lake City (usually via I‑25/I‑80 through Wyoming; Sherman Summit ≈ 8,640 ft);
Los Angeles → Las Vegas (Cajon Pass ~4,200 ft). Phone test on iOS Safari & Android Chrome: pinch zoom, tilt, GPS.

---

## 12. Deployment

### 12.1 GitHub Pages
- `vite.config.ts`: `base: './'`.
- `.github/workflows/deploy.yml`:
  - on: `push` to `main`, `workflow_dispatch`.
  - permissions: `contents: read, pages: write, id-token: write`; concurrency group `pages`.
  - job build: checkout → setup-node (node 22, cache npm) → `npm ci` → `npm run build` → `actions/configure-pages@v5`
    → `actions/upload-pages-artifact@v3` with `path: dist`.
  - job deploy: needs build; environment `github-pages` with url; `actions/deploy-pages@v4`.
  - (Use the latest major versions of these actions available at implementation time.)
- One-time manual step for the owner: Repo **Settings → Pages → Build and deployment → Source: GitHub Actions**.
- Resulting URL: `https://imuminov.github.io/Elevation-profile/`.

### 12.2 CI
`.github/workflows/ci.yml` on push (all branches) & pull_request: `npm ci`, `npm run lint`, `npm run typecheck`,
`npm test -- --run`, `npm run build`. (E2E optional job with `npx playwright install --with-deps chromium`.)

### 12.3 Cloudflare Pages (alternative, documented only)
Build command `npm run build`, output dir `dist`, Node 22. No other changes needed thanks to `base: './'`.

---

## 13. Config constants (src/config.ts) — single source

```ts
export const TERRARIUM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const BASEMAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
export const PHOTON_URL = 'https://photon.komoot.io';
export const OSRM_URL = 'https://router.project-osrm.org';
export const ORS_URL = 'https://api.openrouteservice.org';
export const US_BOUNDS: [[number, number], [number, number]] = [[-125.0, 24.4], [-66.9, 49.4]];
export const SEARCH_BBOX = [-179.2, 18.9, -66.9, 71.4] as const;
export const DEFAULT_EXAGGERATION = 1.5;
export const DEFAULT_TINT_OPACITY = 0.55;
export const TILE_CACHE_MAX = 300;
export const TILE_FETCH_CONCURRENCY = 8;
export const MAX_TILES_PER_PROFILE = 600;
export const PROFILE_MAX_POINTS = 6000;
export const PROFILE_MIN_STEP = 25;
export const GRADE_WINDOW_M = 300;
export const DESPIKE_MAX_GRADE = 12;
export const DESPIKE_MAX_LEN_M = 500;
export const HYSTERESIS_M = 3;
export const STEEP_RULES = [ { minGrade: 5, minLen: 805 }, { minGrade: 4, minLen: 1609 } ];
export const STEEP_MERGE_GAP_M = 200;
export const CLIMB_MIN_GAIN_M = 60;
export const CLIMB_MIN_AVG_GRADE = 2;
export const CLIMB_MAX_DIP_M = 10;
export const OFF_ROUTE_M = 250;
export const OFF_ROUTE_FIXES = 3;
export const LOOKAHEAD_PRESETS_MI = [5, 10, 25, 50];
export const GRADE_CLASSES = [
  { max: 2, color: '#2e7d32', label: 'flat' },
  { max: 4, color: '#9ccc65', label: 'gentle' },
  { max: 6, color: '#fbc02d', label: 'moderate' },
  { max: 8, color: '#f57c00', label: 'steep' },
  { max: Infinity, color: '#c62828', label: 'very steep' },
];
```

---

## 14. Phase overview

| # | Phase | Output | Gate (must pass) |
|---|---|---|---|
| 00 | Scaffold & CI/CD | Vite+TS app shell, lint/test/build scripts, workflows, docs/PROGRESS.md | `npm run check` passes; build produces `dist/index.html` |
| 01 | 3D terrain map | MapLibre map of US, 3D terrain, hillshade, color relief, legend, terrain controls | check passes; Playwright screenshot shows tinted map |
| 02 | Elevation sampling lib | terrarium/tileMath/tileCache/sampler + tests + click-to-inspect popup | unit tests pass |
| 03 | Geocoding & routing | search boxes, waypoints, OSRM + ORS, route on map, settings dialog (basic) | unit tests (fixtures) pass |
| 04 | Profile computation | resample, sample, filters, grades, stats + tests | unit tests pass |
| 05 | Profile chart & sync | uPlot chart, grade colors, stats tiles, steep list, map⇄chart sync, grade-colored route | e2e flow 2–3 pass |
| 06 | Live location | geolocation, tracker, look-ahead panel, simulator, follow mode, wake lock, off-route | unit + e2e 4 pass |
| 07 | Layout & UX polish | responsive bottom sheet/side panel, units toggle everywhere, dark panels, a11y | e2e 5–6 pass |
| 08 | Persistence, sharing, GPX, PWA | URL state, localStorage, GPX import/export, service worker | unit + build pass |
| 09 | Hardening & release | perf pass, error audit, QA doc, README, final deploy | all gates; Lighthouse PWA/perf ≥ 80 |

`npm run check` = `npm run lint && npm run typecheck && npm test -- --run && npm run build`.

---

## 15. Known limitations (document in README)
- DEM measures ground, not bridge decks/tunnels → small artifacts; despiking mitigates.
- OSRM demo server is car routing and rate-limited; for truck-legal routes use ORS HGV with a free key.
- Accuracy ~±10 m vertically on average; grades are smoothed over 300 m — real short pitches may be steeper.
- The app is an aid, not a navigation system. Always follow road signs.
