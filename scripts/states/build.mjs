// Writes public/states/borders.json: the outlines of the 48 contiguous states and DC, for "miles to the next state" on
// the elevation chart. Source: US Census Bureau cartographic boundary file cb_2023_us_state_5m (public domain), from
// https://www2.census.gov/geo/tiger/GENZ2023/shp/cb_2023_us_state_5m.zip, unzipped. Run:
//   node scripts/states/build.mjs path/to/cb_2023_us_state_5m.shp path/to/cb_2023_us_state_5m.dbf
// Output: { v, scale, states: [{ code, bbox, rings }] }; each ring is delta-encoded whole numbers of 1/scale degree
// ([lng0, lat0, dlng1, dlat1, …]). 1/1000 degree is about 100 m: enough for whole miles to a state line.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const SCALE = 1000;
const SKIP = new Set(['AK', 'HI', 'PR', 'GU', 'VI', 'MP', 'AS']);
const [shpPath, dbfPath] = process.argv.slice(2);
if (!shpPath || !dbfPath) {
  console.error('usage: node scripts/states/build.mjs <file.shp> <file.dbf>');
  process.exit(1);
}

/** The values of one text field of every record of a dBASE file. */
function dbfField(buf, name) {
  const n = buf.readUInt32LE(4);
  const headerLen = buf.readUInt16LE(8);
  const recLen = buf.readUInt16LE(10);
  let off = 32;
  let at = 1; // after the deletion flag
  let field = null;
  while (buf[off] !== 0x0d) {
    const fname = buf.toString('latin1', off, off + 11).replace(/\0.*$/, '');
    const len = buf[off + 16];
    if (fname === name) field = { at, len };
    at += len;
    off += 32;
  }
  if (!field) throw new Error(`no field ${name}`);
  return Array.from({ length: n }, (_, i) =>
    buf.toString('latin1', headerLen + i * recLen + field.at, headerLen + i * recLen + field.at + field.len).trim());
}

/** The rings ([[lng, lat], …]) of every polygon record of a shapefile. */
function shpRings(buf) {
  const out = [];
  let off = 100;
  while (off < buf.length) {
    const contentLen = buf.readInt32BE(off + 4) * 2;
    const c = off + 8;
    const type = buf.readInt32LE(c);
    const rings = [];
    if (type === 5) {
      const numParts = buf.readInt32LE(c + 36);
      const numPoints = buf.readInt32LE(c + 40);
      const parts = Array.from({ length: numParts }, (_, k) => buf.readInt32LE(c + 44 + 4 * k));
      const pts = c + 44 + 4 * numParts;
      for (let k = 0; k < numParts; k++) {
        const end = k + 1 < numParts ? parts[k + 1] : numPoints;
        const ring = [];
        for (let j = parts[k]; j < end; j++) ring.push([buf.readDoubleLE(pts + 16 * j), buf.readDoubleLE(pts + 16 * j + 8)]);
        rings.push(ring);
      }
    }
    out.push(rings);
    off = c + contentLen;
  }
  return out;
}

const codes = dbfField(readFileSync(dbfPath), 'STUSPS');
const shapes = shpRings(readFileSync(shpPath));
const states = [];
codes.forEach((code, i) => {
  if (SKIP.has(code)) return;
  const bbox = [Infinity, Infinity, -Infinity, -Infinity];
  const rings = [];
  for (const ring of shapes[i]) {
    const q = [];
    let px = NaN;
    let py = NaN;
    for (const [lng, lat] of ring) {
      const x = Math.round(lng * SCALE);
      const y = Math.round(lat * SCALE);
      if (x === px && y === py) continue;
      q.push([x, y]);
      px = x;
      py = y;
    }
    if (q.length < 4) continue;
    const flat = [];
    q.forEach(([x, y], j) => {
      bbox[0] = Math.min(bbox[0], x / SCALE); bbox[1] = Math.min(bbox[1], y / SCALE);
      bbox[2] = Math.max(bbox[2], x / SCALE); bbox[3] = Math.max(bbox[3], y / SCALE);
      flat.push(j === 0 ? x : x - q[j - 1][0], j === 0 ? y : y - q[j - 1][1]);
    });
    rings.push(flat);
  }
  states.push({ code, bbox, rings });
});
states.sort((a, b) => a.code.localeCompare(b.code));
mkdirSync(new URL('../../public/states/', import.meta.url), { recursive: true });
const json = JSON.stringify({ v: 1, scale: SCALE, source: 'US Census Bureau cb_2023_us_state_5m (public domain)', states });
writeFileSync(new URL('../../public/states/borders.json', import.meta.url), json);
process.stdout.write(`${states.length} states, ${(json.length / 1024).toFixed(0)} KB\n`);
