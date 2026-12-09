# Changelog

## Unreleased
- Truck fuel page: modelled fuel use, terrain impact and a cruising-speed comparison for a 55,000 lb tractor-trailer (estimates only, not validated against real data; see docs/truck/FINAL_REPORT.md)
- Terrain exaggeration defaults to 50× (slider 1–100×)
- Modern compact UI: glass cards, SVG icons, collapsible route planner and elevation legend

## 1.0.0
- Phase 00: scaffold, CI, GitHub Pages deploy
- Phase 01: 3D terrain map with elevation tint, hillshade, legend, inspect popup
- Phase 02: Terrarium elevation sampler with tile cache
- Phase 03: Photon geocoding, OSRM/ORS routing, waypoint UI
- Phase 04: profile computation (despike, smoothing, grades, climbs, steep sections)
- Phase 05: grade-colored profile chart synced with the map
- Phase 06: live GPS tracking, look-ahead, alerts, simulator
- Phase 07: responsive layout (bottom sheet / side panel), dark mode, full settings, accessibility
- Phase 08: URL sharing, last route, recent searches, GPX import/export, PWA
- Phase 09: robustness tests, attribution, docs, README screenshots, release
