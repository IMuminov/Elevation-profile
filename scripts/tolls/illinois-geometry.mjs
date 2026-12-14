// One-off generator (not part of the routine refresh): places the Illinois Tollway's toll plazas.
//   node scripts/tolls/illinois-geometry.mjs        → scripts/tolls/data/illinois-plazas.json (committed)
// The Tollway publishes rates per plaza number but no coordinates. OpenStreetMap has a `highway=toll_gantry` node
// per lane group, tagged with the plaza number (`ref`) for most plazas. For each node:
//   1. Valhalla /locate gives the heading of the road it sits on and that road's names. A mainline gantry sits on a
//      named road ("I 90 East", "Tri-State Tollway"); a ramp gantry sits on an unnamed ramp. (The official rate
//      document marks ramp plazas with "*"; the two agree except where noted in the output.)
//   2. Nodes of one plaza within 80 m and 40° of heading are one charge point (a carriageway or a ramp).
//   3. Mainline plazas (no "*" in the official document) keep the clusters that sit on a named road and get a matching
//      radius of 60 m + the spread of their nodes, so a route on either carriageway or a collector lane crosses them. Ramp plazas get a radius of
//      12 m + the spread of their nodes (at most 30 m): a ramp gantry stands 15–150 m from the mainline, and only a
//      route that actually uses the ramp passes through the node. A "mainline" plaza whose nodes all sit on unnamed
//      ramps is treated as a ramp plaza (printed).
// Needs network (Overpass mirror, Valhalla); both replies are cached in .cache/tolls/illinois/. Valhalla is asked at
// most once a second. Re-run only when the Tollway opens or moves a plaza; read the printed summary.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createContext, hav, r6 } from './lib.mjs';
import { RATES_2027 } from './ops/illinois.mjs';
import { parse2027 } from './ops/illinois-rates.mjs';
import { OVERPASS_URLS } from './osm.mjs';

const DIR = '.cache/tolls/illinois';
const OUT = 'scripts/tolls/data/illinois-plazas.json';
const BBOX = [41.45, -89.6, 42.52, -87.6]; // s, w, n, e (the Tollway's roads; Indiana's Cline Avenue is east of this)
const LOCATE = 'https://valhalla1.openstreetmap.de/locate';

/** OSM nodes whose `ref` is wrong or missing: id → official plaza number, or null to leave the node out. */
export const OVERRIDES = {
  856809363: '12', // "Roselle Road Toll Plaza", tagged ref=11
  5209121983: '42', // "Illinois 83", tagged ref=40, at 147th Street (plaza 42)
  4678091831: '58', // unnamed ramp gantries at Winfield Road (I-88)
  4678106025: '58',
  5078243653: '6', // Illinois 47 (I-90)
  5079368630: '6',
  6779977827: '3', // Genoa Road (I-90)
  6779977879: '3',
  6779977886: '3',
  6779977888: '3',
  10975597068: '10', // Barrington Road (I-90)
  14169529227: '10',
  14169570018: '10',
};
/** `ref` values that are part of one official plaza. */
const REF_ALIAS = { '15A': '15', '15B': '15' };

const sh = (args) => execFileSync('curl', ['-sSf', '--retry', '2', '-m', '200', '-A', 'toll tariff build', ...args]).toString();
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function overpassNodes() {
  const file = `${DIR}/nodes.json`;
  if (!existsSync(file)) {
    const [s, w, n, e] = BBOX;
    const q = `[out:json][timeout:120];(node["highway"="toll_gantry"](${s},${w},${n},${e});node["barrier"="toll_booth"](${s},${w},${n},${e}););out body;`;
    for (const url of OVERPASS_URLS) {
      try {
        const body = sh(['--data-urlencode', `data=${q}`, url]);
        JSON.parse(body);
        writeFileSync(file, body);
        break;
      } catch {
        /* next mirror */
      }
    }
  }
  return JSON.parse(readFileSync(file, 'utf8')).elements;
}

function locateAll(nodes) {
  const file = `${DIR}/locate.json`;
  const cache = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  for (const n of nodes) {
    if (cache[n.id]) continue;
    const q = JSON.stringify({ locations: [{ lat: n.lat, lon: n.lon }], costing: 'auto', verbose: true });
    const edges = JSON.parse(sh(['-G', '--data-urlencode', `json=${q}`, LOCATE]))[0]?.edges ?? [];
    cache[n.id] = edges.map((e) => ({ d: e.distance, h: e.heading, names: e.edge_info?.names ?? [] }));
    writeFileSync(file, JSON.stringify(cache));
    sleep(1100);
  }
  return cache;
}

