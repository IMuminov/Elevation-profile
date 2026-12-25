// The price and MPG cards of the Fill-ups page (owner's choice E "Two lines, one finger", 2026-12-23): both graphs run
// over the same dates and share one cursor; the big figures are the fill-up under it.
import { LOG_UI } from '../config';
import { cursorChart, type CursorChart } from '../chart/cursorChart';
import { linearScale } from '../chart/scale';
import { placeText, pricePerGal, wallClock, whenLabel, type Fillup } from '../fuel/fillups';
import { timeAxis, type FillupTrends, type TrendChange, type TrendPoint } from '../fuel/fillupTrends';
import { h } from '../ui/dom';

const mpgText = (v: number): string => v.toFixed(1);
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dayText = (p: TrendPoint, now: Date): string => `${WEEKDAYS[new Date(p.ts).getDay()]}, ${whenLabel({ when: (wallClock(p.fillup) ?? '').slice(0, 10), whenIsNow: false }, now)}`;

/** "↓ 11¢ a gallon": the arrow says the way, the colour whether that is good; words for a screen reader. */
export function changeChip(c: TrendChange | null, kind: 'price' | 'mpg'): HTMLElement | null {
  if (!c) return null;
  const size = kind === 'price' ? Math.round(Math.abs(c.change) * 100) : Math.round(Math.abs(c.change) * 10) / 10;
  const up = c.change > 0;
  if (size === 0) return h('span', { class: 'lg-chip' }, 'No change');
  const amount = kind === 'price' ? `${size}¢ a gallon` : `${size.toFixed(1)} mpg`;
  return h('span', { class: 'lg-chip', 'data-good': String(kind === 'price' ? !up : up) }, h('span', { 'aria-hidden': 'true' }, up ? '↑ ' : '↓ '), h('span', { class: 'sr-only' }, up ? 'Up ' : 'Down '), amount);
}

/** `selected`: the fill-up the cursor is on (null or gone: the newest); `onSelect` is told when it moves. */
export function trendCards(t: FillupTrends, now: Date, selected: string | null, onSelect: (f: Fillup, newest: boolean) => void): HTMLElement {
  const pts = t.points, last = pts.length - 1;
  const t0 = pts[0]!.ts, t1 = pts[last]!.ts;
  // one fill-up alone sits at the right end, where the newest always is
  const x = t1 > t0 ? linearScale([t0, t1], [LOG_UI.plotLeftPct, LOG_UI.plotRightPct]) : (): number => LOG_UI.plotRightPct;
  const axis = timeAxis(t0, t1, x);
  const place = h('strong', { class: 'lg-place' }), day = h('span', null);
  const price = h('span', { class: 'lg-big' }), mpg = h('span', { class: 'lg-big' });
  const mpgSub = h('span', { class: 'lg-unit' });
  const charts: CursorChart[] = [];
  const show = (i: number): void => {
    const p = pts[i]!;
    place.textContent = placeText(p.fillup.location);
    day.textContent = dayText(p, now);
    price.textContent = pricePerGal(p.price);
    mpg.textContent = p.mpg === null ? '—' : mpgText(p.mpg);
    mpgSub.textContent = p.mpg === null ? p.mpgNote! : p.unusual ? 'miles a gallon · looks unusual' : 'miles a gallon';
    for (const c of charts) c.set(i);
  };
  const onMove = (i: number): void => { show(i); onSelect(pts[i]!.fillup, i === last); };
  const said = (p: TrendPoint, value: string): string => `${dayText(p, now)}, ${placeText(p.fillup.location)}: ${value}`;
  const priceChart = cursorChart({
    label: 'Price you paid, by fill-up', axis, x, minSpan: LOG_UI.minSpanUsd, format: pricePerGal, onMove,
    points: pts.map((p) => ({ ts: p.ts, y: p.price, trend: p.priceTrend, text: said(p, `${pricePerGal(p.price)} a gallon`) })),
  });
  charts.push(priceChart);
  const hasMpg = pts.some((p) => p.mpg !== null);
  if (hasMpg) {
    charts.push(cursorChart({
      label: 'MPG, by fill-up', axis, x, minSpan: LOG_UI.minSpanMpg, format: mpgText, onMove,
      points: pts.map((p) => ({ ts: p.ts, y: p.mpg, trend: p.mpgTrend, odd: p.unusual, text: said(p, p.mpg === null ? p.mpgNote! : `${mpgText(p.mpg)} miles a gallon${p.unusual ? `. ${p.mpgNote}` : ''}`) })),
    }));
  }
  const card = (key: string, title: string, chip: HTMLElement | null, ...body: (HTMLElement | null)[]): HTMLElement =>
    h('section', { class: 'lg-card', 'data-card': key, 'aria-label': title }, h('div', { class: 'lg-card-top' }, h('h2', null, title), chip), ...body);
  const found = pts.findIndex((p) => p.fillup.id === selected);
  show(found < 0 ? last : found);
  const odd = pts.some((p) => p.unusual);
  return h('div', { class: 'lg-trends' },
    h('div', { class: 'lg-at' }, place, day),
    card('price', 'Price you paid', changeChip(t.priceChange, 'price'), h('div', { class: 'lg-figure' }, price, h('span', { class: 'lg-unit' }, 'a gallon')), priceChart.el),
    card('mpg', 'MPG', changeChip(t.mpgChange, 'mpg'), ...(hasMpg ? [h('div', { class: 'lg-figure' }, mpg, mpgSub), charts[1]!.el]
      : [h('p', { class: 'lg-none' }, 'Two fill-ups in a row, the later one with its trip miles, are needed to work out your MPG.')])),
    h('p', { class: 'lg-note' }, note(t, odd, hasMpg)));
}

function note(t: FillupTrends, odd: boolean, hasMpg: boolean): string {
  const p = t.priceChange, m = t.mpgChange;
  const same = !p || !m || p.count === m.count;
  const arrows = !p && !m ? '' : same ? ` Arrows compare your last ${(p ?? m)!.count} fill-ups with the ${(p ?? m)!.count} before.` : ' Arrows compare your newest fill-ups with as many before them.';
  return `Dots are fill-ups, the line is the trend.${arrows}${odd ? ' A hollow dot looks unusual (a partial or missing fill-up?) and is left out of the trend.' : ''} Drag along ${hasMpg ? 'either' : 'the'} graph.`;
}
