// Today → Fuel now: the current route's hero (fuel $, gallons, mpg, a used/to-go bar while driving), the Drive list (track
// this drive, speed vs fuel, compare routes, diagnostics), the fuel in the tank and the last fill-up (these two also
// without a route). They only lay out the existing truck
// pieces (metric tiles, speed slider, comparison, diagnostics); the page feeds them.
import { liveBadge } from '../loads/loadView';
import { h } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import type { ArrivalText, TankText } from './tankLevel';

/** "At the end of this route": the value is red when the gauge reads E before arriving or the tank is short. */
const arrivalRow = (a: ArrivalText): HTMLElement =>
  row({ title: 'At the end of this route', subtitle: a.subtitle, value: a.value, icon: 'route', ...(a.level === 'ok' ? {} : { tone: 'bad' as const }) });
import type { ComparisonPanel } from '../truck/ui/comparisonPanel';
import type { Diagnostics } from '../truck/ui/diagnostics';
import type { MetricsView } from '../truck/ui/metricsView';
import type { SpeedPanel } from '../truck/ui/speedPanel';

export interface TripCards {
  el: HTMLElement;
  /** The route is a load's (its title, and whether it is live now) or not (null). */
  setLoad(load: { title: string; live: boolean } | null): void;
  /** Money used so far and still to burn on this drive; null hides the bar. */
  setProgress(p: { usedUsd: number; leftUsd: number } | null): void;
  /** Replace the cards by the "no route" card (null shows the cards again). */
  setEmpty(text: string | null): void;
  /** "Right now" (current MPG, speed, terrain) only means something while driving; without a GPS fix it is one line. */
  setLive(on: boolean, hasFix: boolean): void;
  /** The state of "Track fuel on this drive" and its one-line trip summary; `hasTrip` shows Reset trip. */
  setTracking(on: boolean, text: string, hasTrip: boolean): void;
  /** The last fill-up row; null hides it. */
  setLastFillup(f: { place: string; when: string; total: string; gallons: string } | null): void;
  /** The fuel-in-the-tank row (src/fuel/tankLevel.ts); null hides it. */
  setTank(t: TankText | null): void;
}

const usd = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;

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

