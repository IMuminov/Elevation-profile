# US Elevation Profile

A static web app showing a 3D elevation-tinted map of the US, driving routes (car or truck), an interactive
elevation profile, and live GPS tracking with a "what's ahead" look-ahead.

Live: https://imuminov.github.io/Elevation-profile/

## Features (planned / in progress)

- 3D terrain, hillshade and hypsometric tint (MapLibre GL)
- Search + map-tap waypoints, OSRM / OpenRouteService (HGV) routing
- Elevation profile colored by grade, synced with the map
- Live location snapped to route, climbs/descents ahead, steep-grade warnings
- URL sharing, GPX import/export, installable PWA

## Development

```
npm ci
npm run dev        # http://localhost:5173
npm run check      # lint + typecheck + unit tests + build
npm run e2e -- --trace off
```

## Deployment

GitHub Actions builds and deploys `dist/` to GitHub Pages on every push to `main`. One-time setup:
**Settings → Pages → Build and deployment → Source: GitHub Actions**.
Cloudflare Pages also works: build command `npm run build`, output `dist`, Node 22 (Vite `base` is `./`).

## Data sources & attribution

OpenFreeMap / © OpenStreetMap contributors · AWS Terrain Tiles (Mapzen; USGS 3DEP, SRTM, GMTED, ETOPO1) ·
Photon by komoot (geocoding) · OSRM demo server (routing) · OpenRouteService (truck routing, user-supplied key).

## Phase workflow

The project is built in phases (`phases/NN-*.md`, tracked in `docs/PROGRESS.md`); `scripts/run-phases.sh` runs
them headlessly in a terminal. Rules for contributors/agents are in `CLAUDE.md`; the spec is `docs/PLAN.md`.
