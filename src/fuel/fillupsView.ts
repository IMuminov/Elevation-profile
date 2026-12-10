// The Fuel page's "Fill-ups" view: diesel fill-ups logged in the bot, newest first.
import { h } from '../ui/dom';
import { detailLine, fillupTotals, mapsUrl, placeText, usd, whenLabel, type Fillup } from './fillups';

export interface FillupsInput {
  fillups: readonly Fillup[];
  now: Date;
  /** The login screen lives on Loads: say so when there is nothing to show. */
  loggedIn: boolean;
  openLoads(): void;
}

const title = (text: string) => h('h2', { class: 'fp-card-title' }, text);

/** The Fill-ups card. The returned element is replaced on every render. */
export function renderFillups(inp: FillupsInput): HTMLElement {
  if (!inp.loggedIn) {
    return h('section', { class: 'fp-card fp-empty', 'aria-label': 'Fill-ups' },
      h('p', null, 'Log in on the Loads page to see your fill-ups.'),
      h('button', { type: 'button', class: 'fin-btn', onclick: inp.openLoads }, 'Open Loads'));
  }
  if (!inp.fillups.length) {
    return h('section', { class: 'fp-card fp-empty', 'aria-label': 'Fill-ups' }, title('Fill-ups'),
      h('p', null, 'No fill-ups yet. Tap ⛽ Fill up in your bot to add one.'));
  }
  const t = fillupTotals(inp.fillups);
  const summary = [`${t.count} fill-up${t.count === 1 ? '' : 's'}`, `${Math.round(t.gallons).toLocaleString('en-US')} gal`, usd(t.spendUsd), ...(t.avgPrice !== null ? [`avg $${t.avgPrice.toFixed(3)}/gal`] : [])].join(' · ');
  const row = (f: Fillup): HTMLElement => {
    const url = mapsUrl(f.location);
    const place = placeText(f.location);
    return h('article', { class: 'load-item fuel-load fillup', 'aria-label': `Fill-up ${whenLabel(f, inp.now)}` },
      h('div', { class: 'load-bar fuel-row' },
        h('span', { class: 'load-main' },
          h('span', { class: 'load-route' }, whenLabel(f, inp.now)),
          h('span', { class: 'load-times' }, detailLine(f)),
          url
            ? h('a', { class: 'fillup-where', href: url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `${place}, open in Google Maps` }, `📍 ${place}`)
            : h('span', { class: 'load-times' }, `📍 ${place}`)),
        h('strong', { class: 'load-rate' }, usd(f.totalUsd))));
  };
  return h('section', { class: 'fp-card', 'aria-label': 'Fill-ups' }, title('Fill-ups'), h('p', { class: 'fin-hint' }, summary),
    h('div', { class: 'fp-weeks-list' }, inp.fillups.map(row)));
}
