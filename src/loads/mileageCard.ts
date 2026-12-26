// The Mileage log card on Money → Month: miles driven since the rental pickup, the loads' loaded miles,
// and what is left (deadhead + personal). Opens to add a reading, see each reading and the loads counted.
// Built once per page: the page's redraws call update(), which leaves the form (and anything being typed) alone.
import { MILEAGE } from '../config';
import { localUndo } from '../ui/undo';
import { confirmAction } from '../ui/confirm';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { reveal } from '../ui/motion';
import { barShares } from '../ui/nativeLogic';
import type { Load } from './api';
import { routeTitle } from './format';
import { addReading, mileageHistory, parseMilesText, removeReading, type MileageStore } from './mileage';
import { truckEventsView } from './truckEventsView';
import { localDate } from './weeks';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const md = (iso: string): string => { const [, m, d] = iso.split('-').map(Number) as [number, number, number]; return `${MONTHS[m - 1]} ${d}`; };
/** One decimal when the number has one: readings are typed to the tenth. */
const mi = (n: number, tenths = false): string =>
  `${n.toLocaleString('en-US', { minimumFractionDigits: tenths && n % 1 ? 1 : 0, maximumFractionDigits: tenths ? 1 : 0 })} mi`;
const pct = (part: number, whole: number): string => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '');
/** The thin two-part bar over the split: loaded miles, then the rest (a negative rest draws nothing). */
function splitBar(loaded: number, other: number): HTMLElement {
  const [a = 0, b = 0] = barShares([loaded, other]);
  return h('div', { class: 'mileage-bar', 'aria-hidden': 'true' },
    a > 0 ? h('span', { class: 'mileage-bar-loaded', style: { width: `${a}%` } }) : null,
    b > 0 ? h('span', { class: 'mileage-bar-other', style: { width: `${b}%` } }) : null);
}
/** One labelled number of the split: a key swatch, the label, the miles in bold, the share. */
const splitItem = (kind: 'loaded' | 'other', label: string, miles: string, share: string, neg = false): HTMLElement =>
  h('li', null, h('span', { class: `mileage-key mileage-bar-${kind}`, 'aria-hidden': 'true' }), `${label} `,
    h('strong', { class: neg ? 'mileage-neg' : '' }, miles), share ? h('span', { class: 'mileage-pct' }, ` · ${share}`) : null);
const some = (xs: (HTMLElement | null)[]): HTMLElement[] => xs.filter((x): x is HTMLElement => x !== null);

export interface MileageCardCtx {
  store: MileageStore;
  isOpen: boolean;
  onToggle(open: boolean): void;
}
export interface MileageCard { el: HTMLElement; update(loads: readonly Load[], now: number): void }

