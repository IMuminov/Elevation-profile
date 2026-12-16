// One-off generator (not part of the routine refresh): positions of the Harris County Toll Road Authority's tolling
// locations (T2-B4).
//   node scripts/tolls/hctra-geometry.mjs        → scripts/tolls/data/hctra-gantries.json (committed)
// HCTRA's own system map service (ops/hctra.mjs `LAYERS`) gives every tolling location with a point, a road, a name, a
// direction of travel and its rates. Its points are within a few metres of the OSM toll_gantry nodes, so each location
// takes the OSM node's position and the heading of the node's parent way (the travel direction):
//   - the nearest OSM gantry within 40 m; for a main-lane location, else the nearest gantry whose OSM name starts with the
//     location's first word ("Hardy South Plaza Gantry" ↔ OSM "Hardy South MLG", 248 m apart);
//   - main lanes: the heading must agree with HCTRA's TrafficDirection (North/South/East/West) within 80°; ramps: the
//     gantry must stand on a one-way link (its heading is the ramp's; HCTRA's direction is the road's, and loops turn).
// A location with no such gantry is recorded as unplaced (not charged, listed in the facility notes). Main-lane points:
// radius 30 m. Ramps: most of HCTRA's ramp gantries stand at the gore, 10–20 m from the main lanes, where a truck staying
// on the main lanes would pass within any useful radius. So a ramp point is moved along its own ramp (OSM link ways,
// both ways from the gantry, never past a fork or a merge of links, and never along a stretch that
// comes closer to the main lanes than the gantry is, which would lead into the main lanes' own path) to the first spot at least CLEAR m from every HCTRA
// main carriageway, radius 10 m. Where the ramp forks before that, the point stays on the gantry with a radius of half
// its clearance (at least 3 m; the route's shape runs through the gantry node when the ramp is used); a gantry closer
// than 6 m to a main carriageway keeps 15 m (Westpark's ends, where the ramp is the road's own start).
// Needs network the first time (HCTRA's service and the Overpass mirror); replies are cached in .cache/tolls/.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { r6 } from './lib.mjs';
import { bearingOf, dist, hdiff, key } from './ntta-geometry.mjs';
import { HCTRA_ROADS, LAYERS, locationKey } from './ops/hctra.mjs';

const OUT = 'scripts/tolls/data/hctra-gantries.json';
const OSM = ['.cache/tolls/texas/gantries-houston.json', '.cache/tolls/texas/gantries-houston-south.json'];
const SERVICE = (i) => `.cache/tolls/hctra/layer-${i}.json`;
const HEADING = { North: 0, East: 90, South: 180, West: 270 };
const MAIN = '.cache/tolls/hctra/mainline.json'; // ways ref SHT/HTR/WPT/TBT/FBP + the Airport Connector (Overpass, 2026-12-16)
const LINKS = '.cache/tolls/hctra/links.json'; // *_link ways within 400 m of the ramp gantries
const CLEAR = 25;

/** distance (m) from p to segment a–b, all [lng, lat] */
function segDist(p, a, b) {
  const kx = 111320 * Math.cos((p[1] * Math.PI) / 180);
  const ky = 110540;
  const [ax, ay, bx, by] = [(a[0] - p[0]) * kx, (a[1] - p[1]) * ky, (b[0] - p[0]) * kx, (b[1] - p[1]) * ky];
  const [dx, dy] = [bx - ax, by - ay];
  const l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}

/** Pure: walks the link chain through `start` (a node key) both ways and returns the nearest point ≥ clear m from the
 * main lanes, or null if a fork, a merge or the chain's end comes first (within 500 m). */
