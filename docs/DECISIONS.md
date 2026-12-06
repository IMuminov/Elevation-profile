# Decisions & deviations log

Format: `YYYY-MM-DD · Phase NN · Decision — Reason`

- 2026-12-06 · Planning · Use MapLibre GL v6 `color-relief` layer for hypsometric tint — native, GPU-rendered, no custom tile protocol needed. Fallback if unavailable: a custom `addProtocol('tint', …)` that colorizes Terrarium tiles in a worker.
- 2026-12-06 · Planning · Sample route elevations from the same Terrarium tiles the map uses — no elevation API limits, map and chart agree.
- 2026-12-06 · Planning · OSRM demo (no key) as default router, OpenRouteService `driving-hgv` (free user key) for truck routing.
