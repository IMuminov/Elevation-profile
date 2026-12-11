# Trip Logger upload format (v3; v1 and v2 still accepted)

The Android logger (`android/`) POSTs batches to the address set in the app.

```
POST <upload address>
Authorization: Bearer <upload token>      (omitted if no token is set)
Content-Type: application/json
Content-Encoding: gzip
```
Any 2xx = stored, and the phone marks those rows uploaded. Anything else (or no answer within 30 s) = the phone keeps
the rows and retries after 1, 2, 4 … 30 minutes. **The same rows can arrive twice** (the answer was lost after the
server stored them), so the receiver must upsert on `(device, ts)` per table.

## Body
```json
{
  "v": 3,
  "device": "random install id (UUID)",
  "batch": "random batch id (UUID)",
  "sent_at": 1765400000000,
  "app": "0.2.0",
  "columns": { "points": [...], "motion": [...], "events": [...], "vibration": [...], "weather": [...] },
  "points": [[ts, lng, lat, speed_mps, hacc_m, pressure_hpa], ...],
  "motion": [[ts, n, long, lat, vert_std, handled], ...],
  "events": [[ts, "type", "detail"], ...],
  "vibration": [[ts, n, rate_hz, mag_std, band_low, band_mid, band_high, peak_hz, peak_amp], ...],
  "weather": [[ts, valid_ts, interval_s, lng, lat, temp_c, rh_pct, pressure_hpa, wind_mps, wind_dir_deg, gust_mps, precip_mm, rain_mm, snow_cm, code], ...]
}
```
**Versions.** `v: 1` (app 0.1.0) has no `vibration` key and no motion `handled` column. `v: 2` (app 0.2.0+) adds the
`vibration` table; 0.2.1 adds `handled` as the last motion column (no receiver existed yet, so the version number was
not bumped again). `v: 3` (app 0.3.0+) adds the `weather` table. **App 0.4.0 sends fewer columns** (still `v: 3`,
since columns are read by name): points drop `alt_m`, `bearing_deg`, `vacc_m`, `speedacc_mps`; motion drops `lin_*`,
`grav_*`, `vert`, `long_max`, `long_min`, `lat_abs_max`. Nothing in the web app read them (grade comes from the DEM).
Receivers must accept all three:
treat a missing `vibration` or `weather` as empty, and read columns by name from `columns` rather than by position.
**A receiver that answers 400 to a v3 batch** makes the phone resend the same rows as `v: 2` without the `weather` key
(weather rows then wait on the phone until the receiver takes v3).
Up to 1,200 rows per table per request. Times are Unix **milliseconds UTC**. Any value except `ts`, `lng`, `lat`, `n`
and the event strings may be `null`. Units: metres, m/s, m/s², degrees, hPa. Coordinates are `[lng, lat]` order.

### points (GPS; see Thinning)
`lng`/`lat` have 5 decimals (about 1 m), `hacc_m` whole metres. `pressure_hpa` is the smoothed barometer when the phone
has one, on one fix per 30 s (null on the others); cab pressure follows HVAC, so use it for *changes* over short
distances, not absolute height. Before 0.4.0 points also had `alt_m`, `bearing_deg`, `vacc_m`, `speedacc_mps`.

### motion (one row per second, or fewer: see Thinning; every 30 s parked)
- `n`: accelerometer samples in that second. From 0.4.0 the phone passes only ~50 a second whatever rate Android
  delivers (before, ~125 whenever the phone was in use, which made `vert_std` unusable for the engine state).
- `long` (+ forward), `lat` (+ to the right): truck-frame means. `null` until the phone has learned which way is forward.
- `vert_std`: spread of the vertical samples (road roughness; also engine vibration while parked). It depends on the
  sample rate: compare it only between rows with similar `n`.
- `handled` (0.2.1+): 1 when the phone was being moved (picked up, re-mounted) in that second. `long`/`lat` are null
  then; treat the row as not about the truck.
- Before 0.4.0 motion also had `lin_*`, `grav_*` (phone-axis means), `vert`, `long_max`, `long_min`, `lat_abs_max`.

For scale: 1 m/s² ≈ 0.1 g ≈ 2.2 mph per second. Telematics systems commonly flag harsh braking for heavy trucks
somewhere around 0.3 g; thresholds should be tuned on your own data.

### vibration (v2: engine idle detector, one row per 30 s while stationary)
Recorded only while the truck has not moved (GPS speed under 0.5 m/s) for over 60 s. The accelerometer is then sampled
at up to 200 Hz (what Android allows without a special permission; many phones deliver less) and each 30 s window is
summarised. `ts` is the window start.
- `n`, `rate_hz`: samples in the window and the measured sample rate.
- `mag_std`: standard deviation of |a| (m/s²).
- `band_low` / `band_mid` / `band_high`: RMS of |a| in 2–10 / 10–25 / 25–45 Hz (m/s²); `null` when the band is above
  half the sample rate. A DD15 idling at 600–700 rpm fires at about 30–35 Hz (rpm / 20), i.e. in the high band.
- `peak_hz` / `peak_amp`: strongest frequency between 5 Hz and 0.45 × `rate_hz` (≤ 95 Hz), and its amplitude.

