// How tight the loads have been, and the scale beside what really happened. Pure.
import { DRIVER } from '../../config';
import { M_PER_MI } from '../../util/units';
import type { LoadCase } from '../cases';
import type { OnTimeResult } from '../onTime';
import type { BandLimits, Habits, LoadLabel } from '../types';
import { BAND_NAMES, BAND_ORDER, distText, dur, monthName, num, pct } from '../words';
import { fact, median, type Fact, type FactContext, type FactGroup } from './kit';

export interface TightnessInput {
  labels: ReadonlyMap<string, LoadLabel>; cases: readonly LoadCase[]; results: ReadonlyMap<string, OnTimeResult>;
  habits: Habits; bands: BandLimits | null;
}

const spread = (xs: readonly LoadLabel[]): { label: string; value: number }[] =>
  BAND_ORDER.map((b) => ({ label: BAND_NAMES[b], value: xs.filter((l) => l.band === b).length })).filter((x) => x.value > 0);
const spreadText = (s: { label: string; value: number }[]): string => s.map((x) => `${x.value} ${x.label.toLowerCase()}`).join(', ');

export function tightnessFacts(i: TightnessInput, c: FactContext): FactGroup {
  const labels = [...i.labels.values()];
  const facts: Fact[] = [];
  const all = spread(labels);
  facts.push(fact({ id: 'bands', label: 'How tight your loads are', unit: 'count', value: labels.length || null, count: labels.length, min: 1, series: all, say: () => `${spreadText(all)}.` }));
  const months = [...new Set(labels.map((l) => new Date(l.targetTs).toISOString().slice(0, 7)))].sort().slice(-DRIVER.facts.months);
  for (const month of months) {
    const xs = labels.filter((l) => new Date(l.targetTs).toISOString().startsWith(month));
    const s = spread(xs);
    facts.push(fact({ id: `bands-${month}`, label: `Tightness in ${monthName(month)}`, unit: 'count', value: xs.length, count: xs.length, min: 1, series: s, say: () => `${spreadText(s)}.` }));
  }
  facts.push(fact({ id: 'given', label: 'Time usually given', unit: 'hoursPer1000', value: median(labels.map((l) => l.hoursPer1000)), count: labels.length, say: (v) => `Loads usually give ${num(v, 1)} h for 1,000 miles.` }));
  const gv = labels.flatMap((l) => (l.givenS !== null && l.hadS !== null ? [l.givenS - l.hadS] : []));
  facts.push(fact({ id: 'givenHad', label: 'Time given against time you had', unit: 's', value: median(gv), count: gv.length, say: (v) => `You usually pull out with ${dur(v)} ${v >= 0 ? 'less' : 'more'} than the broker gave.` }));
  for (const band of BAND_ORDER) {
    const xs = i.cases.flatMap((x) => { const r = i.results.get(x.trip.id); return r && x.label?.band === band ? [r] : []; });
    const share = xs.length ? xs.filter((r) => r.delivery.outcome !== 'late').length / xs.length : null;
    if (xs.length) facts.push(fact({ id: `onTime-${band}`, label: `On time on ${BAND_NAMES[band].toLowerCase()} loads`, unit: 'share', value: share, count: xs.length, say: (v) => `On time on ${pct(v)} of them.` }));
  }
  const thousand = i.habits.pace.find((p) => p.miles === 1000);
  const scale = i.bands ? ` Your scale puts not possible under ${num(i.bands.floor, 1)} h and normal from ${num(i.bands.tight, 1)} to ${num(i.bands.relaxed, 1)} h.` : '';
  const far = distText(1000 * M_PER_MI, c.units);
  facts.push(fact({ id: 'usualThousand', label: `Usual time for ${far}`, unit: 's', value: thousand?.usualS ?? null, count: thousand?.loads ?? 0, say: (v) => `Usually ${dur(v)}.${scale}` }));
  facts.push(fact({ id: 'fastestThousand', label: `Fastest ${far}`, unit: 's', value: thousand?.fastestS ?? null, count: thousand?.loads ?? 0, say: (v) => `The fastest was ${dur(v)}.` }));
  return { id: 'tightness', title: 'Tightness', facts };
}
