// The four live money tiles inside the Today live card (net profit, estimated MPG, ETA, average speed). Built once; `set()`
// rewrites only their text, so redrawing 1×/s keeps focus and costs little.
import { formatUzs, type FxRate } from '../money/fx';
import { usdWhole } from '../money/summary';
import { h } from '../ui/dom';
import type { Earnings } from './earnings';
import type { TrafficEta } from './etaApi';
import { onTime } from './onTime';
import { trafficArrival } from './trafficEta';

/** US dollars, or Uzbek so'm (UZS) at the given rate. */
export type Currency = { kind: 'usd' } | { kind: 'uzs'; rate: FxRate };

export interface Counters {
  el: HTMLElement;
  /** `traffic`: the bot's TomTom ETA while fresh; the ETA tile then shows it, with the average-speed ETA under it.
   *  `dueAt`: the delivery appointment; the tile then says how much time there is to spare, or how late (onTime.ts). */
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

/** Arrival time in the device's local time on the 24-hour clock: `15:40`, with the weekday when it is not today. */
export function etaText(at: number, now: number): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
  return d.toDateString() === new Date(now).toDateString() ? time : `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${time}`;
}

/** One tile: its label and one big number (owner, 2026-12-17: just the number, as big as the tile allows). */
function counterTile(label: string, cls: string): { el: HTMLElement; value: HTMLElement } {
  const value = h('span', { class: `td-ct-v ${cls}`.trim(), 'data-size': 's' }, '—');
  return { el: h('div', { class: 'td-ct' }, h('span', { class: 'td-ct-l' }, label), value), value };
}

/** The number's size step: short figures fill the tile; longer ones (a weekday, a sum in UZS) step down to fit. */
export const sizeOf = (text: string): 's' | 'm' | 'l' => (text.length <= 7 ? 's' : text.length <= 10 ? 'm' : 'l');

export function createCounters(): Counters {
  const profit = counterTile('Net profit', 'td-ct-up');
  const mpg = counterTile('Est. MPG', '');
  const eta = counterTile('ETA', '');
  const dueLine = h('span', { class: 'td-ct-due' });
  eta.el.append(dueLine);
  const speed = counterTile('Avg speed', '');
  const note = h('p', { class: 'td-ct-note', hidden: true }, 'Live tracking is off · still counting by the clock from pickup to delivery');
  const fx = h('p', { class: 'td-ct-fx', hidden: true });
  const el = h('div', { class: 'td-counters' },
    h('div', { class: 'td-ct-grid', role: 'group', 'aria-label': 'This load so far' }, profit.el, mpg.el, eta.el, speed.el),
    note, fx);
  const put = (n: HTMLElement, text: string): void => { if (n.textContent !== text) n.textContent = text; };

  return {
    el,
    set(e, cur, traffic = null, dueAt = null) {
      const $ = (usd: number): string => moneyIn(usd, cur);
      put(profit.value, e.keptUsd === null ? '—' : $(e.keptUsd));
      put(mpg.value, e.estMpg === null ? '—' : e.estMpg.toFixed(1));
      // against the appointment: the traffic arrival, else the arrival at the trip's own average speed while the
      // tracker follows the load (by the clock alone the arrival IS the appointment: nothing to compare)
      const arriveAt = traffic ? trafficArrival(traffic.eta) : e.source === 'gps' && e.avgMph !== null && e.milesLeft !== null ? e.etaAt : null;
      const due = onTime(arriveAt, dueAt);
      put(dueLine, due ? due.text : '');
      dueLine.className = `td-ct-due${due ? ` td-ct-due-${due.kind}` : ''}`;
      put(eta.value, arriveAt !== null ? etaText(arriveAt, e.now) : e.etaAt === null ? '—' : etaText(e.etaAt, e.now));
      // what the tile stands on, for a long press or a screen reader; not printed (owner: just the time)
      const t = traffic?.eta;
      const detail = [traffic?.to ?? '', t ? (t.trafficDelayS >= 60 ? `traffic +${Math.round(t.trafficDelayS / 60)} min` : 'traffic clear') : '',
        t && t.lengthM !== null ? `${Math.round(t.lengthM / 1609.344)} mi left` : e.milesLeft === null ? '' : `${Math.round(e.milesLeft)} mi left`, dueAt === null ? '' : `due ${etaText(dueAt, e.now)}`].filter(Boolean).join(' · ');
      if (eta.el.title !== detail) eta.el.title = detail;
      put(speed.value, e.avgMph === null ? '—' : e.avgMph.toFixed(1));
      for (const v of [profit.value, mpg.value, eta.value, speed.value]) { const z = sizeOf(v.textContent ?? ''); if (v.dataset.size !== z) v.dataset.size = z; }
      note.hidden = e.source !== 'clock';
      fx.hidden = cur.kind !== 'uzs';
      if (cur.kind === 'uzs') put(fx, rateLine(cur.rate));
    },
  };
}
