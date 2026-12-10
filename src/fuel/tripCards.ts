// The "This trip" cards: trip cost, right now, cruising speed, and the collapsed detail. They only lay out the existing
// truck pieces (metric tiles, speed slider, comparison, diagnostics); the page feeds them.
import { liveBadge } from '../loads/loadView';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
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
  /** "Right now" (current MPG, speed, terrain) only means something while driving. */
  setLive(on: boolean): void;
}

const usd = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;

export interface TripCardParts {
  metrics: MetricsView;
  speed: SpeedPanel;
  compare: ComparisonPanel;
  diag: Diagnostics;
  tracking: HTMLElement;
  openMap(): void;
}

export function createTripCards(p: TripCardParts): TripCards {
  const emptyText = h('p', { role: 'status' });
  const empty = h('section', { class: 'fp-card tk-empty', hidden: true, 'aria-label': 'No route' }, emptyText,
    h('button', { type: 'button', class: 'fin-btn fin-primary', onclick: p.openMap }, 'Open the Map'));

  const title = h('h2', { class: 'fp-card-title' }, 'Current route');
  const badgeSlot = h('span', { class: 'fp-badge' });
  const bar = h('progress', { class: 'fp-bar', max: '1', value: '0', 'aria-label': 'Fuel used so far on this drive' });
  const barText = h('p', { class: 'fp-bar-text' });
  const progress = h('div', { class: 'fp-progress', hidden: true }, bar, barText);
  const tripCard = h('section', { class: 'fp-card fp-trip-card', 'aria-label': 'This trip' },
    h('div', { class: 'fp-trip-head' }, badgeSlot, title),
    p.metrics.tile('tripCost'),
    h('div', { class: 'fp-pair' }, p.metrics.tile('totalFuel'), p.metrics.tile('tripMpg')),
    progress);
  const nowCard = h('section', { class: 'fp-card fp-now-card', 'aria-label': 'Right now', hidden: true },
    h('h2', { class: 'fp-card-title' }, 'Right now'),
    h('div', { class: 'fp-pair' }, p.metrics.tile('currentMpg'), p.metrics.tile('currentSpeed')),
    p.metrics.tile('terrainImpact'));
  p.speed.el.classList.add('fp-card');
  // the data quality line, trip tracking, the speed comparison and diagnostics: folded under one "Details"
  const more = h('details', { class: 'fp-card fp-more' },
    h('summary', { class: 'fp-more-sum' }, h('span', null, 'Details'), icon('chevronDown', 18)),
    h('div', { class: 'fp-more-body' }, p.metrics.el, p.tracking, p.compare.el, p.diag.el));
  const cards = h('div', { class: 'fp-cards' }, tripCard, nowCard, p.speed.el, more);
  const el = h('div', { class: 'fp-trip' }, empty, cards);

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
    setLive(on) {
      nowCard.hidden = !on;
    },
    setEmpty(text) {
      empty.hidden = text === null;
      cards.hidden = text !== null;
      if (text !== null) emptyText.textContent = text;
    },
  };
}
