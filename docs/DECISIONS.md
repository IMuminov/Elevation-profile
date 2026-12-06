# Decisions & deviations log

Format: `YYYY-MM-DD · Phase NN · Decision — Reason`

- 2026-12-06 · Planning · Use MapLibre GL v6 `color-relief` layer for hypsometric tint — native, GPU-rendered, no custom tile protocol needed. Fallback if unavailable: a custom `addProtocol('tint', …)` that colorizes Terrarium tiles in a worker.
- 2026-12-06 · Planning · Sample route elevations from the same Terrarium tiles the map uses — no elevation API limits, map and chart agree.
- 2026-12-06 · Planning · OSRM demo (no key) as default router, OpenRouteService `driving-hgv` (free user key) for truck routing.
- 2026-12-06 · Phase 00 · Pinned versions: vite 8.4.1, typescript 6.0.3 (npm resolved TS 6 as compatible with typescript-eslint 8.74; the Vite template suggested TS 7 but it was not used), vitest 5.1.2, eslint 10.16.0, typescript-eslint 8.74.0, maplibre-gl 6.21.0, uplot 1.6.32, @playwright/test 1.65.2, jsdom 31.0.1. Added `@types/node` and `types: ["vite/client","node"]` so `playwright.config.ts` (uses `process.env`) type-checks.
- 2026-12-06 · Phase 00 · Added `docs`, `phases`, `scripts`, CLAUDE.md to `.prettierignore` — keep planning docs byte-for-byte as authored.
- 2026-12-06 · Phase 00 · Playwright launches Chromium with `--no-sandbox` when `PW_CHROMIUM_PATH` is set (cloud container runs as root).
- 2026-12-06 · Phase 00 · Workflow action versions: checkout@v4, setup-node@v4, configure-pages@v5, upload-pages-artifact@v3, deploy-pages@v4 (plan defaults; not re-verified).
