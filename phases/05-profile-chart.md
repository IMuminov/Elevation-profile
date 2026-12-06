# Phase 05 — Interactive elevation profile chart & map sync

**Before starting:** read `CLAUDE.md`, `docs/PLAN.md` §7.6–7.8, §9. Also skim uPlot docs/README in
`node_modules/uplot/` (hooks: `draw`, `setCursor`, `setScale`; `u.over`, `u.valToPos`, `u.posToVal`, `u.setScale`). Do only this phase.

## Goal
A fast interactive elevation chart under/next to the map: elevation area colored by grade, hover/scrub tooltip,
zoom/pan windows, stats tiles, steep-grades list, two-way sync with the map (hover marker, click to fly), and the route
line on the map colored by grade.

## Steps

### 5.1 `src/chart/gradePaint.ts`
- `drawGradeFill(u: uPlot, xs: Float64Array, ys: Float64Array, grades: Float32Array, opts: { dimBeforeX?: number })`:
  - Determine visible index range from `u.scales.x.min/max` (binary search) to only draw what's visible.
  - Build one `Path2D` per grade class; for each i in range push polygon (x_i, y_i) → (x_{i+1}, y_{i+1}) → bottom → bottom.
    Use pixel coords via `u.valToPos(v, 'x', true)` (canvas pixels, include devicePixelRatio).
  - If many points fall in the same pixel column (zoomed out), decimate: merge consecutive points while the x pixel
    delta < 1 and class is the same.
  - Fill each path with its class color; then stroke the elevation line (`#37474f`, 1.5 × dpr).
  - If `dimBeforeX` set: draw a translucent white rect (alpha 0.45) from plot left to that x (already-driven part).
- `drawSteepBands(u, sections, units)`: for each steep section, a red (`rgba(198,40,40,.18)`) band full height + a small
  label "6.1 %" at the top if band ≥ 30 px wide.
- `drawPositionMarker(u, x, y)`: vertical line `#1565c0` 2 px + white-bordered dot.

### 5.2 `src/chart/profileChart.ts`
- Implement the API in PLAN §7.7. Internals:
  - uPlot options: `series: [{}, { label: 'Elevation', stroke: 'transparent', fill: undefined, points: { show: false } }, { label: 'Raw', stroke: '#9e9e9e', width: 1, show: false }]`;
    `scales: { x: { time: false }, y: { range: computed } }`; `cursor: { drag: { x: true, y: false, setScale: true }, points: { show: false }, focus: { prox: 30 } }`;
    `legend: { show: false }`; axes with unit labels & formatted ticks (`toLocaleString`).
  - Hook `draw` → call gradePaint functions (use `u.ctx`, `ctx.save()/restore()`, clip to plot area `u.bbox`).
  - Hook `setCursor` → compute distance in meters from `u.cursor.idx` → call `opts.onHover(dMeters|null)` (rAF throttled);
    position the tooltip div (`.chart-tip`) inside `u.over`. Tooltip content (in display units):
    `Mile 187.4 · 2,140 ft · ▲ 5.8 %` and second line `Next 1 mi: +260 ft` (compute from points).
  - Touch scrubbing: on `u.over` `touchstart`/`touchmove` (passive: false, preventDefault only when the touch is mostly
    horizontal) → `u.setCursor({ left: touchX - overRect.left, top: 10 })`. `touchend` → keep last cursor (so the map marker
    stays) until next touch elsewhere.
  - `click` on `u.over` (no drag) → `opts.onSelect(dMeters)`.
  - `dblclick` → resetWindow.
  - `setWindow(startM, endM)` → `u.setScale('x', { min: toDisplay(startM), max: toDisplay(endM) })`; also update y range
    to the visible data (+ padding) so zoomed sections show detail.
  - ResizeObserver on container → `u.setSize({ width, height })`.
  - `setProfile` rebuilds data arrays (Float64Array for x/y in display units) — on units change call it again.
