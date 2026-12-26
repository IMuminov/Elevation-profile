// The Week's six tiles (design B "Tiles", owner 2026-12-18), two to a row: Miles (sky), Fuel (dark), Per mile (with
// the last weeks as bars), Gross per loaded mile, Your 168 hours (a ring) and Between loads (amber). No per-hour figure
// (owner, 2026-12-18). Each opens its detail as a screen of its own. `tileTexts` and `hourRing` are pure.
import { usdCents } from '../money/summary';
import { h, svg } from '../ui/dom';
import { icon } from '../ui/icons';
import type { Week } from '../work/types';
import { cash, signedCash } from './cash';
import { changeText, galText, hoursText, milesText, plural } from './words';

export type TileId = 'miles' | 'fuel' | 'perMile' | 'gross' | 'hours' | 'between';
export interface TileText { id: TileId; label: string; value: string; sub: string; foot: string[]; tone: 'sky' | 'dark' | 'plain' | 'amber'; aria: string }

const share = (a: number, b: number): number => (b > 0 ? Math.round((100 * a) / b) : 0);

/** The 168 hours as ring parts (hours): driving, at the shipper and receiver, stopped, not recorded, still ahead. */
export function hourRing(w: Pick<Week, 'hours'>, elapsedH: number): { driving: number; onSite: number; stopped: number; unrecorded: number; ahead: number } | null {
  const x = w.hours;
  if (!x) return null;
  const hr = (s: number): number => s / 3600;
  const driving = hr(x.loadDrivingS + x.emptyDrivingS), onSite = hr(x.onSiteS), stopped = hr(x.loadStoppedS + x.betweenIdleS + x.betweenOffS);
  const known = driving + onSite + stopped;
  // the hours gone that no part holds are not recorded, so the ring always closes on 168
  const unrecorded = Math.max(hr(x.unrecordedS), Math.min(elapsedH, 168) - known);
  return { driving, onSite, stopped, unrecorded, ahead: Math.max(0, 168 - known - unrecorded) };
}

export function tileTexts(w: Week, elapsedH: number): TileText[] {
  const m = w.miles, f = w.fuel, r = w.rates, c = w.compare, b = w.between;
  const total = m.total ?? m.loaded;
  const fuelUsd = f.burnedUsd ?? f.boughtUsd;
  const ring = hourRing(w, elapsedH);
  const vs = (now: number | null, before: number | null | undefined): string => (c && before !== undefined ? changeText(now, before, c.weeks) ?? '' : '');
  return [
    { id: 'miles', label: 'Miles', value: Math.round(total).toLocaleString('en-US'), tone: 'sky', aria: 'Miles: open',
      sub: m.empty === null ? 'loaded' : `${share(m.loaded, total)}% loaded`,
      foot: [`${milesText(m.loaded).replace(' mi', '')} loaded`, m.empty === null ? 'empty —' : `${milesText(m.empty).replace(' mi', '')} empty`] },
    { id: 'fuel', label: 'Fuel', value: f.boughtGal || f.burnedUsd !== null ? cash(fuelUsd ?? 0) : '—', tone: 'dark', aria: 'Fuel: open',
      sub: f.mpg ? `${f.mpg.est ? '≈ ' : ''}${f.mpg.v.toFixed(1)} mpg` : 'mpg —',
      foot: [`${galText(f.burnedGal ?? f.boughtGal)} · ${plural(f.fillupIds.length, 'fill-up')}`] },
    { id: 'perMile', label: 'Per mile', value: r.netPerMile === null ? '—' : usdCents(r.netPerMile), tone: 'plain', aria: 'Per mile: open the rates',
      sub: 'all miles', foot: [vs(r.netPerMile, c?.netPerMile)].filter(Boolean) },
    { id: 'gross', label: 'Gross / loaded mi', value: r.grossPerLoadedMile === null ? '—' : usdCents(r.grossPerLoadedMile), tone: 'plain', aria: 'Gross per loaded mile: open the rates',
      sub: vs(r.grossPerLoadedMile, c?.grossPerLoadedMile) || 'a loaded mile', foot: [`${cash(w.money.grossUsd)} gross`, `${milesText(m.loaded)} loaded`] },
    { id: 'hours', label: 'Your 168 hours', value: ring && (ring.driving + ring.onSite + ring.stopped > 0 || !ring.unrecorded) ? `${Math.round(ring.driving)} h` : '—', tone: 'plain', aria: 'Your 168 hours: open',
      sub: 'driving', foot: ring ? [`${hoursText(ring.onSite)} on site`, `${hoursText(ring.stopped)} stopped`] : ['waits for the', 'Trip Logger'] },
    { id: 'between', label: 'Between loads', value: b.costUsd === null ? '—' : signedCash(-b.costUsd), tone: 'amber', aria: 'Between loads: open',
      sub: b.emptyMiles === null ? 'empty miles —' : `${milesText(b.emptyMiles)} empty`,
      foot: [`${hoursText(b.hours)} between`, plural(b.pieces.length, 'gap')] },
  ];
}

