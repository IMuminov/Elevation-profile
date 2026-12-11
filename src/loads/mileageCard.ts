// The Mileage log card at the top of the Loads page: miles driven since the rental pickup, the loads' loaded miles,
// and what is left (deadhead + personal). Opens to add a reading, see each reading and the loads counted.
// Built once per page: the page's redraws call update(), which leaves the form (and anything being typed) alone.
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import type { Load } from './api';
import { routeTitle } from './format';
import { addReading, mileageHistory, parseMilesText, removeReading, type MileageStore } from './mileage';
import { localDate } from './weeks';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const md = (iso: string): string => { const [, m, d] = iso.split('-').map(Number) as [number, number, number]; return `${MONTHS[m - 1]} ${d}`; };
/** One decimal when the number has one: readings are typed to the tenth. */
const mi = (n: number, tenths = false): string =>
  `${n.toLocaleString('en-US', { minimumFractionDigits: tenths && n % 1 ? 1 : 0, maximumFractionDigits: tenths ? 1 : 0 })} mi`;
const pct = (part: number, whole: number): string => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '');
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
    body.hidden = !open;
    ctx.onToggle(open);
  });

  // ---- add a reading (built once) ----
  const date = h('input', { type: 'date', id: 'mileage-date', class: 'fin-date' }) as HTMLInputElement;
  const milesIn = h('input', { type: 'text', id: 'mileage-miles', inputmode: 'decimal', autocomplete: 'off', placeholder: 'e.g. 6246.9', class: 'fin-search mileage-miles' }) as HTMLInputElement;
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
  body.append(form, h('h3', { class: 'fin-day' }, 'Readings'), readings, detail,
    h('p', { class: 'fin-hint' }, 'Loaded miles are each load’s loaded miles from its message. Saved on this device.'));

  function render(): void {
    const log = ctx.store.get();
    const hist = mileageHistory(log, loads);
    const last = hist[0];
    caption.textContent = `Mileage log · since ${md(log.start.date)}${log.start.place ? ` · ${log.start.place}` : ''}`;
    const today = localDate(now);
    date.min = log.start.date;
    date.max = today;
    if (!date.value) date.value = today;

    summary.replaceChildren(...some(last ? [
      h('p', { class: 'week-gross' }, h('strong', null, mi(last.driven, true)), h('span', null, ` driven · as of ${md(last.reading.date)}`)),
      h('p', { class: 'week-fuel mileage-split' },
        h('span', null, 'loaded ', h('strong', null, mi(last.loaded)), ` ${pct(last.loaded, last.driven)}`),
        h('span', null, 'deadhead + personal ', h('strong', { class: last.other < 0 ? 'mileage-neg' : '' }, mi(last.other)), ` ${pct(last.other, last.driven)}`)),
      last.other < 0 ? h('p', { class: 'week-warn' }, 'The loads list more miles than the truck drove: check the reading or the loads’ miles.') : null,
    ] : [h('p', { class: 'week-line' }, 'No reading yet. Add the miles driven since pickup.')]));

    readings.replaceChildren(...(hist.length ? hist.map((s) => h('div', { class: 'mileage-row' },
      h('span', { class: 'fin-row-main' },
        h('span', { class: 'fin-row-title' }, `${md(s.reading.date)} · ${mi(s.driven, true)}`),
        h('span', { class: 'fin-row-sub' }, `loaded ${mi(s.loaded)} (${s.counted.length} load${s.counted.length === 1 ? '' : 's'}) · deadhead + personal ${mi(s.other)}`),
        s.sincePrev ? h('span', { class: 'fin-row-sub' }, `since the reading before: ${mi(s.sincePrev.driven, true)} driven, ${mi(s.sincePrev.loaded)} loaded, ${mi(s.sincePrev.other)} other`) : null),
      h('button', { type: 'button', class: 'fin-btn', 'aria-label': `Delete the ${md(s.reading.date)} reading`, onclick: () => {
        if (window.confirm(`Delete the ${md(s.reading.date)} reading (${mi(s.driven, true)})?`)) ctx.store.set(removeReading(ctx.store.get(), s.reading.id));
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

  ctx.store.subscribe(render);
  render();
  const el = h('section', { class: 'mileage-card', 'aria-labelledby': 'mileage-cap' },
    h('div', { class: 'week-head' }, h('div', { class: 'week-sum' }, caption, summary), toggle), body);
  return { el, update(next, at) { loads = next; now = at; render(); } };
}
