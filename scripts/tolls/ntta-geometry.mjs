// One-off generator (not part of the routine refresh): places North Texas Tollway Authority toll gantries (T2-A).
//   node scripts/tolls/ntta-geometry.mjs        → scripts/tolls/data/ntta-gantries.json (committed)
// NTTA prints a toll per gantry ("Mockingbird Lane (MOCLN)", "Wycliff Main Lane Gantry (MLP1)") but no coordinates.
// OpenStreetMap has a highway=toll_gantry node (operator NTTA) per carriageway or ramp, named like the rate table
// ("Mockingbird Ln", "Wycliff MLG"), some with NTTA's code in `ref` and the 2-axle `charge`. For each gantry node:
//   1. Facility: the bridges and the tunnel by their own parent way (Addison Airport Toll Tunnel, Lewisville Lake Toll
//      Bridge, MCLB); otherwise the NTTA road whose mainline passes nearest (within 1.5 km). Gantries on TEXpress lanes
//      (TxDOT / private managed lanes that NTTA only bills) and nodes nearer to no NTTA road are left out.
//   2. Row: the node's `ref` when it is a code of that road; else its name, normalised (Rd = Road, MLG = Main Lane
//      Gantry, …), equal to a row label; else its 2-axle `charge` equal to exactly one row's current TollTag rate.
//   3. Points: a gantry on the road's own mainline way is a main-lane point (one per carriageway: gantries within
//      40° of heading and 150 m merge), radius 30 m + spread (at most 60 m; frontage roads run 50 m or more beside the Tollway); a gantry on a
//      ramp is a ramp point, radius 12 m + spread (at most 25 m), so only a route that uses the ramp pays.
//   4. Heading = the parent way's direction at the node.
// OVERRIDES pin nodes the rules get wrong. The printed summary lists rows without a point and nodes left over, with
// OSM's 2-axle charge as a cross-check: read it after every run.
// Needs network (Overpass mirror); replies are cached in .cache/tolls/ntta/. Re-run only when NTTA opens or moves a gantry.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createContext, r6 } from './lib.mjs';
import { OVERPASS_URLS } from './osm.mjs';
import { RATE_PAGE, RATE_PDF_RE, parseRates } from './ops/ntta-rates.mjs';

const DIR = '.cache/tolls/ntta';
const OUT = 'scripts/tolls/data/ntta-gantries.json';
const BBOX = '32.2,-97.7,33.5,-96.3'; // s,w,n,e: Cleburne to Celina, Fort Worth to Garland

/** facility → OSM mainline way test */
const MAINLINE = {
  'ntta-dnt': (t) => t.name === 'Dallas North Tollway',
  'ntta-pgbt': (t) => t.name === 'President George Bush Turnpike',
  'ntta-srt': (t) => t.name === 'Sam Rayburn Tollway',
  'ntta-ctp': (t) => t.name === 'Chisholm Trail Parkway',
  'ntta-360': (t) => /360 Toll/.test(t.ref ?? ''),
};
/** single-gantry facilities: parent way `ref` → facility (their one row) */
const SINGLE = { AATT: 'ntta-aatt', LLTB: 'ntta-lltb', MCLB: 'ntta-mclb' };
const TEXPRESS = /TEXpress|35Express|TEXP/i;

/** OSM node id → [facility, gantry code] to pin, or null to leave the node out. Read from the summary (2026-12-15). */
export const OVERRIDES = {
  // SRT: NTTA prints Standridge Drive and Josey Lane twice, "- South" and "- North" of the Josey main-lane gantry (MLG2,
  // −96.8974): OSM names both pairs alike, so each node is pinned by its side of MLG2 (ramp destinations in OSM)
  1373773766: ['ntta-srt', 'SSTDR'], // entrance from Standridge to SRT westbound
  1373773773: ['ntta-srt', 'SSTDR'], // exit to Standridge
  1373773874: ['ntta-srt', 'SJOLN'], // exit to FM 423 / Josey Lane
  1373773917: ['ntta-srt', 'SJOLN'], // entrance to SRT westbound
  1373773925: ['ntta-srt', 'NSTDR'], // entrance from Standridge to SRT eastbound
  1373773934: ['ntta-srt', 'NSTDR'], // exit to Standridge
  1373773986: ['ntta-srt', 'NJOLN'],
  1373774017: ['ntta-srt', 'NJOLN'],
  // CTP "CR 904 / Sparks MLG" = Gantry 3 (CR 904-Sparks Rd)
  7903426637: ['ntta-ctp', 'MLG3'],
  9461547413: ['ntta-ctp', 'MLG3'],
  // 360 Tollway: the southbound mainline gantry at Lone Star is named "Lone Star Road" (no such row; same OSM charge as the MLG)
  6188515202: ['ntta-360', 'MLG15'],
  // DNT "Park Blvd" and "Headquarters Dr" nodes without an operator lie on the Tollway's main lanes (through trips pay only
  // the main-lane gantries, NTTA calculator): not pinned, so they stay out
  // left out: an unnamed link node 6 m from the Wycliff gantry (the main-lane point covers it); SRT "US 75" on the Hardin
  // ramp and two unnamed SRT link nodes near I-35E (no NTTA row: TxDOT's I-35E TEXpress connectors)
  2174653544: null,
  1373775457: null,
  5373515856: null,
  5381896038: null,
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

export const key = (lon, lat) => `${lon.toFixed(7)},${lat.toFixed(7)}`;
export const bearingOf = (a, b) => {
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
/** metres, equirectangular (fine at city scale) */
const xy = (p, lat0) => [p[0] * 111320 * Math.cos((lat0 * Math.PI) / 180), p[1] * 110540];
export const dist = (a, b) => {
  const [ax, ay] = xy(a, a[1]);
  const [bx, by] = xy(b, a[1]);
  return Math.hypot(ax - bx, ay - by);
};
function segDist(p, a, b) {
  const [px, py] = xy(p, p[1]);
  const [ax, ay] = xy(a, p[1]);
  const [bx, by] = xy(b, p[1]);
  const l2 = (bx - ax) ** 2 + (by - ay) ** 2;
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / l2)) : 0;
  return Math.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay));
}
const wayDist = (p, w) => {
  let best = Infinity;
  for (let i = 1; i < w.geometry.length; i++) {
    const a = w.geometry[i - 1];
    const b = w.geometry[i];
    best = Math.min(best, segDist(p, [a.lon, a.lat], [b.lon, b.lat]));
  }
  return best;
};