export function createMileageCard(ctx: MileageCardCtx): MileageCard {
  let loads: readonly Load[] = [];
  let now = Date.now();
  const caption = h('h2', { class: 'week-caption', id: 'mileage-cap' });
  const summary = h('div', { class: 'mileage-summary' });
  const body = h('div', { class: 'mileage-body', id: 'mileage-body', hidden: !ctx.isOpen });
  const toggle = h('button', { type: 'button', class: 'fin-btn week-toggle', 'aria-controls': body.id });
  const setToggle = (open: boolean): void => {
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', `${open ? 'Hide' : 'Show'} the mileage log`);
    toggle.replaceChildren(icon(open ? 'chevronUp' : 'chevronDown', 22));
  };
  setToggle(ctx.isOpen);
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    setToggle(open);
    reveal(body, open);
    ctx.onToggle(open);
  });

  // ---- add a reading (built once) ----
  const date = h('input', { type: 'date', id: 'mileage-date', class: 'fin-date' }) as HTMLInputElement;
  const milesIn = h('input', { type: 'text', id: 'mileage-miles', inputmode: 'decimal', autocomplete: 'off', placeholder: 'e.g. 5432.1', class: 'fin-search mileage-miles' }) as HTMLInputElement;
  const err = h('p', { class: 'loads-note', role: 'alert', hidden: true });
  const form = h('form', { class: 'mileage-form' },
    h('label', { for: 'mileage-miles' }, 'Miles since pickup'), milesIn,
    h('label', { for: 'mileage-date' }, 'Date'), date,
    h('button', { type: 'submit', class: 'fin-btn fin-primary' }, 'Save reading'), err);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fail = (text: string): void => { err.textContent = text; err.hidden = false; };
    const m = parseMilesText(milesIn.value);
    if (!m.ok) return fail(m.error);
    const r = addReading(ctx.store.get(), { id: `r-${Date.now().toString(36)}`, date: date.value, miles: m.value });
    if (!r.ok) return fail(r.error);
    err.hidden = true;
    milesIn.value = '';
    ctx.store.set(r.log);
  });
  const readings = h('div', { class: 'mileage-readings' });
  const detail = h('div', { class: 'mileage-detail' });
  const truck = truckEventsView(ctx.store);
  body.append(form, h('h3', { class: 'fin-day' }, 'Readings'), readings, detail,
    h('p', { class: 'fin-hint' }, 'Loaded miles are each load’s loaded miles from its message. Kept on the bot with your other data.'), truck.el);

  function render(): void {
    const log = ctx.store.get();
    const hist = mileageHistory(log, loads);
    const last = hist[0];
    caption.textContent = log.start.date === MILEAGE.noStart ? 'Mileage log' : `Mileage log · since ${md(log.start.date)}${log.start.place ? ` · ${log.start.place}` : ''}`;
    const today = localDate(now);
    date.min = log.start.date;
    date.max = today;
    if (!date.value) date.value = today;

    summary.replaceChildren(...some(last ? [
      h('p', { class: 'week-gross' }, h('strong', null, mi(last.driven, true)), h('span', null, ` driven · as of ${md(last.reading.date)}`)),
      splitBar(last.loaded, last.other),
      h('ul', { class: 'mileage-split' },
        splitItem('loaded', 'Loaded', mi(last.loaded), pct(last.loaded, last.driven)),
        splitItem('other', 'Deadhead + personal', mi(last.other), pct(last.other, last.driven), last.other < 0)),
      last.other < 0 ? h('p', { class: 'week-warn' }, 'The loads list more miles than the truck drove: check the reading or the loads’ miles.') : null,
    ] : [h('p', { class: 'week-line' }, 'No reading yet. Add the miles driven since pickup.')]));

    readings.replaceChildren(...(hist.length ? hist.map((s) => h('div', { class: 'mileage-row' },
      h('span', { class: 'fin-row-main' },
        h('span', { class: 'fin-row-title' }, `${md(s.reading.date)} · ${mi(s.driven, true)}`),
        s.driven !== s.reading.miles ? h('span', { class: 'fin-row-sub' }, `dash ${mi(s.reading.miles, true)}, corrected to the mileposts`) : null,
        h('span', { class: 'fin-row-sub' }, `loaded ${mi(s.loaded)} (${s.counted.length} load${s.counted.length === 1 ? '' : 's'}) · deadhead + personal ${mi(s.other)}`),
        s.sincePrev ? h('span', { class: 'fin-row-sub' }, `since the reading before: ${mi(s.sincePrev.driven, true)} driven, ${mi(s.sincePrev.loaded)} loaded, ${mi(s.sincePrev.other)} other`) : null),
      h('button', { type: 'button', class: 'fin-btn', 'aria-label': `Delete the ${md(s.reading.date)} reading`, onclick: (ev: MouseEvent) => {
        confirmAction({
          title: 'Delete this reading?', message: `The ${md(s.reading.date)} reading (${mi(s.reading.miles, true)}) is removed. You can undo it for a few seconds.`,
          confirmLabel: 'Delete reading', danger: true, opener: ev.currentTarget as HTMLElement,
          onConfirm: () => { const before = ctx.store.get(); ctx.store.set(removeReading(before, s.reading.id)); localUndo('Reading deleted', 'Reading kept', () => ctx.store.set(before)); },
        });
      } }, 'Delete'))) : [h('p', { class: 'fin-hint' }, 'No readings.')]));

    detail.replaceChildren(...some(last ? [
      h('h3', { class: 'fin-day' }, `Loads counted for ${md(last.reading.date)}`),
      last.counted.length
        ? h('ul', { class: 'mileage-loads' }, last.counted.map((c) => h('li', null, h('span', null, routeTitle(c.load)), h('strong', null, mi(c.loaded)))))
        : h('p', { class: 'fin-hint' }, 'No load picked up since the start date has been delivered by this date.'),
      last.listedDeadhead !== null
        ? h('p', { class: 'fin-hint' }, `The load board listed ${mi(last.listedDeadhead)} of deadhead to these pickups, which leaves about ${mi(Math.max(0, last.other - last.listedDeadhead))} of personal driving or deadhead it did not list (the first run from ${log.start.place || 'pickup'} is in there).`)
        : null,
      last.noMiles ? h('p', { class: 'week-warn' }, `${last.noMiles} counted load${last.noMiles === 1 ? ' has' : 's have'} no miles in the message.`) : null,
      last.inProgress.length ? h('p', { class: 'fin-hint' }, `Not counted yet (delivery after ${md(last.reading.date)}): ${last.inProgress.map((l) => routeTitle(l)).join('; ')}.`) : null,
    ] : []));
  }

  ctx.store.subscribe(() => { render(); truck.render(); });
  render();
  const el = h('section', { class: 'mileage-card', 'aria-labelledby': 'mileage-cap' },
    h('div', { class: 'week-head' }, h('div', { class: 'week-sum' }, caption, summary), toggle), body);
  return { el, update(next, at) { loads = next; now = at; render(); } };
}
