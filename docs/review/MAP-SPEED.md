# Map speed: before and after Part 1 of WEEKS_TRIPS_PLAN

Measured with `scripts/map-speed.mjs` on a production build (`npm run build`, `vite preview`), Chromium, 1180×820,
service worker blocked, every network call mocked (the basemap style is the saved OpenFreeMap "liberty" style, its
vector tiles answer empty, so the layer count is that of the real basemap and the request counts are what the app asks
for, not what a server sends back). Cases: (a) the app opened on Today and left for 10 s; (b) the Map opened with a
two-stop route from the address and left 5 s after the route is ready; (c) then Satellite switched on, 5 s.
Requests are counted per case (case (c) counts only what switching to Satellite added).

## Before (793fdea, the plan's base) (2026-12-13)

| Case | Requests | Tile requests | MapLibre fetched and run in this case | Layers | Sources | Requests by kind |
|---|---|---|---|---|---|---|
| (a) opened on Today, 10 s | 35 | 0 | yes | — | — | app 31 · open.er-api.com 2 · cbu.uz 1 · MapLibre 1 |
| (b) Map with the fixture route | 173 | 145 | yes | 130 | 16 (dem-terrain, dem-hillshade, dem-relief, imagery-satellite, imagery-topo, idot-restrictions, route, route-alts, toll-runs, trip-track, hover-point, me-accuracy, me, ne2_shaded, openmaptiles, contours) | terrain tiles 119 · app 19 · relief raster 16 · vector tiles 7 · photon.komoot.io 2 · open.er-api.com 2 · sprites 2 · cbu.uz 1 · style 1 · MapLibre 1 · MapLibre worker 1 · valhalla1.openstreetmap.de 1 · contours code 1 |
| (c) Satellite switched on | 6 | 6 | no | 130 | 16 (dem-terrain, dem-hillshade, dem-relief, imagery-satellite, imagery-topo, idot-restrictions, route, route-alts, toll-runs, trip-track, hover-point, me-accuracy, me, ne2_shaded, openmaptiles, contours) | satellite tiles 6 |

Entry chunk `index-CBUHs4z9.js`: 160 KB. Map chunks: `boot.js` 44 KB · `contours.js` 30 KB · `maplibre-gl.js` 1095 KB · `maplibre-gl.css` 70 KB · `maplibre-gl-worker.mjs` 512 KB.

## After (Weeks Part 1) (2026-12-13)

| Case | Requests | Tile requests | MapLibre fetched and run in this case | Layers | Sources | Requests by kind |
|---|---|---|---|---|---|---|
| (a) opened on Today, 10 s | 31 | 0 | no | — | — | app 28 · open.er-api.com 2 · cbu.uz 1 |
| (b) Map with the fixture route | 170 | 143 | yes | 98 | 11 (dem-hillshade, dem-relief, imagery-satellite, route, route-alts, toll-runs, trip-track, hover-point, me-accuracy, me, openmaptiles) | terrain tiles 129 · app 19 · vector tiles 11 · photon.komoot.io 2 · open.er-api.com 2 · sprites 2 · cbu.uz 1 · style 1 · MapLibre 1 · MapLibre worker 1 · valhalla1.openstreetmap.de 1 |
| (c) Satellite switched on | 6 | 6 | no | 98 | 11 (dem-hillshade, dem-relief, imagery-satellite, route, route-alts, toll-runs, trip-track, hover-point, me-accuracy, me, openmaptiles) | satellite tiles 6 |

Entry chunk `index-C2HzE0_j.js`: 159 KB. Map chunks: `boot.js` 24 KB · `maplibre-gl.js` 1078 KB · `maplibre-gl.css` 70 KB · `maplibre-gl-worker.mjs` 512 KB.

## What changed

- **Opened on Today**: before, MapLibre (1.1 MB) was downloaded and run 4 s after start; after, nothing of the map is
  fetched or run in 10 s (31 requests instead of 35, no tile request either way). Checked by `tests/e2e/basemap.spec.ts`.
- **Map**: 98 layers instead of 130 (the basemap 111 → 70 by `leanStyle`, plus the app's own layers without contours,
  topo and IDOT) and 11 sources instead of 16 (no `dem-terrain` until 3D is switched on, no topo, IDOT, contours or
  natural-earth raster). The 16 natural-earth relief tiles and the contours code chunk (30 KB) are no longer asked for;
  the map chunk `boot.js` is 24 KB instead of 44 KB.
- **No contour, topo, IDOT or preload request** in any case.
- **Terrain tiles** stay about the same (115–129 over three runs after, 111–119 before): the number swings by about ten
  from run to run with the camera's settling, and the sources that went (`dem-terrain` while 3D was on by default,
  contours) asked for few tiles of their own in a 5 s window. The saving there is for a driver who keeps 3D off.
- MapLibre itself is unchanged (1078 KB, 512 KB worker): it is the library; it is now simply not loaded until the Map
  is opened.
