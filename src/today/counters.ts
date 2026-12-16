// The four live money tiles inside the Today live card (net profit, estimated MPG, ETA, average speed). Built once; `set()`
// rewrites only their text, so redrawing 1×/s keeps focus and costs little.
import { formatUzs, type FxRate } from '../money/fx';
import { usdWhole } from '../money/summary';
import { LOADS_UI } from '../config';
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

/** Arrival time in the device's local time: `3:40 PM`, with the weekday when it is not today. */
export function etaText(at: number, now: number): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === new Date(now).toDateString() ? time : `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${time}`;
}

function counterTile(label: string, cls: string): { el: HTMLElement; value: HTMLElement; sub: HTMLElement } {
  const value = h('span', { class: `td-ct-v ${cls}` }, '—');
  const sub = h('span', { class: 'td-ct-s' });
  return { el: h('div', { class: 'td-ct' }, h('span', { class: 'td-ct-l' }, label), value, sub), value, sub };
}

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
      put(profit.sub, e.keptUsd === null || e.projectedProfitUsd === null ? 'no fuel estimate yet' : `of ${$(e.projectedProfitUsd)} · gross − ${LOADS_UI.companyCutPercent}% − fuel`);
      put(mpg.value, e.estMpg === null ? '—' : e.estMpg.toFixed(1));
      put(mpg.sub, e.estMpg === null ? 'no fuel estimate yet' : `for this trip${e.milesDone === null ? '' : ` · ${Math.round(e.milesDone)} mi done`}`);
      // against the appointment: the traffic arrival, else the arrival at the trip's own average speed (never the
      // appointment standing in for an arrival)
      const arriveAt = traffic ? trafficArrival(traffic.eta) : e.avgMph !== null && e.milesLeft !== null ? e.etaAt : null;
      const due = onTime(arriveAt, dueAt);
      put(dueLine, due ? `${due.kind === 'late' ? 'Running ' : ''}${due.text}${due.kind === 'ok' ? '' : ` · due ${etaText(dueAt!, e.now)}`}` : '');
      dueLine.className = `td-ct-due${due && due.kind !== 'ok' ? ` td-ct-due-${due.kind}` : ''}`;
      if (traffic) {
        const t = traffic.eta;
        const delayMin = Math.round(t.trafficDelayS / 60);
        put(eta.value, etaText(trafficArrival(t), e.now));
        put(eta.sub, [traffic.to, delayMin >= 1 ? `traffic +${delayMin} min` : 'traffic clear', t.lengthM === null ? '' : `${Math.round(t.lengthM / 1609.344)} mi left`,
          e.etaAt === null ? '' : `avg speed ${etaText(e.etaAt, e.now)}`].filter(Boolean).join(' · '));
      } else {
        const hoursLeft = e.etaAt === null ? null : Math.max(e.etaAt - e.now, 0) / 3_600_000;
        put(eta.value, e.etaAt === null ? '—' : etaText(e.etaAt, e.now));
        put(eta.sub, [e.milesLeft === null ? '' : `${Math.round(e.milesLeft)} mi left`, hoursLeft === null ? '' : `${hoursLeft.toFixed(1)} h`].filter(Boolean).join(' · ') || 'no route length yet');
      }
      put(speed.value, e.avgMph === null ? '—' : `${e.avgMph.toFixed(1)} mph`);
      put(speed.sub, e.avgMph === null ? 'since pickup' : `${Math.round(e.milesDone ?? 0)} mi since pickup`);
      note.hidden = e.source !== 'clock';
      fx.hidden = cur.kind !== 'uzs';
      if (cur.kind === 'uzs') put(fx, rateLine(cur.rate));
    },
  };
}