- Import `uplot/dist/uPlot.min.css` once.

### 5.3 Window controls (in profile panel)
Buttons: `Full` · `Next 10 mi` · `Next 50 mi` · `Next 100 mi` (labels switch to km for metric: 10/50/100 km) ·
`◀` `▶` (pan by 50 % of window) · `−` `+` (zoom out/in 2× around center). "Next" is relative to live position if
available, else the current window start (or route start). Also a thin overview strip (mini-chart 40 px high, no axes)
showing the full profile and a draggable rectangle for the current window — implement as a second small uPlot or a plain
canvas (plain canvas is simpler: draw the polyline, handle pointer drag to move the window).

### 5.4 `src/ui/profilePanel.ts`
- Container card (bottom of screen; final responsive behavior in phase 7) with:
  1. Header: route title "Newark, NJ → Milwaukee, WI", distance, duration, collapse button.
  2. Stats tiles (PLAN §7.8): Distance · Climb ▲ · Descent ▼ · Highest · Lowest · Max grade (with ▲/▼ sign).
     Clicking Highest/Lowest/Max grade → chart cursor + map flyTo that point.
  3. Window controls (5.3) + chart + overview strip.
  4. Grade legend (5 colored chips: <2 %, 2–4 %, 4–6 %, 6–8 %, ≥8 %).
  5. "Steep grades on this route (N)" collapsible list per PLAN §7.8, sorted by distance; each item click → setWindow
     around it (±25 % margin) + map fitBounds to the section.
  6. States: empty / loading (progress bar using `profileProgress`) / error (with Retry button) / ready.
- Remove the temporary phase-4 text summary.

### 5.5 Map side — `src/map/routeLayer.ts` additions & `src/map/profileSync.ts`
- When profile ready: replace the `route` source data with the **resampled** points LineString (lineMetrics), set
  `line-gradient` from `buildGradeGradient(profile)` per PLAN §7.6 (pure function in `src/profile/gradeGradient.ts`,
  unit-tested: strictly increasing stops, ≤ 2,000 stops, first stop at 0 and last at 1). Remove `line-color` when
  using gradient (MapLibre disallows both).
- Hover marker: a small white circle with dark border (`circle` layer from a GeoJSON source `hover-point`), updated on
  `store.hoverDistance` via `pointAtDistance`. Hidden when null.
- Map → chart: on `mousemove` over `route-line` (desktop) → nearest point (`nearestPointOnPolyline` on resampled points)
  → `store.set({ hoverDistance })`. `mouseleave` → null. Throttle with rAF.
- Chart `onSelect(d)` → `map.flyTo({ center, zoom: Math.max(map.getZoom(), 11), pitch: terrain3d ? 60 : 0, bearing: routeBearingAt(d) })`.

### 5.6 Tests
- Unit: `gradeGradient.test.ts`; `chartMath.test.ts` for any pure helpers you extract (visible index range binary search,
  decimation, next-1-mi gain).
- E2E `tests/e2e/profile.spec.ts` (mocked network; terrain tiles → `terrarium-ramp.png` fixture so the profile has a
  slope): after routing, profile panel shows stats tiles with non-empty values, chart canvas exists; moving the mouse
  across the chart (`page.mouse.move`) makes `window.__store.get().hoverDistance` non-null and the `hover-point`
  source has a feature; clicking "Next 10 mi" changes the x scale (`window.__chart.u.scales.x.max` — expose in debug).

## Acceptance
- `npm run check` and e2e pass.
- Visual check (screenshot at 1× — look at it): chart colored green/yellow/orange/red by grade; route line on map
  colored the same; tooltip readable on mobile viewport (Pixel 7 project).
- Smooth interaction: hovering a 6,000-point profile stays fluid (no draw > 16 ms in Performance panel — sanity check
  by measuring `performance.now()` around the draw hook in debug mode and logging if > 16 ms).
- PROGRESS.md / DECISIONS.md updated.
