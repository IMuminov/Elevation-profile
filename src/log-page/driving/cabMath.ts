// Where things are in the driver's view at one moment (Log → Driving): a flat road seen from the seat, `z` hours of
// driving ahead. Design units, the middle of the road at x 201. Pure.
import type { DayView } from '../../habits/dayView';
import { drivenAt, partAt } from '../../habits/dayView';

/** Depth: how fast things shrink with distance, and the hour ahead where a sign stands full size. */
const K = 14, NEAR = 0.1, SEE = 1.5;
const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));

export interface SignPose { x: number; y: number; scale: number; opacity: number }
/** A sign `z` hours ahead: null when it is out of sight. `side`: beside the road, else over it. */
export function signPose(z: number, side: boolean, horizon: number): SignPose | null {
  if (z <= -0.02 || z >= SEE) return null;
  const s = (1 + K * NEAR) / (1 + K * Math.max(z, -0.02));
  const opacity = z < 0.03 ? clamp(z / 0.03, 0, 1) : clamp((SEE - z) / 0.5, 0, 1);
  return opacity <= 0 ? null : { x: 201 + (side ? 70 : 0) * s, y: horizon + (side ? 78 : -226) * s, scale: Math.min(s, 2.2), opacity };
}

/** The dashes on the road and the stripes of the fields after `driven` hours. `depth`: from the horizon to the dashboard. */
export function ground(driven: number, horizon: number, depth: number, x0: number, x1: number): { dashes: string; fields: string } {
  const GAP = 0.12, y = (z: number): number => horizon + depth / (1 + K * z), w = (z: number): number => (depth / (1 + K * z)) * 0.022;
  let dashes = '', fields = '';
  for (let n = 0; n < 16; n++) {
    const z = n * GAP - (driven % GAP), a = Math.max(z, -0.02), b = z + 0.045;
    if (b <= a) continue;
    dashes += `M${(201 - w(a)).toFixed(1)} ${y(a).toFixed(1)}H${(201 + w(a)).toFixed(1)}L${(201 + w(b)).toFixed(1)} ${y(b).toFixed(1)}H${(201 - w(b)).toFixed(1)}Z`;
    fields += `M${x0.toFixed(0)} ${y(a).toFixed(1)}H${x1.toFixed(0)}V${y(z + 0.06).toFixed(1)}H${x0.toFixed(0)}Z`;
  }
  return { dashes, fields };
}

/** Sky colours through the day: [hour, top, bottom]. */
const SKY: readonly [number, number, number][] = [
  [0, 0x0d1530, 0x24304f], [4.8, 0x141d3d, 0x3b3f63], [6.2, 0x2c3d66, 0xf4a26c], [7.6, 0x6f9fd0, 0xfbd9a8], [10, 0x4d97dc, 0xcfe6f7],
  [15, 0x3f8fdb, 0xd5e9f6], [17.2, 0x5a86bd, 0xfbd3a0], [18.6, 0x2f3762, 0xd9805e], [20, 0x141d3d, 0x3b3f63], [24, 0x0d1530, 0x24304f],
];
const mix = (a: number, b: number, u: number): string => `rgb(${[16, 8, 0].map((s) => Math.round(((a >> s) & 255) * (1 - u) + ((b >> s) & 255) * u)).join(',')})`;
export interface Sky { top: string; bottom: string; /** 0 at sunrise to 1 at sunset; null at night. */ sun: number | null }
export function skyAt(clockH: number): Sky {
  const t = ((clockH % 24) + 24) % 24;
  let i = 0;
  while (i < SKY.length - 2 && t >= SKY[i + 1]![0]) i++;
  const a = SKY[i]!, b = SKY[i + 1]!, u = clamp((t - a[0]) / (b[0] - a[0]), 0, 1), sun = (t - 5.8) / 12.6;
  return { top: mix(a[1], b[1], u), bottom: mix(a[2], b[2], u), sun: sun >= 0 && sun <= 1 ? sun : null };
}

export interface Dash {
  state: 'driving' | 'stopped' | 'held' | 'gap' | 'done';
  /** Hours since the last stop, driven so far, and standing where it is. */ since: number; driven: number; standing: number;
  mph: number;
}
export function dashAt(v: DayView, t: number): Dash {
  const p = partAt(v, t), driven = drivenAt(v, t);
  if (!p) { const last = v.parts[v.parts.length - 1]; return { state: 'done', since: last ? last.b - last.a : 0, driven, standing: 0, mph: 0 }; }
  if (p.kind !== 'drive') return { state: p.kind === 'gap' ? 'gap' : p.held ? 'held' : 'stopped', since: 0, driven, standing: t - p.a, mph: 0 };
  const edge = Math.min(t - p.a, p.b - t); // the usual day has no speeds of its own: up to the cruise and down again
  const mph = v.speedAt ? v.speedAt(t) : (v.speedMph ?? 0) * Math.min(1, edge / 0.05);
  return { state: 'driving', since: t - p.a, driven, standing: 0, mph: Math.max(0, mph) };
}

/** The gauge's full scale: 4 hours, more on a day with a longer drive. */
export const gaugeMax = (longestH: number): number => [4, 8, 12, 16].find((x) => longestH <= x) ?? 24;
/** Degrees of a needle pointing at `x` of `max` (0 at the lower left, clockwise). */
export const needle = (x: number, max: number): number => -225 + 270 * clamp(x / max, 0, 1);
