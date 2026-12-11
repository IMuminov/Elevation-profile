# Trip intelligence: recorded trips + fill-ups + loads + weather → fuel, driving and money insights

This file is the plan, the rulebook and the status table for this feature. Any session can pick up from here.
**Do one part per session, in order (unless the owner says otherwise). At the end of each part: the part's checks pass,
tick the status table (§8), log deviations in `docs/DECISIONS.md`, commit, then STOP and report.**
Read `CLAUDE.md` first. Its conventions apply to everything in the web app: strict TS, no framework, `h()`, every
number in `src/config.ts`, pure logic with unit tests, modules under ~300 lines, `http.ts` for every network call,
44 px targets, `[lng, lat]`, meters internally.
The Android app (`android/`) has its own conventions in `android/README.md`: Kotlin, no third-party libraries,
pure logic in `core/` with JVM tests.

---

## 1. What the owner wants

The owner is an owner-operator: Freightliner, DD15 455 hp, DT12, 53 ft dry van. They want one coherent picture of each
trip, load and week, built from:
- the **loads** (pickup and delivery places and times, rate, miles), from the load-board bot;
- the **diesel fill-ups** they log manually in the bot (where, when, gallons, price, odometer);
- the **elevation** along the route (already in this app) and the **truck fuel model** (`src/truck/`);
- a **recorded track** from a spare Android phone in the truck: speed, stops, acceleration (built: `android/`);
- **weather** along the track: wind speed and direction, temperature, precipitation.

From these the app should produce:
- fuel spent per trip, load and week, and what each piece cost in money;
- **where the fuel went**: terrain, wind, speed, idling, city or stop-and-go driving, and a baseline;
- driving behaviour: real cruise speed, idle time, harsh events;
- cost per mile and per load;
- practical extras: detention evidence, IFTA miles by state, per-diem days.

The owner's own words on speed: *"my highway speed is usually around 71–72 when the road is clear, but the dash average is
usually lower because of idling, city speeds. The algorithm needs to extract those distinctions."*

**Core principle:** full-to-full **fill-up intervals are the only measured fuel**. The model splits that fuel among its
causes, and over many intervals it is **calibrated** so its predictions match those measurements (§6.5). Every modelled
figure is labelled *estimated*; every measured one says where it came from.

## 2. What exists (as of 2026-12-10)

### 2.1 Android Trip Logger: built; the owner has installed it on the spare phone
- Code: `android/`; install and usage guide: `android/README.md`; decision record: `docs/DECISIONS.md` ("Trip Logger").
- **Records:**
  - GPS at 1 Hz;
  - live weather (0.3.0): one Open-Meteo reading per 15 min for the 0.1° cell (wind, gusts, temperature, humidity,
    surface pressure, rain, snow, weather code), upload v3 `weather` table;
  - accelerometer at 50 Hz, stored as **1-second summaries** in the truck frame (longitudinal / lateral / vertical) plus
    the raw phone-frame means;
  - barometer (if the phone has one);
  - events: `power_on/off`, `record_start/stop`, `manual`, `gps_enabled/disabled`, `service_start/stop`.
- **When it records:** while the phone is charging, and for 10 minutes after unplugging. While parked it keeps one record
  every 30 seconds.
- **Storage and export:**
  - SQLite on the phone;
  - **Export today / yesterday** writes to `Downloads/TripLogger/`: `trip-YYYY-MM-DD.gpx`, `…-points.csv`, `…-motion.csv`.
    The CSV columns are those in `docs/trip-logger/UPLOAD.md`;
  - upload (gzip JSON, bearer token): the format is specified in `docs/trip-logger/UPLOAD.md`. The receiver is built
    (Part 2, `load-board-bot` main) and deployed; the phone uploads since 2026-12-11.
- **Size, measured:** about 12 MB of database per driving day; upload about 2.3 MB/day gzipped; a year is about 3.7 GB if
  everything is kept.
- **Retention:** uploaded rows are deleted after 30 days; rows never uploaded are kept whatever their age (0.2.0).
- **Not verified on a real device** (no emulator in the cloud session). The owner's first exports are the first real
  data. Look at them before trusting any threshold below.
