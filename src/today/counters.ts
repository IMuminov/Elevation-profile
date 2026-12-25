// The live numbers of the load on Today (design "Calm with a terrain line", owner 2026-12-17): the arrival time, big, at the
// top of the page with its margin against the appointment, and three quiet figures (net profit, estimated MPG, average
// speed) in the card under the weather and fuel. Built once; `set()` rewrites only their text, so redrawing 1×/s keeps
// focus and costs little.
import { formatUzs, type FxRate } from '../money/fx';
import { usdWhole } from '../money/summary';
import { h } from '../ui/dom';
import { showZone, zoneName } from '../util/placeTime';
import type { Earnings } from './earnings';
import type { TrafficEta } from './etaApi';
import { onTime } from './onTime';
import { trafficArrival } from './trafficEta';

/** US dollars, or Uzbek so'm (UZS) at the given rate. */
export type Currency = { kind: 'usd' } | { kind: 'uzs'; rate: FxRate };

export interface Counters {
  /** The three figures (net profit, estimated MPG, average speed) and the notes under them. */
  el: HTMLElement;
  /** The arrival: the time big, its margin against the appointment at the row's end, and a line under it. */
  eta: HTMLElement;
  /** "Arriving in Denver": the page puts it in a row with "Open load". */
  etaLabel: HTMLElement;
  /** `traffic`: the bot's TomTom ETA while fresh; the arrival then shows it.
   *  `dueAt`: the delivery appointment; the margin then says how much time there is to spare, or how late (onTime.ts). */
  set(e: Earnings, cur: Currency, traffic?: { eta: TrafficEta; to: string } | null, dueAt?: number | null): void;
}

/** One amount in the chosen currency: whole dollars, UZS in whole so'm (`11,329,000 UZS`). */
export const moneyIn = (usd: number, cur: Currency): string => (cur.kind === 'usd' ? usdWhole(usd) : formatUzs(usd * cur.rate.uzsPerUsd));

/** `1 $ = 12,172.12 UZS · Central Bank of Uzbekistan, 12.12.2026`. */
export function rateLine(r: FxRate): string {
  const [y, m, d] = r.date.split('-');
  const n = r.uzsPerUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `1 $ = ${n} UZS · ${r.source === 'CBU' ? 'Central Bank of Uzbekistan' : 'open.er-api.com'}, ${d}.${m}.${y}`;
}

/** Arrival time on the clock of `timeZone`, on the 24-hour clock: `15:40`, with the weekday when it is not today. */
export function etaText(at: number, now: number, timeZone: string): string {
  const d = new Date(at);
  const day = (x: number): string => new Date(x).toLocaleDateString('en-US', { timeZone });
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone });
  return day(at) === day(now) ? time : `${d.toLocaleDateString('en-US', { weekday: 'short', timeZone })} ${time}`;
}

/** One figure: its label and one number (owner, 2026-12-17: just the number, as big as the place allows). */
function figure(label: string, cls: string): { el: HTMLElement; value: HTMLElement } {
  const value = h('span', { class: `td-ct-v ${cls}`.trim(), 'data-size': 's' }, '—');
  return { el: h('div', { class: 'td-ct' }, h('span', { class: 'td-ct-l' }, label), value), value };
}

/** The number's size step: short figures fill their place; longer ones (a weekday, a sum in UZS) step down to fit. */
export const sizeOf = (text: string): 's' | 'm' | 'l' => (text.length <= 7 ? 's' : text.length <= 10 ? 'm' : 'l');

/** The line under the arrival time: against the appointment, else the miles left. */
export function arrivalNote(due: ReturnType<typeof onTime>, dueAt: number | null, milesLeft: number | null, now: number, zone: string): string {
  const dueText = dueAt === null ? '' : `${etaText(dueAt, now, zone)} ${zoneName(dueAt, zone)}`;
  if (due && dueAt !== null) return `${due.kind === 'late' ? 'after' : 'before'} the ${dueText} appointment`;
  // by the clock alone, past the appointment: when it arrives is not known, only that it is late
  if (dueAt !== null && now > dueAt) return `past the ${dueText} appointment`;
  const clock = `${zoneName(now, zone)} time`;
  return [milesLeft === null ? '' : `${Math.round(milesLeft).toLocaleString('en-US')} mi left`, clock].filter(Boolean).join(' · ');
}

