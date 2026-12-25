// How long distances take and how many miles get done. Pure.
import { M_PER_MI } from '../../util/units';
import type { FactSample } from '../../work/dayFacts';
import type { Habits, Row } from '../types';
import { distText, dur } from '../words';
import { fact, type Fact, type FactContext, type FactGroup } from './kit';

function sumsByDay(rows: readonly Row[]): { distanceM: number; days: number } {
  return rows.reduce((a, r) => ({ distanceM: a.distanceM + r.speed.all.distanceM, days: a.days + (r.legEndTs - r.legStartTs) / 86_400_000 }), { distanceM: 0, days: 0 });
}

/** The most metres inside any 24 hours. */
export function mostIn24h(samples: readonly FactSample[]): number | null {
  let from = 0, m = 0, best = 0;
  for (let to = 0; to < samples.length; to++) {
    m += samples[to]!.m;
    while (samples[to]!.t1 - samples[from]!.t0 > 86_400_000) m -= samples[from++]!.m;
    best = Math.max(best, m);
  }
  return samples.length ? best : null;
}

export function paceFacts(rows: readonly Row[], samples: readonly FactSample[], habits: Habits, c: FactContext): FactGroup {
  const facts: Fact[] = [];
  for (const p of habits.pace) {
    const far = distText(p.miles * M_PER_MI, c.units);
    facts.push(fact({ id: `usual-${p.miles}`, label: `${far}, usually`, unit: 's', value: p.usualS, count: p.loads, say: (v) => `Usually ${dur(v)}${p.averageS === null ? '' : ` (average ${dur(p.averageS)})`}.` }));
    facts.push(fact({ id: `pushing-${p.miles}`, label: `${far}, pushing`, unit: 's', value: p.pushingS, count: p.loads, say: (v) => `${dur(v)} when pushing${p.pushingEstimated ? ' (rough: from your quicker loads)' : ''}.` }));
    facts.push(fact({ id: `fastest-${p.miles}`, label: `${far}, fastest`, unit: 's', value: p.fastestS, count: p.loads, say: (v) => `Fastest ${dur(v)}${p.fastS === null ? '' : `; one in ten is under ${dur(p.fastS)}`}.` }));
  }
  const trips = rows.filter((r) => r.kind === 'trip');
  facts.push(fact({ id: 'most24', label: 'Most miles in 24 hours', unit: 'm', value: mostIn24h(samples), count: trips.length, say: (v) => `${distText(v, c.units)} at the most.` }));
  for (const [kind, id, label] of [['trip', 'perDayLoaded', 'Miles per day on loads'], ['gap', 'perDayEmpty', 'Miles per day between loads']] as const) {
    const xs = rows.filter((r) => r.kind === kind);
    const s = sumsByDay(xs);
    facts.push(fact({ id, label, unit: 'm', value: s.days > 0 ? s.distanceM / s.days : null, count: xs.length, ...(kind === 'gap' ? { of: 'days' as const } : {}), say: (v) => `${distText(v, c.units)} a day.` }));
  }
  return { id: 'pace', title: 'Pace', facts };
}
