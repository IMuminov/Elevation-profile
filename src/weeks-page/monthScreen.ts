// Weeks → Month, design C "Week line" (owner, 2026-12-18), built to the mock-up: the month's net big ("December so
// far", with its pace); the calendar of its days with each week's net at the end of the row (a net opens that week);
// net per hour, MPG and empty miles in one card with the between-loads cost; then every month as a row with a bar of
// its net. A month row shows that month at the top. A week across two months is split by days.
import { monthLabel } from '../money/months';
import { usdCents } from '../money/summary';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import type { WorkMonth } from '../work/months';
import type { WorkModel } from '../work/types';
import { cash, signedCash } from './cash';
import { calendarWeeks, monthPace } from './monthCalendar';
import { milesText, plural } from './words';

export function monthLine(m: WorkMonth): string {
  return [plural(m.trips, 'trip'), `${milesText(m.loadedMiles)} loaded`].join(' · ');
}

export interface MonthDeps {
  months: WorkMonth[]; model: Pick<WorkModel, 'trips' | 'gaps' | 'weeks' | 'today'>; now: number; wide: boolean;
  /** The month shown at the top ('YYYY-MM'); null: the newest. */
  selected: string | null;
  pick(key: string): void;
  openWeek(monday: string): void;
}

const NAMES = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

function calendar(m: WorkMonth, d: MonthDeps): HTMLElement {
  const weeks = calendarWeeks(m.key, d.model, d.now);
  const head = h('div', { class: 'wk-cal-row wk-cal-head', 'aria-hidden': 'true' }, ...NAMES.map((n) => h('span', null, n)), h('span', { class: 'wk-cal-net' }, 'Net'));
  const rows = weeks.map((w) => h('div', { class: 'wk-cal-row' },
    ...w.days.map((x) => h('span', {
      class: 'wk-cal-day', 'data-kind': x.kind, 'data-out': x.inMonth ? null : 'true', 'data-today': x.today ? 'true' : null,
      'data-strong': x.kind === 'loaded' && x.strength > 0.45 ? 'true' : null,
      style: x.kind === 'loaded' ? { background: `color-mix(in srgb, var(--c-primary) ${Math.round(25 + 70 * x.strength)}%, transparent)` } : undefined,
      title: `${x.date}: ${x.kind}`,
    }, String(Number(x.date.slice(8))))),
    w.net === null ? h('span', { class: 'wk-cal-net' })
      : h('button', { type: 'button', class: 'wk-cal-net', 'data-tone': w.net < 0 ? 'bad' : null, 'aria-label': `Week of ${w.monday}: ${cash(w.net)} net, open the week`, onclick: () => d.openWeek(w.monday) }, cash(w.net))));
  const key = (kind: string, word: string): HTMLElement => h('span', { class: 'wk-cal-key' }, h('span', { class: 'wk-cal-sw', 'data-kind': kind }), word);
  return h('section', { class: 'td-card wk-cal', 'aria-label': `${monthLabel(m.key)} by day` },
    h('div', { class: 'wk-cal-grid' }, head, ...rows),
    h('div', { class: 'wk-cal-keys' }, key('loaded', 'Loaded'), key('between', 'Between loads'), key('off', 'Off')));
}

function trio(m: WorkMonth): HTMLElement {
  const total = m.emptyMiles === null ? null : m.loadedMiles + m.emptyMiles;
  const cell = (label: string, value: string, sub?: string): HTMLElement =>
    h('div', { class: 'td-ct' }, h('span', { class: 'td-ct-l' }, label), h('span', { class: 'td-ct-v' }, value), sub ? h('span', { class: 'wk-ct-sub' }, sub) : null);
  return h('section', { class: 'td-card td-metrics wk-trio', 'aria-label': 'The month in figures' },
    h('div', { class: 'td-ct-grid' },
      cell('Net / hour', m.netPerHour === null ? '—' : usdCents(m.netPerHour)),
      cell('MPG', m.mpg === null ? '—' : m.mpg.toFixed(1)),
      cell('Empty', total && m.emptyMiles !== null ? `${Math.round((100 * m.emptyMiles) / total)}%` : '—', m.emptyMiles === null ? undefined : milesText(m.emptyMiles))),
    h('div', { class: 'td-wk' }, h('span', { class: 'td-wk-l' }, 'Between loads'), h('span', { class: 'td-wk-v' }, h('b', null, m.betweenUsd === null ? '—' : signedCash(-m.betweenUsd)))));
}

export function monthScreen(d: MonthDeps): HTMLElement {
  if (!d.months.length) return h('p', { class: 'ns-note' }, 'No months yet.');
  const m = d.months.find((x) => x.key === d.selected) ?? d.months[0]!;
  const pace = monthPace(m.key, m.netUsd, d.model.today);
  const name = monthLabel(m.key);
  const top = h('section', { class: 'wk-mhero', 'aria-label': `${name}: ${m.netUsd === null ? '—' : cash(m.netUsd)} net` },
    h('div', { class: 'wk-hero-head' }, h('span', { class: 'wk-hero-cap' }, pace ? `${name.split(' ')[0]} so far` : name),
      pace?.pace != null ? h('span', { class: 'wk-chip-up' }, `≈ ${cash(pace.pace)} pace`) : null),
    h('div', { class: 'wk-hero-value wk-mhero-value', 'data-tone': m.netUsd !== null && m.netUsd < 0 ? 'bad' : null }, m.netUsd === null ? '—' : cash(m.netUsd)),
    h('div', { class: 'wk-hero-sub' }, [pace ? `${pace.day} of ${pace.days} days` : null, `from ${cash(m.grossUsd)} gross`, plural(m.trips, 'trip')].filter(Boolean).join(' · ')));
  const max = Math.max(...d.months.map((x) => Math.abs(x.netUsd ?? 0)), 1);
  const list = h('section', { class: 'td-rows wk-months', 'aria-label': 'Months' }, ...d.months.map((x) => {
    const so = monthPace(x.key, x.netUsd, d.model.today) ? 'so far' : '';
    return h('button', { type: 'button', class: 'td-row wk-month', 'aria-current': x.key === m.key ? 'true' : null, onclick: () => d.pick(x.key) },
      h('span', { class: 'wk-month-main' },
        h('span', { class: 'wk-month-top' }, h('span', null, monthLabel(x.key).split(' ')[0], so ? h('span', { class: 'wk-month-so' }, ` ${so}`) : null),
          h('b', { 'data-tone': x.netUsd !== null && x.netUsd < 0 ? 'bad' : null }, x.netUsd === null ? '—' : cash(x.netUsd))),
        h('span', { class: 'wk-month-bar', 'aria-hidden': 'true' }, h('span', { style: { width: `${((100 * Math.abs(x.netUsd ?? 0)) / max).toFixed(1)}%` } })),
        h('span', { class: 'wk-month-line' }, monthLine(x))),
      icon('chevronRight', 13));
  }));
  const left = h('div', { class: 'wk-col2' }, top, calendar(m, d));
  const right = h('div', { class: 'wk-col2' }, trio(m), h('h2', { class: 'wk-head' }, h('span', null, 'Months')), list,
    h('p', { class: 'wk-foot-note' }, 'A week that spans two months is split by days.'));
  return h('div', { class: d.wide ? 'wk-month-wrap wk-cols2 is-wide' : 'wk-month-wrap wk-cols2' }, left, right);
}
