// Geometry helper for adapters: interchange and gantry positions for a facility from the public Overpass API.
// Build-time only. Replies are cached in .cache/tolls/osm/ (git-ignored) and reused unless --refresh; requests are
// spaced OVERPASS_GAP_MS apart (Overpass usage policy). Never called from the app or from tests.
//
//   import { osmNodes } from '../osm.mjs';
//   const { junctions, gantries } = osmNodes(ctx, [w, s, e, n], { ref: /^\d+[A-Z]?$/ });
//   junctions: [{ osm, ref, name, at: [lng, lat] }]   highway=motorway_junction with a ref (exit number)
//   gantries:  [{ osm, kind, name, at: [lng, lat] }]  highway=toll_gantry or barrier=toll_booth
//
// Where OSM has no exit numbers, fall back to placing interchanges by milepost along a traced centreline (see
// ops/ohio.mjs).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { CACHE, r6 } from './lib.mjs';

export const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
/** Tried in order: the main host resets scripted connections from some networks (T1-A, T1-B); the mail.ru mirror served them. */
export const OVERPASS_URLS = [OVERPASS_URL, 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
export const OVERPASS_GAP_MS = 5000;
let last = 0;

/** Overpass QL for junctions and toll points inside bbox [w, s, e, n]. */
export function overpassQuery([w, s, e, n]) {
  const b = `${s},${w},${n},${e}`;
  return `[out:json][timeout:120];(node["highway"="motorway_junction"](${b});node["highway"="toll_gantry"](${b});node["barrier"="toll_booth"](${b}););out body;`;
}

/** Pure: Overpass JSON → junctions (with a ref) and toll gantries/booths, sorted for deterministic output. */
export function parseOverpass(json, { ref } = {}) {
  const junctions = [];
  const gantries = [];
  for (const el of json?.elements ?? []) {
    if (el.type !== 'node' || typeof el.lat !== 'number' || typeof el.lon !== 'number') continue;
    const t = el.tags ?? {};
    const at = [r6(el.lon), r6(el.lat)];
    if (t.highway === 'motorway_junction' && t.ref) {
      if (ref && !ref.test(t.ref)) continue;
      junctions.push({ osm: el.id, ref: t.ref, name: t.name ?? '', at });
    } else if (t.highway === 'toll_gantry' || t.barrier === 'toll_booth') {
      gantries.push({ osm: el.id, kind: t.highway === 'toll_gantry' ? 'gantry' : 'booth', name: t.name ?? '', at });
    }
  }
  junctions.sort((a, b) => a.ref.localeCompare(b.ref, 'en', { numeric: true }) || a.osm - b.osm);
  gantries.sort((a, b) => a.osm - b.osm);
  return { junctions, gantries };
}

export function osmNodes(ctx, bbox, opts = {}) {
  const q = overpassQuery(bbox);
  const dir = `${CACHE}/osm`;
  mkdirSync(dir, { recursive: true });
  const file = `${dir}/${createHash('sha256').update(q).digest('hex').slice(0, 16)}.json`;
  if (ctx.refresh || !existsSync(file)) {
    const wait = last + OVERPASS_GAP_MS - Date.now();
    if (wait > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait);
    let failure;
    for (const url of OVERPASS_URLS) {
      try {
        execFileSync('curl', ['-sSf', '--retry', '2', '-m', '180', '-A', 'toll tariff build', '--data-urlencode', `data=${q}`, '-o', file, url]);
        // an error page is not a reply, nor a JSON error ("permanently banned" from overpass-api.de, 2026-12-14)
        if (!Array.isArray(JSON.parse(readFileSync(file, 'utf8')).elements)) throw new Error(`Overpass ${url}: no elements in the reply`);
        failure = undefined;
        break;
      } catch (e) {
        failure = e;
        last = Date.now();
        rmSync(file, { force: true });
      }
    }
    if (failure) throw failure;
    last = Date.now();
  }
  return parseOverpass(JSON.parse(readFileSync(file, 'utf8')), opts);
}