/** `place`: where the load goes ("Denver"), for "Arriving in Denver"; `zone`: the clock its times are on. */
export function createCounters(place = '', zone: string = showZone(null)): Counters {
  const profit = figure('Net profit', 'td-ct-up');
  const mpg = figure('Est. MPG', '');
  const speed = figure('Avg speed', '');
  const time = h('span', { class: 'td-eta-time', 'data-size': 's' }, '—');
  const dueLine = h('span', { class: 'td-ct-due' });
  const etaNote = h('p', { class: 'td-eta-note' });
  const etaLabel = h('span', { class: 'td-eta-label' }, place ? `Arriving in ${place}` : 'Arriving');
  const eta = h('div', { class: 'td-eta', role: 'group', 'aria-label': 'Arrival' },
    h('div', { class: 'td-eta-row' }, time, dueLine),
    etaNote);
  const note = h('p', { class: 'td-ct-note', hidden: true }, 'Live tracking is off · still counting by the clock from pickup to delivery');
  const fx = h('p', { class: 'td-ct-fx', hidden: true });
  const el = h('div', { class: 'td-counters' },
    h('div', { class: 'td-ct-grid', role: 'group', 'aria-label': 'This load so far' }, profit.el, mpg.el, speed.el),
    note, fx);
  const put = (n: HTMLElement, text: string): void => { if (n.textContent !== text) n.textContent = text; };

  return {
    el, eta, etaLabel,
    set(e, cur, traffic = null, dueAt = null) {
      const $ = (usd: number): string => moneyIn(usd, cur);
      put(profit.value, e.keptUsd === null ? '—' : $(e.keptUsd));
      put(mpg.value, e.estMpg === null ? '—' : e.estMpg.toFixed(1));
      // against the appointment: the traffic arrival, else the arrival at the trip's own average speed while the
      // tracker follows the load (by the clock alone the arrival IS the appointment: nothing to compare)
      const arriveAt = traffic ? trafficArrival(traffic.eta) : e.source === 'gps' && e.avgMph !== null && e.milesLeft !== null ? e.etaAt : null;
      // past the appointment with no arrival to go by (tracking off): no time, late by at least the time since it
      const overdue = arriveAt === null && dueAt !== null && e.now > dueAt;
      const due = overdue ? onTime(e.now, dueAt) : onTime(arriveAt, dueAt);
      put(dueLine, due ? due.text : '');
      dueLine.className = `td-ct-due${due ? ` td-ct-due-${due.kind}` : ''}`;
      put(time, arriveAt !== null ? etaText(arriveAt, e.now, zone) : overdue || e.etaAt === null ? '—' : etaText(e.etaAt, e.now, zone));
      const t = traffic?.eta;
      const left = t && t.lengthM !== null ? t.lengthM / 1609.344 : e.milesLeft;
      put(etaNote, arrivalNote(overdue ? null : due, dueAt, left, e.now, zone));
      // what the arrival stands on, for a long press or a screen reader; not printed (owner: just the time)
      const detail = [traffic?.to ?? '', t ? (t.trafficDelayS >= 60 ? `traffic +${Math.round(t.trafficDelayS / 60)} min` : 'traffic clear') : '',
        left === null ? '' : `${Math.round(left)} mi left`, dueAt === null ? '' : `due ${etaText(dueAt, e.now, zone)}`].filter(Boolean).join(' · ');
      if (eta.title !== detail) eta.title = detail;
      put(speed.value, e.avgMph === null ? '—' : e.avgMph.toFixed(1));
      for (const v of [profit.value, mpg.value, speed.value, time]) { const z = sizeOf(v.textContent ?? ''); if (v.dataset.size !== z) v.dataset.size = z; }
      note.hidden = e.source !== 'clock';
      fx.hidden = cur.kind !== 'uzs';
      if (cur.kind === 'uzs') put(fx, rateLine(cur.rate));
    },
  };
}
