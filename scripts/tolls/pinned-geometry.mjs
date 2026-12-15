// Pinned gantry geometry: every OSM toll gantry of one operator, pinned by hand to a row of the operator's rate table.
// Shared by gmx-geometry.mjs and thea-geometry.mjs. Reads the Florida Overpass cache (.cache/tolls/florida/gantries.json,
// written by florida-geometry.mjs); fails on an operator node that is not pinned or a pinned node that is gone.
import { readFileSync, writeFileSync } from 'node:fs';
import { r6 } from './lib.mjs';
import { group } from './florida-geometry.mjs';

const GANTRIES = '.cache/tolls/florida/gantries.json';

const bearingOf = (a, b) => {
  const r = Math.PI / 180;
  const y = Math.sin((b[0] - a[0]) * r) * Math.cos(b[1] * r);
  const x = Math.cos(a[1] * r) * Math.sin(b[1] * r) - Math.sin(a[1] * r) * Math.cos(b[1] * r) * Math.cos((b[0] - a[0]) * r);
  return (Math.round((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;
};
const key = (lon, lat) => `${lon.toFixed(7)},${lat.toFixed(7)}`;

/**
 * { operator, assign: { row label: [node ids] }, leftOut: [node ids], out } → writes `out`: { label: { points } }.
 * Points are grouped per direction (60 m); a node on a mainline gets radius 40 m + spread (≤ 60), on a ramp 15 m + spread
 * (≤ 30); `radius` sets it for a row. A node on a reversible or two-way way gets a point for each direction.
 */
export function pinGeometry({ operator, assign, leftOut = [], radius = {}, out }) {
  const els = JSON.parse(readFileSync(GANTRIES, 'utf8')).elements;
  const ways = els.filter((e) => e.type === 'way');
  const nodes = new Map(els.filter((e) => e.type === 'node' && e.tags?.highway === 'toll_gantry').map((n) => [n.id, n]));
  const pinned = new Set([...Object.values(assign).flat(), ...leftOut]);
  const stray = [...nodes.values()].filter((n) => n.tags.operator === operator && !pinned.has(n.id)).map((n) => n.id);
  if (stray.length) throw new Error(`${operator}: unassigned gantries ${stray.join(', ')}`);
  const res = {};
  for (const [label, ids] of Object.entries(assign)) {
    const gs = ids.flatMap((id) => {
      const n = nodes.get(id);
      if (!n) throw new Error(`${operator}: gantry ${id} (${label}) is not in the Overpass cache`);
      const k = key(n.lon, n.lat);
      const parents = ways.filter((w) => w.geometry.some((p) => key(p.lon, p.lat) === k));
      // the way the node's traffic passes on: the mainline if there is one, else the ramp
      const way = parents.find((w) => w.tags.highway === 'motorway') ?? parents[0];
      if (!way) throw new Error(`${operator}: gantry ${id} is on no cached way`);
      const i = way.geometry.findIndex((p) => key(p.lon, p.lat) === k);
      const a = way.geometry[Math.max(0, i - 1)];
      const b = way.geometry[Math.min(way.geometry.length - 1, i + 1)];
      const h = bearingOf([a.lon, a.lat], [b.lon, b.lat]);
      const g = { id, at: [r6(n.lon), r6(n.lat)], h, ramp: way.tags.highway !== 'motorway' };
      return way.tags.oneway === 'yes' ? [g] : [g, { ...g, h: (h + 180) % 360 }];
    });
    const points = group(gs, 60).map((c) => {
      const ramp = gs.find((g) => g.id === c.osm[0]).ramp;
      return { at: c.at, bearing: c.bearing, radiusM: radius[label] ?? Math.min(ramp ? 30 : 60, (ramp ? 15 : 40) + c.spread), osm: [...new Set(c.osm)] };
    });
    res[label] = { points };
    console.warn(`${label.padEnd(36)} ${points.length} pt [${points.map((p) => p.bearing).join(',')}]`);
  }
  writeFileSync(out, `${JSON.stringify(res, null, 1)}\n`);
}
