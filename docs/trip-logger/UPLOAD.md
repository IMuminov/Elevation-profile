# Trip Logger upload format (v1)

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
  "v": 1,
  "device": "random install id (UUID)",
  "batch": "random batch id (UUID)",
  "sent_at": 1765400000000,
  "app": "0.1.0",
  "columns": { "points": [...], "motion": [...], "events": [...] },
  "points": [[ts, lng, lat, alt_m, speed_mps, bearing_deg, hacc_m, vacc_m, speedacc_mps, pressure_hpa], ...],
  "motion": [[ts, n, lin_x, lin_y, lin_z, grav_x, grav_y, grav_z, long, lat, vert, long_max, long_min, lat_abs_max, vert_std], ...],
  "events": [[ts, "type", "detail"], ...]
}
```
Up to 1,200 rows per table per request. Times are Unix **milliseconds UTC**. Any value except `ts`, `lng`, `lat`, `n`
and the event strings may be `null`. Units: metres, m/s, m/s², degrees, hPa. Coordinates are `[lng, lat]` order.

### points (GPS, 1 Hz while moving, every 30 s parked)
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
- `vert_std`: spread of the vertical samples (road roughness).

For scale: 1 m/s² ≈ 0.1 g ≈ 2.2 mph per second. Telematics systems commonly flag harsh braking for heavy trucks
somewhere around 0.3 g; thresholds should be tuned on your own data.

### events
`service_start`, `service_stop`, `power_on`, `power_off`, `record_start`, `record_stop`, `gps_enabled`,
`gps_disabled`, `manual` (detail `ON`/`OFF`).

## Suggested receiver (Cloudflare Worker + D1, for the bot repo)

Not deployed; the bot lives in another repository. Sketch:

```sql
CREATE TABLE trip_points (device TEXT, ts INTEGER, lng REAL, lat REAL, alt REAL, spd REAL, brg REAL,
  hacc REAL, vacc REAL, sacc REAL, prs REAL, PRIMARY KEY (device, ts));
CREATE TABLE trip_motion (device TEXT, ts INTEGER, n INTEGER, lx REAL, ly REAL, lz REAL, gx REAL, gy REAL, gz REAL,
  lon REAL, lat REAL, vrt REAL, lmax REAL, lmin REAL, latmax REAL, vstd REAL, PRIMARY KEY (device, ts));
CREATE TABLE trip_events (device TEXT, ts INTEGER, type TEXT, detail TEXT, PRIMARY KEY (device, ts, type));
```

```ts
// POST /api/trip/batch
async function tripBatch(req: Request, env: Env): Promise<Response> {
  if (req.headers.get('Authorization') !== `Bearer ${env.TRIP_LOGGER_TOKEN}`) return new Response('no', { status: 401 });
  const stream = req.headers.get('Content-Encoding') === 'gzip'
    ? req.body!.pipeThrough(new DecompressionStream('gzip')) : req.body!;
  const body: unknown = await new Response(stream).json();
  // validate: body.v === 1, device is a string, every row an array of the documented length with numeric ts …
  const b = body as { device: string; points: unknown[][]; motion: unknown[][]; events: unknown[][] };
  const stmts = [
    ...b.points.map((r) => env.DB.prepare('INSERT OR REPLACE INTO trip_points VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(b.device, ...r)),
    ...b.motion.map((r) => env.DB.prepare('INSERT OR REPLACE INTO trip_motion VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(b.device, ...r)),
    ...b.events.map((r) => env.DB.prepare('INSERT OR REPLACE INTO trip_events VALUES (?,?,?,?)').bind(b.device, ...r)),
  ];
  for (let i = 0; i < stmts.length; i += 500) await env.DB.batch(stmts.slice(i, i + 500));
  return Response.json({ ok: true });
}
```
Store the token as a Worker secret (`wrangler secret put TRIP_LOGGER_TOKEN`), never in either repo. Volume: a full
driving day is roughly 40,000 points + 40,000 motion rows (a few MB before compression); D1's batch and row limits
should be checked against the plan in use, or the raw batches stored in R2 and only summaries in D1.
