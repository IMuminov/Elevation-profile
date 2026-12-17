// The terrain strip under Today's arrival time (design "Calm with a terrain line", owner 2026-12-17): the elevation of
// the route on the map for the live load, the part already driven filled in, and the truck as a dot on the road.
// `terrainPaths` is pure (tested); the strip draws it once per route and moves only a clip and the dot afterwards.
import { TODAY_UI } from '../config';
import { h, svg } from '../ui/dom';

const T = TODAY_UI.terrain;

export interface TerrainPaths {
  /** The road line and the filled ground under it, in the `width` × `height` view box. */
  line: string;
  area: string;
  /** The route's length (m): the x scale. */
  lengthM: number;
  /** The road's height in the view box (0 top … height bottom) at a distance along the route (m). */
  yAt(d: number): number;
}

/**
 * Thins the profile to at most `maxPoints` (the highest point of each bucket, so a pass is never cut off) and scales it:
 * distance across the width, elevation up from the bottom, the highest point `padTop` from the top. Null with fewer
 * than two points or no length.
 */
export function terrainPaths(points: readonly { d: number; e: number }[], o: { width: number; height: number; padTop: number; maxPoints: number } = T): TerrainPaths | null {
  if (points.length < 2) return null;
  const lengthM = points[points.length - 1]!.d - points[0]!.d;
  if (!(lengthM > 0)) return null;
  const d0 = points[0]!.d;
  const per = Math.max(1, Math.ceil(points.length / o.maxPoints));
  const kept: { d: number; e: number }[] = [];
  for (let i = 0; i < points.length; i += per) {
    let best = points[i]!;
    for (let j = i + 1; j < Math.min(i + per, points.length); j++) if (points[j]!.e > best.e) best = points[j]!;
    kept.push(best);
  }
  const last = points[points.length - 1]!;
  if (kept[kept.length - 1] !== last) kept.push(last);
  let lo = Infinity, hi = -Infinity;
  for (const p of kept) { lo = Math.min(lo, p.e); hi = Math.max(hi, p.e); }
  // a flat road still gets some height: at least 100 m of relief across the strip, the road in the middle of it
  const span = Math.max(hi - lo, 100);
  const base = lo - (span - (hi - lo)) / 2;
  const y = (e: number): number => o.padTop + (1 - (e - base) / span) * (o.height - o.padTop);
  const x = (d: number): number => ((d - d0) / lengthM) * o.width;
  const line = kept.map((p, i) => `${i ? 'L' : 'M'}${x(p.d).toFixed(1)} ${y(p.e).toFixed(1)}`).join(' ');
  const yAt = (d: number): number => {
    const t = d0 + Math.min(Math.max(d - d0, 0), lengthM);
    let k = 1;
    while (k < kept.length - 1 && kept[k]!.d < t) k++;
    const a = kept[k - 1]!, b = kept[k]!;
    const f = b.d > a.d ? (t - a.d) / (b.d - a.d) : 0;
    return y(a.e + (b.e - a.e) * f);
  };
  return { line, area: `${line} L${o.width} ${o.height} L0 ${o.height} Z`, lengthM, yAt };
}

export interface TerrainStrip {
  el: HTMLElement;
  /** The route to draw (its points), or null to hide the strip. Redraws only when the points change. */
  setRoute(points: readonly { d: number; e: number }[] | null): void;
  /** Where the truck is along that route (m), or null when the tracker is not following it (no dot, nothing filled). */
  setAlong(alongM: number | null): void;
}

let clipSeq = 0;

export function createTerrainStrip(): TerrainStrip {
  const id = `td-terrain-clip-${++clipSeq}`;
  const ground = svg('path', { class: 'td-terrain-ground' });
  const doneArea = svg('path', { class: 'td-terrain-done', 'clip-path': `url(#${id})` });
  const road = svg('path', { class: 'td-terrain-road', 'vector-effect': 'non-scaling-stroke' });
  const doneRoad = svg('path', { class: 'td-terrain-road-done', 'vector-effect': 'non-scaling-stroke', 'clip-path': `url(#${id})` });
  const clip = svg('rect', { x: 0, y: 0, width: 0, height: T.height });
  const pic = svg('svg', { class: 'td-terrain-svg', viewBox: `0 0 ${T.width} ${T.height}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' },
    svg('defs', null, svg('clipPath', { id }, clip)), ground, doneArea, road, doneRoad);
  // the dot is HTML over the picture, placed in percent, so it stays round however the strip is stretched
  const dot = h('span', { class: 'td-terrain-dot', hidden: true });
  const el = h('div', { class: 'td-terrain', hidden: true }, pic, dot);
  let points: readonly { d: number; e: number }[] | null = null;
  let paths: TerrainPaths | null = null;
  let along: number | null = null;

  const place = (): void => {
    if (!paths || along === null) { dot.hidden = true; clip.setAttribute('width', '0'); return; }
    const f = Math.min(Math.max(along / paths.lengthM, 0), 1);
    clip.setAttribute('width', (f * T.width).toFixed(1));
    dot.hidden = false;
    dot.style.left = `${(f * 100).toFixed(2)}%`;
    dot.style.top = `${((paths.yAt(points![0]!.d + along) / T.height) * 100).toFixed(2)}%`;
  };
  return {
    el,
    setRoute(p) {
      if (p === points) return;
      points = p;
      paths = p ? terrainPaths(p) : null;
      el.hidden = !paths;
      if (paths) {
        ground.setAttribute('d', paths.area);
        doneArea.setAttribute('d', paths.area);
        road.setAttribute('d', paths.line);
        doneRoad.setAttribute('d', paths.line);
      }
      place();
    },
    setAlong(a) {
      if (a === along) return;
      along = a;
      place();
    },
  };
}
