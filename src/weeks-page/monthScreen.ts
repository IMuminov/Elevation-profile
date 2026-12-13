// Weeks → Month (docs/WEEKS_TRIPS_PLAN.md §6.5): as Money's months, plus each month's trips, loaded and empty miles,
// MPG, between-loads cost and net per hour. A month opens its weeks.
import { monthNetChart } from '../finance-page/netChart';
import { weekLabel } from '../loads/weeks';
import { monthLabel } from '../money/months';
import { usdCents, usdWhole } from '../money/summary';
import { h } from '../ui/dom';
import { hero } from '../ui/hero';
import { row, rowGroup } from '../ui/listRow';
import type { Stack } from '../ui/stack';
import type { WorkMonth } from '../work/months';
import { milesText, plural, usdOr, WORDS } from './words';

const tone = (n: number | null): 'ok' | 'bad' | undefined => (n === null ? undefined : n < 0 ? 'bad' : 'ok');

export function monthLine(m: WorkMonth): string {
  return [plural(m.trips, 'trip'), `${milesText(m.loadedMiles)} loaded`, m.emptyMiles === null ? null : `${milesText(m.emptyMiles)} empty`].filter(Boolean).join(' · ');
}

export interface MonthDeps { months: WorkMonth[]; today: string; columns: number; stack: Stack; openWeek(monday: string): void }

function monthDetail(m: WorkMonth, d: MonthDeps): HTMLElement {
  return h('div', { class: 'ns-content' },
    hero({ caption: WORDS.net, value: m.netUsd === null ? '—' : usdWhole(m.netUsd), tone: tone(m.netUsd), sub: `from ${usdWhole(m.grossUsd)} gross · ${monthLine(m)}` }),
    rowGroup([
      row({ title: 'Net per hour', value: m.netPerHour === null ? '—' : usdCents(m.netPerHour) }),
      row({ title: 'MPG', value: m.mpg === null ? '—' : m.mpg.toFixed(1) }),
      row({ title: WORDS.between, subtitle: 'empty miles, waiting, idling', value: usdOr(m.betweenUsd) }),
    ], { heading: 'The month' }),
    rowGroup(m.weeks.map((w) => {
      const lab = weekLabel(w.monday, d.today);
      return row({
        title: lab.name, subtitle: `${lab.range}${w.days < 7 ? ` · ${plural(w.days, 'day')} in ${monthLabel(m.key).split(' ')[0]}` : ''}`,
        value: w.netUsd === null ? '—' : usdWhole(w.netUsd), valueSub: `${usdWhole(w.grossUsd)} gross`, tone: tone(w.netUsd), subTone: 'muted',
        onClick: () => { d.stack.pop(); d.openWeek(w.monday); },
      });
    }), { heading: 'Weeks' }));
}

export function monthScreen(d: MonthDeps): HTMLElement {
  if (!d.months.length) return h('p', { class: 'ns-note' }, 'No months yet.');
  return h('div', { class: 'ns-month-wrap' },
    monthNetChart(d.months, d.today, d.columns, d.openWeek),
    rowGroup(d.months.map((m) => row({
      title: monthLabel(m.key), subtitle: monthLine(m),
      value: m.netUsd === null ? '—' : usdWhole(m.netUsd), valueSub: `${usdWhole(m.grossUsd)} gross`, tone: tone(m.netUsd), subTone: 'muted',
      onClick: () => d.stack.push({ title: monthLabel(m.key), backLabel: 'Month', content: monthDetail(m, d) }),
    })), { note: 'A week that spans two months is split by days.' }));
}