const circMean = (hs) => {
  const x = hs.reduce((a, h) => a + Math.cos((h * Math.PI) / 180), 0);
  const y = hs.reduce((a, h) => a + Math.sin((h * Math.PI) / 180), 0);
  return (Math.round((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;
};
const hdiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

/** Pure: located nodes of one plaza → charge points (clusters). Exported for the unit test. */
export function cluster(items) {
  const groups = [];
  for (const it of items) {
    const g = groups.find((c) => c.items.some((o) => hav(o.at, it.at) <= 80 && hdiff(o.h, it.h) <= 40));
    if (g) g.items.push(it);
    else groups.push({ items: [it] });
  }
  return groups
    .map(({ items: its }) => {
      const at = [r6(its.reduce((a, i) => a + i.at[0], 0) / its.length), r6(its.reduce((a, i) => a + i.at[1], 0) / its.length)];
      return {
        at,
        bearing: circMean(its.map((i) => i.h)),
        named: its.some((i) => !i.ramp),
        off: Math.min(...its.map((i) => i.d)),
        spread: Math.round(Math.max(...its.map((i) => hav(i.at, at)))),
        osm: its.map((i) => i.id).sort((a, b) => a - b),
      };
    })
    .sort((a, b) => a.bearing - b.bearing || a.at[0] - b.at[0]);
}

function main() {
  mkdirSync(DIR, { recursive: true });
  const nodes = overpassNodes().filter((n) => n.type === 'node');
  const wanted = nodes.filter((n) => n.id in OVERRIDES ? OVERRIDES[n.id] : (n.tags?.operator ?? '').includes('Illinois Tollway') && (n.tags?.ref || /Toll Plaza/.test(n.tags?.name ?? '')));
  const located = locateAll(wanted);
  const byPlaza = {};
  for (const n of wanted) {
    const plaza = n.id in OVERRIDES ? OVERRIDES[n.id] : (REF_ALIAS[n.tags.ref] ?? n.tags.ref);
    if (!plaza) continue;
    const e = (located[n.id] ?? []).sort((a, b) => a.d - b.d)[0];
    if (!e) {
      console.warn(`no road under OSM node ${n.id} (plaza ${plaza}): left out`);
      continue;
    }
    (byPlaza[plaza] ??= []).push({ id: n.id, at: [n.lon, n.lat], h: e.h, d: e.d, ramp: e.names.length === 0 });
  }
  const rows = parse2027(createContext({ today: 'now' }).pdfPages(RATES_2027));
  const officialRamp = Object.fromEntries(rows.map((r) => [r.plaza, r.ramp]));
  const out = {};
  for (const plaza of Object.keys(byPlaza).sort((a, b) => parseInt(a) - parseInt(b) || a.localeCompare(b))) {
    if (officialRamp[plaza] === undefined) {
      console.warn(`plaza ${plaza}: not in the official 2027 document, left out`);
      continue;
    }
    let all = cluster(byPlaza[plaza]);
    let ramp = officialRamp[plaza];
    if (!ramp && !all.some((c) => c.named)) {
      console.warn(`plaza ${plaza}: official mainline plaza but every OSM node is on an unnamed ramp: treated as a ramp plaza`);
      ramp = true;
    }
    if (!ramp) {
      const dropped = all.filter((c) => !c.named);
      if (dropped.length) console.warn(`plaza ${plaza}: dropped ${dropped.length} unnamed-road cluster(s) at ${dropped.map((c) => c.at).join(' ')}`);
      all = all.filter((c) => c.named);
      // two gantries of one carriageway within 250 m would charge a route twice: keep the one the road runs through
      all = all.filter((c, i) => {
        const twin = all.find((o, j) => j !== i && hdiff(o.bearing, c.bearing) <= 40 && hav(o.at, c.at) <= 250 && (o.off < c.off || (o.off === c.off && j < i)));
        if (twin) console.warn(`plaza ${plaza}: dropped ${c.bearing}° gantry at ${c.at}, ${Math.round(hav(twin.at, c.at))} m from another one on the same carriageway`);
        return !twin;
      });
    }
    const points = all.map((c) => ({ at: c.at, bearing: c.bearing, radiusM: ramp ? Math.min(30, 12 + c.spread) : Math.min(120, 60 + c.spread), osm: c.osm }));
    out[plaza] = { ramp, points };
    console.warn(plaza.padEnd(5), ramp ? 'ramp' : 'main', points.map((c) => `${c.bearing}°/${c.radiusM}m×${c.osm.length}`).join(' | '));
  }
  writeFileSync(OUT, `${JSON.stringify(out, null, 1)}\n`);
}

if (process.argv[1]?.endsWith('illinois-geometry.mjs')) main();
