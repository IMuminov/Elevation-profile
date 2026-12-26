# Progress

Tick each box when done. The phase runner reads the `## Phase NN` headings and the `- [x] PHASE COMPLETE` line.

## Phase 00 — Scaffold & CI/CD
- [x] 0.1 Scaffold (Vite + TS, deps pinned)
- [x] 0.2 Config files (tsconfig, vite, vitest, eslint, prettier, playwright)
- [x] 0.3 npm scripts
- [x] 0.4 App shell, store, dom/toast/units/http/debounce utils
- [x] 0.5 Tests (units, store, http, e2e smoke)
- [x] 0.6 CI + deploy workflows
- [x] 0.7 README
- [x] PHASE COMPLETE

## Phase 01 — 3D terrain map
- [x] 1.1 Color ramp + tests
- [x] 1.2 createMap (basemap fetch w/ fallback, controls, error toasts)
- [x] 1.3 Terrain layers (color-relief + hillshade + dimmed landcover, sky, terrain)
- [x] 1.4 Terrain controls (3D toggle, exaggeration, tint, hillshade)
- [x] 1.5 Legend with cursor elevation readout
- [x] 1.6 main.ts wiring, `window.__store`/`__map` via dev or `?debug`
- [x] 1.7 E2E (mocked) + @network Colorado screenshot verified visually
- [x] PHASE COMPLETE

## Phase 02 — Elevation sampling library
- [x] 2.1 terrarium decode
- [x] 2.2 tileMath
- [x] 2.3 tileCache (LRU, dedupe, semaphore, NaN tiles)
- [x] 2.4 sampler (bilinear, sampleMany, chooseDemZoom)
- [x] 2.5 decodeImage
- [x] 2.6 Legend uses sampler; click-to-inspect popup; `window.__sample` in dev/`?debug`
- [x] 2.7 Unit tests
- [x] 2.8 @network sanity test run with real tiles
- [x] PHASE COMPLETE

## Phase 03 — Geocoding & routing
- [x] 3.1 Fixtures (photon, osrm, ors)
- [x] 3.2 Photon geocoder + coordinate parsing
- [x] 3.3 Routing providers (OSRM, ORS HGV) + error mapping
- [x] 3.4 Search box (combobox, debounce, abort, keyboard)
- [x] 3.5 Route panel (stops, swap, provider, summaries, use my location, ep:set-waypoint)
- [x] 3.6 Settings dialog (units, provider, ORS key)
- [x] 3.7 Markers (draggable, pick-on-map) + route layers (alts clickable, fit bounds)
- [x] 3.8 Routing controller (abort, OSRM 1 req/s)
- [x] 3.9 Unit + e2e tests
- [x] PHASE COMPLETE

## Phase 04 — Profile computation
- [x] 4.1 geo.ts
- [x] 4.2 polyline.ts (resample, nearest point, distance lookup)
- [x] 4.3 filters (fillNaN, median3, movingAverage, despike, presets)
- [x] 4.4 grades (computeGrades, classes, steep sections)
- [x] 4.5 stats (hysteresis ascent/descent, climbs/descents, windowStats)
- [x] 4.6 buildProfile (+ perf test)
- [x] 4.7 Profile controller + `profileProgress` + temporary summary text in route panel
- [x] 4.8 Unit tests (coverage of src/profile ≥ 96 %), e2e (mocked) + @network real run
- [x] PHASE COMPLETE

## Phase 05 — Profile chart & map sync
- [x] 5.1 gradePaint (grade fill w/ decimation, steep bands, position marker)
- [x] 5.2 profileChart (uPlot, tooltip, touch scrubbing, click/dblclick, window API)
- [x] 5.3 Window controls + overview strip
- [x] 5.4 Profile panel (stats tiles, legend, steep list, loading/error/retry)
- [x] 5.5 Map sync (grade-gradient route, hover point, map→chart hover, click→flyTo)
- [x] 5.6 Unit + e2e tests (screenshots checked on desktop & Pixel 7)
- [x] PHASE COMPLETE

## Phase 06 — Live location & look-ahead
- [x] 6.1 tracker (windowed search, locus-aware monotonic preference, off-route counter)
- [x] 6.2 lookahead
- [x] 6.3 geolocation wrapper
- [x] 6.4 simulator (multiplier, detour, jitter)
- [x] 6.5 live controller (speed EMA, ETA, wake lock, alerts)
- [x] 6.6 map "you" layers, accuracy circle, follow mode + re-center
- [x] 6.7 live controls, ahead panel, off-route banner, safety dialog, alerts setting
- [x] 6.8 Unit + e2e tests (simulator, GPS, off-route)
- [x] PHASE COMPLETE

## Phase 07 — Layout & UX polish
- [x] 7.1 layout shell + bottom sheet
- [x] 7.2 visual polish, icons, dark mode
- [x] 7.3 units everywhere
- [x] 7.4 full settings dialog
- [x] 7.5 accessibility (aria-live, chart keyboard, axe)
- [x] 7.6 offline banner / error states
- [x] 7.7 layout e2e + screenshots
- [x] PHASE COMPLETE

## Phase 08 — Persistence, sharing, GPX, PWA
- [x] 8.1 URL state + share
- [x] 8.2 last route + recent searches
- [x] 8.3 GPX import/export
- [x] 8.4 PWA (manifest, SW, update toast)
- [ ] 8.5 offline route save (deferred, see DECISIONS)
- [x] PHASE COMPLETE

## Phase 09 — Hardening & release
- [x] 9.1 review pass
- [x] 9.2 performance (partial, see DECISIONS)
- [x] 9.3 robustness e2e
- [x] 9.4 docs (QA.md, README, attribution)
- [x] 9.5 Lighthouse
- [x] 9.6 release 1.0.0
- [x] PHASE COMPLETE

## iPad driving release (2026-12-08)
- [x] Baseline screenshots + startup measurements (`docs/review/`)
- [x] Planner-first startup, single routing request, map retry
- [x] Workspace layout: sidebar collapse/reopen, persistent stats strip, Split View two-row strip
- [x] Google Maps-style basemap palette (day/night), route casing
- [x] Expand elevation / Restore map, chart range menu
- [x] Grade in 3 sec
- [x] Exaggeration 1–10× (default 3×) + migration
- [x] Toll comparison and official tariffs (separate commit): OH/PA/NJ Turnpikes verified, FHWA T-1 inventory (298 facilities), lazy regional files, matcher, cost comparison, toll-avoiding candidate (see docs/TOLLS.md)
- [x] Tolls Part 1 (docs/TOLLS_RUNBOOK.md): one adapter per operator (`scripts/tolls/ops/`), regional output files, statuses (trucks-prohibited, local, out-of-scope), tiers and inventory additions in the coverage file, class normalizer, "My transponder", dynamic price ranges, per-operator report, `tolls-refresh.yml` and `tolls-watch.yml`; unit tests `tollFramework.test.ts` and new cases in the toll tests
- [x] Expanded elevation: swipe left/right on the chart pans the range (hold-and-drag scrubs)
- [x] "Back to current elevation" button while driving

