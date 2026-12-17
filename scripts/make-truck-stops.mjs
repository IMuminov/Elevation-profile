// Builds public/stops/pilot-flying-j.json from an All the Places (alltheplaces.xyz, CC0) `pilot_flying_j` spider
// output: the Pilot and Flying J locations (ONE9, Mr. Fuel and the other dealer brands are left out).
//   curl -o /tmp/pfj.geojson https://alltheplaces-data.openaddresses.io/runs/<run_id>/output/pilot_flying_j.geojson
//   node scripts/make-truck-stops.mjs /tmp/pfj.geojson <run_id>
// Row: [lng, lat, ref, brand ('P' Pilot | 'F' Flying J), name, street, city, state] (src/stops/truckStops.ts parses it).
import { readFileSync, writeFileSync } from 'node:fs';

const [file, run = 'unknown'] = process.argv.slice(2);
if (!file) throw new Error('usage: node scripts/make-truck-stops.mjs <pilot_flying_j.geojson> [run_id]');
const geo = JSON.parse(readFileSync(file, 'utf8'));
const BRANDS = { Pilot: 'P', 'Flying J': 'F' };
const round = (x) => Math.round(x * 1e5) / 1e5;
const rows = [];
for (const f of geo.features ?? []) {
  const p = f.properties ?? {};
  const code = BRANDS[p.brand];
  const c = f.geometry?.type === 'Point' ? f.geometry.coordinates : null;
  if (!code || !c || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) continue;
  rows.push([round(c[0]), round(c[1]), String(p.ref ?? ''), code, p.name ?? '', p['addr:street_address'] ?? '', p['addr:city'] ?? '', p['addr:state'] ?? '']);
}
rows.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
const out = { v: 1, source: `All the Places (CC0), pilot_flying_j run ${run}`, stops: rows };
writeFileSync(new URL('../public/stops/pilot-flying-j.json', import.meta.url), JSON.stringify(out).replace(/\],\[/g, '],\n[') + '\n');
process.stderr.write(`${rows.length} stops written\n`);
