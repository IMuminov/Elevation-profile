// The week's trips as tiles (design B "Tiles", owner 2026-12-18): the live trip across the row, the others two to a row;
// each with its earned money big and its loaded elevation as a silhouette along the bottom (the trip's profile from its
// enrichment; none without one). No per-hour figure (owner, 2026-12-18). `tripTileText` and `silhouettePaths` are pure.
import { usdCents } from '../money/summary';
import { placeOf } from '../loads/summary';
import type { Stop } from '../loads/api';
import { h, svg } from '../ui/dom';
import type { TerrainProfile } from '../work/terrainOf';
import type { Trip } from '../work/types';
import { tripZones } from '../work/zones';
import { cash, cashOr } from './cash';
import { fuelEstimated } from './tripCard';
import { dayHour, hoursText, STATUS_WORD } from './words';
import { tripHours } from '../work/tripMoney';

export interface TripTileText { from: string; to: string; when: string; earned: string; rates: string; gross: string; live: boolean; status: string; progress: number | null; miles: string }

/** A stop's city ("Spokane"), as the tiles and the timeline name a trip. */
export const cityOf = (s: Stop | null | undefined): string => placeOf(s)?.city ?? '—';

/** Driven share of a live trip's loaded miles (the Trip Logger's miles over the load's), or null when not known. */
export function liveProgress(t: Trip): number | null {
  const l = t.miles.loaded?.v ?? null, g = t.miles.gps;
  return t.endTs === null && l && g !== null ? Math.min(Math.max(g / l, 0), 1) : null;
}

export function tripTileText(t: Trip, now: number): TripTileText {
  const est = fuelEstimated(t);
  const r = t.money.rates;
  const loaded = t.miles.loaded ? Math.round(t.miles.loaded.v) : null;
  const live = t.endTs === null && t.status !== 'booked' && t.startTs !== null && t.startTs <= now;
  const progress = live ? liveProgress(t) : null;
  const hours = tripHours(t, now);
  return {
    from: cityOf(t.load.pickup), to: cityOf(t.load.delivery),
    when: t.startTs === null ? '—' : `${dayHour(t.startTs, tripZones(t).from)}${live ? ' → now' : ''}`,
    miles: loaded === null ? '— mi' : progress !== null ? `${Math.round(progress * loaded)} of ${loaded} mi` : `${loaded} mi`,
    earned: cashOr(t.money.earnedUsd, est),
    gross: t.money.grossUsd === null ? 'no rate' : cash(t.money.grossUsd),
    rates: [r.grossPerLoadedMile === null ? null : `${usdCents(r.grossPerLoadedMile)}/mi`, t.fuel.mpg === null ? null : `${est ? '≈ ' : ''}${t.fuel.mpg.toFixed(1)} mpg`, hours > 0 ? hoursText(hours) : null].filter(Boolean).slice(0, 2).join(' · '),
    live, status: STATUS_WORD[t.status], progress,
  };
}

/** The silhouette's line and area in a `w` × `hgt` box, and the y (box units) at a share of the way. Null without a profile. */
export function silhouettePaths(p: TerrainProfile | null | undefined, w: number, hgt: number): { line: string; area: string; yAt(f: number): number } | null {
  if (!p || p.d.length < 2) return null;
  const n = p.d.length, d0 = p.d[0]!, len = p.d[n - 1]! - d0;
  if (!(len > 0)) return null;
  const step = Math.max(1, Math.ceil(n / 60));
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i += step) pts.push([p.d[i]!, p.e[i]!]);
  if (pts[pts.length - 1]![0] !== p.d[n - 1]) pts.push([p.d[n - 1]!, p.e[n - 1]!]);
  const es = pts.map((q) => q[1]);
  const hi = Math.max(...es), lo = Math.min(...es);
  const span = Math.max(hi - lo, 150);
  const base = lo - span * 0.35; // the lowest point sits a little above the bottom
  const y = (e: number): number => 2 + (1 - (e - base) / (hi - base)) * (hgt - 4);
  const x = (d: number): number => ((d - d0) / len) * w;
  const line = pts.map(([d, e], i) => `${i ? 'L' : 'M'}${x(d).toFixed(1)} ${y(e).toFixed(1)}`).join(' ');
  const yAt = (f: number): number => {
    const t = d0 + f * len;
    let k = 1;
    while (k < pts.length - 1 && pts[k]![0] < t) k++;
    const a = pts[k - 1]!, b = pts[k]!;
    return y(a[1] + (b[1] - a[1]) * (b[0] > a[0] ? (t - a[0]) / (b[0] - a[0]) : 0));
  };
  return { line, area: `${line} L${w} ${hgt} L0 ${hgt} Z`, yAt };
}

