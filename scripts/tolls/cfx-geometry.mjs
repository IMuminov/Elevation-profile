// One-off generator (not part of the routine refresh): places the Central Florida Expressway Authority's toll gantries (T2-C).
//   node scripts/tolls/cfx-geometry.mjs        → scripts/tolls/data/cfx-gantries.json (committed)
// CFX's own toll calculator (the `mapData` object embedded in https://www.cfxway.com/for-travelers/) lists every mainline
// plaza with its coordinates and every interchange with the ramps that carry a toll (per direction, on or off). OpenStreetMap
// has a highway=toll_gantry node per carriageway or ramp. Each OSM gantry within 2.5 km of a CFX plaza or tolled interchange
// (and not already used by Florida's Turnpike, scripts/tolls/data/florida-gantries.json) belongs to the nearest one:
//   - plazas: one point per direction (gantries within 2 km and 40° of heading: a plaza's side lanes join it), radius 60 m +
//     spread (at most 150 m);
//   - ramps: one point per gantry (or per gantries within 80 m and 40°), radius 12 m + spread (at most 30 m).
// The summary compares the gantries found with the number of tolled ramps CFX lists: read it after every run.
// OVERRIDES pin or drop nodes the rule gets wrong. Uses the Overpass cache of florida-geometry.mjs (.cache/tolls/florida/).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { hav, r6 } from './lib.mjs';
import { group } from './florida-geometry.mjs';

export const CALC_PAGE = 'https://www.cfxway.com/for-travelers/';
const OUT = 'scripts/tolls/data/cfx-gantries.json';
const GANTRIES = '.cache/tolls/florida/gantries.json';
const FTE = 'scripts/tolls/data/florida-gantries.json';

/** CFX calculator items that Florida's Turnpike Enterprise collects (FTE's own tables price them). */
export const FTE_ITEMS = new Set([
  '439', // Beachline West Main Plaza (FTE's table includes CFX's portion)
  '448', '1446', '1447', // Celebration plaza and ramps: Southern Connector Extension
  '453', '1463', '1464', '1465', '1466', '1467', '1468', // Lake Jesup plaza and ramps: Seminole Expressway
  '437', '1388', '1390', '1391', // Western Beltway Part C plaza and ramps
  '1405', // SR 520 ramps: FDOT portion of Beachline East (FTE's table)
  '430', '431', '1377', // Wekiva Parkway, FDOT section (Orange, Wekiva River plazas, SR 46 ramps)
]);

/** OSM node id → CFX calculator item id to pin, or null to leave the node out. Read from the summary (2026-12-15). */
export const OVERRIDES = {
  // SR 528 Boggy Creek Road: the two gantries 0.6–0.9 km west of the interchange are the "McCoy Road Rebate" and "Jetport Drive
  // Rebate" gantries (CFX manual p. 57: they refund, they do not charge); the toll gantries are at the interchange (p. 58)
  4094951759: null,
  5371576557: null,
  // SR 408: the exit 14 ramp (destination "Andes Avenue; Semoran Boulevard") passes the Conway plaza: it is the Andes ramp toll
  599439757: '1429',
  // SR 408 Conway Road: CFX lists one tolled ramp (the eastbound exit); the westbound gantry beside it is left out
  99451442: null,
  // SR 429: four unnamed gantries on new mainline lanes 0.5 km from Schofield Road (no operator, no charge tag; not in CFX's lists)
  12644917292: null,
  12644917430: null,
  12644917431: null,
  12644917432: null,
  // SR 417 Red Bug Lake Road is on the Seminole Expressway (FTE)
  595490736: null,
};

