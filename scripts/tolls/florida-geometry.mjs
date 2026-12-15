// One-off generator (not part of the routine refresh): places Florida's Turnpike Enterprise toll gantries (T1-H).
//   node scripts/tolls/florida-geometry.mjs        → scripts/tolls/data/florida-gantries.json (committed)
// FTE publishes a toll per gantry location ("Mile Post - Description": a mainline PLAZA or an interchange's ramps) but
// no coordinates. OpenStreetMap has a highway=toll_gantry node per carriageway or ramp. Overpass gives the nodes with
// their parent ways (with geometry), and each facility's mainline ways (by name) with their motorway_junction nodes,
// whose `ref` is FTE's exit number = milepost. For each facility:
//   1. Mainline gantries (on a way named like the facility) are grouped into plazas (gantries within 1.5 km). Each
//      group's milepost is interpolated between the two nearest junctions; a PLAZA row takes the nearest group
//      (within 3 miles). One charge point per direction (gantries within 40° of heading), matching radius 60 m + the
//      spread of its gantries (the Turnpike's Thru Lanes run beside the local lanes).
//   2. Ramp gantries (on a link road, operator not another authority, within 1.5 km of a junction of the facility and
//      nearer to it than to any other T1-H junction) belong to the row whose milepost is that junction's ref
//      ("6A", or "18" for refs 18A / 18B). One point per gantry (or per gantries within 80 m and 40°), radius 12 m +
//      spread (at most 30 m): only a route that uses the ramp passes through it.
//   3. Heading = the parent way's direction at the node.
// OVERRIDES pin nodes the rules get wrong. The printed summary lists rows without a point and gantries left over, with
// the 2-axle charge OSM records (older rates) as a cross-check: read it after every run.
// Needs network (Overpass mirror); replies are cached in .cache/tolls/florida/. Re-run only when FTE opens or moves a
// gantry.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createContext, hav, r6 } from './lib.mjs';
import { OVERPASS_URLS } from './osm.mjs';
import { RATE_PAGE, REGION_PDFS, parseRegion } from './ops/florida-rates.mjs';

const DIR = '.cache/tolls/florida';
const OUT = 'scripts/tolls/data/florida-gantries.json';
const BBOX = '25.3,-82.9,29.0,-80.0'; // s,w,n,e: Homestead to Wildwood, Tampa Bay to the Atlantic
const BBOX_PANHANDLE = '30.3,-87.3,30.65,-86.85'; // Garcon Point Bridge (T2-C)