function silhouette(p: TerrainProfile | null | undefined, wide: boolean, progress: number | null): HTMLElement | null {
  const W = wide ? 358 : 173, H = wide ? 70 : 54;
  const s = silhouettePaths(p, W, H);
  if (!s) return null;
  const pic = svg('svg', { class: 'wk-sil-svg', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  if (progress === null) {
    pic.append(svg('path', { class: 'wk-sil-area', d: s.area }), svg('path', { class: 'wk-sil-line', d: s.line, 'vector-effect': 'non-scaling-stroke' }));
    return h('span', { class: 'wk-sil', 'data-wide': wide ? 'true' : null }, pic);
  }
  const id = `wk-sil-${Math.random().toString(36).slice(2, 8)}`;
  pic.append(
    svg('defs', null, svg('clipPath', { id }, svg('rect', { x: 0, y: 0, width: (progress * W).toFixed(1), height: H }))),
    svg('path', { class: 'wk-sil-ground', d: s.area }),
    svg('path', { class: 'wk-sil-area', d: s.area, 'clip-path': `url(#${id})` }),
    svg('path', { class: 'wk-sil-road', d: s.line, 'vector-effect': 'non-scaling-stroke' }),
    svg('path', { class: 'wk-sil-done', d: s.line, 'clip-path': `url(#${id})`, 'vector-effect': 'non-scaling-stroke' }));
  const dot = h('span', { class: 'wk-sil-dot', style: { left: `${(progress * 100).toFixed(2)}%`, top: `${((s.yAt(progress) / H) * 100).toFixed(2)}%` } });
  return h('span', { class: 'wk-sil', 'data-wide': 'true' }, pic, dot);
}

export function tripTile(t: Trip, now: number, profile: TerrainProfile | null | undefined, open: (t: Trip, opener: HTMLElement) => void): HTMLElement {
  const x = tripTileText(t, now);
  const name = `${x.from} → ${x.to}`;
  if (x.live) {
    const btn: HTMLElement = h('button', { type: 'button', class: 'wk-ttile', 'data-wide': 'true', 'data-trip': t.id, onclick: () => open(t, btn) },
      h('span', { class: 'wk-ttile-head' }, h('span', { class: 'wk-ttile-title' }, name), h('span', { class: 'wk-live-chip' }, h('span', { class: 'wk-live-dot' }), x.status)),
      h('span', { class: 'wk-ttile-when' }, `${x.when} · ${x.miles}`),
      h('span', { class: 'wk-ttile-earned' }, x.earned),
      h('span', { class: 'wk-ttile-of' }, `of ${x.gross}${x.rates ? ` · ${x.rates}` : ''}`),
      silhouette(profile, true, x.progress));
    return btn;
  }
  const btn: HTMLElement = h('button', { type: 'button', class: 'wk-ttile', 'data-trip': t.id, onclick: () => open(t, btn) },
    h('span', { class: 'wk-ttile-title' }, `${x.from} →`, h('br'), x.to),
    h('span', { class: 'wk-ttile-when' }, `${x.when.split(' → ')[0]} · ${x.miles}`),
    h('span', { class: 'wk-ttile-earned', 'data-tone': t.money.earnedUsd === null ? 'none' : t.money.earnedUsd < 0 ? 'bad' : null }, x.earned),
    h('span', { class: 'wk-ttile-rates' }, x.rates || x.status),
    silhouette(profile, false, null));
  return btn;
}
