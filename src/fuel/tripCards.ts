// Today → Fuel now, design A "Gauge" (owner, 2026-12-18), most important first:
// 1. the tank: the gallons big, the miles until the gauge reads E, an E–F gauge with where the needle will be at the end
//    of the route, and whether a stop is needed (src/fuel/tankHero.ts);
// 2. this load's fuel: the dark card of Today's Planned fuel (cost big, gallons and MPG, used / to go while driving);
// 3. Right now (MPG, speed, terrain), always the same height so the screen never jumps while GPS readings come and go;
// 4. Speed vs fuel and Compare routes as Today's pills; 5. one rows card (track this drive, last fill-up); 6. the fine print.
// They lay out the existing truck pieces (metric tiles, speed slider, comparison, diagnostics); the page feeds them.
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { row } from '../ui/listRow';
import type { TankHero } from './tankHero';
import type { ComparisonPanel } from '../truck/ui/comparisonPanel';
import type { Diagnostics } from '../truck/ui/diagnostics';
import type { MetricsView } from '../truck/ui/metricsView';
import type { SpeedPanel } from '../truck/ui/speedPanel';

export interface TripCards {
  el: HTMLElement;
  /** The fine print at the bottom: the page puts what the plan stands on here. */
  foot: HTMLElement;
  /** The route is a load's (its title) or not (null). */
  setLoad(load: { title: string; live: boolean } | null): void;
  /** Money used so far and still to burn on this drive; null hides the bar. */
  setProgress(p: { usedUsd: number; leftUsd: number } | null): void;
  /** Replace the route's cards by the "no route" card (null shows the cards again). The tank stays. */
  setEmpty(text: string | null): void;
  /** "Right now" (current MPG, speed, terrain) only means something while driving; without a GPS fix it waits, dimmed. */
  setLive(on: boolean, hasFix: boolean): void;
  /** The state of "Track fuel on this drive" and its one-line trip summary; `hasTrip` shows Reset trip. */
  setTracking(on: boolean, text: string, hasTrip: boolean): void;
  /** The last fill-up row; null hides it. */
  setLastFillup(f: { place: string; when: string; total: string; gallons: string } | null): void;
  /** The tank at the top; `fullAt`: when it was last filled to the click (null: never). */
  setTank(t: TankHero, fullAt: number | null): void;
}

const usd = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;
const filledText = (ts: number): string =>
  `filled ${new Date(ts).toLocaleString('en-US', { weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false })}`;

export interface TripCardParts {
  metrics: MetricsView;
  speed: SpeedPanel;
  compare: ComparisonPanel;
  diag: Diagnostics;
  /** The Diagnostics row shows only with `?debug`. */
  debug: boolean;
  openMap(): void;
  /** Slides a screen in over the page (the page's stack). */
  push(title: string, content: Node): void;
  setTracking(on: boolean): void;
  resetTrip(): void;
  openFillups(): void;
}

/** The tank: "Fuel in the tank", the gallons big with the miles to E, the gauge and the line under it. */
function tankSection(): { el: HTMLElement; set(t: TankHero, fullAt: number | null): void } {
  const since = h('span', { class: 'fpa-since' });
  const big = h('span', { class: 'fpa-big-n' });
  const unit = h('span', { class: 'fpa-big-u' }, ' gal');
  const pill = h('span', { class: 'fpa-pill' });
  const now = h('span', { class: 'fpa-g-now' });
  const end = h('span', { class: 'fpa-g-end' });
  const gauge = h('div', { class: 'fpa-gauge', role: 'img' },
    h('div', { class: 'fpa-g-track' }, now, end, h('i', { style: { left: '25%' } }), h('i', { style: { left: '50%' } }), h('i', { style: { left: '75%' } })),
    h('div', { class: 'fpa-g-marks', 'aria-hidden': 'true' }, ...['E', '¼', '½', '¾', 'F'].map((m) => h('span', {}, m))));
  const lead = h('b', { class: 'fpa-lead' });
  const rest = h('span', { class: 'fpa-rest' });
  const basis = h('p', { class: 'fpa-basis' });
  const el = h('section', { class: 'fpa-tank', 'aria-label': 'Fuel in the tank' },
    h('div', { class: 'fpa-head' }, h('span', { class: 'fpa-cap' }, 'Fuel in the tank'), since),
    h('div', { class: 'fpa-big' }, h('span', { class: 'fpa-big-v' }, big, unit), pill),
    gauge, h('p', { class: 'fpa-line' }, lead, rest), basis);
  let drawn = '';
  return {
    el,
    set(t, fullAt) {
      const key = JSON.stringify([t, fullAt]);
      if (key === drawn) return; // the same text: the DOM is left alone (no reflow while scrolled)
      drawn = key;
      since.textContent = fullAt === null ? '' : filledText(fullAt);
      big.textContent = t.big;
      unit.hidden = t.big === '—';
      pill.hidden = t.pill === null;
      pill.textContent = t.pill?.text ?? '';
      pill.dataset.tone = t.pill?.tone ?? 'ok';
      gauge.hidden = t.nowAt === null;
      now.style.width = `${(t.nowAt ?? 0) * 100}%`;
      end.style.width = `${(t.endAt ?? 0) * 100}%`;
      end.hidden = t.endAt === null;
      gauge.dataset.tone = t.tone;
      gauge.setAttribute('aria-label', t.nowAt === null ? 'Tank gauge' : `Tank gauge: ${Math.round(t.nowAt * 100)}% now${t.endAt === null ? '' : `, ${Math.round(t.endAt * 100)}% at the end of the route`}`);
      lead.textContent = t.lead;
      lead.dataset.tone = t.tone;
      rest.textContent = t.rest;
      basis.textContent = t.basis;
      basis.hidden = t.basis === '';
    },
  };
}