- Build environment notes: AGP 8.11.1, Kotlin 2.1.21, Gradle wrapper 8.14.3, compile/target SDK 35, minSdk 26.
  - In a cloud session, install the SDK with `cmdline-tools` into `/opt/android-sdk` and accept licences;
    `dl.google.com` and Maven are reachable.
  - Write `android/local.properties` with `sdk.dir=…` (it is git-ignored).
  - Then run `./gradlew testDebugUnitTest assembleDebug lintDebug`.

### 2.2 Web app pieces to reuse (do not rebuild)
| Need | Existing code |
|---|---|
| Fuel physics: terrain, vehicle, drivetrain, simulator, worker | `src/truck/` (`physics/`, `terrain/`, `simulation/routeSimulator.ts`, `worker/`) |
| Terrain cost: same trip on a flat road | `src/truck/simulation/terrainComparison.ts` (`flatTerrain`, `flatEquivalent`, `TerrainImpact`) |
| Speed and calibration facts | `src/truck/config.ts`: 75 mph indicated = 71.5 mph ground; dash odometer × 33/34.5 = ground miles; 7.75 mpg over about 4,192 ground miles |
| Model priors and their sources | `docs/truck/ASSUMPTIONS.md` (CdA 5.5 m², Crr 0.0055, η 0.42 × 0.95, idle 0.7 gal/h, air density fixed at 1.225, so **no altitude/temperature correction yet**) |
| Elevation along any line | `src/elevation/sampler.ts` (Terrarium tiles) |
| Loads (pickup/delivery, times, weight as text) | `src/loads/api.ts` (`GET /api/loads` on `IMuminov/load-board-bot`, Telegram login) |
| Fill-ups from the bot | `src/fuel/fillups.ts` (`Fillup`: id, gallons, pricePerGal, totalUsd, retailPerGal, receiptNo, odometer, when, whenIsNow, location{lat,lng,label}), `src/fuel/fillupStore.ts` (local copy) |
| Per-load fuel estimates (route-based) | `src/loads/fuelRecord.ts`, `fuelJob.ts`, `botFuelStore.ts` |
| GPX import | `src/io/gpx.ts`, `src/io/importGpx.ts` |
| Fuel page shell (This trip · By week · Fill-ups · Truck) | `src/fuel/page.ts` |
| Geocoding | `src/geocode/photon.ts` |
| HTTP with timeout and typed errors | `src/util/http.ts` |

### 2.3 Repositories
- `IMuminov/elevation-profile`: this repo, the web app plus `android/`.
- `IMuminov/load-board-bot`: the Telegram bot and Cloudflare Worker that holds loads, fuel estimates and **fill-ups**.
  Parts 2 and 2b change it. It is not in a session unless added (`add_repo`). Its branch `claude/fuel-storage` was
  "not deployed" as of 2026-12-10; check its state first.
- `IMuminov/load-profit-bot`: the older finance bot (`docs/FINANCE.md`). Not used by this plan.

## 3. Facts and open questions

Known:
- GPS mph × (75 / 71.5) ≈ dash mph. Dash odometer miles × (33 / 34.5) ≈ ground miles. Keep both conversions in config.
- Typical gross weight is about 55,000 lb; the planning maximum is 80,000 lb.
- Load weight arrives as free text (`Load.weight: string | null`).

**Owner's answers (2026-12-11)**. These are decided; do not ask again:
1. **"71–72 mph" is GPS speed, not dash.** The clear-road cruise target is 71–72 mph GPS, about 75 on the dash.
   Part 4 reports cruise speed in GPS mph first.
2. **The phone's USB port is NOT switched with the ignition.** It is powered all the time, so the logger records all
   the time, parked included, and power events say **nothing** about the engine.
   - Idle vs engine-off must come from the phone's own sensors (Part 1.6 vibration detector, Part 4).
   - The owner should set the app to *Record all the time*, so it also keeps recording if the phone is ever unplugged.
3. **Tare weight (tractor + empty trailer) = 35,000 lb.** Gross mass = 35,000 lb + cargo weight from the load.
   Put it in `src/config.ts`, editable in settings.
4. **Weather: this is a personal, non-commercial project** (owner, 2026-12-11), so **Open-Meteo's free tier is
   allowed** and is the primary source. Free, no key, CORS `*`, gridded (any point, not only stations); verified
   reachable on 2026-12-11. Iowa Environmental Mesonet (IEM) ASOS airport observations are the measured cross-check
   and fallback. Details in Part 7.
