// Weeks → Week (docs/WEEKS_TRIPS_PLAN.md §6.2): the net-by-week chart and the stepper, then the week's sections:
// 1 hero, 2 rate tiles, 3 where the gross went, 4 the week in order, 5 between loads, 6 other costs, 7 miles, 8 the 168
// hours, 9 fuel, 10 road and weather, 11 the statement. Wide screens: two columns (1–6 left, 7–11 right). Section 10
// waits for Part 9 and draws `—` and the reason.
import { waterfallChart } from '../chart/waterfall';
import { weekNetChart } from '../finance-page/netChart';
import { settlementSection } from '../finance-page/settlementView';
import { weekStepper } from '../finance-page/weekView';
import type { Fillup } from '../fuel/fillups';
import type { Load } from '../loads/api';
import type { CostStore } from '../money/costs';
import type { Settlement } from '../money/settlement';
import { usdWhole } from '../money/summary';
import { weekWaterfall } from '../money/waterfall';
import { h } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import { mondayOfDate } from '../work/clock';
import type { Gap, GapPiece, Trip, Week, WorkModel } from '../work/types';
import { betweenSection } from './betweenSection';
import { hoursBar } from './hoursBar';
import { weekFuelSection } from './fuelSection';
import { milesSection } from './milesSection';
import { otherCosts } from './otherCosts';
import { rateTiles } from './rateTiles';
import { weekHero } from './weekHero';
import { weekOrder } from './weekOrder';
import { WORDS } from './words';

export interface WeekScreenDeps {
  model: WorkModel; index: number; now: number; wide: boolean; columns: number;
  fillups: readonly Fillup[]; costs: CostStore; settlements: readonly Settlement[]; loads: readonly Load[];
  pick(i: number, refocus?: string): void;
  openTrip(t: Trip, opener: HTMLElement): void;
  openGap(p: GapPiece, gap: Gap | null, opener: HTMLElement): void;
  /** A cost was saved on this date: show its week. */
  onCostSaved(date: string): void;
}

/** The week list as the chart and stepper read it (newest first). */
const entries = (weeks: readonly Week[]) => weeks.map((w) => ({ key: w.key, loads: w.trips.map((t) => t.load), money: w.money }));

function waterfall(w: Week): HTMLElement | null {
  const m = w.money;
  const rows = weekWaterfall(m);
  const hasCosts = rows.some((r) => r.kind !== 'start' && r.kind !== 'total');
  if (!(m.grossUsd > 0 || hasCosts)) return null;
  return h('section', { class: 'ns-group wk-flow' }, waterfallChart({ rows, format: usdWhole, step: 1, title: m.grossUsd > 0 ? 'Where the gross went' : 'Costs so far' }));
}

const waits = (heading: string, what: string): HTMLElement => rowGroup([row({ title: what, value: '—' })], { heading, note: `— ${WORDS.waitsForDays}.` });

export function weekScreen(d: WeekScreenDeps): HTMLElement {
  const { model, index, now } = d;
  const w = model.weeks[index]!;
  const es = entries(model.weeks);
  const chart = weekNetChart(es, index, model.today, d.columns, (i) => d.pick(i, '.viz-col'));
  const stepper = weekStepper(es, index, model.today, (i) => d.pick(i));
  const s = d.settlements.find((x) => mondayOfDate(x.periodStart) === w.key);
  const statement = s ? settlementSection(s, es[index]!, { today: model.today, loads: d.loads, fillups: d.fillups, costs: d.costs }) : null;
  const left = h('div', { class: 'wk-col' },
    weekHero(w, model.today), rateTiles(w), waterfall(w), weekOrder(w, model, now, d.openTrip, d.openGap), betweenSection(w),
    otherCosts(w.key, d.costs, model.today, d.onCostSaved));
  const right = h('div', { class: 'wk-col' },
    milesSection(w),
    hoursBar(w),
    weekFuelSection(w, d.fillups, new Date(now)),
    waits('Road and weather', 'Climb, highest point, wind, temperature, wet hours'),
    statement);
  return h('div', { class: 'wk-week', 'data-week': w.key }, chart, stepper, h('div', { class: d.wide ? 'wk-cols is-wide' : 'wk-cols' }, left, right));
}