export function createTripCards(p: TripCardParts): TripCards {
  const tank = tankSection();

  const emptyText = h('p', { role: 'status' });
  const empty = h('section', { class: 'ns-empty tk-empty fpa-empty', hidden: true, 'aria-label': 'No route' }, emptyText,
    h('button', { type: 'button', class: 'ns-btn ns-btn-primary', onclick: p.openMap }, 'Open the Map'));

  // this load's fuel: Today's dark Planned fuel card, with the tiles of the estimator in it
  const cap = h('span', { class: 'fpa-load-cap' }, "This route's fuel");
  const title = h('h2', { class: 'fp-card-title' });
  const fill = h('span', { class: 'fpa-burn-fill' });
  const used = h('b');
  const left = h('b');
  const progress = h('div', { class: 'fpa-progress', hidden: true },
    h('span', { class: 'fpa-burn', 'aria-hidden': 'true' }, fill),
    h('p', { class: 'fpa-burn-text' }, h('span', {}, used, ' used'), h('span', {}, left, ' to go')));
  const tripCard = h('section', { class: 'fp-trip-card fpa-load', 'aria-label': 'This trip' },
    h('div', { class: 'fpa-load-head' }, cap, title),
    h('div', { class: 'fpa-load-main' }, p.metrics.tile('tripCost'), h('div', { class: 'fpa-load-meta' }, p.metrics.tile('totalFuel'), p.metrics.tile('tripMpg'))),
    progress);

  // right now: the tiles always keep their place; "Waiting for GPS" sits in the head and the tiles dim
  const nowWait = h('span', { class: 'fp-now-wait', role: 'status' }, 'Waiting for GPS');
  const nowTiles = h('div', { class: 'fp-now-tiles' }, p.metrics.tile('currentMpg'), p.metrics.tile('currentSpeed'), p.metrics.tile('terrainImpact'));
  const nowCard = h('section', { class: 'fp-now-card fpa-now', 'aria-label': 'Right now', hidden: true },
    h('div', { class: 'fp-now-head' }, h('span', { class: 'fpa-dot', 'aria-hidden': 'true' }), h('h2', { class: 'fpa-now-title' }, 'Right now'), nowWait), nowTiles);

  const pill = (label: string, ic: 'gauge' | 'route' | 'layers', open: () => void): HTMLElement =>
    h('button', { type: 'button', class: 'fpa-pillbtn', onclick: open }, icon(ic, 18), h('span', {}, label));
  const pills = h('div', { class: 'fpa-pills' },
    pill('Speed vs fuel', 'gauge', () => p.push('Speed vs fuel', p.speed.el)),
    pill('Compare routes', 'route', () => p.push('Compare routes', p.compare.el)),
    p.debug ? pill('Diagnostics', 'layers', () => p.push('Diagnostics', p.diag.el)) : null);

  const cards = h('div', { class: 'fp-cards' }, tripCard, nowCard, pills);

  // one rows card: track this drive (with a route), the last fill-up (always)
  const track = row({ title: 'Track fuel on this drive', subtitle: 'No trip tracked yet', toggle: { checked: false, onChange: p.setTracking } });
  const reset = row({ title: 'Reset trip', onClick: p.resetTrip });
  reset.hidden = true;
  let lastRow: HTMLElement = h('div', { class: 'fpa-last', hidden: true });
  const rows = h('div', { class: 'ns-list fpa-rows' }, track, reset, lastRow);

  const foot = h('div', { class: 'fpa-foot' }, p.metrics.el);
  const el = h('div', { class: 'fp-trip fpa' }, tank.el, empty, cards, rows, foot);

  let lastFill = '';
  let hasTrip = false;
  let isEmpty = false;
  const rowsShown = (): void => {
    track.hidden = isEmpty;
    reset.hidden = isEmpty || !hasTrip;
    rows.hidden = isEmpty && lastRow.hidden;
  };

  return {
    el,
    foot,
    setLoad(load) {
      cap.textContent = load ? "This load's fuel" : "This route's fuel";
      title.textContent = load ? load.title : '';
    },
    setProgress(pr) {
      progress.hidden = pr === null;
      if (!pr) return;
      const total = pr.usedUsd + pr.leftUsd;
      fill.style.width = `${(total > 0 ? Math.min(1, pr.usedUsd / total) : 0) * 100}%`;
      used.textContent = usd(pr.usedUsd);
      left.textContent = usd(pr.leftUsd);
    },
    setLive(on, hasFix) {
      nowCard.hidden = !on;
      nowWait.hidden = hasFix;
      nowTiles.dataset.waiting = String(!hasFix);
    },
    setEmpty(text) {
      isEmpty = text !== null;
      empty.hidden = !isEmpty;
      cards.hidden = isEmpty;
      if (text !== null) emptyText.textContent = text;
      rowsShown();
    },
    setTracking(on, text, trip) {
      track.setAttribute('aria-checked', String(on));
      const sub = track.querySelector('.ns-row-sub');
      if (sub && sub.textContent !== text) sub.textContent = text;
      hasTrip = trip;
      rowsShown();
    },
    setLastFillup(f) {
      const key = JSON.stringify(f);
      if (key === lastFill) return;
      lastFill = key;
      const next = f ? row({ title: 'Last fill-up', subtitle: `${f.place} · ${f.when}`, value: f.total, valueSub: f.gallons, onClick: p.openFillups }) : h('div', { class: 'fpa-last', hidden: true });
      lastRow.replaceWith(next);
      lastRow = next;
      rowsShown();
    },
    setTank(t, fullAt) {
      tank.set(t, fullAt);
    },
  };
}
