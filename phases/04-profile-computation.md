# Phase 04 — Profile computation (pure logic)

**Before starting:** read `CLAUDE.md`, `docs/PLAN.md` §3.4, §7.1–7.5, §13. Do only this phase. This phase is almost all
pure functions + tests — be rigorous, these numbers are what drivers rely on.

## Goal
Given a `Route`, produce a `Profile` (PLAN §3.4): evenly spaced points with raw + smoothed elevation, grade, stats,
climbs, descents, steep sections. Wire it so `store.profile` is populated whenever the active route changes.

## Steps

### 4.1 `src/util/geo.ts`
- `EARTH_R = 6371008.8`; `haversine(a: LngLat, b: LngLat): number`; `bearing(a, b): number` (deg 0–360);
  `interpolate(a, b, t): LngLat`; `cumulativeDistances(coords): Float64Array`; `bbox(coords): [w,s,e,n]`.

### 4.2 `src/util/polyline.ts`
- `resampleLine(coords, step): { d: Float64Array; pts: LngLat[] }` per PLAN §7.1. Handle duplicate consecutive coords
  (zero-length segments) and single-coordinate input (throw).
- `nearestPointOnPolyline(pts: LngLat[], p: LngLat, fromIdx = 0, toIdx = pts.length - 1): { index: number; t: number; point: LngLat; offset: number }`
  using a local equirectangular projection centred on `p` (PLAN §8.2). `index` = segment start index, `t` ∈ [0,1].
- `pointAtDistance(d: ArrayLike<number>, pts, dist): LngLat` (binary search + interpolate).
- `indexAtDistance(d, dist): number` (binary search, floor).

### 4.3 `src/profile/filters.ts`
- `fillNaN(e: Float32Array): Float32Array` — linear interpolate interior gaps, extend edges; throw if all NaN.
- `median3(e)`, `movingAverage(e, windowPts)` (centered, edges shrink window), `despike(e, step, maxGrade, maxLen)` per PLAN §7.3.
  Despike algorithm suggestion: scan i; if `(e[i+1]-e[i])/step*100` < −maxGrade (sudden drop) look ahead up to
  `maxLen/step` points for a j where `(e[j+1]-e[j])/step*100 > maxGrade` and `|e[j+1]-e[i]| < 0.5*|e[i+1]-e[i]|`
  (returns to roughly the start level) → replace `e[i+1..j]` by linear interpolation between `e[i]` and `e[j+1]`. Mirror
  for sudden rises. Return a new array and a count of fixed spikes.
- `smoothingPreset(level: 'low'|'medium'|'high', step)` → window meters 100 / 200 / 400 (default medium) — used by settings later.

### 4.4 `src/profile/grades.ts`
- `computeGrades(d, e, windowMeters = GRADE_WINDOW_M): Float32Array` per PLAN §7.4.
- `gradeClass(pct): 0..4`, `gradeColor(pct)` using `GRADE_CLASSES`.
- `findSteepSections(d, grade, e, rules = STEEP_RULES, mergeGap = STEEP_MERGE_GAP_M): Segment[]` — a point is "steep" if
  |grade| ≥ rule.minGrade; find runs (same sign!), keep runs whose length ≥ rule.minLen for any rule (evaluate each
  rule separately and union the results), merge same-sign runs separated by < mergeGap, compute Segment fields.

### 4.5 `src/profile/stats.ts`
- `ascentDescent(e, threshold = HYSTERESIS_M): { ascent; descent }` — hysteresis algorithm:
  `ref = e[0]; for each v: if v - ref >= th → ascent += v - ref; ref = v; else if ref - v >= th → descent += ref - v; ref = v`.
- `computeStats(points): ProfileStats`.
- `findClimbs(d, e, { minGain, minAvgGrade, maxDip }): Segment[]` and `findDescents` (call findClimbs on negated e
  and negate results). Algorithm: track candidate start at running minimum; extend while the drop from the running max
  ≤ maxDip; when a dip > maxDip occurs, close the segment at the running max; keep if gain ≥ minGain and avgGrade ≥ minAvgGrade.
- `windowStats(points, fromD, toD)` → ascent/descent/highest/lowest/steepest within a distance window (reused by look-ahead in phase 6).

### 4.6 `src/profile/buildProfile.ts`
```ts
export async function buildProfile(route: Route, opts?: {
  signal?: AbortSignal; onProgress?: (fraction: number) => void;
  smoothing?: 'low'|'medium'|'high'; sampler?: typeof sampleMany;   // injectable for tests
}): Promise<Profile>
```
1. `step = max(PROFILE_MIN_STEP, length / PROFILE_MAX_POINTS)` where `length` is the geometry's own haversine length
   (not the provider distance), so d stays consistent. Points must never exceed PROFILE_MAX_POINTS + 1.
2. resample → `z = chooseDemZoom(step, midLat, length)` → `sampleMany` (progress) → `fillNaN` → `despike` → `median3`
   → `movingAverage` → grades → stats/climbs/descents/steep → assemble `ProfilePoint[]`.
3. Must complete in < 300 ms of CPU for 6,000 points (excluding tile fetching). Add a perf unit test with a
   synthetic 1,500 km route and a stub sampler (assert < 1 s to be CI-safe).

### 4.7 Controller — `src/profile/controller.ts`
- Subscribe to `routes`, `activeRouteIndex` → abort previous build; `profileStatus: 'loading'`; build; set `profile`;
  errors → toast + `profileStatus: 'error'`. Expose progress through a new store field `profileProgress: number` (add to AppState).
- Temporary UI until phase 5: a small text box in the route panel: "Climb ▲ 12,340 ft · Descent ▼ 11,900 ft · Max 2,310 ft".

### 4.8 Tests (tests/unit) — required
- `geo.test.ts`, `polyline.test.ts` (resample spacing, last point, zero-length segments, nearest point cases).
- `filters.test.ts`: fillNaN; despike removes synthetic bridge dip (flat 100 m with 3-point dip to 70 m at 50 m step)
  and leaves a real 6 % 2 km climb untouched; moving average preserves linear ramp interior.
- `grades.test.ts`: 5 % ramp → 5 ± 0.01 in interior; classes at boundaries (1.99 → 0, 2 → 1, 8 → 4);
  steep sections: a 1 km 6 % climb found; a 600 m 4.5 % climb not found; merge of two 6 % runs 150 m apart.
- `stats.test.ts`: noisy flat line (±1 m random, seeded) → ascent < 5 m; ramp 0→500 m → ascent 500 exactly;
  climbs on synthetic "mountain" profile (up 600 m, down 600 m) → 1 climb, 1 descent.
- `buildProfile.test.ts`: stub sampler returning `e = 100 + 0.05 * d` for a synthetic straight route → grades ≈ 5 %,
  stats.ascent ≈ 0.05 × length; progress callback reaches 1; abort signal rejects with AbortError.

## Acceptance
- `npm run check` passes; coverage of `src/profile/**` and `src/util/{geo,polyline}.ts` ≥ 90 % lines
  (`npx vitest run --coverage`).
- With network (manual): Newark → Milwaukee profile shows max elevation in central PA ≈ 2,200–2,450 ft and total climb
  in a plausible range (order of 10,000–30,000 ft; > 50,000 ft means noise is not being filtered). Record the numbers in DECISIONS.md.
