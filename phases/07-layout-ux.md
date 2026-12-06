# Phase 07 — Responsive layout & UX polish

**Before starting:** read `CLAUDE.md`, `docs/PLAN.md` §9. Review all existing UI modules first. Do only this phase.

## Goal
A clean, phone-first layout (bottom sheet on mobile, side panel + docked chart on desktop), consistent units everywhere,
dark-mode panels, full settings, and accessibility.

## Steps

### 7.1 Layout shell — `src/ui/layout.ts`, `src/styles/layout.css`
- Build `#ui-root` structure once:
  ```
  .shell
   ├─ .top-bar        (mobile: search card, collapsible to a single "A → B" pill)
   ├─ .side-panel     (desktop only: route panel + stats + steep list + ahead panel)
   ├─ .bottom-dock    (desktop: chart panel docked over the map bottom, collapsible)
   └─ .sheet          (mobile only: bottom sheet containing stats, chart, ahead panel, steep list)
  ```
  Move existing panels into these slots by media query (`matchMedia('(min-width: 768px)')` with a change listener that
  re-parents the elements — do not create duplicates).
- Bottom sheet (`src/ui/bottomSheet.ts`): snap points collapsed (72 px) / half (45 vh) / full (90 vh − top bar);
  pointer-drag on the handle with velocity-based snapping; tap handle cycles; uses `transform: translateY` +
  `transition`; respects `env(safe-area-inset-bottom)`. Keyboard: handle is a `<button aria-expanded>`.
  When live mode starts, auto-snap to half with the ahead panel at top.
- Map padding: whenever the sheet/dock height or side panel width changes, call
  `map.setPadding({ left: sidePanelWidth, bottom: dockOrSheetHeight, top: topBarHeight })` so `fitBounds`/`flyTo` center
  correctly; chart resize via its ResizeObserver.
- Map controls must not be covered: offset `.maplibregl-ctrl-bottom-left/right` using CSS variables updated with the padding.

### 7.2 Visual polish — `src/styles/components.css`
- Cards: `background: var(--c-panel)`, `backdrop-filter: blur(8px)` with solid fallback, radius 12 px, shadow.
- Buttons: primary/secondary/ghost variants, focus-visible ring, min-height 44 px on coarse pointers (`@media (pointer: coarse)`).
- Stat tiles: label small caps 11 px, value 18 px semibold, tabular-nums.
- Grade chips & ahead-panel cards using GRADE_CLASSES colors with readable contrast (text white on ≥ class 3, dark otherwise).
- Dark mode (`prefers-color-scheme: dark`): panels `#1e2328`, text `#e8eaed`; chart axes/grid colors switch (pass a theme
  to the chart; re-create axes stroke colors on theme change).
- Loading skeletons for chart area; progress bar for profile.
- Icons: inline SVG strings in `src/ui/icons.ts` (no icon font dependency).

### 7.3 Units everywhere
- Audit every display string: legend, tooltip, stats, steep list, ahead panel, scale control
  (`scale.setUnit('imperial'|'metric')`), chart axes, window buttons, settings. Changing units in settings updates all
  without reload (subscribe to `units`). Add an e2e test.

### 7.4 Full settings dialog
Add to the phase-3 dialog: smoothing level (low/medium/high → triggers profile rebuild), look-ahead default, alerts
toggle (phase 6), vehicle dimensions for ORS HGV (height ft/in or m, weight tons/tonnes, length, width — converted to
meters/tonnes for the API; only sent when provider = ors-hgv), terrain defaults (3D on start, exaggeration),
"Clear tile cache", "Reset all settings". Group in `<fieldset>`s. Validate numeric ranges.

### 7.5 Accessibility & keyboard
- All controls reachable by Tab in logical order; visible focus.
- `aria-live` region announces: "Route found: 889 miles, 13 hours 50 minutes", "Profile ready: total climb 14,200 feet".
- Chart: provide an accessible summary paragraph (visually hidden) + keyboard: when chart focused, ←/→ moves cursor by
  1 % of window, Shift = 10 %, Enter = fly map there.
- Color is never the only signal: grade text includes value; steep bands have labels.
- Run axe: add `@axe-core/playwright` dev dep and an e2e test asserting no serious/critical violations on the main page
  (mocked network).

### 7.6 Error & empty states review
- Every async operation: loading indicator, error message with Retry, cancel where long (profile building → "Cancel").
- Offline: listen to `online`/`offline` events → banner "You're offline — map tiles and routing unavailable".

### 7.7 Tests
- E2E `tests/e2e/layout.spec.ts`: mobile project — sheet collapsed initially; after routing sheet goes to half; drag
  handle up → full; desktop project — side panel visible, chart docked; units switch updates stat labels to km/m.
- Visual check: take screenshots (1×) of mobile and desktop with a mocked route and look at them; fix overlaps.

## Acceptance
- `npm run check` + e2e (incl. axe) pass.
- No overlapping UI on 360×740, 390×844, 768×1024, 1366×768, 1920×1080 (screenshot each with Playwright, inspect).
- PROGRESS.md / DECISIONS.md updated.
