# Phase 02 — Elevation sampling library

**Before starting:** read `CLAUDE.md`, `docs/PLAN.md` §5 and §11.1. Do only this phase.

## Goal
A tested, browser-side library that returns elevation (meters) for any lng/lat, or for thousands of points efficiently,
by decoding the same Terrarium tiles the map uses. Plus a click-to-inspect popup on the map.

## Steps

### 2.1 `src/elevation/terrarium.ts`
- `decodeTerrarium(r, g, b): number`.
- `decodeTerrariumImage(rgba: Uint8ClampedArray, width = 256, height = 256): Float32Array` — loop over pixels, ignore alpha;
  if alpha === 0 → NaN.

### 2.2 `src/elevation/tileMath.ts`
- `lngLatToTileFloat(lng, lat, z): { xf: number; yf: number }` (continuous tile coordinates).
- `lngLatToTilePixel(lng, lat, z): { x: number; y: number; px: number; py: number }` (px,py in [0,256)).
- `tileToLngLat(x, y, z)` (NW corner) — useful in tests.
- `tileKey(z,x,y)`, `metersPerPixel(lat, z)`, `clampLat(lat)`.
- Wrap x modulo 2^z.

### 2.3 `src/elevation/tileCache.ts`
```ts
export interface TileCacheDeps {
  fetchTile: (url: string, signal?: AbortSignal) => Promise<Blob>;          // default: fetch → blob, throws HttpError
  decodeImage: (blob: Blob) => Promise<{ data: Uint8ClampedArray; width: number; height: number }>; // default: createImageBitmap + OffscreenCanvas/canvas
  urlTemplate: string;   // default TERRARIUM_URL
  maxTiles: number;      // default TILE_CACHE_MAX
  concurrency: number;   // default TILE_FETCH_CONCURRENCY
}
export class TileCache {
  constructor(deps?: Partial<TileCacheDeps>);
  get(z: number, x: number, y: number, signal?: AbortSignal): Promise<Float32Array>;
  has(z, x, y): boolean;
  clear(): void;
  get size(): number;
}
export const tileCache: TileCache; // shared default instance
```
- LRU via `Map` insertion order (delete+set on access).
- In-flight dedupe map; when a request is aborted by one caller it must not break other callers waiting on the same
  tile (only abort the underlying fetch if *all* waiters aborted — simplest: don't pass caller signals to the shared
  fetch; just reject the caller's promise early on abort).
- Semaphore for concurrency.
- 404 / decode error → cache a NaN-filled tile (and `console.warn` once per key). Network error → retry once, then
  reject (do not cache).

### 2.4 `src/elevation/sampler.ts`
- `bilinear(tile: Float32Array, px, py): number` — clamp neighbours at tile edges; if any of the 4 is NaN, return the
  nearest non-NaN or NaN.
- `sampleElevation(lngLat, z = 12, cache = tileCache): Promise<number>`.
- `sampleMany(points: LngLat[], z, opts?: { cache?, signal?, onProgress?(done, total) }): Promise<Float32Array>` —
  bucket point indexes by tile key, fetch tiles in parallel (limited by cache semaphore), fill results.
- `chooseDemZoom(stepMeters, lat, routeLengthMeters): number` per PLAN §5.4: smallest z in [9, 13] where
  `metersPerPixel(lat, z) <= stepMeters`; then while `estimateTileCount(routeLengthMeters, lat, z) > MAX_TILES_PER_PROFILE`
  and z > 8: z--. `estimateTileCount = ceil(routeLength / (256 * metersPerPixel(lat, z)) * 1.5) + 4`.

### 2.5 Default decodeImage implementation — `src/elevation/decodeImage.ts`
- `createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })` (important: avoid color management altering RGB values).
- Draw into `OffscreenCanvas(256,256)` if available else a reused `<canvas>`; `getContext('2d', { willReadFrequently: true })`;
  `getImageData(0,0,w,h)`.

### 2.6 Wire into UI
- Replace the legend's cursor readout source: use `sampleElevation` at z = clamp(round(map.getZoom()), 8, 13)
  (cancel stale requests; show "…" while loading).
- Click-to-inspect popup (`src/map/inspectPopup.ts`): on map `click` when not in pick mode, show a `maplibregl.Popup`
  with elevation in ft and m, coordinates (5 decimals), and two buttons "Route from here" / "Route to here" which
  dispatch `CustomEvent('ep:set-waypoint', { detail: { role: 'start'|'end', lngLat } })` on `window` (phase 3 listens).
- Expose `window.__sample = sampleElevation` in DEV for manual testing.

### 2.7 Tests (tests/unit)
- `terrarium.test.ts`, `tileMath.test.ts` (cases in PLAN §11.1; plus x wrap; lat clamp).
- `tileCache.test.ts`: inject `fetchTile` (vi.fn returning a Blob) and `decodeImage` (returns synthetic RGBA):
  dedupe (2 concurrent gets → 1 fetch), LRU eviction at maxTiles=2, 404 → NaN tile, concurrency ≤ N (track active count).
- `sampler.test.ts`: synthetic tile where elevation = px + 2*py → bilinear exact at fractional coords; `sampleMany`
  calls the cache once per tile; `chooseDemZoom` returns 12 for step 25 m at lat 40, lower zoom for long routes.

### 2.8 Sanity check against reality (manual, needs network)
Node has no canvas, so do this in the browser: add a Playwright test tagged
`@network` (skipped unless `E2E_NETWORK=1`) that evaluates `window.__sample` in the dev/preview page for:
- Denver (−104.9903, 39.7392) ≈ 1,609 m ±30
- Mt. Whitney summit (−118.2923, 36.5785) ≈ 4,421 m ±60 (at z12)
- Death Valley Badwater (−116.8250, 36.2299) ≈ −86 m ±20
- Newark NJ (−74.1724, 40.7357) ≈ 10–40 m
(`__sample` must also be exposed in preview builds when `?debug=1` is in the URL.) Run it once with network if available
and record results in DECISIONS.md.

## Acceptance
- `npm run check` passes; unit tests cover all functions above.
- Hovering the map shows real elevations; clicking shows the popup.
- PROGRESS.md / DECISIONS.md updated.