export function createTripCards(p: TripCardParts): TripCards {
  const emptyText = h('p', { role: 'status' });
  const empty = h('section', { class: 'ns-empty tk-empty', hidden: true, 'aria-label': 'No route' }, emptyText,
    h('button', { type: 'button', class: 'ns-btn ns-btn-primary', onclick: p.openMap }, 'Open the Map'));

  const title = h('h2', { class: 'fp-card-title' }, 'Current route');
  const badgeSlot = h('span', { class: 'fp-badge' });
  const bar = h('progress', { class: 'fp-bar', max: '1', value: '0', 'aria-label': 'Fuel used so far on this drive' });
  const barText = h('p', { class: 'fp-bar-text' });
  const progress = h('div', { class: 'fp-progress', hidden: true }, bar, barText);
  const tripCard = h('section', { class: 'ns-hero fp-trip-card', 'aria-label': 'This trip' },
    h('div', { class: 'fp-trip-head' }, badgeSlot, title),
    p.metrics.tile('tripCost'),
    h('div', { class: 'fp-pair' }, p.metrics.tile('totalFuel'), p.metrics.tile('tripMpg')),
    progress, p.metrics.el);
  // "Waiting for GPS" sits in the card's head and the tiles always keep their place: a rejected GPS reading (no speed,
  // a step back, a stale one) must not change the card's height, or the screen scrolled to its bottom jumps to the top
  const nowWait = h('span', { class: 'fp-now-wait', role: 'status' }, 'Waiting for GPS');
  const nowTiles = h('div', { class: 'fp-now-tiles' },
    h('div', { class: 'fp-pair' }, p.metrics.tile('currentMpg'), p.metrics.tile('currentSpeed')),
    p.metrics.tile('terrainImpact'));
  const nowCard = h('section', { class: 'ns-hero fp-now-card', 'aria-label': 'Right now', hidden: true },
    h('div', { class: 'fp-now-head' }, h('h2', { class: 'fp-card-title' }, 'Right now'), nowWait), nowTiles);

  const track = row({ title: 'Track fuel on this drive', subtitle: 'No trip tracked yet', toggle: { checked: false, onChange: p.setTracking } });
  const reset = row({ title: 'Reset trip', onClick: p.resetTrip });
  reset.hidden = true;
  const speedRow = row({ title: 'Speed vs fuel', subtitle: 'See what a different cruising speed costs', icon: 'gauge', onClick: () => p.push('Speed vs fuel', p.speed.el) });
  const compareRow = row({ title: 'Compare routes', subtitle: 'Fuel and time for each route', icon: 'route', onClick: () => p.push('Compare routes', p.compare.el) });
  const diagRow = p.debug ? row({ title: 'Diagnostics', subtitle: 'What the estimator sees', icon: 'layers', onClick: () => p.push('Diagnostics', p.diag.el) }) : null;
  const drive = rowGroup([track, reset, speedRow, compareRow, diagRow].filter((r): r is HTMLElement => r !== null), { heading: 'Drive' });
  const todaySlot = h('div', { class: 'fp-today', hidden: true });

  const cards = h('div', { class: 'fp-cards' }, tripCard, nowCard, drive);
  let lastFill: { place: string; when: string; total: string; gallons: string } | null = null;
  let tank: TankText | null = null;
  let drawn = '';
  const drawToday = (): void => {
    const key = JSON.stringify([lastFill, tank]);
    if (key === drawn) return;
    drawn = key;
    const rows = [
      tank ? row({ title: 'Fuel in the tank', subtitle: tank.subtitle, value: tank.value, valueSub: tank.valueSub, icon: 'fuelPump' }) : null,
      tank?.arrival ? arrivalRow(tank.arrival) : null,
      lastFill ? row({ title: 'Last fill-up', subtitle: `${lastFill.place} · ${lastFill.when}`, value: lastFill.total, valueSub: lastFill.gallons, onClick: p.openFillups }) : null,
    ].filter((r): r is HTMLElement => r !== null);
    todaySlot.hidden = rows.length === 0;
    todaySlot.replaceChildren(...(rows.length ? [rowGroup(rows, { heading: 'Today' })] : []));
  };
  // the tank and the last fill-up show with or without a route on the map
  const el = h('div', { class: 'fp-trip' }, empty, cards, todaySlot);

  return {
    el,
    setLoad(load) {
      title.textContent = load ? load.title : 'Current route';
      badgeSlot.replaceChildren(...(load?.live ? [liveBadge()] : []));
    },
    setProgress(pr) {
      progress.hidden = pr === null;
      if (!pr) return;
      const total = pr.usedUsd + pr.leftUsd;
      bar.value = total > 0 ? Math.min(1, pr.usedUsd / total) : 0;
      barText.textContent = `Used so far ${usd(pr.usedUsd)} · Left ${usd(pr.leftUsd)}`;
    },
    setLive(on, hasFix) {
      nowCard.hidden = !on;
      nowWait.hidden = hasFix;
      nowTiles.dataset.waiting = String(!hasFix);
    },
    setEmpty(text) {
      empty.hidden = text === null;
      cards.hidden = text !== null;
      if (text !== null) emptyText.textContent = text;
    },
    setTracking(on, text, hasTrip) {
      track.setAttribute('aria-checked', String(on));
      const sub = track.querySelector('.ns-row-sub');
      if (sub) sub.textContent = text;
      reset.hidden = !hasTrip;
    },
    setLastFillup(f) {
      lastFill = f;
      drawToday();
    },
    setTank(t) {
      if (JSON.stringify(t) === JSON.stringify(tank)) return;
      tank = t;
      drawToday();
    },
  };
}