export function moveAlongRamp(startKey, links, clearOf, clear = CLEAR) {
  const pts = (w) => w.geometry.map((p) => [p.lon, p.lat]);
  const ends = new Map();
  for (const w of links) for (const at of [0, w.geometry.length - 1]) {
    const k = key(w.geometry[at].lon, w.geometry[at].lat);
    if (!ends.has(k)) ends.set(k, []);
    ends.get(k).push({ w, first: at === 0 });
  }
  const home = links.find((w) => w.geometry.some((p) => key(p.lon, p.lat) === startKey));
  if (!home) return null;
  const best = [];
  const g0 = clearOf(pts(home)[home.geometry.findIndex((p) => key(p.lon, p.lat) === startKey)]);
  for (const dir of [1, -1]) {
    let closing = false;
    let way = home;
    let i = way.geometry.findIndex((p) => key(p.lon, p.lat) === startKey);
    let walked = 0;
    let prev = pts(way)[i];
    for (let guard = 0; guard < 400 && walked < 500; guard++) {
      const g = pts(way);
      const j = i + dir;
      if (j < 0 || j >= g.length) {
        // at the way's end: continue only into exactly one other link, in the same sense
        const k = key(g[i][0], g[i][1]);
        const next = (ends.get(k) ?? []).filter((e) => e.w.id !== way.id);
        if (next.length !== 1 || next[0].first !== (dir === 1)) break;
        way = next[0].w;
        i = dir === 1 ? 0 : way.geometry.length - 1;
        continue;
      }
      const k = key(g[j][0], g[j][1]);
      if (j > 0 && j < g.length - 1 && (ends.get(k) ?? []).length) break; // another link joins mid-way: a fork or a merge
      // sample the segment every 5 m
      const seg = dist(prev, g[j]);
      for (let s = 5; s <= seg; s += 5) {
        const t = s / seg;
        const q = [prev[0] + t * (g[j][0] - prev[0]), prev[1] + t * (g[j][1] - prev[1])];
        const c = clearOf(q);
        if (c < g0 - 2) {
          closing = true; // this way leads back towards the main lanes (into a merge): not the ramp's own side
          break;
        }
        if (c >= clear) {
          best.push({ at: q, walked: walked + s, h: dir === 1 ? bearingOf(prev, g[j]) : bearingOf(g[j], prev) });
          break;
        }
      }
      if (closing || (best.length && best[best.length - 1].walked > walked)) break;
      walked += seg;
      prev = g[j];
      i = j;
    }
  }
  return best.sort((a, b) => a.walked - b.walked)[0] ?? null;
}

