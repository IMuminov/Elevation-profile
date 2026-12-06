# Phase 08 — Persistence, sharing, GPX, PWA

**Before starting:** read `CLAUDE.md`, `docs/PLAN.md` §10. Do only this phase.

## Steps

### 8.1 URL state — `src/util/urlState.ts`
- `encodeRouteState({ waypoints, provider, units }): string` → query string per PLAN §10 (coords 5 decimals).
- `decodeRouteState(search: string): Partial<...> | null` — validate, ignore garbage, max 5 waypoints.
- On startup: URL state wins over localStorage last-route. Waypoint labels start as "40.73570, -74.17240" then are
  replaced by reverse geocoding (sequentially, ≤ 1 req/s).
- Keep the URL updated with `history.replaceState` (debounced) whenever waypoints/provider change.
- "Share" button in route panel: `navigator.share({ title, url })` if available, else copy to clipboard + toast "Link copied".
- Unit test round-trips & invalid inputs.

### 8.2 Local persistence
- Last route (waypoints only) in `localStorage` `ep:last-route:v1`; restored if no URL state; a "Clear route" button.
- Recent searches (last 8 selected places) in `ep:recent:v1` shown in the search dropdown when the input is focused and empty.

### 8.3 GPX — `src/io/gpx.ts`
- `parseGpx(xml: string): { name?: string; coordinates: LngLat[] }` — `DOMParser`; prefer `trkpt`, else `rtept`, else
  `wpt`; throw a friendly error when < 2 points. Ignore GPX `<ele>` (we use our DEM) but keep it optional for a future
  "compare" feature.
- `toGpx(route: Route, profile?: Profile, name): string` — `<trk>` with `<trkpt lat lon><ele>` from profile points
  (elevation smoothed) if profile present, else route coordinates.
- UI: "Import GPX" (file input, accept `.gpx`) → creates a `Route` with `provider: 'gpx'` (extend the union type),
  distance from haversine, duration 0 (display "—"); waypoints set to first/last point (no auto re-routing when
  provider is gpx — add a guard in the routing controller). "Export GPX" button downloads `route.gpx`.
- Unit tests with small fixture GPX files (trk, rte, malformed).

### 8.4 PWA
- Add `vite-plugin-pwa` (dev dep). Config: `registerType: 'autoUpdate'`, manifest (name "US Elevation Profile",
  short_name "Elevation", theme_color `#1565c0`, background_color `#ffffff`, display `standalone`, start_url `./`,
  scope `./`, icons 192/512 + maskable 512 in `public/icons/` — generate simple PNG icons from the favicon SVG with a
  small node script using `sharp` dev dep, or hand-craft; commit the PNGs).
- Workbox runtime caching per PLAN §10: terrarium tiles `CacheFirst` (cacheName `dem-tiles`, maxEntries 2000, maxAge 30 d,
  `cacheableResponse: { statuses: [0, 200] }`); OpenFreeMap style/tiles/fonts `StaleWhileRevalidate` (`basemap`, maxEntries 3000);
  NO caching for photon/osrm/ors (NetworkOnly).
- Update prompt: when a new SW is waiting, toast "Update available — Reload".
- Ensure `base: './'` works with the SW scope on GitHub Pages (`/Elevation-profile/`). Verify with `npm run preview`.

### 8.5 "Save route for offline" (optional but recommended)
- Button in profile panel: pre-fetch DEM tiles along the route at the profile zoom and at map zooms 8–11 within a
  2 km corridor (cap 1,500 tiles, show progress, allow cancel) — they land in the SW cache because requests go through
  `fetch`. Also store the computed profile (points as compact typed arrays → base64) in IndexedDB keyed by the URL state,
  so reopening the shared link offline shows the chart immediately. Use a tiny IDB wrapper (`idb-keyval` dep is OK).
- If time-boxed, implement the profile storage and skip corridor prefetch; log in DECISIONS.md.

## Acceptance
- `npm run check` + e2e pass; Playwright test: load `/?r=...` with mocked network → route + profile appear.
- `npm run build` emits `sw.js` and `manifest.webmanifest`; Lighthouse "installable" passes (check in phase 9).
- PROGRESS.md / DECISIONS.md updated.