const WORDS = { rd: 'road', ln: 'lane', blvd: 'boulevard', pkwy: 'parkway', dr: 'drive', ave: 'avenue', st: 'street', hwy: 'highway', n: 'north', s: 'south', e: 'east', w: 'west', cr: 'county road', fm: 'farm market', mainlane: 'main lane' };
/** Pure: a gantry name (OSM or NTTA) → comparable words. */
export function norm(s) {
  let t = s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ');
  t = t.replace(/\b(rd|ln|blvd|pkwy|dr|ave|st|hwy|n|s|e|w|cr|fm|mainlane)\b/g, (m) => WORDS[m]);
  t = t.replace(/\bcounty rd\b/g, 'county road').replace(/\bmain lane gantry\b|\bmlg\b/g, 'mlg').replace(/\b(eb|wb|nb|sb)\b/g, '');
  const g = t.match(/^\s*gantry \d+ (.+)$/); // "Gantry 1 (Montgomery)" → "montgomery mlg"
  if (g) t = `${g[1]} mlg`;
  return t.replace(/\s+/g, ' ').trim();
}

/** Pure: gantries [{ id, at, h }] → points, merging those within `near` m and 40° of heading. */
export function group(items, near) {
  const groups = [];
  for (const it of items) {
    const g = groups.find((c) => c.some((o) => dist(o.at, it.at) <= near && hdiff(o.h, it.h) <= 40));
    if (g) g.push(it);
    else groups.push([it]);
  }
  return groups.map((its) => {
    const at = [r6(its.reduce((a, i) => a + i.at[0], 0) / its.length), r6(its.reduce((a, i) => a + i.at[1], 0) / its.length)];
    return { at, bearing: circMean(its.map((i) => i.h)), spread: Math.round(Math.max(...its.map((i) => dist(i.at, at)))), osm: its.map((i) => i.id).sort((a, b) => a - b) };
  });
}

