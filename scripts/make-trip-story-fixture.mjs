// Writes tests/fixtures/trip/trip-story-2026-12-09.zip (+ story.json): a SYNTHETIC working day for the Trips view e2e,
// in the Trip Logger's export format. Made up, not the owner's data: fuel stop → pickup (1 h 20 min, 12 min idle) →
// highway → fuel stop → delivery (3 h 10 min on site: detention), eastbound on a straight line near Amarillo, TX.
// story.json holds the places the e2e mocks the geocoder with, plus the fill-ups and the load the bot would send.
// Re-run with `node scripts/make-trip-story-fixture.mjs` (needs python3 for the zip).
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const dir = new URL('../tests/fixtures/trip/', import.meta.url);
mkdirSync(dir, { recursive: true });
const T0 = Date.UTC(2026, 11, 9, 14, 0, 0); // 8:00 am Central, Dec 9 2026
const MIN = 60_000;
const LAT = 35.19;
const M_LNG = 111_320 * Math.cos((LAT * Math.PI) / 180);
const P = ['ts', 'lng', 'lat', 'alt_m', 'speed_mps', 'bearing_deg', 'hacc_m', 'vacc_m', 'speedacc_mps', 'pressure_hpa'];
const M = ['ts', 'n', 'lin_x', 'lin_y', 'lin_z', 'grav_x', 'grav_y', 'grav_z', 'long', 'lat', 'vert', 'long_max', 'long_min', 'lat_abs_max', 'vert_std', 'handled'];
const E = ['ts', 'type', 'detail'];
const V = ['ts', 'n', 'rate_hz', 'mag_std', 'band_low', 'band_mid', 'band_high', 'peak_hz', 'peak_amp'];
const points = [], motion = [];
let lng = -102.1, ts = T0;
const hav = (a, b) => 6371000 * 2 * Math.asin(Math.sqrt(Math.sin(((b[1] - a[1]) * Math.PI) / 360) ** 2 + Math.cos((a[1] * Math.PI) / 180) * Math.cos((b[1] * Math.PI) / 180) * Math.sin(((b[0] - a[0]) * Math.PI) / 360) ** 2));
const fix = (v) => points.push([ts, +lng.toFixed(7), LAT, 1100.5, +v.toFixed(2), v > 0.5 ? 90 : null, 3.5, 5.0, 0.3, 885.4]);
const row = (vertStd, long = 0.02) => motion.push([ts, 50, 0.01, 0, 0.02, 0.1, 9.8, 0.2, long, 0.01, 0.0, 0.3, -0.2, 0.1, vertStd, 0]);
/** Parked: a fix and a motion row every 30 s; vert_std 0.20 while the engine idles, 0.03 once it is off. */
function park(minutes, idleMinutes) {
  const end = ts + minutes * MIN, idleEnd = ts + idleMinutes * MIN;
  const at = [lng, LAT];
  for (; ts < end; ts += 30_000) { fix(0); row(ts < idleEnd ? 0.2 : 0.03); }
  return at;
}
/** Eastbound drive: a fix every 5 s, 0.5 m/s² up to the cruise speed and down again, a motion row every 30 s. */
function drive(minutes, mph, harsh = []) {
  const vmax = mph * 0.44704, end = ts + minutes * MIN, t0 = ts;
  const at = [lng, LAT];
  for (; ts < end; ts += 5000) {
    const v = Math.max(0.6, Math.min(vmax, ((ts - t0) / 1000) * 0.5, ((end - ts) / 1000) * 0.5));
    lng += (v * 5) / M_LNG;
    fix(v);
    if ((ts - t0) % 30_000 === 0) row(0.35);
  }
  for (const [mins, long] of harsh) { const t = t0 + mins * MIN; motion.push([t, 50, 0, 0, 0, 0.1, 9.8, 0.2, long, 0.02, 0, 0.3, -0.2, 0.1, 0.35, 0]); }
  return at;
}

