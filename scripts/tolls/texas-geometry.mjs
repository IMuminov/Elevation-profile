// One-off generator (not part of the routine refresh): places the T2-B toll gantries of TxDOT's Central Texas Turnpike
// System (Loop 1, SH 130 segments 1–4, SH 45 N, SH 45 SE), the Fort Bend County Toll Road Authority (Fort Bend Parkway,
// Grand Parkway segment D, Fort Bend Westpark Tollway) and the Cameron County RMA (SH 550).
//   node scripts/tolls/texas-geometry.mjs        → scripts/tolls/data/texas-gantries.json (committed)
// The operators print a toll per plaza or ramp pair ("Ramps at Tesla Rd.", "Harlem") but no coordinates. OpenStreetMap
// has a highway=toll_gantry node per carriageway or ramp; TxDOT's are all named alike ("TX-130 Toll Gantry"), so every
// node is assigned by hand below from its position: the cross street it serves (the ramp's `destination`, or the
// nearest named road), read on 2026-12-15 from the nodes' parent ways and the roads within 900 m. Nodes not listed
// (SH 130 segments 5–6 south of SH 45 SE, operated by SH 130 Concession; CTRMA and HCTRA gantries) are left out.
// Points: a gantry on the toll road's own carriageway is a main-lane point (one per carriageway, radius 30 m + spread,
// at most 60 m); a ramp gantry within 60 m and 40° of a main-lane gantry of the same row is part of it (a ramp
// split under the plaza); other ramp gantries are ramp points, radius 12 m + spread (at most 25 m).
// Needs network (Overpass mirror) the first time; replies are cached in .cache/tolls/texas/.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { r6 } from './lib.mjs';
import { OVERPASS_URLS } from './osm.mjs';
import { bearingOf, dist, group, hdiff, key } from './ntta-geometry.mjs';

const DIR = '.cache/tolls/texas';
const OUT = 'scripts/tolls/data/texas-gantries.json';
/** area → s,w,n,e */
const AREAS = { austin: '29.95,-97.95,30.70,-97.50', fortbend: '29.50,-95.85,29.75,-95.45', sh550: '25.90,-97.60,26.10,-97.35' };
/** facility → test of its own carriageway (parent way tags) */
const MAINLINE = {
  'txdot-loop-1': (t) => /Loop 1 Toll/.test(t.ref ?? ''),
  'txdot-sh130': (t) => /TX 130 Toll/.test(t.ref ?? ''),
  'txdot-sh45n': (t) => t.name === 'State Highway 45 North',
  'txdot-sh45se': (t) => t.name === 'State Highway 45 Southeast',
  'fbctra-fort-bend-parkway': (t) => t.ref === 'FBP',
  'fbctra-grand-parkway': (t) => /TX 99 Toll/.test(t.ref ?? ''),
  'fbctra-westpark': (t) => t.ref === 'WPT',
  'ccrma-sh550': (t) => /TX 550 Toll/.test(t.ref ?? ''),
};

