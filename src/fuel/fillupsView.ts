// The Fuel page's "Fill-ups" view: diesel fill-ups logged in the bot, newest first. Totals as three tiles, then one
// row per fill-up (when, where, total, gallons); tapping a row shows the price, odometer, receipt and the Maps link.
import { savedLabel } from '../loads/format';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { detailLine, fillupTotals, mapsUrl, placeText, pricePerGal, receiptLine, usd, whenLabel, type Fillup } from './fillups';

export interface FillupsInput {
  fillups: readonly Fillup[];
  now: Date;
  /** When the bot was last read successfully (ISO), or null. */
  syncedAt: string | null;
  /** Whether the bot answered the latest try: null while that is not known yet. */
  botReached: boolean | null;
  /** The login screen lives on Loads: say so when there is nothing to show. */
  loggedIn: boolean;
  openLoads(): void;
  /** Which rows are open (kept by the page across renders). */
  open?: Set<string>;
}

const title = (text: string) => h('h2', { class: 'fp-card-title' }, text);
const gal = (n: number): string => `${(Math.round(n * 10) / 10).toLocaleString('en-US')} gal`;

/** The Fill-ups card. The returned element is replaced on every render. */
export function renderFillups(inp: FillupsInput): HTMLElement {
  const offline = inp.loggedIn && inp.botReached === false;
  if (!inp.fillups.length) {
    if (!inp.loggedIn) {
      return h('section', { class: 'fp-card fp-empty', 'aria-label': 'Fill-ups' },
        h('p', null, 'Log in on the Loads page to see your fill-ups.'),
        h('button', { type: 'button', class: 'fin-btn', onclick: inp.openLoads }, 'Open Loads'));
    }
    return h('section', { class: 'fp-card fp-empty', 'aria-label': 'Fill-ups' }, title('Fill-ups'),
      h('p', null, offline ? 'The bot could not be reached, and no fill-ups are saved on this device yet.' : 'No fill-ups yet. Tap ⛽ Fill up in your bot to add one.'));
  }
  const synced = savedLabel(inp.syncedAt ?? undefined);
  const note = !inp.loggedIn ? 'Saved on this device. Log in on the Loads page to check for new ones.'
    : offline ? `The bot could not be reached: these are the fill-ups saved on this device${synced ? ` (last synced ${synced})` : ''}.`
      : synced ? `Saved on this device · last synced ${synced}` : '';
  const t = fillupTotals(inp.fillups);
  const tile = (label: string, value: string, sub = '') =>
    h('div', { class: 'stat-box' }, h('span', { class: 'pane-stat-label' }, label), h('strong', null, value), sub ? h('small', null, sub) : null);
  const totals = h('div', { class: 'stat-boxes fp-fill-totals', 'aria-label': `${t.count} fill-up${t.count === 1 ? '' : 's'}` },
    tile('Spent', usd(t.spendUsd), `${t.count} fill-up${t.count === 1 ? '' : 's'}`),
    tile('Diesel', `${Math.round(t.gallons).toLocaleString('en-US')} gal`),
    tile('Average', t.avgPrice !== null ? `${pricePerGal(t.avgPrice)}` : '—', t.avgPrice !== null ? 'per gal' : ''),
    t.savedUsd > 0 ? tile('Saved', usd(t.savedUsd), 'vs pump price') : null);

  const row = (f: Fillup): HTMLElement => {
    const url = mapsUrl(f.location);
    const place = placeText(f.location);
    const isOpen = inp.open?.has(f.id) ?? false;
    const bodyId = `fillup-${f.id}`;
    const receipt = receiptLine(f);
    const body = h('div', { class: 'fillup-body', id: bodyId, hidden: !isOpen },
      h('p', null, detailLine(f)),
      receipt ? h('p', null, receipt) : null,
      url ? h('a', { class: 'fillup-where', href: url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `${place}, open in Google Maps` }, icon('pin', 18), 'Open in Maps') : null);
    const bar = h('button', { type: 'button', class: 'load-bar fuel-row', 'aria-expanded': String(isOpen), 'aria-controls': bodyId },
      h('span', { class: 'load-main' },
        h('span', { class: 'load-route' }, whenLabel(f, inp.now)),
        h('span', { class: 'load-times fillup-place' }, icon('pin', 14), place)),
      h('span', { class: 'load-side' }, h('strong', { class: 'load-rate' }, usd(f.totalUsd)), h('span', { class: 'load-rpm' }, gal(f.gallons))));
    bar.addEventListener('click', () => {
      const on = bar.getAttribute('aria-expanded') !== 'true';
      bar.setAttribute('aria-expanded', String(on));
      body.hidden = !on;
      if (on) inp.open?.add(f.id); else inp.open?.delete(f.id);
    });
    return h('article', { class: 'load-item fuel-load fillup', 'aria-label': `Fill-up ${whenLabel(f, inp.now)}` }, bar, body);
  };
  return h('section', { class: 'fp-card', 'aria-label': 'Fill-ups' }, title('Fill-ups'), totals,
    h('div', { class: 'fp-weeks-list fp-fill-list' }, inp.fillups.map(row)),
    note ? h('p', { class: `fin-hint fp-sync${offline ? ' fp-offline' : ''}`, role: offline ? 'status' : null }, note) : null);
}
