# Phase T08 — Truck Optimization page (minimal UI)

Spec sections: §11 (all of it is mandatory) and the UI bullets of §13. Read NOTES.md and INTEGRATION.md. Look at 2–3
existing UI modules (`src/ui/statsStrip.ts`, `settingsDialog.ts`, `layout.ts`) and the styles to match the visual
identity and themes.

## Steps
1. A top-level switch between the existing view and "Truck" (≥ 44 px targets, keyboard accessible, aria). Switching
   keeps the route, GPS, map matching, settings, caches and trip estimates, and doesn't reload. The page module is
   loaded with dynamic `import()`.
2. `src/truck/ui/`: page, exactly **six** primary metrics (spec §11 table) with a small "Estimated" label and a
   quality/operating indicator; one cruising-speed slider with the result line and plain-language sentence;
   expandable details (savings per extra hour, gallons saved); a collapsed comparison (chart toggle MPG/cost/time
   using uPlot if suitable, plus a table); collapsed diagnostics (hp, gal/h, RPM, gear, forces, quality).
3. Settings: exactly four ordinary fields (weight, typical MPG as historical, normal cruise, diesel price with no
   default price). Validated, persisted, with reset. A collapsed Advanced section lists the §11 parameters and links
   to ASSUMPTIONS.md content.
4. Empty states when there's no route, GPS or price. Never render NaN, Infinity or negative fuel. Light/dark
   themes, portrait/landscape/desktop layouts, `prefers-reduced-motion`.
5. The dashboard must use the real engine (T06/T07), not mock data.
6. Tests: unit tests for formatters/view-models. One Playwright spec `tests/e2e/truck.spec.ts` (mock the network
   like the existing specs): page switch preserves the route; six metrics; the slider updates the sentence; four
   settings persist after reload; no "NaN"/"Infinity" text; existing elevation and stats strip still render.
   Run `npm run e2e -- --trace off` (Chromium is pre-installed in the cloud; never run `playwright install` there).

Gate: shared state, UI and existing e2e regressions pass, and `npm run check` is green.