/** row key (first statement code, or the printed label) → OSM node ids, by facility */
export const ASSIGN = {
  'txdot-loop-1': {
    'LOP-MTOWN': [1619268537, 1619268536], // Merrilltown main-lane plaza (north of Burnet Rd)
    'LOP-SHORN': [1619268702, 1619268539, 1619268535], // ramps to/from Shoreline Dr (destination "Shoreline Drive")
    'LOP-WBHN': [1329121384, 1329121357], // ramps at Wells Branch / Howard Ln (destination)
  },
  'txdot-sh130': {
    'H13-T29X': [938893238, 356994775], // SH 29 / University Ave, Georgetown
    'H13-104X': [938893252, 938893234], // CR 104 (Patriot Way)
    'H13-CHANX': [358100578, 938893245], // destination "University Boulevard; Chandler Road"
    'H13-MUSTC': [12536423019, 12536423020, 938898005, 365487790], // Mustang Creek main-lane plaza (CR 118), ramp nodes beside it
    'H13-79N': [938898006, 365487827], // US 79, Hutto (US 79, FM 685 and CR 138 ramps all pay the same)
    'H13-685X': [938900413, 938900412], // FM 685 / Gattis School Rd
    'H13-PECX': [938907138, 8200491487], // destination "Pecan Street"
    'H13-CAMRO': [29604444, 29593546, 1838336945, 349320269], // Cameron main-lane plaza, ramp nodes beside it
    'H13-CAMRN': [12536414404, 12536414405], // destination "Cameron Road"
    'H13-GREGN': [938907114, 938907167], // destination "Gregg Manor Road; East Howard Lane"
    'H13-BLUBX': [938907180, 9951274960], // destination "Blue Bluff Road"
    'H13-BLORX': [938907141, 938907122], // FM 973 North / Bloor Rd
    'H13-DECKC': [349311318, 349310280, 8200474079, 8200474078], // Decker Creek main-lane plaza (Decker Lake Rd)
    'H13-969N': [938907153, 938907150], // FM 969
    'H13-TSLAN': [938913315, 938913357], // destination "Tesla Road"
    'H13-PEARX': [1613918634, 938946179], // destination "Pearce Lane"
    'H13-APORT': [343244385, 343244338, 343244510, 343244254], // Airport main-lane plaza (Moores Crossing)
    'H13-LROYN': [938946172, 340332242], // destination "Elroy Road"
    'H13-812N': [938946042, 938946190], // destination "FM 812"
    'H13-MOORN': [938946149, 938946204], // destination "Moore Road"
  },
  'txdot-sh45n': {
    'T45-LAKEC': [29609411, 29592443, 350904092, 1618543123], // Lake Creek main-lane plaza (RM 620 / Amberglen), ramp nodes beside it
    'T45-620N': [1618543384, 315159367], // RM 620
    'T45-PARMN': [1329101118, 350910798], // Parmer Ln (Lake Creek crossing)
    'T45-CONN': [8903308839, 5232299775, 5232299770, 9862442007], // destination "O'Connor Drive"
    'T45-GRNX': [4349834371, 9868187071], // destination "Greenlawn Boulevard"
    'T45-GRIMX': [1329147308, 1329147306], // destination "A. W. Grimes Boulevard"
    'T45-DONDX': [1329160919, 1329161176], // destination "Donnell Drive"
    'T45-HEATX': [349317345, 1329161058], // destination "Heatherwilde Boulevard" (Wilke Ln)
    'T45-HEATH': [1332803261, 29592964, 1332803273, 1332803266], // Heatherwilde main-lane plaza, ramp nodes beside it
  },
  'txdot-sh45se': {
    'S45-SELMP': [301299252, 301299094], // main-lane plaza by Palmer Rd
    'S45-1625X': [1294140269, 1294140316], // FM 1625 (destination "Creedmoor")
    'S45-TURNN': [1294140282, 1294140276], // destination "Turnersville Road North"
  },
  'fbctra-fort-bend-parkway': {
    Fondren: [8737615580, 8737615581],
    McHard: [595247281, 595247162],
    'Lake Olympia': [11256885990, 11256885989],
    'Sienna Parkway Main Lane Plazas and Sienna Ranch Ramp Plazas': [5387963970, 5387964899, 7990407985, 11725958111],
  },
  'fbctra-grand-parkway': {
    // eight plazas from US 59 north to Westpark Tollway, in order (OSM names only Harlem)
    Riverpark: [4860724912, 3645292421],
    'New Territory': [3645297341, 3645297342],
    'US 90A': [3646020286, 3646020284],
    Harlem: [3645303298, 3645302888],
    'West Bellfort': [3646115651, 3444683974],
    Peek: [9476355497, 9476355488],
    Bellaire: [3682759925, 3682751424],
    Westpark: [3682751410, 3682751403],
  },
  'fbctra-westpark': {
    Westmoor: [1546743322, 1546743320], // OSM "Grand Mission MLG"
    Peek: [1546743318, 1546743314], // OSM "Peek Rd MLG"
    'Katy Gaston': [5075507802, 5862303495], // OSM "Katy Gaston MLG"
  },
  'ccrma-sh550': {
    'Old Alice Road': [2302774866, 4872221638], // main lanes by Old FM 511 (west end)
    'Paredes Line Road': [4872221624, 4872221625, 1321503202, 1321503255], // ramps (destination "Paredes Line Road") and main lanes by Paredes Line Rd
    'Port Spur': [2254865789, 2330245422], // main lanes at the east end
  },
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

function main() {
  mkdirSync(DIR, { recursive: true });
  const el = Object.entries(AREAS).flatMap(([a, b]) =>
    overpass(`gantries-${a}`, `[out:json][timeout:180];node["highway"="toll_gantry"](${b})->.g;.g out body;way(bn.g)["highway"];out tags geom;`),
  );
  const nodes = new Map(el.filter((e) => e.type === 'node').map((n) => [n.id, n]));
  const parentsOf = new Map();
  for (const w of el.filter((e) => e.type === 'way'))
    for (const p of w.geometry) {
      const k = key(p.lon, p.lat);
      if (!parentsOf.has(k)) parentsOf.set(k, []);
      if (!parentsOf.get(k).some((x) => x.id === w.id)) parentsOf.get(k).push(w);
    }
  const out = {};
  let bad = 0;
  for (const [fac, rows] of Object.entries(ASSIGN)) {
    for (const [row, ids] of Object.entries(rows)) {
      const items = [];
      for (const id of ids) {
        const n = nodes.get(id);
        if (!n) {
          console.warn(`${fac} ${row}: OSM node ${id} is gone`);
          bad++;
          continue;
        }
        const parents = parentsOf.get(key(n.lon, n.lat)) ?? [];
        const main = parents.find((w) => w.tags.highway === 'motorway' && MAINLINE[fac](w.tags));
        const way = main ?? parents.find((w) => /_link$/.test(w.tags.highway)) ?? parents[0];
        if (!way) throw new Error(`${id}: no parent way`);
        const i = way.geometry.findIndex((p) => key(p.lon, p.lat) === key(n.lon, n.lat));
        const a = way.geometry[Math.max(0, i - 1)];
        const b = way.geometry[Math.min(way.geometry.length - 1, i + 1)];
        let h = bearingOf([a.lon, a.lat], [b.lon, b.lat]);
        if (way.tags.oneway === '-1') h = (h + 180) % 360;
        items.push({ id, at: [r6(n.lon), r6(n.lat)], h, main: Boolean(main) });
      }
      const beside = (x) => !x.main && items.some((m) => m.main && dist(m.at, x.at) <= 60 && hdiff(m.h, x.h) <= 40);
      const mains = items.filter((x) => x.main || beside(x));
      const ramps = items.filter((x) => !x.main && !beside(x));
      const points = [
        ...group(mains, 150).map((c) => ({ at: c.at, bearing: c.bearing, radiusM: Math.min(60, 30 + c.spread), osm: c.osm })),
        ...group(ramps, 80).map((c) => ({ at: c.at, bearing: c.bearing, radiusM: Math.min(25, 12 + c.spread), osm: c.osm, ramp: true })),
      ];
      (out[fac] ??= {})[row] = { points };
      console.warn(`${fac.padEnd(26)} ${row.padEnd(30).slice(0, 30)} main ${mains.length} ramp ${ramps.length} → ${points.length} pt [${points.map((p) => `${p.bearing}/${p.radiusM}`).join(',')}]`);
    }
  }
  if (bad) throw new Error(`${bad} assigned OSM nodes are gone: re-read the area and update ASSIGN`);
  writeFileSync(OUT, `${JSON.stringify(out, null, 1)}\n`);
}

if (process.argv[1]?.endsWith('texas-geometry.mjs')) main();
