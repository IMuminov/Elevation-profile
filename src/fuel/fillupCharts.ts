// The two charts on Trips → Fill-ups (design G4 and G5). They span all weeks; the list under them stays per week.
import { CHARTS } from '../config';
import { dumbbellChart } from '../chart/dumbbells';
import { lineChart } from '../chart/lineChart';
import { sharedSettings } from '../truck/state/sharedSettings';
import { h } from '../ui/dom';
import { pricePerGal, whenLabel, type Fillup } from './fillups';
import { mpgSeries, pricePairs } from './fillupSeries';
import { planningFuel } from './measuredMpg';

const mpg = (n: number): string => n.toFixed(1);
const whole = (n: number): string => `${n < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;

/** G4: measured MPG between fill-ups (trip miles), the newest few, against your measured average (the planning MPG,
 *  src/fuel/measuredMpg.ts), or the typical MPG from Settings before there is one. */
export function mpgChart(fillups: readonly Fillup[], typicalMpg: number | null): HTMLElement {
  const pts = mpgSeries(fillups).slice(-CHARTS.maxLinePoints);
  const plan = planningFuel(fillups, undefined, null, undefined, sharedSettings().get().truck);
  const reference = plan.source === 'measured' ? { name: 'Your average', value: plan.mpg }
    : typicalMpg !== null && typicalMpg > 0 ? { name: 'Typical', value: typicalMpg } : null;
  return lineChart({
    title: 'MPG between fill-ups',
    points: pts.map((p) => ({ id: p.id, x: p.ts, y: p.mpg, name: `${p.span}, ${Math.round(p.miles)} mi on ${Math.round(p.gallons)} gal${p.unusual ? ' · ⚑ out of the ordinary' : ''}` })),
    reference,
    format: mpg,
    empty: 'Two fill-ups in a row, the later one with its trip miles, are needed to show MPG. Add the trip miles since the last fill-up when you tap ⛽ Fill up.',
  });
}

/** G5: what was paid per gallon against the pump price, the newest few fill-ups that have a pump price. */
export function priceChart(fillups: readonly Fillup[], now: Date): HTMLElement {
  const all = pricePairs(fillups);
  const pairs = all.slice(0, CHARTS.maxDumbbells);
  const total = pairs.reduce((t, p) => t + p.savedUsd, 0);
  const day = (when: string): string => whenLabel({ when: when.slice(0, 10), whenIsNow: false }, now);
  return dumbbellChart({
    title: 'Price paid vs pump',
    keys: ['Paid', 'Pump'],
    rows: pairs.map((p) => ({
      id: p.id, name: day(p.when), ...(p.place ? { sub: p.place } : {}), value: p.paid, reference: p.pump,
      end: Math.round(p.savedUsd) >= 0 ? `${whole(p.savedUsd)} saved` : `${whole(-p.savedUsd)} more`,
      tone: Math.round(p.savedUsd) < 0 ? 'bad' : 'ok',
    })),
    format: pricePerGal,
    empty: 'Fill-ups with a pump price on the receipt show here: two are needed to compare.',
    note: pairs.length >= 2 ? `${total >= 0 ? 'Saved' : 'Paid more'} ${whole(Math.abs(total))} on these ${pairs.length} fill-ups${all.length > pairs.length ? ` (the newest ${pairs.length} of ${all.length})` : ''}.` : undefined,
  });
}

/** Both charts, side by side when there is room (CSS), above the week's list. */
export function fillupCharts(fillups: readonly Fillup[], typicalMpg: number | null, now: Date): HTMLElement {
  return h('div', { class: 'fp-charts' }, mpgChart(fillups, typicalMpg), priceChart(fillups, now));
}
