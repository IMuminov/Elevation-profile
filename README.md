# US Elevation Profile

A static web app showing a 3D elevation-tinted map of the US, truck routes, an interactive
elevation profile, and live GPS tracking with a "what's ahead" look-ahead.

**Live:** https://imuminov.github.io/Elevation-profile/

| Desktop | Phone |
|---|---|
| ![Desktop](docs/img/desktop.png) | ![Phone](docs/img/mobile.png) |

Desktop shows **Weeks → Week** at 1440 × 900 (night); the phone shows **Today** at 390 × 844 with the bottom bar
`Today · Weeks · Map`. Both use sample loads and costs with the network mocked; retake them with
`docs/review/design-review/walkthrough.mjs` (see the comment at its top).

![Map](docs/img/map.png)

The **Map** at 1440 × 900 with a sample two-stop route (real basemap and terrain tiles; the route is a test fixture):
the look button (here *Satellite*, the look it switches to) and **3D** sit under zoom, compass and full screen.

## Features

- 3D terrain, hillshade and hypsometric tint (MapLibre GL, Terrarium DEM tiles)
- Two map looks, one button on the map flips them: **Map** (the road map with height colours and shading) and **Satellite** (USGS aerial photos under the roads and names); a **3D** button tilts the terrain (off until you tap it). Nothing else to set, and nothing of the map is downloaded until you open the Map page
- Search (Photon), tap-on-map waypoints, up to 3 stops, Valhalla truck routing with optional OpenRouteService HGV
- Elevation profile (uPlot) colored by grade, synced with the map; climb/descent/max-grade stats, steep-section list
- Live GPS position snapped to the route: miles to go, the elevation and grade under the truck, the next steep grade, optional steep alerts, and a new route from where you are when you leave the planned one
- Shareable links, GPX import/export, remembered last route and recent searches
- Imperial / metric everywhere, dark mode, keyboard/screen-reader support, installable PWA with tile caching

## Pages

Three pages, grouped by the question you ask: `Today · Weeks · Map`, plus Settings. A bottom bar on a phone (a side rail
from 600 px wide: iPad, desktop, a rotated phone) opens them:

- **Today** (the opening page): the load now, with its phase, time and miles so far, or *Between loads since …* with the next booked load under it; **This week so far** (net, per hour of the week's 168, trips, loaded miles); **Fuel now** (the current route's fuel forecast, with Speed vs fuel and Compare routes as their own screens) and what needs attention, data gaps included (a fill-up without trip miles, a day the phone did not record, a load without weight or rate, a delivered load with no Delivered tap and no recording).
- **Weeks** (`Week · Trips · Month`): log in with Telegram here. *Week* shows the week's net (the paycheck), where the gross went, the week in order (each trip and the time between loads), the 168 hours, fuel and a settled week's pay statement; *Trips* lists every trip; *Month* the months with their weeks. A trip opens its screen: the receipt (gross − company − fuel − tolls = earned, then net), the tolls you paid, the trip in time and its stops, the load, miles, fuel (with its background estimate: Retry, Recalculate), road, weather, driving, Open the route on the Map, Show the recorded track, and **Correct the pickup and delivery times** (the four moments, prefilled with what is used now and its source; the recorded stops near each are offered; each can be cleared). The header's **Data** holds the sources: Fill-ups (the log, MPG and price charts), Recorded days (the Trip Logger's days, Import files, Check the bot), Costs, Statements and the Mileage log; **+** adds a cost.
- **Map**: the 3D terrain map, the route planner and live GPS, with two views: `Route · Elevation`. *Route* is the map with the route card: miles and time, fuel, tolls and fuel + tolls, the time you **Leave**, and **Compare routes**, head to head: the best route for the driver against one other, row by row in the driver's order (weather, time to get there, tolls + fuel, distance; climb settles a tie), with one sentence saying which to take and what it costs; long trips get up to two other ways to go through other parts of the country; tolls, the weather on each route side by side, the truck and payment settings open from the same card. While planning the map shows the whole trip, and on a wide screen the chart under it can be hidden. *Elevation* is the grade-coloured profile with total climb, total descent, the highest point, the steepest grade and the list of steep grades; on a wide screen the profile also sits in a band under the map. While driving a bar shows miles to go, elevation, grade, the next steep grade and Stop. The map's buttons (top right): zoom and compass, full screen, the look (Map ⇄ Satellite) and 3D; night mode is in Settings → Appearance.
- **Settings** (the gear; the bottom item on the rail): the truck (weight, MPG, cruising speed, advanced model), the fuel model's calibration, Appearance (Night mode, the colour scheme, classic grade colours) and Log out. Everything is stored on this device. **Colour scheme** also has *Liquid Glass*: glass buttons, menus and sheets as on iOS 27, with a slider from *More Clear* to *More Tinted*.