/** Small bars, the last (this week) strong; null values are left as gaps. */
function bars(vals: readonly (number | null)[]): SVGSVGElement {
  const W = 140, H = 34, gap = 4, n = Math.max(vals.length, 1), bw = (W - (n - 1) * gap) / n;
  const max = Math.max(...vals.map((v) => Math.abs(v ?? 0)), 0.01);
  return svg('svg', { class: 'wk-tile-bars', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' },
    ...vals.map((v, i) => {
      if (v === null) return null;
      const bh = Math.max(3, (H * Math.abs(v)) / max);
      return svg('rect', { x: (i * (bw + gap)).toFixed(1), y: (H - bh).toFixed(1), width: bw.toFixed(1), height: bh.toFixed(1), rx: 3, class: i === vals.length - 1 ? 'is-now' : '' });
    }));
}

function ringSvg(p: NonNullable<ReturnType<typeof hourRing>>): SVGSVGElement {
  const r = 26, c = 2 * Math.PI * r;
  let at = 0;
  const parts: [number, string][] = [[p.driving, 'drive'], [p.onSite, 'site'], [p.stopped, 'stop'], [p.unrecorded, 'none'], [p.ahead, 'ahead']];
  return svg('svg', { class: 'wk-ring', viewBox: '0 0 68 68', 'aria-hidden': 'true' }, ...parts.map(([hrs, k]) => {
    const len = (c * hrs) / 168;
    if (len <= 0.5) return null;
    const el = svg('circle', { cx: 34, cy: 34, r, class: `wk-ring-${k}`, 'stroke-dasharray': `${(len - 1.5).toFixed(1)} ${(c - len + 1.5).toFixed(1)}`, 'stroke-dashoffset': (-at).toFixed(1), transform: 'rotate(-90 34 34)' });
    at += len;
    return el;
  }));
}

export interface TilesDeps { week: Week; older: readonly Week[]; elapsedH: number; open(id: TileId, opener: HTMLElement): void }

export function weekTiles(d: TilesDeps): HTMLElement {
  const w = d.week;
  const ring = hourRing(w, d.elapsedH);
  const loadedPct = share(w.miles.loaded, w.miles.total ?? w.miles.loaded);
  const fuelPct = w.money.grossUsd > 0 ? share(w.fuel.burnedUsd ?? w.fuel.boughtUsd, w.money.grossUsd) : 0;
  const pic: Partial<Record<TileId, Node>> = {
    miles: h('span', { class: 'wk-tile-bar', 'aria-hidden': 'true' }, h('span', { style: { width: `${w.miles.empty === null ? 100 : loadedPct}%` } })),
    fuel: h('span', { class: 'wk-tile-bar', 'aria-hidden': 'true' }, h('span', { style: { width: `${Math.min(fuelPct, 100)}%` } })),
    perMile: bars([...d.older.slice(0, 7)].reverse().map((x) => x.rates.netPerMile).concat(w.rates.netPerMile)),
    hours: ring ? ringSvg(ring) : undefined,
  };
  return h('div', { class: 'wk-tiles2' }, ...tileTexts(w, d.elapsedH).map((t) => {
    const btn: HTMLElement = h('button', { type: 'button', class: 'wk-tile', 'data-tile': t.id, 'data-tone': t.tone, onclick: () => d.open(t.id, btn) },
      h('span', { class: 'wk-tile-head' }, h('span', { class: 'wk-tile-label' }, t.label), icon('chevronRight', 12)),
      h('span', { class: 'wk-tile-value' }, t.value),
      t.sub ? h('span', { class: 'wk-tile-sub', 'data-up': t.sub.startsWith('+') ? 'true' : null }, t.sub) : null,
      pic[t.id] ?? null,
      t.foot.length ? h('span', { class: 'wk-tile-foot' }, ...t.foot.flatMap((l, i) => (i ? [h('br'), l] : [l]))) : null);
    return btn;
  }));
}