/** facility → OSM names of its mainline ways */
export const ROADS = {
  'fl-turnpike': ["Florida's Turnpike", "Florida's Turnpike Thru Lanes", "Florida's Turnpike Thru Lane"],
  'fl-heft': ["Homestead Extension of Florida's Turnpike"],
  'fl-beachline-west': ['Beachline Expressway'],
  'fl-beachline-east': ['Beachline Expressway'],
  'fl-sawgrass': ['Sawgrass Expressway'],
  'fl-veterans': ['Veterans Expressway'],
  'fl-seminole': ['Seminole Expressway'],
  'fl-southern-connector': ['Southern Connector Extension'],
  'fl-suncoast': ['Suncoast Parkway'],
  'fl-polk': ['Polk Parkway'],
  'fl-i4-connector': ['Crosstown Connector'],
  // T2-C: FDOT facilities printed in FTE's tables; their gantries are all pinned in OVERRIDES
  'fl-sunshine-skyway': ['Sunshine Skyway Bridge'],
  'fl-alligator-alley': ['Alligator Alley'],
  'fl-pinellas-bayway': ['Pinellas Bayway', 'Pinellas Bayway South'],
  'fl-garcon-point': ['Avalon Boulevard'],
  'fl-western-beltway-c': ['Western Beltway'],
  'fl-wekiva': ['Wekiva Parkway'],
};
/** Junction refs of a shared road that belong to a facility (the Beachline: West = exits 1–8, East from 31; CFX between). */
const REF_RANGE = { 'fl-beachline-west': [1, 8], 'fl-beachline-east': [24, 60] };
/** Gantries of other toll authorities (their own parts of the tier plan). */
const FOREIGN = /Central Florida Expressway|Miami-Dade|Tampa Hillsborough|Lee County|Universal|DEP/i;
/** OSM node id → [facility, row label] to pin, or null to leave the node out. Read from the summary (2026-12-15). */
export const OVERRIDES = {
  // I-4 Connector plaza: one gantry per lane group, movement by FTE's map ("S" east I-4 <-> west Selmon, "Z" west I-4 <-> east
  // Selmon, "T" both I-4 directions -> Port of Tampa). Old 2-axle charge: $1.05 = S, $0.53 = Z. Both Port-ramp gantries are
  // T (OSM has $0.53 on the second; FTE prints one flat T rate for both I-4 directions).
  962810723: ['fl-i4-connector', '0.4 - MAINLINE PLAZA (S-Move)'], // southbound, Downtown / West Selmon
  2829436353: ['fl-i4-connector', '0.4 - MAINLINE PLAZA (S-Move)'], // northbound, to East I-4 (Orlando)
  3018236860: ['fl-i4-connector', '0.4 - MAINLINE PLAZA (S-Move)'],
  2829418016: ['fl-i4-connector', '0.4 - MAINLINE PLAZA (Z-Move)'], // southbound, from West I-4 to East Selmon
  962810390: ['fl-i4-connector', '0.4 - MAINLINE PLAZA (Z-Move)'], // northbound, to West I-4 (Tampa Airport)
  3018236868: ['fl-i4-connector', '0.4 - MAINLINE PLAZA (Z-Move)'],
  3018236210: ['fl-i4-connector', '0.4 - MAINLINE PLAZA (T-Move)'], // southbound Port of Tampa ramps
  3018236775: ['fl-i4-connector', '0.4 - MAINLINE PLAZA (T-Move)'],
  // mainline gantries 4 mi north of MP 236 (the junction pair 240/242 skews the interpolated milepost)
  9573975262: ['fl-turnpike', '236 - THREE LAKES PLAZA'],
  9573975263: ['fl-turnpike', '236 - THREE LAKES PLAZA'],
  // Miramar: OSM names the stretch between the SR 91 junction and NW 27th Avenue "Homestead Extension"
  457624032: ['fl-turnpike', '47 - MIRAMAR PLAZA'],
  9574170960: ['fl-turnpike', '47 - MIRAMAR PLAZA'],
  5056287004: ['fl-turnpike', '47 - MIRAMAR PLAZA'],
  99052470: ['fl-turnpike', '47 - County Line Road'],
  95954808: ['fl-heft', '47 - NW 27th Avenue'],
  13799285539: ['fl-heft', '47 - NW 27th Avenue'],
  // gantries on the HEFT local lanes near Kendall Drive (old 2-axle charge = the Kendall ramp toll), 10 m from the Thru
  // Lanes: a ramp-sized radius would charge through traffic, so they are left out (Kendall keeps its ramp gantries)
  9346758586: null,
  9346758587: null,
  // Anderson Road ramps (east–west), nearest to junction 6A
  5799229406: ['fl-veterans', '6B - Anderson Road'],
  5799281515: ['fl-veterans', '6B - Anderson Road'],
  // the Beachline West mainline plaza is tagged with CFX as operator (the toll includes CFX's portion)
  5607010106: ['fl-beachline-west', '6 - MAINLINE PLAZA TOTAL'],
  5607010107: ['fl-beachline-west', '6 - MAINLINE PLAZA TOTAL'],
  // a second "Lecanto" pair 2.8 km north of the plaza (MP 67.4) and a second pair 1.5 km south of Spring Hill (MP 31):
  // FTE prints one plaza each, so these are left out (a through trip would pay twice)
  9542924647: null,
  9993915128: null,
  1602862765: null,
  9548510273: null,
  // T2-C (2026-12-15). Directions from FTE's maps: Skyway North Plaza "Southbound Tolls", South Plaza "Northbound Tolls";
  // Alligator Alley West Plaza "Eastbound Tolls", East Plaza "Westbound Tolls"; Pinellas Bayway West Plaza "Eastbound", East
  // Plaza "Westbound", South Plaza (SR 679) "Southbound". Each gantry sits on that carriageway only (oneway ways).
  569732567: ['fl-sunshine-skyway', '15 - NORTH PLAZA'],
  10000000371: ['fl-sunshine-skyway', '15 - NORTH PLAZA'], // the plaza's side lanes (a link beside the mainline)
  569728785: ['fl-sunshine-skyway', '6 - SOUTH PLAZA'],
  10000000363: ['fl-sunshine-skyway', '6 - SOUTH PLAZA'],
  96361516: ['fl-alligator-alley', '100 - WEST TOLL PLAZA'],
  447873685: ['fl-alligator-alley', '25 - EAST TOLL PLAZA'],
  99997209: ['fl-pinellas-bayway', '1 - PINELLAS BAYWAY II (WEST PLAZA)'],
  963636757: ['fl-pinellas-bayway', '3 - PINELLAS BAYWAY I (EAST PLAZA)'],
  963604917: ['fl-pinellas-bayway', '6 - PINELLAS BAYWAY IV (SOUTH PLAZA)'],
  100612286: ['fl-garcon-point', '5 - GARCON POINT PLAZA'], // one gantry over both lanes of SR 281 (BOTH_WAYS)
  // Western Beltway Part C: mainline plaza (two gantries, two old cash booths between them) and the three tolled half interchanges;
  // ramp names from OSM (Seidel Road, US 192 / Kissimmee, Sinclair Road). One Seidel gantry is tagged CFX: FTE prints the only
  // Seidel Road toll, so both are FTE's (QA).
  616901064: ['fl-western-beltway-c', '7 - WESTERN BELTWAY PLAZA'],
  616901065: ['fl-western-beltway-c', '7 - WESTERN BELTWAY PLAZA'],
  616901040: ['fl-western-beltway-c', '7 - WESTERN BELTWAY PLAZA'],
  616901045: ['fl-western-beltway-c', '7 - WESTERN BELTWAY PLAZA'],
  470112602: ['fl-western-beltway-c', '11 - Seidel Road'],
  470112456: ['fl-western-beltway-c', '11 - Seidel Road'],
  470118732: ['fl-western-beltway-c', '6 - US 192'],
  470119066: ['fl-western-beltway-c', '6 - US 192'],
  616901066: ['fl-western-beltway-c', '1A - Sinclair Road'],
  470093348: ['fl-western-beltway-c', '1A - Sinclair Road'],
  // Wekiva Parkway, FDOT section (east of CFX's Mount Plymouth gantry; CFX's manual: "Next Mainline Plaza: Mt. Plymouth Mainline
  // (Turnpike)"). Mileposts rise eastward to SR 46 (MP 52): the pair 2.2 mi west of Wekiva River is Mount Plymouth (old 2-axle
  // $0.76, now $0.82), the next Wekiva River ($1.00, now $1.08). Orange Plaza (MP 53) has no gantry on the map.
  2179497659: ['fl-wekiva', '43 - MOUNT PLYMOUTH PLAZA'],
  9016777518: ['fl-wekiva', '43 - MOUNT PLYMOUTH PLAZA'],
  9492934622: ['fl-wekiva', '46 - WEKIVA RIVER PLAZA'],
  9989686692: ['fl-wekiva', '46 - WEKIVA RIVER PLAZA'],
  8999196122: ['fl-wekiva', '52 - SR 46'],
  9054252670: ['fl-wekiva', '52 - SR 46'],
};
/** Gantries over a two-way road, charged in both directions: one point per direction. */
const BOTH_WAYS = new Set([100612286]);
/** Plazas with no gantry in OSM: [lng, lat] near which the facility's mainline carriageways get a point each. */
export const SYNTHETIC = {
  // Belvedere plaza (MP 98): no OSM gantry; placed where the mainline passes Belvedere Road, between exits 97 and 98
  'fl-turnpike': { '98 – BELVEDERE PLAZA': [-80.158, 26.69] },
};