Links from before the pages were regrouped still work (in any letter case): `?tab=money`, `?tab=trips`, `?tab=loads`, `?tab=finance` and `?tab=fuel` open Weeks, `?tab=elevation` opens the Map on its Elevation view.

## Truck Optimization

**Today → Fuel now** estimates diesel use for the active route: current and trip MPG, trip and remaining fuel, trip cost (from the price of your latest fill-ups) and the fuel impact of terrain compared with a flat road. One slider compares cruising speeds (55–75 mph by default) and describes the fuel and time trade-off in a sentence.

- Truck settings (weight, typical MPG, normal cruising speed; more under Advanced truck model) are on **Settings** and are stored in your browser only.
- It uses a physics model (road load, a Willans fuel model, an approximate engine and transmission), run in a Web Worker. No paid service or API key is needed.
- **These are estimates.** The model starts from published ratings and engineering priors, has not been validated against measured fuel data, ignores wind, weather and traffic, and labels speed scenarios as hypothetical because the app has no speed-limit data.
- Details: `docs/truck/FINAL_REPORT.md` (architecture, assumptions, equations, tests, performance) and `docs/truck/generated/EXAMPLES.md`.

## How to use

Routes, the profile and live GPS are on the **Map** page. Under the planner card, one switch — **Route · Elevation** —
chooses what the page shows; it is the same on every screen size (on a phone it stays at the top of the chart).

1. **Search** a start and destination (or tap the 🗺 button, then the map; or type `lat, lng`). The route is found as
   soon as both are set; pick another one under **Compare routes** (the best route against another, row by row: weather, time, tolls + fuel, distance, climb). Set **Leave** to plan a later start: the weather, arrival, tolls and fuel follow it.
2. **Truck routing:** Valhalla works without a key. Under the route panel's Settings button (the gear on the Map), enter the loaded combination dimensions and gross weight. Defaults assume a 53-foot dry van, 65 feet overall, 13 ft 6 in high, 8 ft 6 in wide, and 80,000 lb.
3. **Profile:** open the *Elevation* view (or the chart's Expand button, or the Elevation row on the route card); hover/drag the chart to move the map marker; tap a steep grade to see it on the chart and the map; the span button zooms to the next 10/50/100 miles.
4. **Driving:** "Start driving" on the route card (HTTPS or localhost only). If you take a different road, a new route
   is found from where you are, by itself; "New route from here" asks for it at once. Don't use the app while driving —
   have a passenger operate it.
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

## Android app

The site also runs inside an Android app that is kept in a separate, private repository (its manual, phone test list
and architecture notes are there). Inside the app the page gets a few extra features through a small native bridge
(`src/native/`): the phone's recorded trip days, saving files to the phone, keeping the screen on, and app updates.
Every one of them is optional: the page checks what the app offers (`app.info`) and works the same in a plain browser.

## Deployment

GitHub Actions builds and deploys `dist/` to GitHub Pages on every push to `main`. One-time setup:
**Settings → Pages → Build and deployment → Source: GitHub Actions**.
Cloudflare Pages also works: build command `npm run build`, output `dist`, Node 22 (Vite `base` is `./`).

## Data sources & attribution

- Satellite look: [USGS The National Map](https://www.usgs.gov/programs/national-geospatial-program/national-map) (US public domain)

- Basemap: © OpenStreetMap contributors, OpenFreeMap
- Terrain: Mapzen/AWS Terrain Tiles (USGS 3DEP, SRTM, GMTED, ETOPO1)
- Search: Photon by komoot; Routing: Valhalla (FOSSGIS, OpenStreetMap) / optional OpenRouteService

## Known limitations

- The public Valhalla server has fair-use and trip-size limits. Routing uses mapped truck restrictions. Check posted signs, current closures, and the final approach.
- Truck routes request elevation from Valhalla at 50 m intervals. Other routes, or routes with unavailable elevation, use terrain tiles. Estimated grades use a 500 m window and may differ from the posted grade, particularly on bridges and in tunnels.
- GPS tracking works only while the page is open (browsers suspend background pages); the wake lock helps.
- US coverage only (search is restricted to the US).
- "Save route for offline" corridor prefetch is not implemented; tiles are cached as you view them.