5. **The owner always fills to full.** Every fill-up counts as full: there is no "filled to full?" question and Part 2b
   is dropped. A *missed* (unlogged) fill-up still breaks an interval; Part 5's "possible unlogged fill-up" flag and the
   odometer check catch it.
6. **Leased on to a carrier**, paying a weekly IFTA fee to it. IFTA reports are **not needed now** but will be later
   (own authority). For now, treat the weekly IFTA fee as a fixed weekly cost in Part 10. Per diem is also low
   priority.

## 4. Data model (web app, `src/trip/types.ts`)
```ts
interface TrackPoint { ts: number; lng: number; lat: number; altM: number | null; speedMps: number | null;
  bearingDeg: number | null; hAccM: number | null; pressureHpa: number | null }
interface MotionSample { ts: number; long: number | null; lat: number | null; vert: number;
  longMax: number | null; longMin: number | null; latAbsMax: number | null; vertStd: number }
interface LoggerEvent { ts: number; type: string; detail: string }
interface RecordedDay { date: string; deviceId: string; points: TrackPoint[]; motion: MotionSample[]; events: LoggerEvent[] }

type StopKind = 'pickup' | 'delivery' | 'fuel' | 'rest' | 'traffic' | 'weigh' | 'unknown';
interface Stop { startTs: number; endTs: number; lng: number; lat: number; kind: StopKind;
  engine: 'on' | 'off' | 'unknown'; loadId?: string; fillupId?: string; placeLabel?: string }

type DriveMode = 'cruise' | 'highway-slow' | 'city' | 'creep';
interface Segment { startTs: number; endTs: number; mode: DriveMode; distanceM: number; movingS: number;
  meanSpeedMps: number; climbM: number; descentM: number; posAccelWorkJ: number; harshEvents: number;
  wind?: { headMps: number; crossMps: number; tempC: number; precipMm: number; airDensity: number };
  model?: { fuelGal: number; parts: FuelParts } }

interface FuelParts { baseline: number; terrain: number; wind: number; speed: number; idle: number; stopGo: number } // gallons
interface FillupInterval { fromFillupId: string; toFillupId: string; gallonsMeasured: number;
  milesOdometer: number | null; milesGps: number | null; coverage: number; // share of the interval with track data
  gallonsModelled: number | null; full: 'both' | 'unknown' }
```
Keep raw days in IndexedDB (key `trip:day:<device>:<date>`), never in localStorage: a day is several MB.

## 5. Parts

### Part 1: Logger hardening (Android, small) ✅ when done
1. **Never delete rows that were not uploaded**, whatever their age. Remove the 120-day rule for `up = 0`. Add a
   status warning when the phone has less than 1 GB free or more than 60 days are waiting.
2. **Export a date range** (pick from/to) and **Share** the files (FileProvider in `androidx.core`, or the system share
   sheet with MediaStore URIs). Plus **auto-export each day at midnight to Downloads** while no upload address is set.
3. **Steady-cruise thinning**, only after looking at real exports: while speed has varied by less than 1 mph for
   30 s, keep one GPS point and one motion row every 5 s; always keep full rate around any change, any harsh event
   (|long| > 1.5 m/s²) and any stop. Expected saving 3–4×. Unit-test it in `core/Thinning.kt`.
4. **Signing:** make a release keystore, kept by the owner and **never committed**. Set `signingConfigs` to read it
   from `~/.gradle/gradle.properties` or environment variables, so every future build installs over the current one.
   Tell the owner that the first switch from the debug key needs one uninstall: export first.
5. Bump `versionCode` and `versionName`. Then send the APK with `SendUserFile`.
6. **Engine idle detector.** The USB port is always powered (§3 answer 2), so this is the only engine-state signal.
   - While stationary (GPS speed under 0.5 m/s for over 60 s), sample the accelerometer at the fastest rate the phone
     allows without `HIGH_SAMPLING_RATE_SENSORS` (up to 200 Hz).
   - Every 30 s, store a vibration summary: std of |a|, and band energy if cheap. A DD15 at about 600–700 rpm fires
     at about 30–35 Hz, above the 25 Hz that 50 Hz sampling can see.
   - Add it as columns or a new table (bump the DB version and write a migration) and to the upload format (`v: 2`,
     documented in `docs/trip-logger/UPLOAD.md`; receivers must accept v1 and v2).
