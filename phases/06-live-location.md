# Phase 06 — Live location, look-ahead, simulator

**Before starting:** read `CLAUDE.md`, `docs/PLAN.md` §8. Do only this phase.

## Goal
"Start live" uses the phone's GPS, snaps to the route, shows "you are here" on map and chart, and a glanceable
"What's ahead" panel (next steep grade, net change in next N miles, highest point ahead…). A simulator drives the
route so everything can be tested on a desktop and in CI.

## Steps

### 6.1 `src/live/tracker.ts` (pure)
```ts
export interface TrackerState { lastIndex: number | null; lastDistance: number | null; offCount: number }
export function createTrackerState(): TrackerState;
export function updateTracker(profile: Profile, fix: GeoFix, st: TrackerState): { progress: RouteProgress; state: TrackerState };
```
- Implementation per PLAN §8.2 (windowed search first, full scan fallback, monotonic preference, off-route counter).
- `distanceAlong = points[index].d + t * (points[index+1].d - points[index].d)`.
- Unit tests `tracker.test.ts`: L-shaped synthetic route (east 10 km then north 10 km): fix near corner snaps correctly;
  fix 400 m off → offRoute only after 3 fixes; route that doubles back on itself (out-and-back on same road): with
  previous distance on the "out" leg, a fix on the road stays on the out leg; after progressing, switches to back leg.

### 6.2 `src/live/lookahead.ts` (pure)
- `computeLookahead(profile, distanceAlong, windowMeters): Lookahead` per PLAN §8.3, using `windowStats` from phase 4
  and the profile's `steepSections`, `climbs`, `descents`.
- `insideSteep`: steep section containing distanceAlong; report remaining length.
- Unit tests `lookahead.test.ts` with a synthetic profile: flat 5 km, 6 % climb 2 km, flat 3 km, −7 % descent 1.5 km:
  at d=0, window 10 mi → nextSteep is the climb, distanceToNextSteep = 5,000 ± step; at d=5,500 → insideSteep remaining ≈ 1,500;
  netChange matches.

### 6.3 `src/live/geolocation.ts`
- `startGps(store): () => void` — watchPosition per PLAN §8.1, converts `GeolocationPosition` → `GeoFix`
  (`[coords.longitude, coords.latitude]`, heading/speed null when NaN), `store.set({ position })`.
- Permission/timeout error toasts (map error codes 1/2/3 to friendly text). Track `lastFixAt` for staleness.

### 6.4 `src/live/simulator.ts`
- `startSimulator(store, profile, { speedMps = 26.8, multiplier = 1, startD = 0, jitterM = 5 }): { stop(); setMultiplier(n); detour(on: boolean) }`.
- Every 1000 ms: `d += speedMps * multiplier`; point = `pointAtDistance`; add jitter (random offset in meters converted
  to degrees); heading = bearing to point 50 m ahead; `speed = speedMps`; when `detour` is on, offset the point 400 m
  perpendicular. Stops at route end with toast "Arrived (simulation)".
- Deterministic option for tests: accept `random: () => number` and `intervalMs`.

### 6.5 Live controller — `src/live/controller.ts`
- `store.liveMode` transitions: off → gps | sim; stop → off (clears position/progress).
- On `position` change (and profile present): `updateTracker` → `store.set({ progress })`.
- Derived speed (EMA α=0.3) when fix.speed is null; ETA = remaining / max(speed, 5 m/s) — display only if moving > 2 m/s.
- When `progress.offRoute` → banner (see 6.7). When profile changes (re-route), reset tracker state.
- Wake lock (`src/live/wakeLock.ts`) per PLAN §8.6.

### 6.6 Map & chart integration
- "You" marker: a GeoJSON source `me` with a `circle` layer (blue, white stroke) + a heading arrow (`symbol` with an
  SVG icon added via `map.addImage`, `icon-rotate: ['get','heading']`, `icon-rotation-alignment: 'map'`). Show snapped
  position when on route, raw position when off-route (grey).
- Accuracy circle: `circle` layer radius in pixels computed from accuracy & zoom (`meters / metersPerPixel`), low opacity.
- Chart: `chart.setPosition(progress.distanceAlong)`; dim the driven part (gradePaint `dimBeforeX`).
- Follow mode (PLAN §8.4): default ON when live starts; any user map drag/zoom/rotate (`movestart` with
  `originalEvent`) sets `followPausedUntil = now + 10 s`; a "Re-center" floating button resumes immediately.
  Chart window auto = [d − 0.1·W, d + W] where W = lookaheadMeters, unless the user zoomed the chart within 10 s.

### 6.7 UI — `src/ui/aheadPanel.ts` + live controls
- Live controls inside the profile panel: `▶ Start live (GPS)` / `■ Stop`, `🚚 Simulate` (+ speed multiplier select
  1×/10×/60× and a `Detour` toggle — simulator controls only shown when liveMode = 'sim'), look-ahead preset chips
  (5 / 10 / 25 / 50 mi or km equivalents 10/25/50/100 km), GPS accuracy badge, stale indicator.
- Ahead panel cards per PLAN §8.4, large fonts (current elevation 28 px), color-coded grade. Update at most 2×/s.
- Off-route banner: "Off route — 0.6 mi from route" + "Re-route from here" button (sets start waypoint = raw position
  with label "My location", keeps the others; liveMode keeps running).
- First-run safety dialog (PLAN §8.4) stored in localStorage `ep:safety-ack`.
- Optional alerts (vibrate + speech) — implement now but default OFF; toggle lives in settings dialog (add the checkbox).
  Fire once per steep section when distanceToNextSteep ≤ 2 mi (3 km metric); keep a Set of alerted section starts.

### 6.8 Tests
- Unit: tracker, lookahead, simulator (with fake timers `vi.useFakeTimers()` and deterministic random: after 10 ticks at
  speed 10 m/s × 1, position ≈ 100 m along).
- E2E `tests/e2e/live.spec.ts` (mocked network): route → click Simulate → set 60× → wait 3 s → ahead panel shows numbers,
  `progress.distanceAlong` increased, chart position marker drawn (check `__store`). Also test geolocation with
  Playwright's `context.grantPermissions(['geolocation'])` + `context.setGeolocation({ latitude, longitude })` placed on the
  fixture route → Start live → progress not null; then move geolocation 1 km away three times → off-route banner visible.

## Acceptance
- `npm run check` and e2e pass.
- On a real phone (manual, after deploy): GPS dot appears, panel updates while moving.
- PROGRESS.md / DECISIONS.md updated.