function main() {
  const el = OSM.flatMap((f) => JSON.parse(readFileSync(f, 'utf8')).elements);
  const nodes = [...new Map(el.filter((e) => e.type === 'node').map((n) => [n.id, n])).values()];
  const parentsOf = new Map();
  for (const w of el.filter((e) => e.type === 'way'))
    for (const p of w.geometry) {
      const k = key(p.lon, p.lat);
      if (!parentsOf.has(k)) parentsOf.set(k, []);
      if (!parentsOf.get(k).some((x) => x.id === w.id)) parentsOf.get(k).push(w);
    }
  const heading = (n) => {
    const ways = parentsOf.get(key(n.lon, n.lat)) ?? [];
    const way = ways.find((w) => /^(motorway|trunk|primary)/.test(w.tags.highway)) ?? ways[0];
    if (!way) return null;
    const i = way.geometry.findIndex((p) => key(p.lon, p.lat) === key(n.lon, n.lat));
    const a = way.geometry[Math.max(0, i - 1)];
    const b = way.geometry[Math.min(way.geometry.length - 1, i + 1)];
    const h = bearingOf([a.lon, a.lat], [b.lon, b.lat]);
    if (!/^(motorway|trunk|primary)$/.test(way.tags.highway) && !/_link$/.test(way.tags.highway)) return null;
    if (/_link$/.test(way.tags.highway) && ['no', 'reversible'].includes(way.tags.oneway)) return null;
    return way.tags.oneway === '-1' ? (h + 180) % 360 : h;
  };
  const mainWays = JSON.parse(readFileSync(MAIN, 'utf8')).elements.filter((e) => e.type === 'way').map((w) => w.geometry.map((p) => [p.lon, p.lat]));
  const links = JSON.parse(readFileSync(LINKS, 'utf8')).elements.filter((e) => e.type === 'way' && e.tags.oneway !== 'no');
  const clearOf = (p) => {
    let m = Infinity;
    for (const g of mainWays) for (let i = 0; i + 1 < g.length; i++) if (Math.abs(g[i][1] - p[1]) < 0.01 && Math.abs(g[i][0] - p[0]) < 0.01) m = Math.min(m, segDist(p, g[i], g[i + 1]));
    return m;
  };
  const out = {};
  for (const layer of Object.keys(LAYERS)) {
    if (!existsSync(SERVICE(layer))) throw new Error(`run node scripts/tolls/build.mjs --refresh --only=hctra first (${SERVICE(layer)})`);
    for (const f of JSON.parse(readFileSync(SERVICE(layer), 'utf8')).features) {
      const a = f.attributes;
      if (!HCTRA_ROADS[a.Toll_Road]) continue;
      const k = locationKey(a);
      if (out[k]) throw new Error(`duplicate location ${k}`);
      const at = [f.geometry.x, f.geometry.y];
      const main = layer === '1';
      const byDist = nodes.map((n) => ({ n, d: dist(at, [n.lon, n.lat]) })).sort((x, y) => x.d - y.d);
      const word = a.Name.split(' ')[0].toLowerCase();
      const hit = byDist.find((x) => x.d <= 40) ?? (main ? byDist.find((x) => x.d <= 400 && (x.n.tags?.name ?? '').toLowerCase().startsWith(word)) : undefined);
      const h = hit ? heading(hit.n) : null;
      const want = HEADING[a.TrafficDirection];
      if (!hit || h == null || want == null || (main && hdiff(h, want) > 80)) {
        out[k] = { unplaced: hit ? `OSM gantry ${hit.n.id} heads ${h}°, HCTRA says ${a.TrafficDirection}` : 'no OSM toll gantry within 40 m' };
        console.warn(`UNPLACED ${k}: ${out[k].unplaced}`);
        continue;
      }
      if (main) {
        out[k] = { at: [r6(hit.n.lon), r6(hit.n.lat)], bearing: Math.round(h), radiusM: 30, osm: hit.n.id, offsetM: Math.round(hit.d) };
        continue;
      }
      const gap = clearOf([hit.n.lon, hit.n.lat]);
      const moved = gap >= CLEAR ? null : moveAlongRamp(key(hit.n.lon, hit.n.lat), links, clearOf);
      if (gap >= CLEAR) out[k] = { at: [r6(hit.n.lon), r6(hit.n.lat)], bearing: Math.round(h), radiusM: 10, osm: hit.n.id, clearM: Math.round(gap) };
      else if (moved) out[k] = { at: [r6(moved.at[0]), r6(moved.at[1])], bearing: Math.round(moved.h), radiusM: 10, osm: hit.n.id, movedM: Math.round(moved.walked), clearM: CLEAR };
      else if (gap < 6) out[k] = { at: [r6(hit.n.lon), r6(hit.n.lat)], bearing: Math.round(h), radiusM: 15, osm: hit.n.id, clearM: Math.round(gap) };
      else out[k] = { at: [r6(hit.n.lon), r6(hit.n.lat)], bearing: Math.round(h), radiusM: Math.max(3, Math.floor(gap / 2)), osm: hit.n.id, clearM: Math.round(gap) };
    }
  }
  writeFileSync(OUT, `${JSON.stringify(Object.fromEntries(Object.entries(out).sort()), null, 1)}\n`);
  console.warn(`${Object.keys(out).length} locations, ${Object.values(out).filter((x) => x.unplaced).length} unplaced`);
}

if (process.argv[1]?.endsWith('hctra-geometry.mjs')) main();
