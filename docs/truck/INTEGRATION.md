# Truck — integration map (T01)

All state lives in one store: `src/state/store.ts` (`createStore`, `AppState`, `store.get/set/subscribe(keys, fn)`).
`window.__store` is exposed in dev / `?debug`. Types are in `src/types.ts`. Coordinates `[lng, lat]`, SI units.

## Route
- Active route = `store.get().routes[activeRouteIndex]` (`Route`: `coordinates`, `distance` m, `duration` s, `provider`,
  optional `elevations: [d, e][]`). Routes come from `src/routing/controller.ts` (`startRoutingController`).
- **No route id/version exists.** Identity = object reference of the `Route` (the profile controller compares
  references: `src/profile/controller.ts`). For cache keys, derive a hash from provider + distance + duration +
  coordinate count + first/last coords (T07 to add `routeKey()` in `src/truck/`).

## Profile / grade
- `store.profile: Profile | null`, `profileStatus: idle|loading|ready|error`, `profileProgress`. Built by
  `startProfileController` → `buildProfile(route, {smoothing, signal})` (`src/profile/buildProfile.ts`).
- `Profile.points[]` evenly spaced by `Profile.step` (≥ `PROFILE_MIN_STEP`, ≤ `PROFILE_MAX_POINTS` points): `d` m,
  `lng/lat`, `eRaw`, `e` (smoothed), `grade` % (signed, uphill +). Grade = `computeGrades(d, e, window)`
  in `src/profile/grades.ts` (median of pairwise slopes over `GRADE_WINDOW_M`). Filters: `src/profile/filters.ts`.
- Profile version = object reference of `store.profile` (rebuilt on route or `smoothing` change). T02 may add
  an elevation-version tag; truck physics should use `grade/100` as sinθ≈tanθ input, not recompute elevation.
- Segments: `climbs`, `descents`, `steepSections`; `stats` (ascent, descent, max grade…).

## Live (GPS)
- Single GPS owner: `startLiveController(store)` (`src/live/controller.ts`; `startGps/startSim/stop`; sim mode for
  tests/E2E with `window.__live`). Never add a second watcher.
- Written to store: `position: GeoFix {lngLat, accuracy, heading, speed, timestamp}`, `progress: RouteProgress
  {distanceAlong m, offsetMeters, segmentIndex, offRoute, snapped}`, `lookahead`, `speedMps` (smoothed; may be null),
  `lastFixAt`, `liveMode: off|gps|sim`, `followMode`.
- Map matching: `updateTracker(profile, fix, state)` in `src/live/tracker.ts` (pure); `advanceProgress` dead-reckons
  between fixes (UI refresh ~`LIVE_TICK_MS`). Stale threshold `GPS_STALE_MS` (`src/config.ts`).
- Truck live module: subscribe to `['progress','speedMps','position','profile','liveMode']`; trip tracking uses
  `position.timestamp` deltas and `progress.distanceAlong` (monotonic, hold while `offRoute`).

## Persistence / theme
- Settings: `SETTINGS_KEY='ep:settings:v1'`, `PERSISTED_KEYS` + `loadSettings`/`saveSettings` in the store; saved
  from a `store.subscribe` in `src/main.ts`. Last route: `LAST_ROUTE_KEY` (`src/state/persist.ts`). Other keys:
  `ep:theme` (`light|dark`), `ep:routepanel:collapsed`, `ep:safety-ack`, strip scale.
- Truck settings should use their own key (`ep:truck:v1`, validated on load) to avoid touching `ep:settings:v1`.
- Theme: `document.documentElement.dataset.theme` (`light|dark`), toggled in `src/map/terrainControls.ts`, which
  dispatches `window` event `ep:theme`. Style with `:root[data-theme="dark"]` in `src/styles/theme.css`.

## Layout / panels
- `src/main.ts` builds: route panel (`mountRoutePanel`), profile panel (`mountProfilePanel`), strip
  (`createStatsStrip`), then `mountLayout` (`src/ui/layout.ts`) which re-parents panels in `#ui-root` over `#map`
  (`index.html`: `#app > #map + #ui-root`). Modes: `workspace` (≥ `WORKSPACE_MIN_WIDTH`) / `phone`. Fullscreen elevation =
  `store.elevationExpanded` → class `elev-expanded` on `#app`. Layout changes: dispatch `window` event `ep:layout`.
- UI helper `h()` in `src/ui/dom.ts`; `toast()` in `src/ui/toast.ts`; units formatting `src/util/units.ts`;
  HTTP `src/util/http.ts`; lazy-loaded example: `import('./ui/settingsDialog')` in `main.ts`.

## Adding a "Truck" view without disturbing the rest
- Add an `AppState` field `view: 'map' | 'truck'` (not persisted) — or keep it module-local in `src/truck/ui`.
- Add a small `<button>` ("Truck") in the route panel header / a top bar that sets `view`; on `'truck'`, mount a full-size
  overlay `<section class="truck-page">` appended to `#app` (above `#ui-root`, `hidden` otherwise) via dynamic
  `import('./truck/ui/page')`. **Do not unmount or re-parent** map, profile panel, strip or chart: just overlay/hide with
  CSS (`#app.truck-open #ui-root > *{visibility:hidden}` or z-index), so the map, chart state, GPS and fullscreen
  elevation survive. Back button restores `view='map'`; dispatch `ep:layout` afterward.
- Truck CSS in new `src/styles/truck.css` (imported lazily with the page chunk).
- Config: `src/truck/config.ts` (`TRUCK`), not `src/config.ts` (207 lines; truck tables will exceed 300).
- Tests: `tests/unit/truck/`; E2E mocks network via `page.route` (CLAUDE.md).
