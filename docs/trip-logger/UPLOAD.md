# Trip Logger upload format (v2; v1 still accepted)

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
  "v": 2,
  "device": "random install id (UUID)",
  "batch": "random batch id (UUID)",
  "sent_at": 1765400000000,
  "app": "0.2.0",
  "columns": { "points": [...], "motion": [...], "events": [...], "vibration": [...] },
  "points": [[ts, lng, lat, alt_m, speed_mps, bearing_deg, hacc_m, vacc_m, speedacc_mps, pressure_hpa], ...],
  "motion": [[ts, n, lin_x, lin_y, lin_z, grav_x, grav_y, grav_z, long, lat, vert, long_max, long_min, lat_abs_max, vert_std, handled], ...],
  "events": [[ts, "type", "detail"], ...],
  "vibration": [[ts, n, rate_hz, mag_std, band_low, band_mid, band_high, peak_hz, peak_amp], ...]
}
```
**Versions.** `v: 1` (app 0.1.0) has no `vibration` key and no motion `handled` column. `v: 2` (app 0.2.0+) adds the
`vibration` table; 0.2.1 adds `handled` as the last motion column (no receiver existed yet, so the version number was
not bumped again). Receivers must accept both:
treat a missing `vibration` as empty, and read columns by name from `columns` rather than by position.
Up to 1,200 rows per table per request. Times are Unix **milliseconds UTC**. Any value except `ts`, `lng`, `lat`, `n`
and the event strings may be `null`. Units: metres, m/s, m/s², degrees, hPa. Coordinates are `[lng, lat]` order.

### points (GPS, 1 Hz while moving, every 30 s parked; see Thinning)
`alt_m` is GPS altitude (WGS-84 ellipsoid on most phones, not sea level: use the DEM for elevation). `pressure_hpa`
is the smoothed barometer when the phone has one; cab pressure follows HVAC, so use it for *changes* over short
distances, not absolute height.

### motion (one row per second while moving, every 30 s parked)
- `n`: accelerometer samples in that second (≈ 50).
- `lin_*`: mean acceleration with gravity removed, phone axes. `grav_*`: mean gravity estimate, phone axes.
  These two are always present so the truck-frame values can be recomputed on the server.
- `long` (+ forward), `lat` (+ to the right), `vert` (+ up): truck-frame means. `long`/`lat` are `null` until the phone
  has learned which way is forward.
- `long_max` / `long_min`: strongest forward / braking sample in the second; `lat_abs_max`: strongest sideways.
- `vert_std`: spread of the vertical samples (road roughness; also engine vibration while parked). It depends on the
  sample rate: compare it only between rows with similar `n`.
- `n` is not always ≈ 50: the first real export showed ~125 whenever the phone was being used (screen on), and from
  0.2.0 the 200 Hz idle detector may raise it while parked.
- `handled` (0.2.1+): 1 when the phone was being moved (picked up, re-mounted) in that second. `long`/`lat`/extremes
  are null then; treat the row as not about the truck.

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

### events
`service_start`, `service_stop`, `power_on`, `power_off`, `record_start`, `record_stop`, `gps_enabled`,
`gps_disabled`, `manual` (detail `ON`/`OFF`), `engine_label` (detail `on`/`off`: the owner's tap on **Engine on** /
**Engine off**, ground truth for the idle detector). Power events say nothing about the engine in this truck: the
phone's USB port is always live.

### Thinning
While parked, points and motion are kept every 30 s. With **Thin steady highway driving** on (off by default), a steady
cruise (speed within 1 mph and heading within 10° for 30 s, at 20 mph or more) keeps one point and one motion row per
5 s; full rate is kept from 10 s before any change or harsh event (|long| > 1.5 m/s²) until the speed is steady again.

## Suggested receiver (Cloudflare Worker + D1, for the bot repo)

Not deployed; the bot lives in another repository. Sketch:

```sql
CREATE TABLE trip_points (device TEXT, ts INTEGER, lng REAL, lat REAL, alt REAL, spd REAL, brg REAL,
  hacc REAL, vacc REAL, sacc REAL, prs REAL, PRIMARY KEY (device, ts));
CREATE TABLE trip_motion (device TEXT, ts INTEGER, n INTEGER, lx REAL, ly REAL, lz REAL, gx REAL, gy REAL, gz REAL,
  lon REAL, lat REAL, vrt REAL, lmax REAL, lmin REAL, latmax REAL, vstd REAL, hnd INTEGER, PRIMARY KEY (device, ts));
CREATE TABLE trip_events (device TEXT, ts INTEGER, type TEXT, detail TEXT, PRIMARY KEY (device, ts, type));
CREATE TABLE trip_vibration (device TEXT, ts INTEGER, n INTEGER, rate REAL, std REAL, blo REAL, bmid REAL, bhi REAL,
  pkhz REAL, pkamp REAL, PRIMARY KEY (device, ts));
```

```ts
// POST /api/trip/batch
async function tripBatch(req: Request, env: Env): Promise<Response> {
  if (req.headers.get('Authorization') !== `Bearer ${env.TRIP_LOGGER_TOKEN}`) return new Response('no', { status: 401 });
  const stream = req.headers.get('Content-Encoding') === 'gzip'
    ? req.body!.pipeThrough(new DecompressionStream('gzip')) : req.body!;
  const body: unknown = await new Response(stream).json();
  // validate: body.v === 1 or 2 (2 adds "vibration"), device is a string, every row an array of the documented length with numeric ts …
  const b = body as { device: string; points: unknown[][]; motion: unknown[][]; events: unknown[][] };
  const stmts = [
    ...b.points.map((r) => env.DB.prepare('INSERT OR REPLACE INTO trip_points VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(b.device, ...r)),
    ...b.motion.map((r) => env.DB.prepare('INSERT OR REPLACE INTO trip_motion VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(b.device, ...r)),
    ...b.events.map((r) => env.DB.prepare('INSERT OR REPLACE INTO trip_events VALUES (?,?,?,?)').bind(b.device, ...r)),
  ];
  for (let i = 0; i < stmts.length; i += 500) await env.DB.batch(stmts.slice(i, i + 500));
  return Response.json({ ok: true });
}
```
Store the token as a Worker secret (`wrangler secret put TRIP_LOGGER_TOKEN`), never in either repo. Volume: a full
driving day is roughly 40,000 points + 40,000 motion rows (a few MB before compression); D1's batch and row limits
should be checked against the plan in use, or the raw batches stored in R2 and only summaries in D1.