### weather (v3: live weather, one row per 15 minutes while recording)
The weather model's *current* values from Open-Meteo's Forecast API (`current=…`, 15-minute data in North America;
free, no key, CC BY 4.0), for the **0.1° cell** (about 10 km) the latest GPS fix was in. Only the cell is sent to
Open-Meteo, never the fix. Fetched only while recording, with a fix under 10 minutes old; after a failure (no signal) the
next try is 2 minutes later. The 15-minute clock survives a restart (it starts from the newest stored row).
- `ts`: when the phone fetched it (the truck was in the cell then). `valid_ts`: the model's own time for the values
  (start of its 15-minute interval), `interval_s` its length (900).
- `lng`, `lat`: the cell centre that was asked for (3 decimals), not the truck's position.
- `temp_c` (°C, 2 m), `rh_pct` (%), `pressure_hpa`: **surface** pressure (at the ground's height, what air density
  needs; not sea level).
- `wind_mps`, `gust_mps` (m/s at 10 m), `wind_dir_deg`: where the wind comes FROM (meteorological, 0 = north).
- `precip_mm`, `rain_mm` (mm over the interval), `snow_cm` (cm over the interval), `code`: WMO weather code (0 clear,
  61–65 rain, 71–75 snow, 95 thunderstorm…).

Exported as `trip-YYYY-MM-DD-weather.csv`. The web app uses these readings first (`src/weather/live.ts`) and fills
gaps from Open-Meteo's history (PLAN Part 7).

### events
`service_start`, `service_stop`, `power_on`, `power_off`, `record_start`, `record_stop`, `gps_enabled`,
`gps_disabled`, `manual` (detail `ON`/`OFF`), `engine_label` (detail `on`/`off`: the owner's tap on **Engine on** /
**Engine off**, ground truth for the idle detector). Power events say nothing about the engine in this truck: the
phone's USB port is always live.

### Thinning
While parked, points and motion are kept every 30 s. With **Save only what changes** on (0.4.0, on by default):
- a point is kept below 20 mph, when the speed differs by 1 mph or the heading by 5° from the last kept point, after a
  GPS hole (> 3 s), and at least every 15 s;
- a motion row is kept every 5 s, plus every second with |long| ≥ 1.0 or |lat| ≥ 1.5 m/s², or `handled`.
On the 447-mile 2026-12-11 day this kept 4,422 of 23,338 points (distance −0.06 %, modelled engine work −0.4 %).
(0.2.0–0.3.0 had an off-by-default steady-cruise rule that, through a bug, never thinned once the mount was known.)

## Receiver (built: `IMuminov/load-board-bot`, `src/trip.js`; Trip Part 2)

`POST https://load-board-bot.imuminov1-618.workers.dev/api/trip/batch`, bearer token = the Worker secret
`TRIP_LOGGER_TOKEN` (never in either repo). Answers:
- `200 {"ok":true,"stored":n,"rejected":{"points":0,…},"days":["YYYY-MM-DD",…]}`: stored (UTC dates touched).
  Rows that fail the checks (ts not an integer between 2024 and two days ahead, lng/lat out of range, a non-number
  value, a row of the wrong length, an empty event type) are dropped and counted, never stored: one bad row must not
  block the phone's queue.
- `400`: not gzip/JSON, or not a Trip Logger batch (version other than 1/2, bad device/batch id, a table that is not a
  list, missing `ts`/`lng`/`lat`/`n`/event columns, more than 1,200 rows in a table). `401`: wrong token. `413`: body
  over 8 MB. `503`: the Worker is not set up (R2 binding or secret missing), so the phone keeps its rows.
- Upsert on `(device, ts)` per table (`(device, ts, type)` for events): a batch whose time range overlaps an already
  stored one is merged with it, and the later upload wins.

Storage: R2 bucket `load-board-bot-trip`:
`trip/<device>/<UTC date>/<first ts>-<batch>.json.gz` (a batch is split by **UTC** date, so any time zone can be read
later), `trip/<device>/<UTC date>/index.json` (per object: counts, first/last ts per table, hourly counts and distance),
`trip/<device>/days.json` (per UTC date, hourly `[points, motion, events, vibration, metres, first ts, last ts, weather]`;
summaries written before v3 have no 8th slot: read it as 0).
Most objects are the upload exactly as sent; merged or split ones are `{"format":1,"columns":{…},"points":[…],…}` in
the v3 column order above (a v1 motion row gets `handled: null`).

Reading (owner's Telegram login, same `Authorization: tg …` / `tma …` header and CORS as `GET /api/loads`):
- `GET /api/trip/days?tz=America/Chicago` → `{ tz, devices: [{device, lastUploadAt, app}], days: [{date, device,
  points, motion, events, vibration, weather, distanceM, firstTs, lastTs}] }`, newest first. `tz` defaults to the bot's
  `TIMEZONE`. `distanceM` is a rough figure (fixes with hAcc ≤ 50 m, jumps over 60 m/s dropped), for the list only.
- `GET /api/trip/day/2026-12-10?tz=…&device=…` → `{ date, tz, device, devices, from, to, columns, points, motion,
  events, vibration, weather }`: rows with `from ≤ ts < to` (that local day), canonical v3 columns, sorted, one per ts.
  `device` defaults to the one with the most points that day.
- `?raw=1` on the same path → `{ …, objects: [{key, at}] }` (oldest upload first), and
  `GET /api/trip/object?key=<key>` returns each object as stored (`Content-Encoding: gzip`, so `fetch` decodes it).
  Merge them on the page with the same rules (columns by name; one row per ts, later object wins; keep
  `from ≤ ts < to`). Use this when the merged call fails: a full driving day merged on the Worker costs about 0.2 s of
  CPU, which Workers Free does not allow per request.
