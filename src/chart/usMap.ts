// The 48 states as SVG paths, flattened with the Albers projection US maps use. Pure: the outlines come from
// public/states/borders.json (src/live/stateLines.ts).
import type { StateShape } from '../live/stateLines';

const rad = (d: number): number => (d * Math.PI) / 180;
const P1 = rad(29.5), P2 = rad(45.5), P0 = rad(37.5), L0 = rad(-96);
const N = (Math.sin(P1) + Math.sin(P2)) / 2;
const C = Math.cos(P1) ** 2 + 2 * N * Math.sin(P1);
const rho = (lat: number): number => Math.sqrt(C - 2 * N * Math.sin(lat)) / N;

/** [lng, lat] in degrees → [x, y] on a plane, y growing north. */
export function albers(lng: number, lat: number): [number, number] {
  const t = N * (rad(lng) - L0), r = rho(rad(lat));
  return [r * Math.sin(t), rho(P0) - r * Math.cos(t)];
}

export interface StatePath { code: string; d: string; /** Where a label goes: the middle of the largest piece. */ label: [number, number] }
export interface UsMap { width: number; height: number; states: StatePath[] }

/** Signed area and centroid of a closed ring of points. */
function centroid(q: readonly (readonly [number, number])[]): { area: number; x: number; y: number } {
  let a = 0, x = 0, y = 0;
  q.forEach((p, i) => {
    const o = q[(i + q.length - 1) % q.length]!;
    const k = o[0] * p[1] - p[0] * o[1];
    a += k; x += (o[0] + p[0]) * k; y += (o[1] + p[1]) * k;
  });
  return { area: a / 2, x: x / (3 * a), y: y / (3 * a) };
}

/** Paths for a drawing `width` units wide with `pad` around it; islands under `minArea` square units are left out. */
export function usMap(shapes: readonly StateShape[], width: number, pad = 2, minArea = 1): UsMap {
  const flat = shapes.map((s) => ({ code: s.code, rings: s.rings.map((r) => Array.from({ length: r.length / 2 }, (_, i) => albers(r[2 * i]!, r[2 * i + 1]!))) }));
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const s of flat) for (const r of s.rings) for (const [x, y] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (!(x1 > x0)) return { width, height: 0, states: [] };
  const k = (width - 2 * pad) / (x1 - x0);
  const states = flat.map(({ code, rings }): StatePath => {
    let d = '', best = 0, label: [number, number] = [0, 0];
    for (const r of rings) {
      const q = r.map(([x, y]) => [pad + (x - x0) * k, pad + (y1 - y) * k] as const);
      const c = centroid(q);
      const size = Math.abs(c.area);
      // a state never loses its largest piece, however small (DC)
      if (size < minArea && size <= best) continue;
      if (size > best) { best = size; label = [c.x, c.y]; }
      d += `M${q.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`;
    }
    return { code, d, label };
  });
  return { width, height: (y1 - y0) * k + 2 * pad, states };
}