function main() {
  mkdirSync(DIR, { recursive: true });
  const g = overpass('gantries', `[out:json][timeout:180];node["highway"="toll_gantry"](${BBOX})->.g;.g out body;way(bn.g)["highway"];out tags geom;`);
  const roads = overpass(
    'roads',
    `[out:json][timeout:240];(way["highway"="motorway"]["name"~"^(Dallas North Tollway|President George Bush Turnpike|Sam Rayburn Tollway|Chisholm Trail Parkway)$"](${BBOX});way["highway"="motorway"]["ref"~"360 Toll"](${BBOX}););out tags geom;`,
  );
  const ctx = createContext({ today: 'now' });
  const pdf = ctx.text(RATE_PAGE).match(RATE_PDF_RE)?.[1];
  if (!pdf) throw new Error('NTTA: no rate-table PDF on the plan-your-trip page');
  const { tables } = parseRates(ctx.pdfPages(new URL(pdf, RATE_PAGE).href).join('\n'));

  const ways = g.filter((e) => e.type === 'way');
  const parentsOf = new Map();
  for (const w of ways) for (const p of w.geometry) {
    const k = key(p.lon, p.lat);
    if (!parentsOf.has(k)) parentsOf.set(k, []);
    parentsOf.get(k).push(w);
  }
  const res = {};
  const left = [];
  for (const n of g.filter((e) => e.type === 'node')) {
    if (OVERRIDES[n.id] === null || (n.tags?.['operator:short'] !== 'NTTA' && !OVERRIDES[n.id])) continue;
    const at = [r6(n.lon), r6(n.lat)];
    const parents = parentsOf.get(key(n.lon, n.lat)) ?? [];
    const name = n.tags?.name ?? '';
    const charge = (n.tags?.charge ?? '').replace(/[$\s]|USD/g, '');
    if (parents.some((w) => TEXPRESS.test(`${w.tags.name ?? ''} ${w.tags.ref ?? ''}`)) && !OVERRIDES[n.id]) {
      left.push(`${n.id} "${name}" on TEXpress lanes: skipped`);
      continue;
    }
    // facility
    const single = parents.map((w) => SINGLE[w.tags.ref]).find(Boolean);
    let fac = OVERRIDES[n.id]?.[0] ?? single;
    let onMain = Boolean(single);
    if (!fac) {
      const near = Object.entries(MAINLINE)
        .map(([id, test]) => [id, Math.min(...roads.filter((w) => test(w.tags)).map((w) => wayDist(at, w)))])
        .sort((a, b) => a[1] - b[1])[0];
      if (near[1] > 1500) {
        left.push(`${n.id} "${name}" (${charge}): no NTTA road within 1.5 km`);
        continue;
      }
      fac = near[0];
    }
    const rows = tables.find((t) => t.facility === fac).rows;
    const main = parents.find((w) => w.tags.highway === 'motorway' && MAINLINE[fac]?.(w.tags));
    if (main) onMain = true;
    // row
    let row = OVERRIDES[n.id] ? rows.find((r) => r.code === OVERRIDES[n.id][1]) : null;
    if (OVERRIDES[n.id] && !row) throw new Error(`${n.id}: pinned code ${OVERRIDES[n.id][1]} is not a ${fac} row`);
    row ??= [n.tags?.ref, n.tags?.unsigned_ref].map((c) => rows.find((r) => r.code === c)).find(Boolean);
    row ??= rows.find((r) => norm(r.label) === norm(name)) ?? (rows.length === 1 ? rows[0] : null);
    if (!row && charge) {
      const c = Math.round(Number(charge) * 100);
      const hit = rows.filter((r) => r.tolltag[0] === c);
      if (hit.length === 1) row = hit[0];
    }
    if (!row) {
      left.push(`${n.id} "${name}" (${charge}) near ${fac}${onMain ? ' mainline' : ''}: no row`);
      continue;
    }
    const way = main ?? parents.find((w) => /_link$/.test(w.tags.highway)) ?? parents[0];
    if (!way) {
      left.push(`${n.id} "${name}": no parent way`);
      continue;
    }
    const i = way.geometry.findIndex((p) => key(p.lon, p.lat) === key(n.lon, n.lat));
    const a = way.geometry[Math.max(0, i - 1)];
    const b = way.geometry[Math.min(way.geometry.length - 1, i + 1)];
    let h = bearingOf([a.lon, a.lat], [b.lon, b.lat]);
    if (way.tags.oneway === '-1') h = (h + 180) % 360;
    const r = ((res[fac] ??= {})[row.code] ??= { label: row.label, items: [], charges: new Set() });
    r.items.push({ id: n.id, at, h, main: onMain, name });
    if (charge) r.charges.add(charge);
  }
  const out = {};
  for (const t of tables) {
    const o = (out[t.facility] = {});
    for (const row of t.rows) {
      const r = res[t.facility]?.[row.code];
      const show = `${t.facility.padEnd(10)} ${`${row.label} (${row.code})`.padEnd(44)} 2ax ${(row.tolltag[0] / 100).toFixed(2)}`;
      if (!r) {
        console.warn(`${show}  — NO POINT`);
        continue;
      }
      // a ramp node of a main-lane gantry right beside the main lanes (a collector lane or an exit split under the same
      // gantry: PGBT Coit and Frankford, 360 Lone Star) is the same gantry: it joins the main-lane point, or a through
      // trip would pay twice
      const beside = (x) => !x.main && r.items.some((m) => m.main && dist(m.at, x.at) <= 60 && hdiff(m.h, x.h) <= 40);
      const mains = r.items.filter((x) => x.main || beside(x));
      const ramps = r.items.filter((x) => !x.main && !beside(x));
      const points = [
        ...group(mains, 150).map((c) => ({ at: c.at, bearing: c.bearing, radiusM: Math.min(60, 30 + c.spread), osm: c.osm })),
        ...group(ramps, 80).map((c) => ({ at: c.at, bearing: c.bearing, radiusM: Math.min(25, 12 + c.spread), osm: c.osm, ramp: true })),
      ];
      o[row.code] = { label: row.label, points };
      const names = [...new Set(r.items.map((x) => x.name))].join(' / ');
      console.warn(`${show}  ${mains.length ? `main ${mains.length}` : ''}${ramps.length ? ` ramp ${ramps.length}` : ''} → ${points.length} pt [${points.map((p) => p.bearing).join(',')}] "${names}" osm ${[...r.charges].join(' ')}`);
    }
  }
  for (const l of left) console.warn(`LEFT ${l}`);
  writeFileSync(OUT, `${JSON.stringify(out, null, 1)}\n`);
}

if (process.argv[1]?.endsWith('ntta-geometry.mjs')) main();
