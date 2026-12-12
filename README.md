# US Elevation Profile

A static web app showing a 3D elevation-tinted map of the US, truck routes, an interactive
elevation profile, and live GPS tracking with a "what's ahead" look-ahead.

**Live:** https://imuminov.github.io/Elevation-profile/

| Desktop | Phone |
|---|---|
| ![Desktop](docs/img/desktop.png) | ![Phone](docs/img/mobile.png) |

Desktop shows **Money → Week** at 1440 × 900 (night); the phone shows **Today** at 390 × 844 with the bottom bar
`Today · Trips · Money · Map`. Both use sample loads and costs with the network mocked; retake them with
`docs/review/design-review/walkthrough.mjs` (see the comment at its top).

## Features

- 3D terrain, hillshade and hypsometric tint (MapLibre GL, Terrarium DEM tiles)
- Six map looks in the terrain options (layers button): **Map**, **Shaded** (strong shading from four directions), **Swiss** (soft, even shading), **Atlas** (atlas colours by height: green lowlands, brown hills, white peaks), **Satellite** (USGS aerial photos over the terrain, with roads and names) and **Topo** (the USGS topo map); the immersive view keeps its own look, Satellite unless you pick another; there Satellite is clean (no street lines, road names or shop pins; town, water and peak names stay), and the photos and terrain around you are fetched ahead and kept on the device so they sharpen sooner
- Search (Photon), tap-on-map waypoints, up to 3 stops, Valhalla truck routing with optional OpenRouteService HGV
- Elevation profile (uPlot) colored by grade, synced with the map; climb/descent/max-grade stats, steep-section list
- Live GPS position snapped to the route, "What's ahead" (net climb, next steep grade), optional steep alerts, simulator
- Shareable links, GPX import/export, remembered last route and recent searches
- Imperial / metric everywhere, dark mode, keyboard/screen-reader support, installable PWA with tile caching

## Pages

Four pages, grouped by the question you ask: `Today · Trips · Money · Map`, plus Settings. A bottom bar on a phone
(a side rail from 600 px wide: iPad, desktop, a rotated phone) opens them:

- **Today** (the opening page): the live or next load, the week so far (net, gross, fuel, miles), **Fuel now** (the current route's fuel forecast, with Speed vs fuel and Compare routes as their own screens) and what needs attention.
- **Trips** (`Days · Fill-ups · Recorded`): *Days* lists the days the Trip Logger phone recorded, and a day opens its figures, timeline, stops, weather, fill-up intervals and where the fuel went; *Fill-ups* lists the diesel fill-ups by week with the MPG and price charts; *Recorded* holds the saved days, Import files and Check the bot.
- **Money** (`Week · Month · Costs`): log in with Telegram here. *Week* shows the net profit, where the gross went and the week's loads; a load opens in place (figures, stops, Show route on map, Receipt: gross − company cut − fuel − DEF − tolls = net). *Month* has the months and the mileage log; *Costs* the costs you enter (weekly, per mile, one-offs).
- **Map**: the 3D terrain map, the route planner and live GPS, with four views: `Route · Elevation · Tolls · Live`. On a phone *Elevation* shows the grade-coloured profile over the whole page (the corner Map button goes back); wider screens dock it under the map. **Immersive view** (the framed-mountain button under the map's zoom buttons; on an iPad also in the elevation chart's header) hides everything but the map — planner, view chips, sheet or chart, stats bar, page bar, 3D / night / full-screen buttons — and tilts it into 3D, on aerial photos by default. What stays: zoom, compass, terrain options (layers), Exit, **My location** (**Follow** while driving: dragging the map stops following, zoom and tilt keep it) and **Tilt** (flat → 45° → 70°). Esc or leaving the Map ends it.
- **Settings** (the gear; the bottom item on the rail): the truck (weight, MPG, cruising speed, advanced model), the fuel model's calibration, Appearance (Night mode, the colour scheme, classic grade colours) and Log out. Everything is stored on this device.

Links from before the pages were regrouped still work (in any letter case): `?tab=loads` and `?tab=finance` open Money, `?tab=fuel` opens Trips, `?tab=elevation` opens the Map on its Elevation view.

## Truck Optimization

**Today → Fuel now** estimates diesel use for the active route: current and trip MPG, trip and remaining fuel, trip cost (from the price of your latest fill-ups) and the fuel impact of terrain compared with a flat road. One slider compares cruising speeds (55–75 mph by default) and describes the fuel and time trade-off in a sentence.

- Truck settings (weight, typical MPG, normal cruising speed; more under Advanced truck model) are on **Settings** and are stored in your browser only.
- It uses a physics model (road load, a Willans fuel model, an approximate engine and transmission), run in a Web Worker. No paid service or API key is needed.
- **These are estimates.** The model starts from published ratings and engineering priors, has not been validated against measured fuel data, ignores wind, weather and traffic, and labels speed scenarios as hypothetical because the app has no speed-limit data.
- Details: `docs/truck/FINAL_REPORT.md` (architecture, assumptions, equations, tests, performance) and `docs/truck/generated/EXAMPLES.md`.

## How to use

Routes, the profile and live GPS are on the **Map** page.

1. **Search** a start and destination (or tap the 🗺 button, then the map; or type `lat, lng`). Pick an alternative route.
2. **Truck routing:** Valhalla works without a key. Under the route panel's Settings button (the gear on the Map), enter the loaded combination dimensions and gross weight. Defaults assume a 53-foot dry van, 65 feet overall, 13 ft 6 in high, 8 ft 6 in wide, and 80,000 lb.
3. **Profile:** open the Map's *Elevation* view; hover/drag the chart to move the map marker; use the window buttons to zoom to the next 10/50/100 miles.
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

- Satellite and Topo looks: [USGS The National Map](https://www.usgs.gov/programs/national-geospatial-program/national-map) (US public domain)

- Basemap: © OpenStreetMap contributors, OpenFreeMap
- Terrain: Mapzen/AWS Terrain Tiles (USGS 3DEP, SRTM, GMTED, ETOPO1)
- Search: Photon by komoot; Routing: Valhalla (FOSSGIS, OpenStreetMap) / optional OpenRouteService

## Known limitations

- The public Valhalla server has fair-use and trip-size limits. Routing uses mapped truck restrictions. Check posted signs, current closures, and the final approach. Illinois DOT restrictions appear at street zoom as a separate reference layer.
- Truck routes request elevation from Valhalla at 50 m intervals. Other routes, or routes with unavailable elevation, use terrain tiles. Estimated grades use a 500 m window and may differ from the posted grade, particularly on bridges and in tunnels.
- GPS tracking works only while the page is open (browsers suspend background pages); the wake lock helps.
- US coverage only (search is restricted to the US).
- "Save route for offline" corridor prefetch is not implemented; tiles are cached as you view them.