## Finance feature (outside the numbered phases; see docs/FINANCE.md)
- [x] Frontend: lazy Finance page (week/month, totals, loads, transactions, legacy, detail, add/correct/void expense, CSV link)
- [x] Fuel estimate from the existing Truck forecast (route this load / use current route), saved against the load revision
- [x] Refresh on open/foreground + 20 s poll, last data kept on failure, retry state
- [x] Public-site redirect to the owner hostname; SW never caches `/api/*`
- [x] Unit + mocked e2e tests (iPad landscape/portrait/phone, axe light/dark)
- [ ] Deployed to Cloudflare staging/production (needs owner's Cloudflare + Telegram access; see load-profit-bot docs/CUTOVER.md)

## Navigation redesign (phases/nav/PLAN.md)
- [x] Part 1 — Navigation shell: bottom tab bar (phone) / side rail (≥ 600 px), Loads · Map · Fuel, `?tab=`, history, Truck/Finance buttons removed
- [x] Part 2 — Loads: weeks, weekly gross, LIVE (phone list + iPad rail with detail pane, Show/Open route on map)
- [x] Part 3 — Map menu (Route · Elevation · Tolls · Live; saved choice, live load's route auto-loaded, Trip details popover removed)
- [x] Part 4 — Fuel estimate per load (saved on this device; D1 default, Part 4b not started)
- [x] Part 5 — Fuel page (This trip · By week · Truck; rail shows weeks + trip + settings together)
- [x] Part 4b — Fuel estimates saved on the bot (website side done; bot branch `claude/fuel-storage` not yet deployed)
- [ ] Part 6 — Polish, accessibility, docs
- [x] Fuel page: **Fill-ups** view — the diesel fill-ups logged in the bot (`src/fuel/fillups.ts`, `fillupsView.ts`); needs the bot's `main` deployed to show data
- [x] Fill-ups kept on this device (`src/fuel/fillupStore.ts`): shown offline, merged from the bot, nothing dropped
- [x] Phone pages: separate Elevation tab (graph only, bigger live tag), Map page without chart or strip, sheet sized to content
- [x] Stats strip: equal cells, one number size, hide/show button (chart takes the room)
- [x] Icons for clear actions; decluttered Loads (timeline, Details) and Fuel (Details, fill-up tiles and rows); iPhone/iPad screenshots checked
- [x] Diesel price from the bot's fill-ups (7 days before each delivery, gallon-weighted; fallback last 3); typed diesel price removed from Truck settings, Tolls and Finance

## Trip Logger (Android recorder, `android/`; see android/README.md). Full plan and status: `phases/trip/PLAN.md`
- [x] Foreground service: GPS 1 Hz, accelerometer 50 Hz → 1 s summaries, barometer; records while charging + delay, manual override, restarts after boot/update
- [x] Mount auto-calibration (forward/lateral from GPS), GPS-referenced gravity filter
- [x] Local SQLite store, parked thinning, 30-day retention of uploaded rows (120-day rule removed in 0.2.0)
- [x] Batched gzip upload with backoff (format: docs/trip-logger/UPLOAD.md); GPX/CSV export to Downloads
- [x] JVM unit tests (19), assembleDebug, lintDebug (no errors)
- [x] Trip Part 1 (0.2.0): never delete un-uploaded rows + storage warnings; date-range export, Share as one zip, midnight auto-export; steady-cruise thinning (built, off by default); owner release keystore signing; stationary engine-vibration detector (DB v2, upload v2); Engine on/off label buttons + notification actions; 32 JVM tests
- [x] First real export reviewed (0.1.0 data); 0.2.1: phone-handling detection (`handled` motion flag, fast gravity recovery); 34 JVM tests
- [x] Second real export reviewed (2026-12-11, 447 mi Denver → Utah); 0.4.0: change-based thinning on by default, only the columns the web app reads, no GPX, 50 Hz motion gate; bot keeps the new columns (DECISIONS 2026-12-12); 44 JVM tests
- [x] Trip Part 2: receiving endpoint on the bot Worker (`load-board-bot` main; deployed by the owner 2026-12-11, the phone's uploads arrive): `POST /api/trip/batch` (v1+v2, strict checks, upsert on device+ts), R2 storage by UTC date + day index, `GET /api/trip/days`, `GET /api/trip/day/:date` (merged, or `?raw=1` + `/api/trip/object`); bot tests 62 pass; curl replay against local workerd
- [ ] Tested on the real phone in the truck
- [x] Trip Part 3: web `src/trip/` — CSV / Share-zip / bot parsers (unit-tested, synthetic fixtures in `tests/fixtures/trip/`), IndexedDB store of recorded days, Fuel → **Recorded** view (import, bot day list, Show on map, Remove), speed-coloured map track; e2e `tests/e2e/trip.spec.ts` (phone + iPad, mocked network)
- [x] Trip Part 4: `src/trip/` pure analysis — stop detection, engine state (vert_std rule + owner's Engine on/off taps, honest `unknown`), driving modes on 60 s windows, speed report (moving vs engine-on average, GPS-mph cruise speed, mode bands), harsh events; unit-tested on synthetic tracks; thresholds are priors, not yet tuned on real days
- [x] Trip Part 5: `src/trip/link.ts` pure linking — fill-up ↔ stop (±30 min, 500 m, flags for unlogged fill-ups / fill-ups with no stop), load ↔ pickup/delivery stops with detention text blocks, stops joined across midnight, fill-up intervals (odometer vs GPS miles, coverage, MPG, suspicious-interval flags, `usable` for calibration); unit-tested on synthetic tracks
- [x] Trip Part 6: Fuel → **Trips** view (`src/trip/tripsView.ts` + `tripSections`, `tripTables`, `tripData`, `tripStats`, `timeline`, `loadPlaces`) — day picker, per-day timeline (drive bars by mode, numbered stop bars), stop list with engine state and flags, figures labelled Measured/Estimated (idle shown as a range), fill-up intervals table, detention blocks with Copy, Show track on map; load addresses geocoded through the existing Photon module; unit tests on a new synthetic "story" day (`tests/fixtures/trip/trip-story-2026-12-09.zip`), e2e `tests/e2e/trips.spec.ts` (phone + iPad, axe light and dark)
- [x] Trip Part 7: `src/weather/` (Open-Meteo historical-forecast → archive → IEM airports, IndexedDB cache, vector wind blending, head/cross wind, air density, wet road) + Trips view weather card and wind row under the timeline; unit tests (`tests/unit/weather/`, `tripView.test.ts`), e2e with mocked Open-Meteo/IEM incl. the weather-down case (phone + iPad, axe light and dark). The IEM model-vs-airport diagnostic is deferred (DECISIONS)
- [x] Trip Part 8: wind / air density / yaw drag / wet road in `src/truck/physics` (zero wind unchanged); `src/truck/simulation/drivenTrace.ts` runs the truck model on the recorded speed trace with DEM grade (`trackGrade`, `traceInput`) and per-segment weather, six counterfactual runs (as driven, no wind, flat, no idle, speed cap 72 mph GPS, smoothed stop-and-go) whose parts add up exactly; runs in the existing worker (`TripModelClient`), cached per segment; Trips → **Where the fuel went** waterfall (measured vs modelled, gallons and dollars, all modelled figures Estimated); unit tests `tests/unit/trip/model.test.ts`, e2e extended in `trips.spec.ts` (phone + iPad, axe light and dark)
- [x] Trip Part 9: calibration from fill-up intervals — `src/trip/calibrate.ts` (ridge fit toward the priors, uncertainty, per-interval residual and leave-one-out error, `calibratedProfile`), `calibFeatures` (six causes in gallons at the prior, reproducing the Part 8 model), `loadMass` (tare 35,000 lb + parsed cargo while loaded), `calibRows`/`calibLink`/`calibStore` (rows saved on the device, owner switch, off below 15 good intervals); Trips → **Calibrating the truck model** card, honest accuracy on each waterfall card, `FillupInterval.gallonsModelled` filled; unit tests `calibrate.test.ts` + `calibLink.test.ts` (synthetic known-θ intervals), e2e in `trips.spec.ts` (phone + iPad, axe light and dark). **Nothing is calibrated to the real truck yet** (synthetic data only)
- [x] Trip Part 10: insights and money — `src/trip/insights.ts` (weekly card with the mpg lost to wind / idle / speed / stop-and-go, idle hours and dollars, terrain gallons; cost of each load: loaded + deadhead miles, fuel, DEF, tolls, net per mile and per hour; cost per mile and break-even rate per loaded mile), `costSettings.ts` (weekly fixed costs incl. the IFTA fee, maintenance reserve per mile, DEF price, tolls per load: typed by the owner, saved on the device), `insightsSection.ts`; Trips → **Week and money**, **Cost per load**, **Costs you enter**; unit tests `insights.test.ts`, e2e in `trips.spec.ts` (phone + iPad, axe light and dark). IFTA reports, per diem and the fuel-stop planner not built (deferred/low priority)
- [x] Trip review fixes (2026-12-11): per-load miles no longer shared between loads, 12 % company cut in Trips, money on measured fill-up gallons, fixed costs per calendar week, split fill-ups, per-day fill-up zones, segments ≤ 10 min for wind, calibration features exact against the model, profile mapping fixed and clamps named, stricter good intervals, overlapping rows counted once; `tests/unit/trip/reviewFixes.test.ts` (see DECISIONS)
- [x] Fuel+Finance Part 1 (docs/FUEL_FINANCE_PLAN.md): UI kit (`src/ui/segmented, stack, sheet, listRow, hero, largeTitle, titledPage, infoSheet, nativeLogic` + `src/styles/native.css`), Finance and Settings tabs (empty shells; Settings rail-only), 5 items in the phone bar; unit tests `tests/unit/ui/`, e2e `uikit.spec.ts` + `nav.spec.ts` (Back closes a pushed screen, Esc closes a sheet, focus returns, axe light/dark)
- [x] Fuel+Finance Part 2 (docs/FUEL_FINANCE_PLAN.md): money ledger — `src/money/ledger.ts` (the only place that subtracts cut, fuel, DEF, tolls, fixed, maintenance, one-offs), `costs.ts` (moved from `trip/costSettings.ts`, + custom weekly rows and one-off expenses), `measured.ts` (measured fuel/DEF per load, written by the trips view); `loads/weeks.ts`, `loads/loadView.ts`, `trip/insights.ts` switched to the ledger; unit tests `tests/unit/money/ledger.test.ts` + the same-net check in `tests/unit/trip/insights.test.ts`
- [x] Fuel+Finance Part 3 (docs/FUEL_FINANCE_PLAN.md): Finance page — Week (hero net, stacked bar, loads with gross over net, per-mile tiles, stepper; iPad two panes), load sheet (receipt, inline tolls editor, per mile/hour, "How net is worked out"), Month (split by days, opens its weeks), Costs (fixed rows, custom weekly rows, maintenance, DEF), + Add a cost; `src/finance-page/`, `src/money/months.ts`, `summary.ts`; unit tests `tests/unit/money/`, e2e `finance-page.spec.ts`
- [x] Fuel+Finance Part 4 (docs/FUEL_FINANCE_PLAN.md): Fuel page rebuilt on the UI kit — Now · Fill-ups · Days under a large title (gear → Settings); Now = hero + Drive list (track switch, Speed vs fuel / Compare routes / Diagnostics as pushed screens) + last fill-up; Fill-ups = week stepper, hero, rows, fill-up sheet; By week, the theme button and the Estimated pill removed; the truck settings and recorded days sit on Settings until Part 6; `src/fuel/fillupWeeks.ts` + unit tests; e2e `fuelpage.spec.ts`, `truck.spec.ts`, `trip.spec.ts`, `trips.spec.ts` updated
- [x] Fuel+Finance Part 5 (docs/FUEL_FINANCE_PLAN.md): Fuel → Days and the Day screen — `tripsView.ts` split into `trip/tripController.ts` (no DOM) + screens `daysList`, `dayScreen`, `fuelWentScreen`, `moreScreens` (Stops, Weather, Fill-up intervals, Driving, Model calibration), `daysView` (phone: pushed Day screen; iPad: list + pane); pure `daySummary.ts` with unit tests; *Week and money*, *Cost of each load* and *Costs you enter* removed from Trips (Finance has them); e2e `trips.spec.ts` rewritten
- [x] Fuel+Finance Part 6 (docs/FUEL_FINANCE_PLAN.md): Settings page — Truck (number sheets, Advanced pushed, Reset), Trip recorder (Recorded days pushed, Import files, Check the bot, Model calibration pushed), Appearance (Night mode switch), Account (Log out / Log in); Days empty state has Import files / Check the bot; Loads gets a gear instead of the ••• menu; `src/settings-page/*`; e2e `truck.spec`, `trip.spec`, `trips.spec`, `loads.spec`, `fuelpage.spec` updated
- [x] Fuel+Finance Part 7 (docs/FUEL_FINANCE_PLAN.md): Loads week card shows Gross and Net side by side (the same net Finance shows), load rows show gross over `net $…`, stat boxes read Gross · Net first; polish pass `tests/e2e/polish.spec.ts` over six viewports × light/dark × every page; README and CHANGELOG updated

- [x] Fuel+Finance audit of the Fuel page (phone + iPad screenshots, `docs/review/fuel-finance/before/`), mockups (`proposed/`), plan (`phases/fuel-finance/PLAN.md`)

## Mileage log (2026-12-11, owner request; outside the numbered phases)
- [x] Loads page → **Mileage log** card (top of the list): miles driven since the rental pickup, the loaded miles of the loads picked up since then and delivered by the reading's date, and the rest = deadhead + personal miles; add/delete readings, change since the previous reading, loads counted, loads still in progress, the deadhead the load board listed. `src/loads/mileage.ts` (pure, `tests/unit/loads/mileage.test.ts`), `mileageCard.ts`; e2e in `tests/e2e/loads.spec.ts` (phone + desktop)
- [x] Pre-existing, not from this change (gone by Design Part 2: the spec expects `$3,400`; Loads merged into Money in Part 8): `loads.spec.ts` "weeks: gross on top…" expects `$3,400 gross` but the page shows `$3.4K gross` since `moneyCompact`

## Design review (2026-12-12, owner request; outside the numbered phases)
- [x] Design Part 0: review of data access, layouts, charts, navigation and colour; findings, proposals and a multi-session plan in `docs/DESIGN_REVIEW_PLAN.md` (pictures and the illustrated report in `docs/review/design-review/`). No app code changed
- [x] Design Part 1: D1 `weekLabel` normalises `today` to its Monday (Finance no longer says "Last week" for the current week from Friday on; unit tests for every weekday and a year end; e2e on Saturday in `finance-page.spec.ts` phone + iPad and `fuelpage.spec.ts`); D2 pushed screens paint over the page beneath (`isolation: isolate` on `.ns-stack-base`, `z-index: 1` + isolation on `.ns-layer`; e2e hit-tests in `trips.spec.ts`); `trips-*` reference shots retaken
- [x] Pre-existing, not from Design Part 1 (fixed by the audit fixes: the block is desktop-only): `trips.spec.ts` "iPad › two panes…" fails in the `mobile-chromium` project (Pixel 7 device with an iPad viewport; fails the same on `56a66b8`); passes in `desktop-chromium`
- [x] Design Part 2: D3 fill-up intervals as cards in a narrow column (`.tr-ivl` size container; e2e at 360/390/412 px); D4 interim: distinct colours for every cost part and dollar amounts in the legend; Mileage log split as a thin two-part bar with labelled numbers; waiting chip + "so far" on the Loads week card and Finance hero (`waitingText`, `waitChip`); Fuel · Now says "Waiting for GPS" without a fix (`hasGpsFix`); README pictures retaken
- [x] Pre-existing, not from Design Part 2 (fixed in Part 8): `fuelpage.spec.ts` "a load's saved estimate is the trip cost when its route is on the map" fails (also on `4ac8334`)
- [x] Design Part 3: chart kit in `src/chart/` (`scale.ts`, `chartLayout.ts`, `tooltip.ts`, `columns.ts`, `waterfall.ts`; `svg()` in `ui/dom.ts`; `--viz-*` tokens in `styles/charts.css`; unit tests incl. jsdom); G1 net profit by week on Finance · Week (tap or arrow keys select; on iPad above the detail) and Finance · Month (weeks under their months, a column opens its week); G2 gross-to-net waterfall on Finance · Week and in the load sheet (`money/waterfall.ts`; a "Not in the net yet" row keeps the rows adding up to the net); the stacked bar, its legend and `--c-part-*` removed
- [x] Design Part 4: G3 rate per mile dot strip against the break-even on Finance · Week (after the per-mile tiles) and on a month's screen (`money/rateDots.ts`, `chart/dotStrip.ts`, `finance-page/rateChart.ts`); G4 MPG between fill-ups (odometer intervals, typical MPG as reference; `chart/lineChart.ts`) and G5 price paid vs pump dumbbells (`chart/dumbbells.ts`) above the week on Fuel · Fill-ups (`fuel/fillupSeries.ts`, `fuel/fillupCharts.ts`); every chart says what it needs under two points; unit + e2e (incl. axe light/dark on Fill-ups)
- [x] Design Part 5: G6 diverging bars on "Where the fuel went" (`chart/divergingBars.ts`, `trip/causeBars.ts`; the cause table stays as the text view); G7 Day chart (`trip/dayChart.ts`, `trip/dayChartView.ts`: driving / stopped / held ≥ 2 h strip with stop numbers, GPS speed line, GPS altitude area, one time axis, a key, a scrubbing tooltip); G8 climb/descent strip under the profile (`profile/gradeStrip.ts`, `drawGradeStrip`); grade colours are tokens (`--grade-1…5`, `--grade-climb(-soft)`, `--grade-descent(-soft)`, `--grade-flat`, `ui/gradeTokens.ts`); `ui/gradeColor.ts` deleted; trip colours moved to tokens; unit + e2e
- [x] Design Part 6: wide-screen panes (Days three-column day, Finance week two-column, Loads wider cap; container queries in `native.css`, `trips.css`, `loads.css`)
- [x] Design Part 7: Today page (`src/today/`), opening page, `today` tab; unit + e2e (`today.spec.ts`)
- [x] Design Part 8: navigation regrouped to Today · Trips · Money · Map (`nav/tabs.ts` with redirects for the old `?tab=` names; Trips = Days · Fill-ups · Recorded; Money = Finance + the Loads list, login, refresh and mileage log; Fuel · Now is "Fuel now" on Today; Elevation is a Map view on phones; `loads/service.ts` replaces the Loads page as the reader of the bot)
- [x] Design Part 9: colour tokens in one generated file (`src/styles/tokens.css`, `scripts/make-tokens.mjs`); five scheme choices, each day and night (Instrument / Night cab default, Paper, Road sign, Carnival, Ink); Settings → Appearance: Colour scheme sheet and Classic grade colours switch; unit (`tests/unit/theme/tokens.test.ts`) + e2e (`schemes.spec.ts`: axe on every page, every scheme, day and night)

## Live money counters on Today (2026-12-12, owner request)
- [x] Four counters inside the live card, redrawn 10×/s (`src/today/earnings.ts` pure + unit tests, `src/today/counters.ts`, `page.ts`): Earned (net = rate − company cut, × the share of the map route driven), Fuel burned (the load's fuel cost × the same share, red), Kept so far (earned − fuel), Per hour (earned so far ÷ hours since pickup; planned = net ÷ the pickup-to-delivery window). Without the tracker on this load's route it counts by the clock and says so. e2e in `today.spec.ts` (clock mode and tracker mode)
- [x] $ / UZS switch in the live card's top right corner: the four counters (and $/mi, per hour) in UZS (thousands, `11,329K UZS`) at the Central Bank of Uzbekistan's rate of the day (`src/money/fx.ts`: fetched as the app opens, kept in localStorage, fetched again once the saved rate is from an earlier day; fallback open.er-api.com). The choice is kept on the device. Unit (`tests/unit/money/fx.test.ts`) + e2e (`today.spec.ts`)

## Speed limit sign (2026-12-12, owner request)
- [x] Posted speed limit while driving ("?" with a reason when unknown; ≤ 180 km pieces for the server's 200 km cap; only the graph's sign when both are on screen), on the map (top-right, under the map's buttons) and on the elevation graph (plot's top-right; below "Now" when that shows): black on white like a US sign, red with white letters when the speed is more than `SPEED_LIMIT.overBy` over. Limits come from OpenStreetMap through Valhalla's trace_attributes, read once per route when live navigation starts (`src/live/speedLimit.ts` pure + unit tests, `speedLimitController.ts`, `ui/speedLimitSign.ts`, `map/speedLimitControl.ts`, `styles/speedLimit.css`); e2e `speedlimit.spec.ts` (phone and iPad sizes)
- [x] Design review audit fixes (`docs/review/design-review/AUDIT.md`): Today logged-out/error states, re-reads and deep links; touch tooltips and nearest-mark hit layers; month break-even, split-week average, split "not in the net yet"; overnight held stops; Part 6 wide layouts redone (1440 × 900 checked in e2e); classic grade colours at night, every token surface at 4.5:1, colour-blind checks; no theme flash; dead Finance overlay removed; the six long-standing e2e failures fixed

## Automatic reroute while driving (2026-12-12, owner request)
- [x] Off the route with live GPS: a new route from the current position to the stops not yet passed, asked by itself (rate-limited, backs off after failures, heading sent to Valhalla); the old route and elevation profile stay on screen and live mode keeps running until the new route and its profile are ready, then swap in one change; "Re-route from here" uses the same path; Today counters keep the planned trip length across reroutes and count done = planned − miles left on the current route (`tripPlannedM`, `src/live/tripDistance.ts`). `src/live/reroute.ts` (pure, `tests/unit/reroute.test.ts`), `src/live/autoReroute.ts` (`tests/unit/autoReroute.test.ts`), e2e `live.spec.ts` (GPS off route → new route, profile never blank)

## Immersive map view (2026-12-12, owner request)
- [x] Map page → Immersive view (`src/map/immersiveControl.ts`, `src/map/tilt.ts` pure + `tests/unit/map/tilt.test.ts`, `src/styles/immersive.css`, `store.immersive`, not saved): hides the planner, view chips, sheet / docked chart, stats strip, page bar, 3D / night / full-screen buttons, grade sign, legend and scale; keeps zoom, compass, terrain options (layers), Exit, My location / Follow and Tilt (0° → 45° → 70°); turns 3D on and tilts to 45° on entry (restored on exit if 3D was off); asks the browser for full screen where it allows. Follow in immersive keeps the driver's tilt and zoom, and only a drag stops it. Entry also in the elevation chart's header on iPad (the expanded chart covers the map). Esc, the browser's full-screen exit, the graph view and leaving the Map end it. e2e `immersive.spec.ts` (phone + iPad)
- [x] Pre-existing, not from the immersive view: `ipad.spec.ts` toll comparison tests expected `$29.49 + 1 unpriced` but the page shows `$29 + 1 unpriced` (fixed in the design review audit fixes: the specs now expect whole dollars, as tolls have been since `7ed7814`)
- [x] Map tilt 45° instead of 60° everywhere the app tilts the map (3D button, live follow, chart jumps, immersive entry): `MAP_TILT` in `src/config.ts`

## Map looks: Map · Satellite · Topo (2026-12-12, owner request)
- [x] Comparison of terrain looks (current, tuned shading, satellite, atlas relief colours, USGS topo, Swiss-style shading) rendered at the same Rocky Mountain views; owner chose Satellite for the immersive view and a Map / Satellite / Topo switch
- [x] "Map style" switch at the top of the terrain options (`src/map/basemapSwitch.ts`); looks in `src/map/basemapMode.ts` (pure `layerVisible` / `effectiveBasemap`, `tests/unit/map/basemapMode.test.ts`): Satellite = USGS Imagery draped on the terrain, basemap fills, tint, hillshade and the app's contours hidden, roads and names kept; Topo = USGS Topo, every basemap layer and the app's tint and contours hidden, hillshade kept; route, tolls, track and live position on every look. `terrain.basemap` (default Map) and `terrain.immersiveBasemap` (default Satellite) are saved; the imagery layers are the app's own, so a basemap swap keeps them; the colour tint slider is disabled off the Map look. e2e `basemap.spec.ts` (phone + iPad), `immersive.spec.ts`
- [x] Exaggeration slider in 0.5× steps (1, 1.5, 2 … 10×), so 1.5× can be chosen; shown as `1.5×`; saved whole numbers stay valid, saved values round to the half step (`EXAGGERATION_STEP`, `migrateExaggeration`); unit `migrate.test.ts`, e2e `basemap.spec.ts`
- [x] Default exaggeration 1.5× (was 3×). Saved-settings schema 4: a 3× saved by the 3× build is its untouched default (settings were saved on every change) and becomes 1.5×; other saved values are kept (`migrateExaggeration`, unit `migrate.test.ts`, `store.test.ts`; e2e `basemap.spec.ts`)

## Drone camera and tilt slider (2026-12-12, owner request)
- [x] Immersive view → drone button (replaces the tilt step button) opens a panel above a bottom bar: Orbit (circles you, or the map's middle without live GPS), Helix (circles while the tilt swings 50–85° and the height rises and drops), Behind / Side / Front (keep station with you during live GPS or Simulate; disabled otherwise, with a hint); "One circle takes" 20–180 s (kept on the device); tapping the flying mode, dragging or turning the map, Follow, leaving the view, or live ending (following modes) lands it. Started over a flat map it tilts up to 60° first. The live follow camera steps aside while it flies. `src/map/droneMath.ts` (pure, `tests/unit/map/droneMath.test.ts`), `droneController.ts`, `immersiveBar.ts`, `store.drone` (not saved)
- [x] Tilt slider 0–90° in the immersive bottom bar and in the terrain options (`src/map/tiltSlider.ts`); map tilt limit 90° (`MAP_MAX_PITCH`); past ~72° the looked-at point is raised so the camera stays above the ground (at least 30 % of its distance), set in the same camera move (`src/map/cameraLift.ts`, `tests/unit/map/cameraLift.test.ts`); `src/map/tilt.ts` and the tilt step button removed. e2e `immersive.spec.ts`

## Clean immersive Satellite and tile preloading (2026-12-12, owner request)
- [x] Immersive Satellite hides the basemap's lines (streets, rails, borders) and every label but place, water and peak names; the normal Satellite look keeps roads. `layerVisible(…, clean)` in `src/map/basemapMode.ts` (tests in `tests/unit/map/basemapMode.test.ts`)
- [x] Preload: in the immersive view (Satellite or Topo) photos at the drawn zoom and two coarser levels (7×7 tiles each) and terrain (5×5) are fetched around the camera, nearest first, 4 at a time, on entering, when a drone starts and at most every 1.2 s while the camera moves; skipped with Save-Data. `src/map/tilePreload.ts` (pure tile maths in `tests/unit/map/tilePreload.test.ts`), `PRELOAD` in `src/config.ts`
- [x] Service worker keeps USGS tiles CacheFirst for 30 days (`IMAGERY_CACHE`, 4000 tiles), so places seen before open at once

## Relief looks and the top tilt bar (2026-12-12, owner request)
- [x] Map style switch has six looks: Map · Shaded · Swiss · Atlas · Satellite · Topo (two rows of three). Shaded: multidirectional shading, no tint; Swiss: MapLibre's `igor` shading, no tint; Atlas: `ATLAS_RAMP` height colours instead of park/land-use fills, strong multidirectional shading. All three hide the app's contours and keep shading on (the Hillshade box is disabled there and on Satellite). Night mode keeps the theme's shading colours. `src/map/lookPaint.ts` (`tests/unit/map/lookPaint.test.ts`), `layerVisible` in `basemapMode.ts`
- [x] Immersive view: the tilt slider is a slim bar along the top, left of the map buttons; the new Tilt button (between My location and Drone) hides and shows it, remembered on the device (`ep:imm:tilt`). The drone panel alone stays at the bottom, only while open

## Faster first open and repeat opens (2026-12-12, owner report: initial load very slow)
- [x] The map (MapLibre, its layers and controls) is a lazy chunk started with the Map page (`src/map/boot.ts`); an app opened on Today downloads no MapLibre and no tiles; the map's code is prefetched after start-up. uPlot and contours are lazy; the style is fetched in parallel with MapLibre (`src/map/warmup.ts`); logged out, no loads/fuel chunks at start-up. Throttled 4G phone, opened on Today: first paint 3.2 s → 1.5 s; start-up JS ~410 → ~60 KB gz. Unit `tests/unit/map/warmup.test.ts`; e2e helpers that assumed a map at start-up wait for it (`trip`, `trips`, `truck`); the flaky "not painted over" check in `trips.spec.ts` scrolls into view first
- [x] Service worker: `clientsClaim`, basemap tiles `CacheFirst`, style/TileJSON `NetworkFirst` (`BASEMAP_TILE_URL`, `BASEMAP_META_URL`, unit `tests/unit/map/caching.test.ts`). Third and later opens: 2 small requests instead of ~4.5 MB of basemap tiles

## Weeks and trips (2026-12-12, owner request; outside the numbered phases)
- [x] Weeks Part 0: both repositories read; findings, the model, screen designs, owner decisions and a plan in `docs/WEEKS_TRIPS_PLAN.md`. Revised 2026-12-13 to the owner's second set of rules: a trip = one load from arriving at its shipper to leaving its receiver; everything between loads (deadhead, waiting, idle, its fuel) is a business expense of the week; pickup and delivery times from the bot's buttons, else the Trip Logger, else the load's own times; no DEF; a place to add a cost; the map cut down to two looks (Part 1). 13 parts. No app code changed
- [x] Weeks Part 1: the map made simple and fast — two looks (Map ⇄ Satellite on one button) and 3D (off after the update); terrain options, relief and Topo looks, immersive view and drone, contours, legend, IDOT layer removed; lean basemap; no map code or tiles behind Today. Before/after in `docs/review/MAP-SPEED.md`
- [x] Weeks Part 2: types, the four moments, trips and gaps (pure, `src/work/`) — `anchorsOf` by the source table of §3.1 (hand correction, bot tap, GPS stop, appointment, statement), run forward; `orderLoads` with the overlap rule; `phasesOf`/`statusOf`; `gapsOf` with the open gap and `piecesOf` cut at Monday 00:00 Eastern; made-up fixture; unit tests incl. I1
- [x] Weeks Part 3: weeks, miles, the basic work model (pure, `src/work/`) — `weekOf` (statement's pay week > pickup date > delivery date; `weekKeyOf` now calls it, so the whole app files loads by the pickup week); `miles.ts` (loaded and empty miles by the §4.1 tables with source and coverage, a gap's miles over its pieces, the GPS cross-check); `weight.ts` (scale > board > assumed); `buildWork` (moments → order → phases → gaps → miles → weeks); a made-up statement in the fixture; unit tests incl. I3
- [x] Weeks Part 4: fuel and idle allocation (pure, `src/work/`) — `fuelTimeline` (closed fill-up intervals with dollars and receipts; the stretch before the first fill-up, an estimate; the open stretch, pending); `allocate` cuts each interval into trip and gap-piece slices and shares gallons and dollars by tier `miles` (miles + idle as mile-equivalents) else `time`; no-GPS idle from the engine hours and the off-track share; a week's fuel (bought, burned on loads and between loads, MPG, tank delta, tank warnings); `buildWork` fills them; made-up fill-ups in the fixture; unit tests incl. the §4.4 example to the cent and I2
- [x] Weeks Part 5: money on trips, between loads and weeks — DEF removed (config, ledger, waterfall, Costs, Loads, Trips) and the measured-fuel store with it; `tripMoney` (§4.6), `betweenMoney` (residuals), `rates` (§4.8), `weekTotals` (the week object and its compare); the ledger takes each load's fuel from the trip allocation and the week follows §4.7 (paycheck and work views, I8); one-off costs gain a kind; Money and Today run on the work model; unit tests incl. the §4.6 example and a made-up statement's net pay to the cent, I4, I6, I8; e2e `finance-page.spec.ts` and `today.spec.ts` on the new figures
- [x] Weeks Part 6: the Weeks page — the bar is Today · Weeks · Map; old addresses (`?tab=trips|money|loads|finance|fuel`, the Telegram login) open Weeks and a trip has its own address; one shared work model (`work/service.ts`); `src/weeks-page/`: the Week screen (hero, rate tiles, waterfall, trips and gaps in order, between loads, other costs, miles four ways, fuel, statement), trip cards, the Trip screen (receipt, phases, the four moments, what it stands on, miles, fuel), the Trips list with sorts, Month, Data and Add a cost; sections whose data comes later draw `—` and why; the old Trips and Money pages off the bar (kept until Part 12); unit `tests/unit/work/weeksPage.test.ts`, nav tests; e2e `weeks.spec.ts` at phone, iPad and 1440; screenshots in `docs/review/weeks/`
- [x] Weeks Part 7: day facts and the pipeline — `dayFacts.ts` (a recorded day digested to stops with engine spans, driving segments, holes and minute samples; `parseFacts`), `factsStore.ts` (IndexedDB store `facts` in `ep-trip`, version 2), `pipeline.ts` + `appPipeline.ts` (§5.2: the bot's days from the first trip on, newest first, a few a run, with a progress chip on Weeks and "Read now" when saving data; raw copies kept for the newest 14 days; load addresses geocoded with a kept cache), `trackTrip.ts` (linked stops, GPS moments, miles and coverage, time per phase and gap piece, idle with the engine hours); `buildWork` reads the facts; the Week shows idle on loads and between loads; made-up fixture of six days; unit tests `dayFacts`, `trackTrip`, `pipeline`
- [x] Weeks Part 8: the trip in time, stops, the 168 hours — the Day chart works over any span (`spanRow`, `spanChartData`: bins grow with the span, day separators); the Trip screen draws the trip chart under the phase bar (speed, activity, numbered stops, day separators), the Stops section (kind, place, from → to, engine, detention with "Copy detention text") and Driving (mean moving speed, cruise, over 72 mph, harsh events; `work/driving.ts`); the phases show engine off and not recorded; `work/weekHours.ts` cuts the calendar week into seven classes and the Week's "Your 168 hours" bar draws them; a gap row opens its own screen (hours, stops, fuel); "Show the recorded track on the Map" (raw points when the raw days are on the device, else the minute samples); unit `tests/unit/work/hours.test.ts`; e2e `weeks.spec.ts` (stop rows against the chart, 168 h for a past week)
- [x] Weeks Part 9: fuel model, terrain and weather per trip — `work/enrich.ts` (the record, fingerprint, what needs one, tier `model`), `enrichJob.ts` (closed trips and gaps whose days have raw copies, newest first, one at a time: `computeTrip`, weather, `runTripModel` at the trip's weight, `saveIntervals`), `enrichStore.ts` (localStorage), `appEnrich.ts`, `terrainOf.ts` (off the DEM the model sampled: `TripModelRun.tracks`), `weatherOf.ts`, `enrichApply.ts`; `buildWork` weighs covered intervals by the model and scales the open stretch, fills terrain, weather and the parts per cause; `FuelRecord` v2 (planned route's climb, descent, highest point; bot accepts v1 and v2); Trip screen Where the fuel went, Road (elevation with grade strip), Weather; Week Road and weather; unit `enrich.test.ts`, `enrichRoad.test.ts`; e2e in `weeks.spec.ts`
- [x] Weeks Part 10: the bot keeps the derived data — load-board-bot `src/work.js` (`POST /api/work/edits|enrich/:loadId`, `POST /api/work/costs` with a revision and 409), `src/facts.js` (`PUT/GET /api/trip/facts/:device/:date`, `GET /api/trip/facts`), `GET /api/loads` adds `work`, tests, README; app `work/botWork.ts`, `work/editsStore.ts`, `work/sync.ts` + `appSync.ts` (corrections, trip records, costs and the mileage log read with the loads and written on change; day facts uploaded, and downloaded by the pipeline before a raw day); unit `sync.test.ts`; e2e `sync.spec.ts` (a second browser profile shows the same trips and cost with no raw day). **Bot deploy pending (owner)**
- [x] Weeks Part 11: bot buttons Picked up and Delivered — load-board-bot `src/stamp.js` (📦 Picked up and 🏁 Delivered under the chat: the loads each applies to, one tap stamps now, 🕒 Other time for a forgotten tap, tapping again changes it), `pickedUpAt`/`deliveredAt` on the load and in `GET /api/loads`, tests, README; app: the open Trip screen redraws on a model change and has its own Refresh, phases show `Bot`, Today's "no Delivered tap and no recording" row; unit `attention.test.ts`; e2e `weeks.spec.ts`, `today.spec.ts`. **Bot deploy pending (owner)**
- [x] Weeks Part 12: corrections, Today, the old pages go — the Trip screen's **Correct the pickup and delivery times** sheet (`work/corrections.ts`, `weeks-page/correctSheet.ts`: the four moments prefilled with the time used and its source, the recorded stops near each as choices, each clearable), its **Tolls on this load** and the load's fuel-estimate line (Retry, Recalculate); Today reads the work model (live card with phase, elapsed and miles so far, or Between loads since … with the next booked load; This week so far: net, per hour of 168, trips, loaded miles; attention rows for fill-ups without trip miles, unrecorded days, loads without weight or rate); the Trips and Money page shells and what only they used are gone (`LEGACY_TABS` covers every old address); Data → Recorded days fills a wide screen and nested stacks keep their screens on Back; README, CHANGELOG, `docs/FINANCE.md`; unit `corrections.test.ts`, `liveCard.test.ts`, `attention.test.ts`, `nativeLogic.test.ts`; e2e specs of the removed pages moved onto Weeks, `today.spec.ts`, `nav.spec.ts`, `polish.spec.ts` (every page, 7 sizes, light and dark)
- [x] Weeks Part 13a: the audit tool — `work/audit.ts`, `work/auditText.ts`, Weeks → Data → Audit (the report to copy, no real figure in it); unit `audit.test.ts`; e2e `weeks.spec.ts`
- [x] Weeks Part 13b: the run on the real data — invariants hold; fixed: week GPS and dash miles (`work/weekMiles.ts`), carrier miles from the statement only, a shipper with no time (assumed from the driving time), load addresses found in their own state (pickups were never matched to stops); audit section Stops matched to loads; `docs/review/WEEKS-AUDIT.md`. Owner re-runs the audit to confirm F4–F6

## Route fuel on the Map (2026-12-14, owner request)
- [x] The Route card under distance and time shows `Fuel: N gal · $N` and where it comes from: the truck model's forecast (reference speed, idle from the engine hours added, as a load's estimate) once ready, else the MPG measured over the last fill-ups (`planningFuel`), else the assumed MPG; cost at the fill-up price. `src/fuel/routeFuel.ts` (pure, unit-tested), `src/fuel/routeFuelSource.ts`; the truck chunk loads as soon as a route is on the map. Tolls line unchanged (pending the tolls work). Unit `routeFuel.test.ts`; e2e `mapmodes.spec.ts`

## Trip counted before it started (2026-12-14, owner report)
- [x] A recorded stop at the shipper that runs to the end of the recording gives an arrival, never "left the shipper" (nor "left the receiver"); a shipper stop the truck left more than `WORK.pickupEarlyLeaveH` before the pickup appointment is a drop visit (drop and hook: `Trip.drop`, shown on Today's next load and as a trip note), the trip starts at the return; stop matching takes a stop at a street address (`loadAtAddressM`) before a truck stop nearer in time. `Track.recordedUntil`, `anchorsOf` extras. Today's money counters run from leaving the shipper and are not shown while at the shipper. Unit `anchors.test.ts`, `loadLink.test.ts`, `page.dom.test.ts`

## Android app: bridge client
- [x] `src/native/` (protocol, bridge, saveFile): the page talks to the Android app when it runs inside it (`window.ElevationNative`), and does nothing different in a browser. Export GPX saves through the app (`file.save`); the keep-screen-on request goes to the app when it supports it; Settings → "This phone" (recorder state, app version) appears only in the app. Unit `tests/unit/native/`; e2e `native.spec.ts` (a made-up app)
- [x] Android app: log in with a code — the Weeks login has a "Code from the bot" form (first inside the app) next to Telegram's button; `src/loads/code.ts`, `claimDevice` in `src/loads/api.ts`, auth kind `dev`; Settings → Account says how the device is logged in. Unit `tests/unit/loads/code.test.ts`; e2e `code-login.spec.ts`
- [x] Android app: settings backup — Settings → Backup: "Save settings to a file" (`elevation-settings-YYYY-MM-DD.json`, through `saveFile`) and "Load settings from a file" (confirm sheet, then reload); `src/state/deviceBackup.ts`, `DEVICE_BACKUP` in `src/config.ts` (the exclusion list with a reason per key; the login is never exported). Unit `tests/unit/deviceBackup.test.ts`; e2e `settings-backup.spec.ts`
- [x] Android app: offline copy and outbox — the last good `GET /api/loads` is kept on the device (IndexedDB `ep-sync`); with no connection the pages show it with "As of 3:40 PM · no connection". Changes made in the app are saved first (`src/sync/`: queue, applyPending, outbox, shared, pendingUi), shown at once, sent in order (after an add, when the connection returns, when the app comes to the front, every minute), with a chip "N not sent yet" / "N could not be saved" (Try again, Discard). Logging out asks first when changes are waiting. Nothing in the UI creates a change yet (phases 10–11); `?debug` has `window.__outbox.add`. Unit `tests/unit/sync/`, `service.test.ts`; e2e `outbox.spec.ts`
- [x] Android app: fill-up and weight forms — **Fill up** sheet (`src/entry/fuelSheet.ts`, checks in `fuelForm.ts`: gallons, tank not filled, price with live total, trip miles, engine hours, Now or a picked time, Here (browser position, city/ZIP fallback) or a typed place) from Weeks → Data → Fill-ups and Today; delete with a confirm in the fill-up's sheet; "not sent yet" tag on waiting rows; **Scale weight** sheet (`weightSheet.ts`, `weightForm.ts`) from the Trip screen's Gross weight row. Limits in `ENTRY`. Unit `tests/unit/entry/`, `fillups.test.ts`; e2e `entry-fuel.spec.ts` (phone), screenshots in `tests/e2e/shots/` (made-up data)
- [x] Android app: stop times, add a load, rate, delete — Today's **Stops** group (📦 Picked up / 🏁 Delivered for the load each applies to, `src/entry/stamps.ts` mirrors the bot's `stampCandidates`; one tap saves now with an 8 s **Undo**; "at another time" sheet), **Add a load** (`loadSheet.ts`, from Today and the Weeks bar; Paste button; the refused list's **Edit** reopens it), the Trip screen's "Typed in the app" group (Rate, Picked up, Delivered: tap to change or clear) and **Delete load** with a confirm that names the route; text shared from the Android app (`share.text`) opens Add a load. Unit `tests/unit/entry/stamps.test.ts`; e2e `entry-load.spec.ts`

## Pilot / Flying J truck stops
- [x] The Pilot and Flying J stops along the selected route are pins on the map (`src/map/stopsLayer.ts`, data `public/stops/pilot-flying-j.json` from `scripts/make-truck-stops.mjs`); a heart marks the ones the owner filled up at (fill-up GPS within 500 m, or the store number in its place text). Unit `stops/truckStops.test.ts`, e2e `truckstops.spec.ts`.

## Driving history / terrain-aware fuel (separate feature branch)
- [x] Driving history and terrain fuel implemented on the review branch (the driving-history part removed by Driver Part 0).
- [x] Weeks redesign (owner, 2026-12-18): tabs Trips · Week · Month in the page's own top row ($ | UZS, Settings); Trips = timeline (design C, `tripsList.ts`), Week = tiles (design B, `weekScreen.ts`, `weekTiles.ts`, `tripTiles.ts`, `weekLine.ts`), Month = calendar (design C, `monthScreen.ts`, `monthCalendar.ts`); no $/h on Week or Trips; styles `src/styles/weeksMain.css`. Unit `weeksPage.test.ts`; e2e `weeks.spec.ts` at Galaxy S26 (360), iPhone 17 Pro (402), iPad 13" portrait (1032) and landscape (1376), light and dark; screenshots `tests/e2e/shots/weeks-{trips,week,month}-*.png`
- [x] Trip screen redesign (owner, 2026-12-20, design C "Four answers"): four cards (made, cost, time, how it went) compared with the usual of the last 12 trips; details on pushed screens Money and fuel, Stops and phases, How it went, The load (`tripScreen.ts`, `tripAnswers.ts`, `tripWent.ts`, `tripDetails.ts`, `src/styles/weeksTrip.css`). Unit `tripAnswers.test.ts`, `weeksPage.test.ts`; e2e `weeks.spec.ts` at the four sizes, light and dark; screenshots `tests/e2e/shots/weeks-trip-*.png`
- [x] The route's fuel forecast with the route's weather (owner, 2026-12-18): wind, temperature and wet/snowy road per span of the route forecast's own 50-mi places (no new API calls), the road's heading every 500 m, places passed keep their weather, the live estimator uses the weather where the truck is (`weather/routeAir.ts`, `truck/simulation/weatherAir.ts`, `fuel/routeWeatherFeed.ts`). Unit `weather/routeAir.test.ts`, `truck/weatherAir.test.ts`, `fuel/routeWeatherFeed.test.ts`, `weather/routeWeather.test.ts`.
- [x] Compare routes: the alternatives run with their own route's weather (one forecast call for all their places not already known; `weather/routesForecast.ts`). Unit `weather/routesForecast.test.ts`.
- [x] Log page: Fill-ups (owner, 2026-12-23, design E "Two lines, one finger"): a fourth tab (Today · Weeks · Log · Map, `?tab=log`); price paid and MPG with their trend on two graphs sharing one cursor (`chart/cursorChart.ts`, `fuel/fillupTrends.ts`), the states by gallons with a map and the price against the average (`fuel/fillupStates.ts`, `chart/usMap.ts`), the full list behind "All fill-ups" (`fuel/fillupsScreen.ts`, shared with Weeks → Data); `src/log-page/`, `src/styles/log.css`. Unit `fillupTrends.test.ts`, `fillupStates.test.ts`, `cursorChart.dom.test.ts`; e2e `log.spec.ts` at the four sizes, light and dark. Not tried on a real phone or iPad. The driving habits: next line.
- [x] Log page: Driving (owner, 2026-12-23, design R "the road, with the driver's seat inside"): the day facts cut into driving days at rests of 7 h (`src/habits/days.ts`), the usual day and the trends (`usual.ts`), places by name without a lookup (`places.ts`), 0 to 50 mph from the raw days on the device (`launches.ts`), one model for both views (`dayView.ts`); the road, the driver's view and the signs in `src/log-page/driving/`, `src/styles/driving.css`, the Overpass sign font (OFL) in `src/styles/fonts/`. Unit `tests/unit/habits/`; e2e `driving.spec.ts` at five sizes, light and dark. Not tried on a real phone or iPad, nor with the owner's own days.
- [x] Driver Part 0 (2026-12-25): the old driving-history feature and the rest-break option are removed; see DECISIONS.md. Not tried on a real phone or iPad.
- [x] Driving habits screen (2026-12-25): Settings → Driving habits in the Android app only (`src/driver-page/`, `src/styles/habits.css`): loads ahead, past loads, facts, the arrival check, loads not counted, the road view (moved from Log), on/off, tightness numbers, "learn from". Unit `tests/unit/driver/screens*.test.ts`; e2e `habits.spec.ts`, `driving.spec.ts` with a made-up app and made-up data. The plan's Kotlin rewrite is not done. Not tried on a real phone.

- [x] Leave time on the Route card, and time before money (owner, 2026-12-25): `src/ui/leaveTime.ts`, `src/tolls/leave.ts`, order in `routing/decide.ts`; weather, arrival, tolls and fuel follow the leave time. Unit `tollLeave.test.ts`, `ui/leaveTime.dom.test.ts`, `decide.test.ts`, `fuel/routeWeatherFeed.test.ts`; e2e `routeweather.spec.ts`. Not tried on a real phone or iPad.
- [x] Navigate (Google Maps) and the weight button on Today (owner, 2026-12-25): `src/loads/navigate.ts`, `src/entry/weightButton.ts`. Unit `loads/navigate.test.ts`; e2e `today.spec.ts`. Not tried on a real phone or iPad.
- [x] Local times switch, and load details on Today (owner, 2026-12-25): `src/util/placeTime.ts`, `src/work/zones.ts`, `src/today/loadDetails.ts`. Unit `util/placeTime.test.ts`; e2e `today.spec.ts`. Not tried on a real phone or iPad.
- [x] The Volvo's tank size (owner, 2026-12-26): 2 × 125 gal, 95 % fillable (`tank` in `TRUCKS`, `src/fuel/tankModel.ts`). Unit `fuel/tankModel.test.ts`.
