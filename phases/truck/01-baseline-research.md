# Phase T01 — Baseline, integration map & research

Spec sections: §1, §2, §3, §4, §12. Skim §5–§11 headings only.

## Steps
1. Baseline: run `npm run check` once and record pass/fail (and any pre-existing failures) in `docs/truck/NOTES.md`.
2. Integration map (`docs/truck/INTEGRATION.md`, ≤ 80 lines): identify and name the exact files/functions for: active
   route geometry and route identity/version, elevation profile build (`src/profile/`), grade computation, GPS
   position/speed/timestamps and map-matched progress (`src/live/tracker.ts`, `controller.ts`), store keys,
   persistence, theme handling, layout/panels (`src/ui/layout.ts`), and how a new top-level "Truck" view/tab can be
   added without disturbing the map, the elevation chart, fullscreen elevation and the stats strip.
3. Research (spec §4): try to find public data for DD15 torque curve/BSFC, DT12 ratios, EPA GEM truck defaults (Crr,
   CdA, drivetrain efficiency). Limit this to ~8 web requests in total. Write `docs/truck/ASSUMPTIONS.md` with a table
   of every parameter: value, unit, source URL or "engineering prior (unverified)", applicability and licence notes.
   Never label a generic map as DD15 data, and don't bundle datasets whose licence is unclear. If nothing usable is
   found, keep the spec's priors and say so.
4. Include in ASSUMPTIONS.md: the RPM observations table, the 75 mph outlier flag, coefficients 18.525 and
   23.45 RPM/mph, 517 rev/mi, and the effective ratios of about 2.15 (12th) and about 2.72 (11th), labelled provisional.
5. Create `src/truck/` folder skeleton only if needed for step 6. Add the `TRUCK` config constants (priors and
   defaults from spec §3/§4).
6. Add one trivial test `tests/unit/truck/config.test.ts` that sanity-checks the constants (finite, in physical ranges).

Gate: INTEGRATION.md names every interface later phases need, and `npm run check` passes.