const A = park(25, 0);                  // 08:00 fuel stop (engine off)
const fuel1Mid = T0 + 12 * MIN;
drive(20, 60, [[10, 2.6]]);  // → pickup (a hard acceleration)
const pickup = park(80, 12);            // 08:45 pickup, 12 min idling then off
const d2Start = ts;
drive(85, 71.5, [[3, 2.4], [45, -3.1]]);
const B = park(20, 0);                  // fuel stop 2
const fuel2Mid = d2Start + 85 * MIN + 10 * MIN;
drive(70, 71.5);
const delivery = park(190, 30);         // 13:00 delivery, 30 min idling then off
const events = [[T0, 'note', 'synthetic story day']];

// the odometer: dash miles = ground miles × 34.5 / 33, measured on the generated track between the two fill-ups
let groundM = 0;
for (let i = 1; i < points.length; i++) {
  const [a, b] = [points[i - 1], points[i]];
  if (a[0] >= fuel1Mid && b[0] <= fuel2Mid && b[4] > 1) groundM += hav([a[1], a[2]], [b[1], b[2]]);
}
const groundMi = groundM / 1609.344, dashMi = Math.round((groundMi * 34.5) / 33);
const odo1 = 512_340;
const csvNum = (r) => r.map((x) => (x === null ? '' : String(x))).join(',');
const d = 'trip-2026-12-09';
const out = mkdtempSync(`${tmpdir()}/trip-story-`);
const files = {
  [`${d}-points.csv`]: [P.join(','), ...points.map(csvNum)].join('\n') + '\n',
  [`${d}-motion.csv`]: [M.join(','), ...motion.sort((a, b) => a[0] - b[0]).map(csvNum)].join('\n') + '\n',
  [`${d}-events.csv`]: [E.join(','), ...events.map((e) => e.join(','))].join('\n') + '\n',
  [`${d}-vibration.csv`]: V.join(',') + '\n',
};
for (const [n, t] of Object.entries(files)) writeFileSync(`${out}/${n}`, t);
execFileSync('python3', ['-c', `import zipfile,sys
z=zipfile.ZipFile(sys.argv[1],'w',zipfile.ZIP_DEFLATED)
for n in sys.argv[2:]: z.write(n, arcname=n.split('/')[-1])
z.close()`, new URL('trip-story-2026-12-09.zip', dir).pathname, ...Object.keys(files).map((n) => `${out}/${n}`)]);

const fill = (id, when, gallons, odometer, at, label, whenIsNow) => ({
  id, gallons, pricePerGal: 3.4, totalUsd: Math.round(gallons * 3.4 * 100) / 100, retailPerGal: 3.8, receiptNo: null, odometer,
  when, whenIsNow, location: { lat: at[1], lng: at[0], label }, addedAt: new Date(T0).toISOString(),
});
const story = {
  places: { pickup: pickup, delivery, fuel1: A, fuel2: B },
  groundMiles: +groundMi.toFixed(1),
  fillups: [
    fill('f0', '2026-12-08', 90.2, 512_000, A, 'Pilot, Amarillo TX', false),
    fill('f1', new Date(fuel1Mid).toISOString(), 95.5, odo1, A, 'Pilot, Amarillo TX', true),
    fill('f2', new Date(fuel2Mid).toISOString(), Math.round((groundMi / 7.0) * 10) / 10, odo1 + dashMi, B, 'Love\'s, Vega TX', true),
  ],
  load: {
    id: 'L1', loadNo: '4471', broker: 'Synthetic Freight', rate: 1800, weight: '38,000 lbs', equipment: 'Dry van', commodity: 'Boxes',
    pickup: { when: '12-09-2026 08:45', address: '100 N MAIN ST AMARILLO, TX 79101', zip: '79101' },
    delivery: { when: '12-09-2026 13:00', address: '200 AIRPORT RD WICHITA FALLS, TX 76301', zip: '76301' },
    miles: { deadhead: 0, loaded: 204, total: 204 }, addedAt: new Date(T0).toISOString(),
  },
};
writeFileSync(new URL('story.json', dir), JSON.stringify(story, null, 1) + '\n');
process.stdout.write(JSON.stringify({ points: points.length, motion: motion.length, groundMi, dashMi, }) + "\n");
