// Money → Month: the months with their gross and net; a month opens its weeks.
import { weekLabel } from '../loads/weeks';
import { monthLabel, type MonthTotals } from '../money/months';
import { usdWhole } from '../money/summary';
import { h } from '../ui/dom';
import { hero } from '../ui/hero';
import { row, rowGroup } from '../ui/listRow';

const plural = (n: number, one: string): string => `${n} ${n === 1 ? one : `${one}s`}`;
const tone = (n: number | null): 'ok' | 'bad' | undefined => (n === null ? undefined : n < 0 ? 'bad' : 'ok');

export interface MonthViewDeps {
  today: string;
  /** Opens a month's weeks (a pushed screen). */
  openMonth(m: MonthTotals): void;
}

export function monthsList(months: readonly MonthTotals[], deps: MonthViewDeps): HTMLElement {
  if (!months.length) return h('p', { class: 'ns-note' }, 'No months yet.');
  return h('div', { class: 'ns-months' }, rowGroup(months.map((m) => row({
    title: monthLabel(m.key), subtitle: plural(m.loads, 'load'),
    value: m.netUsd === null ? '—' : usdWhole(m.netUsd), valueSub: `${usdWhole(m.grossUsd)} gross`, tone: tone(m.netUsd), subTone: 'muted',
    onClick: () => deps.openMonth(m),
  })), { note: 'A week that spans two months is split by days. Net is after the fixed costs of those days.' }));
}

/** The pushed screen of one month: its hero, its weeks (each with its share of the month) and the loads' rates (G3). */
export function monthDetail(m: MonthTotals, today: string, openWeek: (monday: string) => void, rates: HTMLElement | null = null): HTMLElement {
  return h('div', { class: 'ns-content' },
    hero({ caption: 'Net profit', value: m.netUsd === null ? '—' : usdWhole(m.netUsd), tone: tone(m.netUsd), sub: `from ${usdWhole(m.grossUsd)} gross · ${plural(m.loads, 'load')}` }),
    rowGroup(m.weeks.map((w) => {
      const lab = weekLabel(w.monday, today);
      return row({
        title: lab.name, subtitle: `${lab.range}${w.days < 7 ? ` · ${plural(w.days, 'day')} in ${monthLabel(m.key).split(' ')[0]}` : ''}`,
        value: w.netUsd === null ? '—' : usdWhole(w.netUsd), valueSub: `${usdWhole(w.grossUsd)} gross`, tone: tone(w.netUsd), subTone: 'muted',
        onClick: () => openWeek(w.monday),
      });
    }), { heading: 'Weeks' }),
    rates);
}