7. **Ground-truth labels:** two big buttons, **Engine on** and **Engine off**, that only write an event
   (`engine_label`). The owner taps them for a few days, so Part 4 can pick the vibration threshold from real data.
   Make them easy to reach: put them in the notification as actions too.
Checks: `./gradlew testDebugUnitTest assembleDebug lintDebug`, with zero lint errors.

### Part 2: Receiver on the bot (repo `IMuminov/load-board-bot`)
1. `POST /api/trip/batch`, exactly as in `docs/trip-logger/UPLOAD.md`:
   - bearer token from a Worker secret `TRIP_LOGGER_TOKEN`, never committed;
   - gunzip the body and validate it strictly;
   - idempotent on `(device, ts)`.
2. Storage: **raw batches in R2** (`trip/<device>/<yyyy-mm-dd>/<batch>.json.gz`) plus a small D1 or KV index of days
   (date → point count, first/last ts, distance). A year of raw data is a few GB, too much for D1.
3. `GET /api/trip/days` and `GET /api/trip/day/:date` (merged and sorted rows for that local date). Use the same
   owner Telegram auth as `GET /api/loads`.
4. Tell the owner to set the upload address and token in the phone app. Confirm that a batch arrives.
Checks: the bot repo's own tests, plus a curl replay of a captured batch. Deploying is the owner's step unless they
grant access.

### Part 2b: dropped (2026-12-11)
The owner always fills to full (§3 answer 5), so every fill-up is treated as full and the bot is not changed.

### Part 3: Trip data in the web app (`src/trip/`)
1. Parsers (pure, unit-tested with small fixture files under `tests/fixtures/trip/`):
   - the logger's `points.csv` and `motion.csv`;
   - the bot's `/api/trip/day` JSON.
2. `tripStore.ts`: IndexedDB store of `RecordedDay`; import from files (multi-select input on the Fuel page) and from
   the bot when Part 2 exists.
3. Show a recorded day on the map as a line coloured by speed (a separate source, not the planned route).
Checks: `npm run check`; e2e that imports the fixture CSVs and shows the day (mocked network).

### Part 4: Stops and driving modes (pure, `src/trip/stops.ts`, `segments.ts`)
1. **Stops:** a run of fixes staying within `STOP_RADIUS_M = 150` of its centroid for at least `STOP_MIN_S = 180`
   (standard stay-point detection), using only fixes with hAcc ≤ 30 m. Merge stops less than 2 minutes apart at the
   same place.
2. **Engine state during a stop.** Power events cannot be used: the USB port is always live (§3 answer 2).
   - Primary signal: the stationary vibration summary from Part 1.6. Pick the threshold from the owner's
     **Engine on/off** labels (Part 1.7) and log the chosen value and its accuracy in DECISIONS.md.
   - First labelled data (2026-12-11, DECISIONS.md): at n ≈ 50, idle `vert_std` 0.18–0.22 m/s², engine off ≤ 0.05
     (p95). Starting rule: rolling median of ≥ 5 parked rows > 0.10 → `on`, < 0.06 → `off`, else `unknown`.
   - Before that data exists, fall back to `vert_std` of the 1-second motion rows, plus a heuristic: stops over 2 h
     between 22:00 and 06:00 local count as `off`, short stops (under 15 min) as `on`, everything else `unknown`.
   - Show `unknown` honestly; never guess silently. Idle fuel is only counted for `on` time, with `unknown` shown as a
     range.
3. **Driving modes** for each moving stretch between stops, decided on 60 s windows of GPS speed:
   - `cruise`: mean ≥ 60 mph and the 60 s spread under 5 mph;
   - `highway-slow`: mean 45–60;
   - `city`: under 45 with at least 1 stop-start per km;
   - `creep`: under 10.

   Join consecutive windows of the same mode into `Segment`s. All thresholds go in `src/config.ts` (`TRIP`). **Tune
   them on the owner's first real days** and log the final values.
