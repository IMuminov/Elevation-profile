// Writes tests/fixtures/trip/: a SYNTHETIC recorded day in the Trip Logger's exact export and upload formats
// (android/…/core/Exports.kt, BatchEncoder.kt). Not a real track: a made-up 2-minute park, 6-minute drive, 2-minute park
// on a straight line west of Amarillo, TX. Re-run with `node scripts/make-trip-fixtures.mjs` (needs python3 for the zip).
import { writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const dir = new URL('../tests/fixtures/trip/', import.meta.url);
mkdirSync(dir, { recursive: true });
const t0 = Date.UTC(2026, 11, 10, 15, 0, 0); // 9:00 am Central, Dec 10 2026
const P = ['ts', 'lng', 'lat', 'alt_m', 'speed_mps', 'bearing_deg', 'hacc_m', 'vacc_m', 'speedacc_mps', 'pressure_hpa'];
const M = ['ts', 'n', 'lin_x', 'lin_y', 'lin_z', 'grav_x', 'grav_y', 'grav_z', 'long', 'lat', 'vert', 'long_max', 'long_min', 'lat_abs_max', 'vert_std', 'handled'];
const E = ['ts', 'type', 'detail'];
const V = ['ts', 'n', 'rate_hz', 'mag_std', 'band_low', 'band_mid', 'band_high', 'peak_hz', 'peak_amp'];
const points = [], motion = [], vibration = [];
let lng = -101.95;
const lat = 35.19;
const add = (ts, v, every) => {
  lng += (v * every) / (111320 * Math.cos((lat * Math.PI) / 180)); // heading east
  points.push([ts, +lng.toFixed(7), lat, 1100.5, v, v > 0.5 ? 90 : null, 3.5, 5.0, 0.3, 885.4]);
  motion.push([ts, 50, 0.01, 0, 0.02, 0.1, 9.8, 0.2, v > 0.5 ? 0.05 : 0.0, 0.01, 0.0, 0.3, -0.2, 0.1, v > 0.5 ? 0.35 : 0.2, 0]);
};
let ts = t0;
for (; ts < t0 + 120e3; ts += 30e3) add(ts, 0, 30); // parked, idling: every 30 s
vibration.push([t0 + 60e3, 6000, 199.6, 0.21, 0.05, 0.04, 0.09, 31.5, 0.08]);
for (let i = 0; i < 360; i++, ts += 1000) add(ts, i < 30 ? i : i > 330 ? (360 - i) : 31.5, 1); // 0 → 70 mph → 0
for (const end = ts + 120e3; ts < end; ts += 30e3) add(ts, 0, 30);
points[5][6] = 95; // one poor fix: not drawn
const events = [[t0, 'engine_label', 'on'], [t0 + 1000, 'manual', 'ON'], [t0 + 2000, 'note', 'has, a "comma"']];

const csvNum = (r) => r.map((x) => (x === null ? '' : String(x))).join(',');
const csvText = (s) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
const d = 'trip-2026-12-10';
const files = {
  [`${d}-points.csv`]: [P.join(','), ...points.map(csvNum)].join('\n') + '\n',
  [`${d}-motion.csv`]: [M.join(','), ...motion.map(csvNum)].join('\n') + '\n',
  [`${d}-events.csv`]: [E.join(','), ...events.map(([t, a, b]) => `${t},${csvText(a)},${csvText(b)}`)].join('\n') + '\n',
  [`${d}-vibration.csv`]: [V.join(','), ...vibration.map(csvNum)].join('\n') + '\n',
};
for (const [n, t] of Object.entries(files)) writeFileSync(new URL(n, dir), t);
// a 0.1.0-style motion file: no "handled" column
writeFileSync(new URL('old-motion.csv', dir), [M.slice(0, -1).join(','), ...motion.slice(0, 3).map((r) => csvNum(r.slice(0, -1)))].join('\n') + '\n');
// the Share zip (deflated, like Java's ZipOutputStream), plus a GPX that the import ignores
writeFileSync(new URL(`${d}.gpx`, dir), '<?xml version="1.0"?><gpx version="1.1"></gpx>\n');
execFileSync('python3', ['-c', `import zipfile,sys
z=zipfile.ZipFile(sys.argv[1],'w',zipfile.ZIP_DEFLATED)
for n in sys.argv[2:]: z.write(n, arcname=n.split('/')[-1])
z.close()`, new URL('trip-2026-12-10.zip', dir).pathname, ...[...Object.keys(files), `${d}.gpx`].map((n) => new URL(n, dir).pathname)]);

// the bot (load-board-bot src/trip.js): a day list, a raw day, and its two stored objects — one canonical
// ("format": 1, rows in v2 column order) and one the phone's upload as sent (v1 style, columns by name, shuffled)
const half = Math.floor(points.length / 2);
const cols = { points: P, motion: M, events: E, vibration: V };
const obj1 = { format: 1, device: 'dev-1', batch: 'b1', app: '0.2.1', columns: cols, points: points.slice(0, half + 2), motion: motion.slice(0, half), events, vibration };
const order = [2, 1, 0, ...P.slice(3).map((_, i) => i + 3)]; // lat, lng, ts, …
const upload = {
  v: 1, device: 'dev-1', batch: 'b2', sent_at: ts, app: '0.1.0',
  columns: { points: order.map((i) => P[i]), motion: M.slice(0, -1), events: E },
  points: points.slice(half).map((r) => order.map((i) => r[i])), motion: motion.slice(half).map((r) => r.slice(0, -1)), events: [],
};
writeFileSync(new URL('bot-object-1.json', dir), JSON.stringify(obj1));
writeFileSync(new URL('bot-object-2.json', dir), JSON.stringify(upload));
const from = Date.UTC(2026, 11, 10, 6), to = Date.UTC(2026, 11, 11, 6);
writeFileSync(new URL('bot-day-raw.json', dir), JSON.stringify({ date: '2026-12-10', tz: 'America/Chicago', device: 'dev-1', devices: ['dev-1'], from, to, columns: cols,
  objects: [{ key: 'trip/dev-1/2026-12-10/1-b1.json.gz', at: 1 }, { key: 'trip/dev-1/2026-12-10/2-b2.json.gz', at: 2 }] }));
writeFileSync(new URL('bot-days.json', dir), JSON.stringify({ tz: 'America/Chicago', devices: [{ device: 'dev-1', lastUploadAt: ts, app: '0.2.1' }],
  days: [{ date: '2026-12-10', device: 'dev-1', points: points.length, motion: motion.length, events: 3, vibration: 1, distanceM: 10500, firstTs: t0, lastTs: ts - 30e3 },
    { date: '2026-12-09', device: 'dev-1', points: 0, motion: 2880, events: 0, vibration: 0, distanceM: 0, firstTs: t0 - 86400e3, lastTs: t0 - 1 }] }));
process.stdout.write(`${points.length} points, ${motion.length} motion rows\n`);
