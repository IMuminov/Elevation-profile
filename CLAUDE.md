# CLAUDE.md — rules for every agent working in this repo

## What this project is
A static web app (Vite + TypeScript + MapLibre GL + uPlot) that shows a 3D elevation-tinted map of the US, computes
driving routes, renders an interactive elevation profile, and tracks live GPS position along the route.
**The full specification is `docs/PLAN.md`. Read it before doing anything.** Section numbers like "PLAN §7.4" refer to it.

## How work is organized
- Work is split into phases: `phases/NN-*.md`. Do **only** the phase you were asked to do. Don't start later phases.
- Progress is tracked in `docs/PROGRESS.md` (checklist per phase). Tick items as you finish them.
- Any deviation from PLAN.md (a different library, URL, threshold, approach) MUST be logged in `docs/DECISIONS.md`
  with date, phase, what and why. Small, sensible deviations are fine when something in the plan does not work —
  verify first, then log it.

## Non-negotiable conventions
1. **TypeScript strict mode**. No `any` (use `unknown` + narrowing). No `// @ts-ignore` (use `@ts-expect-error` with a reason only if unavoidable).
2. **Coordinates are `[lng, lat]`** (GeoJSON order) everywhere internally. Only convert at API boundaries that need lat,lng.
3. **All internal distances/elevations are meters**, grades are percent. Convert only for display via `src/util/units.ts`.
4. **All URLs, thresholds, magic numbers live in `src/config.ts`.**
5. **No framework** (no React/Vue/Svelte). Plain TS modules + DOM. Use the `h()` helper from `src/ui/dom.ts` (once it exists).
6. Pure logic (geo math, filters, grades, stats, tracker, lookahead, parsers) must be **pure functions with unit tests**
   in `tests/unit/`. Network/canvas dependencies must be injectable for testing.
7. **No API keys in the repo.** The only key (OpenRouteService) is entered by the user at runtime and stored in localStorage.
8. Every network call goes through `src/util/http.ts` (once it exists): timeout, abort, typed errors. Every user-visible
   failure produces a toast and leaves the UI usable.
9. Keep modules small (< ~300 lines). One responsibility per file, matching the layout in PLAN §3.1.
10. Accessibility: buttons are `<button>`, inputs have labels, interactive targets ≥ 44px on mobile.

## Commands
- `npm run dev` — dev server (http://localhost:5173)
- `npm run lint` / `npm run typecheck` / `npm test -- --run` / `npm run build`
- `npm run check` — all of the above; **must pass before you finish a phase**
- `npm run e2e` — Playwright (pass `-- --trace off`). Chromium is pre-installed in cloud sessions; do NOT run
  `playwright install` there. Locally, `npx playwright install chromium` once.

## Definition of done for a phase
1. All tasks in the phase file are implemented (or explicitly deferred in DECISIONS.md with a reason).
2. `npm run check` passes with zero errors (warnings acceptable but minimize them).
3. Phase-specific acceptance checks in the phase file pass (including any Playwright screenshot checks).
4. `docs/PROGRESS.md` updated. `docs/DECISIONS.md` updated if anything deviated.
5. Changes committed with message `Phase NN: <title>` (the orchestrator script may do this for you — if
   `PHASE_RUNNER=1` is set in the environment, do NOT commit; the script commits).

## Things that trip agents up
- MapLibre `line-gradient` requires the GeoJSON source to have `lineMetrics: true`.
- `color-relief` needs `maplibre-gl` ≥ 5.6. Its paint property is `color-relief-color` with an `['elevation']` expression.
- Use separate raster-dem sources for terrain, hillshade and color-relief (same URL, different ids).
- Terrarium decode: `(R*256 + G + B/256) - 32768`.
- uPlot needs explicit width/height; use a ResizeObserver. Import `uplot/dist/uPlot.min.css`.
- Geolocation only works on HTTPS or localhost.
- OSRM demo server: ≤ 1 request/second; never call it in unit tests — use fixtures. E2E tests mock all network with `page.route`.
- Vite `base` is `'./'` (GitHub Pages serves the app under `/Elevation-profile/`).
- **The built site is public, whatever this repository's visibility.** `deploy.yml` publishes `dist/` to the public
  repository `IMuminov/imuminov.github.io` (served at `/Elevation-profile/`), with no source maps. Nothing under `src/` or
  `public/` may hold the owner's real data, ids, places, money figures, name or e-mail: it all ships to the browser.
- CI (`ci.yml`) runs only when started by hand (private-repository minutes). Run `npm run check` and the e2e suite
  yourself before you finish; in a cloud session pass `PW_CHROMIUM_PATH=/opt/pw-browsers/chromium` if Playwright
  says its browser is missing.
