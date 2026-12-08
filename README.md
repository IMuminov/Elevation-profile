# US Elevation Profile

A static web app showing a 3D elevation-tinted map of the US, truck routes, an interactive
elevation profile, and live GPS tracking with a "what's ahead" look-ahead.

**Live:** https://imuminov.github.io/Elevation-profile/

| Desktop | Phone |
|---|---|
| ![Desktop](docs/img/desktop.png) | ![Phone](docs/img/mobile.png) |

(Screenshots use mocked fixture terrain tiles.)

## Features

- 3D terrain, hillshade and hypsometric tint (MapLibre GL, Terrarium DEM tiles)
- Search (Photon), tap-on-map waypoints, up to 3 stops, Valhalla truck routing with optional OpenRouteService HGV
- Elevation profile (uPlot) colored by grade, synced with the map; climb/descent/max-grade stats, steep-section list
- Live GPS position snapped to the route, "What's ahead" (net climb, next steep grade), optional steep alerts, simulator
- Shareable links, GPX import/export, remembered last route and recent searches
- Imperial / metric everywhere, dark mode, keyboard/screen-reader support, installable PWA with tile caching

## How to use

1. **Search** a start and destination (or tap the 🗺 button, then the map; or type `lat, lng`). Pick an alternative route.
2. **Truck routing:** Valhalla works without a key. Under Settings, enter the loaded combination dimensions and gross weight. Defaults assume a 53-foot dry van, 65 feet overall, 13 ft 6 in high, 8 ft 6 in wide, and 80,000 lb.
3. **Profile:** hover/drag the chart to move the map marker; use the window buttons to zoom to the next 10/50/100 miles.
4. **Live mode:** "Start live (GPS)" (HTTPS or localhost only) or "Simulate" to preview the look-ahead. Don't use the app
   while driving — have a passenger operate it.
5. **Share / GPX:** "Share" copies a link that restores the route; "Import GPX" / "Export GPX" in the route panel.

## Development

```
npm ci
npm run dev        # http://localhost:5173
npm run check      # lint + typecheck + unit tests + build
npm run e2e -- --trace off   # Playwright (mocked network)
```

See `CLAUDE.md` for conventions, `docs/PLAN.md` for the specification, `docs/DECISIONS.md` for deviations and
`docs/QA.md` for the manual checklist.

## Deployment

GitHub Actions builds and deploys `dist/` to GitHub Pages on every push to `main`. One-time setup:
**Settings → Pages → Build and deployment → Source: GitHub Actions**.
Cloudflare Pages also works: build command `npm run build`, output `dist`, Node 22 (Vite `base` is `./`).

## Data sources & attribution

- Basemap: © OpenStreetMap contributors, OpenFreeMap
- Terrain: Mapzen/AWS Terrain Tiles (USGS 3DEP, SRTM, GMTED, ETOPO1)
- Search: Photon by komoot; Routing: Valhalla (FOSSGIS, OpenStreetMap) / optional OpenRouteService

## Known limitations

- The public Valhalla server has fair-use and trip-size limits. Routing uses mapped truck restrictions. Check posted signs, current closures, and the final approach. Illinois DOT restrictions appear at street zoom as a separate reference layer.
- Truck routes request elevation from Valhalla at 50 m intervals. Other routes, or routes with unavailable elevation, use terrain tiles. Estimated grades use a 500 m window and may differ from the posted grade, particularly on bridges and in tunnels.
- GPS tracking works only while the page is open (browsers suspend background pages); the wake lock helps.
- US coverage only (search is restricted to the US).
- "Save route for offline" corridor prefetch is not implemented; tiles are cached as you view them.
