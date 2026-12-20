// Your 168 hours (docs/WEEKS_TRIPS_PLAN.md §6.2 section 8, Part 8): one stacked bar of the calendar week. On loads:
// Driving · At shipper and receiver · Stopped. Between loads: Driving empty · Idle (engine on) · Stopped, engine off.
// And Not recorded. Hours and shares in the key. `hourParts` is pure.
import { h } from '../ui/dom';
import { hero } from '../ui/hero';
import { hoursTotalS } from '../work/weekHours';
import type { Week, WeekHours } from '../work/types';
import { hoursText, pct, WORDS } from './words';

export interface HourPart { id: keyof WeekHours; label: string; group: 'load' | 'between' | 'none'; s: number; color: string }

const PARTS: Omit<HourPart, 's'>[] = [
  { id: 'loadDrivingS', label: 'On loads: driving', group: 'load', color: 'var(--c-primary)' },
  { id: 'onSiteS', label: 'At shipper and receiver', group: 'load', color: 'var(--c-start)' },
  { id: 'loadStoppedS', label: 'On loads: stopped', group: 'load', color: 'var(--lvl-1)' },
  { id: 'emptyDrivingS', label: 'Driving empty', group: 'between', color: 'var(--viz-2)' },
  { id: 'betweenIdleS', label: 'Idle (engine on)', group: 'between', color: 'var(--grade-4)' },
  { id: 'betweenOffS', label: 'Stopped, engine off', group: 'between', color: 'var(--act-stop)' },
  { id: 'unrecordedS', label: 'Not recorded', group: 'none', color: 'var(--viz-dim)' },
  { id: 'offTruckS', label: 'Not in the truck', group: 'none', color: 'var(--c-muted)' },
];

/** The parts in the bar's order, with their seconds. */
/** The parts in the bar's order, with their seconds (Not in the truck only in a week that has some). */
export const hourParts = (hrs: WeekHours): HourPart[] => PARTS.filter((p) => p.id !== 'offTruckS' || hrs.offTruckS > 0).map((p) => ({ ...p, s: hrs[p.id] }));

export function hoursBar(w: Week): HTMLElement {
  const hrs = w.hours;
  if (!hrs) return h('section', { class: 'ns-group wk-hours' }, h('h2', { class: 'ns-group-title' }, WORDS.hours168), h('p', { class: 'ns-note' }, 'This week has not started.'));
  const total = hoursTotalS(hrs);
  const parts = hourParts(hrs);
  const onLoads = parts.filter((p) => p.group === 'load').reduce((s, p) => s + p.s, 0);
  const between = parts.filter((p) => p.group === 'between').reduce((s, p) => s + p.s, 0);
  const amount = (s: number): string => `${hoursText(s / 3600)} · ${total > 0 ? pct(s / total) : '0%'}`;
  const bar = hero({
    caption: WORDS.hours168, value: hoursText(total / 3600), sub: w.status === 'current' ? 'since Monday 00:00 (Eastern)' : 'Monday 00:00 to Sunday 24:00 (Eastern)',
    bar: total > 0 ? { legend: true, segments: parts.map((p) => ({ label: p.label, value: p.s, amount: amount(p.s), color: p.color })) } : undefined,
    figures: [
      { label: 'On loads', value: amount(onLoads) },
      { label: WORDS.between, value: amount(between) },
      { label: 'Not recorded', value: amount(hrs.unrecordedS) },
    ],
  });
  return h('section', { class: 'wk-hours', 'data-total-s': String(Math.round(total)) }, bar);
}
