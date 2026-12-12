# US Elevation Profile

A static web app showing a 3D elevation-tinted map of the US, truck routes, an interactive
elevation profile, and live GPS tracking with a "what's ahead" look-ahead.

**Live:** https://imuminov.github.io/Elevation-profile/

| Desktop | Phone |
|---|---|
| ![Desktop](docs/img/desktop.png) | ![Phone](docs/img/mobile.png) |

(Screenshots use sample loads and costs with the network mocked; retake them with `docs/review/design-review/walkthrough.mjs`.)

## Features

- 3D terrain, hillshade and hypsometric tint (MapLibre GL, Terrarium DEM tiles)
- Search (Photon), tap-on-map waypoints, up to 3 stops, Valhalla truck routing with optional OpenRouteService HGV
- Elevation profile (uPlot) colored by grade, synced with the map; climb/descent/max-grade stats, steep-section list
- Live GPS position snapped to the route, "What's ahead" (net climb, next steep grade), optional steep alerts, simulator
- Shareable links, GPX import/export, remembered last route and recent searches
- Imperial / metric everywhere, dark mode, keyboard/screen-reader support, installable PWA with tile caching

## Pages

A bottom bar on a phone (a side rail on an iPad) opens the pages:

- **Loads**: the loads your Telegram bot saved, by week. Each week shows **Gross** and **Net** side by side; a load shows its gross over `net $…`. The gear opens Settings.
- **Map** and **Elevation**: the 3D terrain map, the route planner, the grade-coloured elevation profile and live GPS.
- **Fuel** (`Now · Fill-ups · Days`): *Now* is the current route's fuel forecast (with Speed vs fuel and Compare routes as their own screens); *Fill-ups* lists the diesel fill-ups by week; *Days* lists the days the Trip Logger phone recorded, and a day opens its figures, timeline, stops, weather, fill-up intervals and where the fuel went.
- **Finance** (`Week · Month · Costs`): your net profit for the week, each load's receipt (gross − company cut − fuel − DEF − tolls = net), months, and the costs you enter (weekly, per mile, one-offs). It is the same net the Loads page shows.
- **Settings** (the gear; the bottom item on the rail): the truck (weight, MPG, cruising speed, advanced model), the trip recorder (recorded days, import files, check the bot, model calibration), Night mode and Log out. Everything is stored on this device.

## Truck Optimization

The Fuel page estimates diesel use for the active route: current and trip MPG, trip and remaining fuel, trip cost (from the price of your latest fill-ups) and the fuel impact of terrain compared with a flat road. One slider compares cruising speeds (55–75 mph by default) and describes the fuel and time trade-off in a sentence.

- Truck settings (weight, typical MPG, normal cruising speed; more under Advanced truck model) are on **Settings** and are stored in your browser only.
- It uses a physics model (road load, a Willans fuel model, an approximate engine and transmission), run in a Web Worker. No paid service or API key is needed.
- **These are estimates.** The model starts from published ratings and engineering priors, has not been validated against measured fuel data, ignores wind, weather and traffic, and labels speed scenarios as hypothetical because the app has no speed-limit data.
- Details: `docs/truck/FINAL_REPORT.md` (architecture, assumptions, equations, tests, performance) and `docs/truck/generated/EXAMPLES.md`.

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
