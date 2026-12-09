# Phase T02 — Elevation and grade quality

Spec sections: §5 and the elevation bullets of §13. Read `docs/truck/INTEGRATION.md` and `docs/truck/NOTES.md` first.
In `docs/PLAN.md`, read only §7.1–§7.4.

## Steps
1. Audit the existing pipeline (`src/profile/buildProfile.ts`, `filters.ts`, `grades.ts`) for the causes listed in
   §5: duplicate/near-duplicate points, short segments, unit errors, DEM spikes, bridges/tunnels. Write the findings
   (whether the 25/37/72 % grades are still possible, and why) to NOTES.md.
2. Build `src/truck/terrain/` (pure): horizontal distance, dedupe, fixed-interval resampling, spike/discontinuity
   detection, distance-windowed robust filter (median + smoothing) that preserves sustained grades, grade fraction/
   percent/angle helpers, and three windows (responsive / fuel / sustained, with constants in config). The output is
   a `TruckTerrain` with per-sample distance, elevation, fuelGrade, sustainedGrade and a quality flag
   (`reliable|estimated|low|unavailable`), plus coverage stats.
3. Don't change the existing elevation chart's behaviour unless you fix a real bug. If you do, keep its tests green
   and log it in DECISIONS.md.
4. Tests: synthetic spike is removed and doesn't create a sustained grade; duplicate/short-distance points don't
   create huge grades; a real 6 % 2 km climb is preserved within tolerance; the endpoint elevation difference and
   total climb energy are approximately preserved (state the tolerance); missing spans are flagged unavailable, not
   invented.

Gate: no isolated spike turns into a sustained grade, existing elevation tests still pass, and `npm run check` is green.
