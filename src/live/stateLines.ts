// Where the route crosses state lines, and the next one ahead of the truck ("150 mi → AZ" beside the city name on the
// phone's chart). Pure: the outlines come from public/states/borders.json (scripts/states/build.mjs).
import { toDisplayDistance, type Units } from '../util/units';

export interface StateShape {
  code: string;
  /** [minLng, minLat, maxLng, maxLat] */
  bbox: [number, number, number, number];
  /** Rings as flat [lng0, lat0, lng1, lat1, …] in degrees; inside = inside an odd number of rings. */
  rings: Float64Array[];
}

/** One state line on the route: at `d` metres the route leaves `from` and enters `to` (null = outside the 48 + DC). */
export interface StateCrossing {
  d: number;
  from: string | null;
  to: string | null;
}

const isNumArray = (v: unknown): v is number[] => Array.isArray(v) && v.every((x) => typeof x === 'number');

/** Reads borders.json; null when it is not in the expected shape. */
export function parseStateShapes(json: unknown): StateShape[] | null {
  if (typeof json !== 'object' || json === null) return null;
  const { scale, states } = json as { scale?: unknown; states?: unknown };
  if (typeof scale !== 'number' || !(scale > 0) || !Array.isArray(states)) return null;
  const out: StateShape[] = [];
  for (const s of states as unknown[]) {
    if (typeof s !== 'object' || s === null) return null;
    const { code, bbox, rings } = s as { code?: unknown; bbox?: unknown; rings?: unknown };
    if (typeof code !== 'string' || !isNumArray(bbox) || bbox.length !== 4 || !Array.isArray(rings)) return null;
    const decoded: Float64Array[] = [];
    for (const r of rings as unknown[]) {
      if (!isNumArray(r) || r.length % 2 !== 0) return null;
      const f = new Float64Array(r.length);
      let x = 0;
      let y = 0;
      for (let i = 0; i < r.length; i += 2) {
        x += r[i]!;
        y += r[i + 1]!;
        f[i] = x / scale;
        f[i + 1] = y / scale;
      }
      decoded.push(f);
    }
    out.push({ code, bbox: [bbox[0]!, bbox[1]!, bbox[2]!, bbox[3]!], rings: decoded });
  }
  return out;
}

function inRing(ring: Float64Array, lng: number, lat: number): boolean {
  let inside = false;
  const n = ring.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const xi = ring[i]!;
    const yi = ring[i + 1]!;
    const xj = ring[j]!;
    const yj = ring[j + 1]!;
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inShape(s: StateShape, lng: number, lat: number): boolean {
  const [x0, y0, x1, y1] = s.bbox;
  if (lng < x0 || lng > x1 || lat < y0 || lat > y1) return false;
  let inside = false;
  for (const r of s.rings) if (inRing(r, lng, lat)) inside = !inside;
  return inside;
}

/** The state at a point, or null outside them all. `hint` (the last answer) is tried first. */
export function stateAt(shapes: StateShape[], lng: number, lat: number, hint?: string | null): string | null {
  if (hint) {
    const h = shapes.find((s) => s.code === hint);
    if (h && inShape(h, lng, lat)) return h.code;
  }
  for (const s of shapes) if (s.code !== hint && inShape(s, lng, lat)) return s.code;
  return null;
}

/**
 * The state lines along a route given as points with their distance along it (ascending). The state is looked up every
 * `strideM` metres and each change is narrowed down point by point. A stay shorter than `minStayM` (the road running
 * along a line, wobbling over it) does not count.
 */
export function routeStateCrossings(
  shapes: StateShape[], pts: ReadonlyArray<{ d: number; lng: number; lat: number }>, strideM: number, minStayM: number,
): StateCrossing[] {
  const n = pts.length;
  if (n === 0) return [];
  const at = (i: number, hint: string | null) => stateAt(shapes, pts[i]!.lng, pts[i]!.lat, hint);
  const raw: StateCrossing[] = [];
  let i0 = 0;
  let s0 = at(0, null);
  while (i0 < n - 1) {
    // the next sample: `strideM` on, or the last point
    let i1 = i0 + 1;
    while (i1 < n - 1 && pts[i1]!.d - pts[i0]!.d < strideM) i1++;
    const s1 = at(i1, s0);
    if (s1 !== s0) {
      // walk point by point between the samples (there may be more than one line in between)
      let cur = s0;
      for (let k = i0 + 1; k <= i1; k++) {
        const sk = k === i1 ? s1 : at(k, cur);
        if (sk !== cur) {
          const a = pts[k - 1]!.d;
          raw.push({ d: (a + pts[k]!.d) / 2, from: cur, to: sk });
          cur = sk;
        }
      }
    }
    i0 = i1;
    s0 = s1;
  }
  return mergeShortStays(raw, minStayM);
}

/** Drops stays shorter than `minStayM`: A→B, B→A a few metres apart is no crossing; A→B, B→C becomes A→C. */
export function mergeShortStays(cs: StateCrossing[], minStayM: number): StateCrossing[] {
  const out: StateCrossing[] = [];
  for (const c of cs) {
    const prev = out[out.length - 1];
    if (prev && c.d - prev.d < minStayM) {
      out.pop();
      if (prev.from !== c.to) out.push({ d: prev.d, from: prev.from, to: c.to });
      continue;
    }
    out.push(c);
  }
  return out;
}

/** The next line into a state ahead of distance `d` (metres), skipping stretches outside the states. */
export function nextStateLine(cs: StateCrossing[], d: number): { d: number; to: string } | null {
  let here: string | null | undefined;
  for (const c of cs) {
    if (c.d <= d) {
      here = c.to;
      continue;
    }
    here ??= c.from;
    if (c.to && c.to !== here) return { d: c.d, to: c.to };
  }
  return null;
}

/** "150 mi → AZ" (whole miles or km; under one, "<1 mi"). */
export function nextStateText(meters: number, code: string, units: Units): string {
  const v = toDisplayDistance(Math.max(0, meters), units);
  const unit = units === 'imperial' ? 'mi' : 'km';
  const n = v < 1 ? '<1' : Math.round(v).toLocaleString();
  return `${n} ${unit} → ${code}`;
}