const bearingOf = (a, b) => {
  const r = Math.PI / 180;
  const y = Math.sin((b[0] - a[0]) * r) * Math.cos(b[1] * r);
  const x = Math.cos(a[1] * r) * Math.sin(b[1] * r) - Math.sin(a[1] * r) * Math.cos(b[1] * r) * Math.cos((b[0] - a[0]) * r);
  return (Math.round((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;
};
const key = (lon, lat) => `${lon.toFixed(7)},${lat.toFixed(7)}`;

/** Pure: the `mapData` object embedded in CFX's "For Travelers" page. */
export function parseMapData(html) {
  const i = html.indexOf('var mapData = ');
  if (i < 0) throw new Error('CFX: no mapData on the calculator page');
  let depth = 0;
  let inStr = false;
  const start = i + 'var mapData = '.length;
  for (let j = start; j < html.length; j++) {
    const c = html[j];
    if (inStr) {
      if (c === '\\') j++;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return JSON.parse(html.slice(start, j + 1));
  }
  throw new Error('CFX: unterminated mapData');
}

/** Pure: the calculator's plazas and tolled interchanges: [{ id, kind, name, road, at, ramps }]. */
export function calcItems(md) {
  const out = [];
  for (const e of md.expressways ?? []) {
    for (const p of e.toll_plazas ?? []) out.push({ id: String(p.id), kind: 'plaza', name: p.name, road: e.name, at: [Number(p.lng), Number(p.lat)], prices: p.prices });
    for (const i of e.interchanges ?? []) {
      const ramps = [];
      for (const [bound, r] of Object.entries(i.ramps ?? {})) {
        for (const k of ['on_ramp', 'off_ramp']) {
          const x = r?.[k];
          if (x?.epass_price && x.epass_price.split(',').some((v) => Number(v) > 0)) ramps.push({ bound, kind: k, epass: x.epass_price.split(',').map(Number), plate: x.paybyplate_price.split(',').map(Number) });
        }
      }
      if (ramps.length) out.push({ id: String(i.id), kind: 'ramps', name: i.name, road: e.name, at: [Number(i.lng), Number(i.lat)], ramps });
    }
  }
  return out;
}

function main() {
  const html = existsSync('.cache/tolls/cfx-for-travelers.html')
    ? readFileSync('.cache/tolls/cfx-for-travelers.html', 'utf8')
    : execFileSync('curl', ['-sSf', '-m', '60', '-A', 'Mozilla/5.0 (toll tariff build)', CALC_PAGE]).toString();
  const items = calcItems(parseMapData(html)).filter((x) => !FTE_ITEMS.has(x.id) && x.at[1] !== 0);
  const fte = new Set(Object.values(JSON.parse(readFileSync(FTE, 'utf8'))).flatMap((f) => Object.values(f).flatMap((r) => r.points.flatMap((p) => p.osm ?? []))));
  const els = JSON.parse(readFileSync(GANTRIES, 'utf8')).elements;
  const ways = els.filter((e) => e.type === 'way');
  const byId = new Map(items.map((x) => [x.id, x]));
  const got = new Map(items.map((x) => [x.id, []]));
  for (const n of els.filter((e) => e.type === 'node' && e.tags?.highway === 'toll_gantry')) {
    if (fte.has(n.id) || OVERRIDES[n.id] === null) continue;
    const at = [n.lon, n.lat];
    const pin = OVERRIDES[n.id];
    const best = pin ? byId.get(pin) : [...items].sort((a, b) => hav(a.at, at) - hav(b.at, at))[0];
    if (!best || (!pin && hav(best.at, at) > 2500)) continue;
    const k = key(n.lon, n.lat);
    const parents = ways.filter((w) => w.geometry.some((p) => key(p.lon, p.lat) === k));
    const main = parents.find((w) => w.tags.highway === 'motorway' || w.tags.highway === 'trunk' || w.tags.highway === 'primary');
    const way = main ?? parents[0];
    if (!way) continue;
    const i = way.geometry.findIndex((p) => key(p.lon, p.lat) === k);
    const a = way.geometry[Math.max(0, i - 1)];
    const b = way.geometry[Math.min(way.geometry.length - 1, i + 1)];
    let h = bearingOf([a.lon, a.lat], [b.lon, b.lat]);
    if (way.tags.oneway === '-1') h = (h + 180) % 360;
    got.get(best.id).push({ id: n.id, at: [r6(n.lon), r6(n.lat)], h, main: Boolean(main), d: Math.round(hav(best.at, at)) });
  }
  const out = {};
  for (const x of items) {
    const gs = got.get(x.id);
    const points =
      x.kind === 'plaza'
        ? group(gs, 2000).map((c) => ({ at: c.at, bearing: c.bearing, radiusM: Math.min(150, 60 + c.spread), osm: c.osm }))
        : group(gs, 80).map((c) => ({ at: c.at, bearing: c.bearing, radiusM: Math.min(30, 12 + c.spread), osm: c.osm }));
    out[x.id] = { name: x.name, road: x.road, kind: x.kind, points };
    const want = x.kind === 'plaza' ? 2 : x.ramps.length;
    const flag = points.length === want ? '' : `  <-- CFX lists ${want}`;
    console.warn(`${x.road.padEnd(32)} ${x.id.padEnd(5)} ${x.name.padEnd(34)} ${points.length} pt [${points.map((p) => p.bearing).join(',')}] (${gs.map((g) => `${g.id}${g.main ? '' : 'r'}@${g.d}m`).join(' ')})${flag}`);
  }
  writeFileSync(OUT, `${JSON.stringify(out, null, 1)}\n`);
}

if (process.argv[1]?.endsWith('cfx-geometry.mjs')) main();