const sh = (args) => execFileSync('curl', ['-sSf', '--retry', '2', '-m', '300', '-A', 'toll tariff build', ...args]).toString();

function overpass(name, q) {
  const file = `${DIR}/${name}.json`;
  if (!existsSync(file)) {
    for (const url of OVERPASS_URLS) {
      try {
        const body = sh(['--data-urlencode', `data=${q}`, url]);
        if (!Array.isArray(JSON.parse(body).elements)) continue;
        writeFileSync(file, body);
        break;
      } catch {
        /* next mirror */
      }
    }
  }
  return JSON.parse(readFileSync(file, 'utf8')).elements;
}

const key = (lon, lat) => `${lon.toFixed(7)},${lat.toFixed(7)}`;
const bearingOf = (a, b) => {
  const r = Math.PI / 180;
  const y = Math.sin((b[0] - a[0]) * r) * Math.cos(b[1] * r);
  const x = Math.cos(a[1] * r) * Math.sin(b[1] * r) - Math.sin(a[1] * r) * Math.cos(b[1] * r) * Math.cos((b[0] - a[0]) * r);
  return (Math.round((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;
};
const circMean = (hs) => {
  const x = hs.reduce((a, h) => a + Math.cos((h * Math.PI) / 180), 0);
  const y = hs.reduce((a, h) => a + Math.sin((h * Math.PI) / 180), 0);
  return (Math.round((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;
};
export const hdiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
/** "2X" → 1002 (the Golden Glades spur of SR 91 has its own X mileposts), "18A" → 18, "0.4" → 0.4 */
export const mpOf = (ref) => {
  const m = String(ref).match(/^(\d+(?:\.\d+)?)\s*(X?)/);
  return m ? Number(m[1]) + (m[2] ? 1000 : 0) : NaN;
};

/** Pure: gantries [{ id, at, h }] → points, merging those within `near` m and 40° of heading. */
export function group(items, near) {
  const groups = [];
  for (const it of items) {
    const g = groups.find((c) => c.some((o) => hav(o.at, it.at) <= near && hdiff(o.h, it.h) <= 40));
    if (g) g.push(it);
    else groups.push([it]);
  }
  return groups.map((its) => {
    const at = [r6(its.reduce((a, i) => a + i.at[0], 0) / its.length), r6(its.reduce((a, i) => a + i.at[1], 0) / its.length)];
    return { at, bearing: circMean(its.map((i) => i.h)), spread: Math.round(Math.max(...its.map((i) => hav(i.at, at)))), osm: its.map((i) => i.id).sort((a, b) => a - b) };
  });
}

/** Pure: the mainline ways of a facility → one point per carriageway passing within 400 m of `at`. */
export function syntheticPoints(ways, at) {
  const hits = [];
  for (const w of ways) {
    let best = null;
    w.geometry.forEach((p, i) => {
      const d = hav([p.lon, p.lat], at);
      if (d <= 400 && (!best || d < best.d)) best = { d, i };
    });
    if (!best) continue;
    const a = w.geometry[Math.max(0, best.i - 1)];
    const b = w.geometry[Math.min(w.geometry.length - 1, best.i + 1)];
    const p = w.geometry[best.i];
    hits.push({ id: w.id, at: [r6(p.lon), r6(p.lat)], h: bearingOf([a.lon, a.lat], [b.lon, b.lat]) });
  }
  return group(hits, 400).map((c) => ({ at: c.at, bearing: c.bearing, radiusM: Math.min(150, 60 + c.spread) }));
}

function main() {
  mkdirSync(DIR, { recursive: true });
  const gq = (bbox) => `[out:json][timeout:180];(node["highway"="toll_gantry"](${bbox});node["barrier"="toll_booth"](${bbox});)->.g;.g out body;way(bn.g)["highway"];out tags geom;`;
  const g = [...overpass('gantries', gq(BBOX)), ...overpass('gantries-panhandle', gq(BBOX_PANHANDLE))];
  const names = [...new Set(Object.values(ROADS).flat())].map((n) => n.replace(/'/g, '.')).join('|');
  const r = overpass('roads', `[out:json][timeout:240];way["highway"="motorway"]["name"~"^(${names})$"](${BBOX})->.w;.w out tags geom;node(w.w)["highway"="motorway_junction"];out body;`);
  const roadWays = r.filter((e) => e.type === 'way');

  // junctions per facility
  const roadAt = new Map();
  for (const w of roadWays) for (const p of w.geometry) roadAt.set(key(p.lon, p.lat), w.tags.name);
  const junctions = [];
  for (const [fac, roadNames] of Object.entries(ROADS)) {
    for (const j of r.filter((e) => e.type === 'node' && e.tags?.ref)) {
      if (!roadNames.includes(roadAt.get(key(j.lon, j.lat)))) continue;
      for (const ref of j.tags.ref.split(/;/)) {
        const mp = mpOf(ref);
        const range = REF_RANGE[fac];
        if (Number.isNaN(mp) || (range && (mp < range[0] || mp > range[1]))) continue;
        junctions.push({ fac, ref: ref.trim(), mp, at: [j.lon, j.lat] });
      }
    }
  }

  // gantries with heading and kind
  const ways = g.filter((e) => e.type === 'way');
  const gantries = [];
  for (const n of g.filter((e) => e.type === 'node')) {
    if (OVERRIDES[n.id] === null || (FOREIGN.test(n.tags?.operator ?? '') && !OVERRIDES[n.id])) continue;
    const k = key(n.lon, n.lat);
    const parents = ways.filter((w) => w.geometry.some((p) => key(p.lon, p.lat) === k));
    const main = parents.find((w) => w.tags.highway === 'motorway' && w.tags.name);
    const way = main ?? parents.find((w) => /_link$/.test(w.tags.highway)) ?? parents[0];
    if (!way) continue;
    const i = way.geometry.findIndex((p) => key(p.lon, p.lat) === k);
    const a = way.geometry[Math.max(0, i - 1)];
    const b = way.geometry[Math.min(way.geometry.length - 1, i + 1)];
    let h = bearingOf([a.lon, a.lat], [b.lon, b.lat]);
    if (way.tags.oneway === '-1') h = (h + 180) % 360;
    const charge = n.tags?.['charge:sunpass'] ?? n.tags?.charge ?? '';
    const item = { id: n.id, at: [r6(n.lon), r6(n.lat)], h, road: main?.tags.name ?? null, link: !main, charge: charge.replace(/\s*USD/, ''), pin: OVERRIDES[n.id] };
    gantries.push(item);
    if (BOTH_WAYS.has(n.id)) gantries.push({ ...item, h: (h + 180) % 360 });
  }

  const regions = createContext({ today: 'now' });
  const page = regions.text(RATE_PAGE);
  const tables = [];
  for (const [, re] of REGION_PDFS) {
    const url = [...page.matchAll(/href="([^"]+\.pdf)"/g)].map((m) => m[1]).find((u) => re.test(u));
    tables.push(...parseRegion(regions.pdfPages(url).join('\n')));
  }

  const plazaPoints = (items) => group(items, 2000).map((c) => ({ at: c.at, bearing: c.bearing, radiusM: Math.min(150, 60 + c.spread), osm: c.osm }));
  const rampPoints = (items) => group(items, 80).map((c) => ({ at: c.at, bearing: c.bearing, radiusM: Math.min(30, 12 + c.spread), osm: c.osm }));
  // the I-4 Connector's movements are lanes 13–17 m apart: a point must not reach the next lane
  const lanePoints = (items) => group(items, 80).map((c) => ({ at: c.at, bearing: c.bearing, radiusM: Math.min(9, 7 + c.spread), osm: c.osm }));
  const charges = (items) => [...new Set(items.map((x) => x.charge))].join(' ');
  const out = {};
  const used = new Set();
  for (const [fac, roadNames] of Object.entries(ROADS)) {
    const js = junctions.filter((j) => j.fac === fac);
    const rows = [...new Map(tables.filter((t) => t.facility === fac).flatMap((t) => t.rows).filter((row) => row.mp).map((row) => [row.label, row])).values()];
    const res = (out[fac] = {});
    // pinned gantries and synthetic plazas
    const pinned = {};
    for (const x of gantries.filter((y) => y.pin?.[0] === fac)) (pinned[x.pin[1]] ??= []).push(x);
    for (const [label, items] of Object.entries(pinned)) {
      const row = rows.find((y) => y.label === label);
      if (!row) throw new Error(`${fac}: pinned row "${label}" is not in the rate tables`);
      items.forEach((x) => used.add(x.id));
      res[label] = { plaza: row.plaza, points: fac === 'fl-i4-connector' ? lanePoints(items) : row.plaza ? plazaPoints(items) : rampPoints(items), charges: charges(items) };
    }
    for (const [label, at] of Object.entries(SYNTHETIC[fac] ?? {})) {
      res[label] = { plaza: true, synthetic: true, points: syntheticPoints(roadWays.filter((w) => roadNames.includes(w.tags.name)), at), charges: '' };
    }
    // mainline plazas
    const mains = gantries.filter((x) => !used.has(x.id) && !x.pin && roadNames.includes(x.road) && js.some((j) => hav(j.at, x.at) < 15000));
    const plazas = [];
    for (const x of mains) {
      const p = plazas.find((c) => c.some((o) => hav(o.at, x.at) <= 1500));
      if (p) p.push(x);
      else plazas.push([x]);
    }
    const mpAt = (at) => {
      const near = [...js].sort((a, b) => hav(a.at, at) - hav(b.at, at));
      const j1 = near[0];
      const j2 = near.find((j) => j.mp !== j1.mp);
      if (!j2) return j1.mp;
      const d1 = hav(j1.at, at);
      const d2 = hav(j2.at, at);
      return j1.mp + ((j2.mp - j1.mp) * d1) / (d1 + d2);
    };
    const free = plazas.map((p) => ({ items: p, mp: mpAt(p[0].at) }));
    for (const row of rows.filter((x) => x.plaza && !res[x.label])) {
      const target = mpOf(row.mp);
      const best = free.filter((p) => Math.abs(p.mp - target) <= 3).sort((a, b) => Math.abs(a.mp - target) - Math.abs(b.mp - target))[0];
      if (!best) continue;
      free.splice(free.indexOf(best), 1);
      best.items.forEach((x) => used.add(x.id));
      res[row.label] = { plaza: true, points: plazaPoints(best.items), charges: charges(best.items) };
    }
    for (const p of free) console.warn(`${fac}: mainline gantries near MP ${p.mp.toFixed(1)} match no plaza row: ${p.items.map((x) => `${x.id}(${x.charge})`).join(' ')}`);
    // ramps
    const byRow = {};
    for (const x of gantries.filter((y) => y.link && !used.has(y.id) && !y.pin)) {
      const nearest = [...junctions].sort((a, b) => hav(a.at, x.at) - hav(b.at, x.at))[0];
      if (!nearest || nearest.fac !== fac || hav(nearest.at, x.at) > 1500) continue;
      const exact = rows.find((row) => !row.plaza && row.mp === nearest.ref);
      const base = rows.find((row) => !row.plaza && mpOf(row.mp) === nearest.mp && !/[A-Z]$/.test(row.mp));
      const label = (exact ?? base)?.label;
      if (!label || res[label]?.plaza) continue;
      (byRow[label] ??= []).push(x);
    }
    for (const [label, items] of Object.entries(byRow)) {
      items.forEach((x) => used.add(x.id));
      const pinnedRow = res[label];
      res[label] = { plaza: false, points: [...(pinnedRow?.points ?? []), ...rampPoints(items)], charges: [pinnedRow?.charges, charges(items)].filter(Boolean).join(' ') };
    }
    for (const row of rows) {
      const got = res[row.label];
      const show = `${row.label.padEnd(40)} 2ax ${(row.sunpass[0] / 100).toFixed(2)}/${(row.plate[0] / 100).toFixed(2)}`;
      console.warn(`${fac.padEnd(22)} ${show}  ${got ? `${got.points.length} pt [${got.points.map((p) => p.bearing).join(',')}] osm ${got.charges}` : '— NO POINT'}`);
    }
  }
  writeFileSync(OUT, `${JSON.stringify(out, null, 1)}\n`);
}

if (process.argv[1]?.endsWith('florida-geometry.mjs')) main();