4. **Speed report:**
   - moving average;
   - engine-on average (what the dash shows): distance / (moving + idle time);
   - **clear-road cruise speed**: median of the `cruise` windows, shown in **GPS mph** (the owner's 71–72 is GPS),
     with dash mph as a secondary figure using §3's factor;
   - time in each band.

   This answers the owner's "71–72 vs dash average" point directly.
5. **Harsh events** from `motion`: longitudinal under −2.5 m/s² (braking) or over +2.0 m/s², and lateral over 2.5 m/s².
   Make these configurable and validate them on real data. Count them per 100 miles.
Checks: unit tests with synthetic tracks (a parked hour, a truck stop, a city crawl, a highway leg), `npm run check`.

### Part 5: Linking loads, fill-ups and stops (`src/trip/link.ts`, pure)
1. **Fill-up ↔ stop:** times overlap within ±30 min of `Fillup.when` (local time: the bot's `when` has no zone, so
   use the device zone and log it), and the place is within 500 m of `Fillup.location` when known. Flags:
   - a **fuel-looking stop** (10–60 min at an OSM `amenity=fuel` with HGV, or matching a past fill-up place) with no
     fill-up → "possible unlogged fill-up";
   - a **fill-up with no stop** while the track covers that time → "check time/place".
2. **Load ↔ stops:** geocode pickup and delivery (reuse the existing ZIP/address geocoding in `src/loads/autoRoute.ts`)
   and take the stop nearest in place and time.
   - **Detention:** time on site beyond `DETENTION_FREE_H = 2` (configurable), with arrival and departure timestamps.
     Put it in a copy-ready text block.
3. **Fill-up intervals:** consecutive fill-ups (all are full fills, §3 answer 5). Flag an interval whose measured
   MPG is far outside the owner's range (below 4.5 or above 11, configurable), or whose odometer miles disagree
   with GPS miles by more than 5 %: it probably hides an unlogged fill-up or a typo.
   - gallons = the later fill-up's gallons;
   - miles three ways: odometer difference (converted to ground miles), GPS track distance, and `coverage` (share of
     the interval with track data);
   - measured MPG on ground miles.
   - Intervals with coverage under 0.9 are shown but **excluded from calibration**.
Checks: unit tests with fixture days plus fill-ups; `npm run check`.

### Part 6: Trip view (UI)
Add a **Trips** view to the Fuel page (or a new tab if the owner prefers; ask). Contents:
- a day/trip timeline (drive / stop bars coloured by mode, stop labels, flags);
- stats: miles, moving time, idle time, cruise speed (GPS and dash), events;
- the map track;
- the fill-up intervals table (measured MPG, odometer vs GPS miles);
- detention blocks.

Layouts: phone and iPad, like the existing Fuel views. Axe and 44 px rules apply.
Checks: `npm run check`, e2e with fixtures at phone and iPad sizes, screenshots in the report.

### Part 7: Weather along the track (`src/weather/`)
1. **Sources (decided, §3 answer 4; all free, no key, CORS `*`, verified on 2026-12-11):**
   - **Open-Meteo (primary).** Personal, non-commercial use is within its free tier: under 10,000 calls/day,
     5,000/hour, 600/minute. Data is CC BY 4.0, so show "Weather data by Open-Meteo.com" where weather appears.
     - Recorded trips, recent days: **Historical Forecast API**
       `https://historical-forecast-api.open-meteo.com/v1/forecast?latitude=35.2,35.3&longitude=-101.8,-101.5&start_date=YYYY-MM-DD&end_date=YYYY-MM-DD&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m,temperature_2m,precipitation,surface_pressure&wind_speed_unit=ms&timezone=GMT`.
       It returns an array with one object per point. **Several points fit in one call**, so a whole day's track can
       be one or a few calls.
     - Older dates or a second opinion: **Archive API** (`https://archive-api.open-meteo.com/v1/archive`, same
       parameters). It is reanalysis data with a lag of a few days.
     - Live (while driving, later): **Forecast API** (`https://api.open-meteo.com/v1/forecast`).
     - Ask for `wind_speed_10m` + `wind_direction_10m` (also `wind_speed_80m` if the height correction below proves
       poor), `temperature_2m`, `precipitation`, `surface_pressure` (station-level pressure, directly usable for
       density). Use `wind_speed_unit=ms` and `timezone=GMT`, and keep times in UTC internally.
     - Sample points: one per ~25 km of track, and per hour. Cache in IndexedDB keyed by a 0.1° cell + UTC date.
   - **IEM ASOS (measured cross-check and fallback):**
     `https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=AMA&data=sknt&data=drct&data=gust&data=tmpf&data=p01i&data=alti&data=wxcodes&year1=…&month1=…&day1=…&year2=…&month2=…&day2=…&tz=Etc/UTC&format=onlycomma&latlon=yes&missing=empty&trace=0.0001&report_type=3&report_type=4`.
     - It returns CSV `station,valid,lon,lat,sknt,drct,gust,tmpf,p01i,alti,wxcodes`. Units: knots, degrees FROM, °F,
       in/h, inHg (sea-level altimeter).
     - Station lists: `https://mesonet.agron.iastate.edu/geojson/network/<ST>_ASOS.geojson`.
     - Use: a diagnostic "model vs nearest airport" wind comparison, and the fallback when Open-Meteo fails.
       Credit "Iowa Environmental Mesonet" when shown.
   - NWS `api.weather.gov` (CORS `*`, about 6 days of observations) is not needed while Open-Meteo works. Keep it in
     mind for live alerts later.
   - Implementation: a `WeatherSource` interface (`hourly(points, fromTs, toTs)`), Open-Meteo first, IEM second. Every
     call goes through `http.ts`. Wind is interpolated and averaged as **vectors** (u, v), never as angles; time is
     interpolated linearly between hours. No data → mark the segment `no weather` and use still air.
2. For each segment, take the wind at the segment's centre time and place.
   - Wind height correction from 10 m to about 3 m (the truck): × ln(3/z0)/ln(10/z0) with z0 = 0.1 m, so ×0.74
     (configurable; log it as a prior).
   - Wind direction is meteorological (where it comes FROM). With the truck's heading β (GPS bearing), the
     **headwind** is `W·cos(θw − β)` (positive means against you) and the **crosswind** is `W·sin(θw − β)`.
   - **Air density:** `ρ = p / (287.05 · T)`. Take p from Open-Meteo `surface_pressure` (or the phone barometer; cab
     pressure is close to outside), else the standard atmosphere at the DEM elevation; T from the weather data.
   - Precipitation flags wet-road segments.
3. Show wind and temperature on the trip timeline.
Checks: unit tests for the vector maths and density; mocked-network e2e.

### Part 8: Model the recorded trip (connect to `src/truck/`)
1. Extend the physics with **relative airspeed and density**: aero force = ½ ρ CdA(yaw) (v + head)²; CdA(yaw) =
   CdA₀ · (1 + k·yaw²) with k a logged prior.
   - `roadResistance.ts` already takes `airDensity`; add wind in and ensure all existing tests still pass with zero
     wind and 1.225.
   - Wet road: Crr × `WET_CRR_FACTOR` (prior, logged).
2. Run the simulator on the **recorded** speed trace and track elevation (DEM sampled along the GPS track, not GPS
   altitude), not the planned cruise speed. Idle stops count at `idle gal/h` × engine-on stop time.
3. **Attribution** by counterfactual runs, in a fixed order so the parts add up exactly:
   1. as driven;
   2. no wind (still air, ρ 1.225);
   3. also flat;
   4. also idle removed;
   5. also cruise capped at the owner's target speed;
   6. also stop-and-go smoothed (city segments at a constant mean speed).

   Each part is the difference between consecutive runs; the last run is the baseline. Run in the existing worker,
   with caching per segment.
4. Show the waterfall: *measured (when an interval exists) / modelled = baseline + terrain + wind + idle + speed +
   stop-go*, in gallons and dollars (price from the interval's fill-up).
Checks: unit tests (zero wind leaves results unchanged; a headwind increases fuel; parts sum to the total),
`npm run check`.

### Part 9: Calibration from fill-up intervals (`src/trip/calibrate.ts`, pure)
For each good interval i, measured gallons G_i ≈ Σ_k θ_k · X_ik.

Features X:
- aero work (with wind and density);
- rolling work (m·g·distance);
- positive climb work (m·g·Σ climbs);
- positive kinetic work (Σ ½ m Δv² over increases);
- idle hours;
- engine-on hours (accessories).

Mass per segment = **35,000 lb tare** (§3 answer 3) + the load's weight while loaded. Parse the `Load.weight` text;
when unknown, use the typical 20,000 lb cargo and flag it. Deadhead = tare only.

Fit θ with **ridge regression toward the physics priors**, so a few intervals cannot push values to nonsense.
- Report θ with uncertainty and the residual % per interval.
- Feed the fitted values back as a "calibrated" truck profile only after **N ≥ 15** good intervals and with an
  owner-visible toggle; keep the priors available.
- Show "model vs measured" per interval: the honest accuracy number.
Checks: unit tests on synthetic intervals produced with known θ (the fit recovers them within tolerance);
`npm run check`.

### Part 10: Insights and money
1. **Weekly card** for each week (example text): *"7.4 mpg (ground) vs your 7.9 baseline: −0.3 headwinds, −0.15 idle
   (6.2 h, 4.3 gal, $16), −0.1 time over 72 mph. Terrain 21 gal ($80)."* Use templates, not free text, and only
   numbers the model produced.
2. **Per load:**
   - actual fuel cost: gallons attributed to the load's loaded miles plus its deadhead, priced at the interval's
     fill-up price;
   - net per mile and per hour (rate minus fuel minus tolls from `src/tolls`).
3. **Cost per mile:** fuel, DEF, tolls, plus fixed costs the owner enters (truck payment, insurance, permits,
   maintenance reserve). Show a break-even rate per mile.
   - The weekly IFTA fee paid to the carrier is one of these fixed weekly costs (§3 answer 6).
4. **IFTA: deferred.** The owner is leased on now. Build this only when they get their own authority:
   - miles per state from the GPS track × state boundaries (US Census cartographic boundary file, public domain,
     simplified, loaded lazily);
   - gallons per state from fill-up locations;
   - a quarterly CSV.
5. **Per-diem days** from nights away from home: the owner sets home; the IRS rate is entered by the owner each year,
   never hard-coded.
6. **Fuel-stop planner** (stretch goal): compare stations by **price minus that state's fuel tax**, because under IFTA
   the tax follows miles driven, not where the fuel was bought.

### Part 11 (optional, later): engine data
Measured fuel rate, idle fuel, engine hours, ambient temperature and barometric pressure from the truck's computer
(J1939) would replace most estimates. Options:
- the ELD provider's API (e.g. Motive has idle-event, fuel and engine-hour endpoints; whether an owner-operator can get
  access must be checked with the provider);
- Detroit Connect reports;
- a Bluetooth J1939 dongle read by the Android logger. Classic Bluetooth / BLE is natively available there, and the
  logger already uploads.

Only start this if the owner asks.

## 6. Method notes (why it is done this way)
1. **Measured beats modelled.** Fill-up intervals are the ground truth. A single interval is only good to a few
   percent (pump shut-off varies), so averages over many intervals and residuals matter more than any single number.
2. **Speed bands, not averages.** The dash average mixes idle, city and highway. Mode segmentation (Part 4) gives a
   clear-road cruise speed and the time and fuel of each mode separately.
3. **Terrain:** net climb costs about 6.6 gal per 1,000 m at 80,000 lb with the current priors. Much of it is recovered
   on descents unless braking; the flat counterfactual captures that properly.
4. **Wind** matters most at highway speed. Aero is about half of road load at 65 mph, so a 10 mph headwind at 70 mph
   adds roughly 15 % fuel and a tailwind takes off about 13 %. Density changes (altitude, cold) move aero by ±10–15 %.
5. **Confounding:** wind, weight and speed all move fuel together. The regression only separates them with enough
   varied intervals, which is why Part 9 needs N ≥ 15 and priors.
6. **Privacy:** the track is the owner's location history. Keep it in the owner's bot storage and the device; never
   send it to third parties. Weather calls send only rounded cells (0.25°) and hours.

## 7. Size and retention (measured 2026-12-10)
About 12 MB of phone database and about 2.3 MB of gzipped upload per driving day; a parked day is under 1 MB. On the
phone: about 30 days after upload (350–400 MB). Server: raw data in R2 at a few GB a year; summaries in D1.
Steady-cruise thinning (Part 1.3) cuts all of this 3–4×.

## 8. Status
| Part | What | Status |
|---|---|---|
| 0 | Android logger v0.1.0 (`android/`), upload spec | ✅ built 2026-12-10; installed by the owner; **not yet verified on device** |
| 1 | Logger hardening: keep un-uploaded, range export/share, cruise thinning, release signing, idle vibration detector, engine on/off labels | ✅ 2026-12-11, app 0.2.1 (handling fix from the first real export; cruise thinning built but **off** until real exports are checked; not yet verified on device) |
| 2 | Bot receiver (`load-board-bot`): R2 batches, day index, read API | ✅ 2026-12-11, `load-board-bot` main; deployed by the owner (R2 bucket, `TRIP_LOGGER_TOKEN`); the phone's uploads arrive (status "ok") |
| 2b | "Filled to full" on fill-ups | dropped: the owner always fills to full |
| 3 | Web: trip data parsers, IndexedDB store, import, map track | ✅ 2026-12-11: Fuel → **Recorded** view (import CSVs or the Share zip, read days from the bot, Show on map); synthetic fixtures only |
| 4 | Stops, engine state, driving modes, speed report, harsh events | ✅ 2026-12-11: `src/trip/` (`analyzeDay`); synthetic tracks only, **thresholds untuned on real days** |
| 5 | Link fill-ups/loads to stops, detention, fill-up intervals | ✅ 2026-12-11: `src/trip/link.ts` (`linkTrip`) + `joinStops`, `fillupLink`, `loadLink`, `intervals`; synthetic tests only, thresholds untuned on real days |
| 6 | Trips view UI | ✅ 2026-12-11: Fuel → **Trips** view (a sixth Fuel view, next to Recorded); synthetic "story" day only |
| 7 | Weather along the track (Open-Meteo, IEM cross-check) | ✅ 2026-12-11: `src/weather/` + Trips weather card and wind row; Open-Meteo → archive → IEM fallback; display only; IEM model-vs-airport diagnostic deferred; synthetic data only. **+ live weather on the phone** (app 0.3.0, upload v3): one Open-Meteo reading per 15 min, used first by the web app, backfill for gaps (`src/weather/live.ts`; DECISIONS 2026-12-11) |
| 8 | Model the recorded trip: wind/density physics, attribution waterfall | ✅ 2026-12-11: `src/truck/simulation/drivenTrace.ts`, `src/trip/tripModel.ts` + Trips → "Where the fuel went"; priors only (uncalibrated), synthetic data only |
| 9 | Calibration from fill-up intervals | ✅ 2026-12-11: `src/trip/calibrate.ts` + `calibFeatures`, `calibRows`, `calibLink`, `calibStore`, `loadMass`; Trips → "Calibrating the truck model"; synthetic intervals only, **needs ≥ 15 good real intervals before the switch can go on** |
| 10 | Insights and money: weekly card, per-load cost, cost/mile (IFTA reports deferred, per diem low priority) | ✅ 2026-12-11: `src/trip/insights.ts`, `costSettings.ts`, `insightsSection.ts`; Trips → Week and money / Cost per load / Costs you enter; items 4–6 (IFTA, per diem, fuel-stop planner) not built |
| 11 | Engine data (optional) | not started: the owner has no engine data access (2026-12-11); the section is wrapped up without it |

**Section status (2026-12-11): wrapped up. Parts 1–10 are built; Part 11 is not started (no engine data available).**
What is left is data, not code. In order of how much each improves accuracy:
1. Keep the logger recording for weeks and **log every fill-up in the bot** (filled to full, with the odometer). Each full-to-full interval is the only measured fuel; the calibration needs 15 good ones.
2. **Open every day of each interval in Trips** (All days, signed in to the loads) so the interval is saved; the "Calibrating the truck model" card says what is left out and why.
3. **Keep load weights readable** in the bot ("42,000 lbs"); unreadable weights are assumed 20,000 lb of cargo. Weight is the biggest confounder.
4. **Tap Engine on / Engine off** for a few days, then send a Share zip so the engine-state rule can be tuned.
5. **Send a highway-day Share zip** so the stop radius, driving modes, harsh thresholds and the 72 mph cap can be tuned; check the cruise-speed figure against the dash.
6. **Enter fixed costs** in Trips → Costs you enter, plus tolls per load and the DEF price.
7. Once the calibration has 15 good intervals, switch it on and compare its "honest accuracy" with the priors.
8. Only if wanted later: engine data (Part 11), automatic tolls per load, IFTA reports, the IEM airport wind cross-check.
Still-untuned numbers (all in `src/config.ts`): stop radius and minimum time, mode thresholds, harsh thresholds, the `vert_std` engine rule, fill-up time window, 500 m and 3 km radii, yaw drag k 8, wet Crr × 1.15, DEF 3 % at $3.50, the calibration ridge strengths and noise.
Android rebuilds need the owner's keystore: attach `triplogger-release.p12` and `signing.properties`; copy the four lines into `~/.gradle/gradle.properties`. Never commit either file.
