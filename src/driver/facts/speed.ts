// How fast the truck is driven: by place, grade, state and daylight, and what costs time. Pure.
import { DRIVER, TRIP } from '../../config';
import { MPS_PER_MPH } from '../../truck/config';
import type { FactSample } from '../../work/dayFacts';
import type { LoadCase } from '../cases';
import { weightedQuantile, weightOfAge } from '../stats';
import type { Habits, Row } from '../types';
import { dur, pct, speedText } from '../words';
import { fact, fromHabit, ratio, sum, type Fact, type FactContext, type FactGroup } from './kit';

const PLACES = { facility: 'Around shippers and receivers', urban: 'In cities', open: 'On the open road' } as const;

function gradeName(i: number): string {
  const e = DRIVER.gradeEdgesPct;
  if (i === 0) return `steeper than ${-e[0]!}% downhill`;
  if (i === e.length) return `steeper than ${e[e.length - 1]!}% uphill`;
  const a = e[i - 1]!, b = e[i]!;
  return a < 0 && b > 0 ? 'on flat road' : b <= 0 ? `${-b} to ${-a}% downhill` : `${a} to ${b}% uphill`;
}

export interface SpeedFactsInput {
  rows: readonly Row[]; cases: readonly LoadCase[]; samples: readonly FactSample[]; habits: Habits; cruiseSettingMps: number | null;
}

export function speedFacts(i: SpeedFactsInput, c: FactContext): FactGroup {
  const s = i.habits.speed, facts: Fact[] = [];
  const say = (v: number): string => `${speedText(v, c.units)}.`;
  const one = (id: string, label: string, h: Habits['speed']['moving']): void => { facts.push(fromHabit(h, { id, label, unit: 'mps', say })); };
  one('moving', 'Average speed while moving', s.moving);
  for (const k of ['facility', 'urban', 'open'] as const) one(`speed-${k}`, PLACES[k], s.context[k]);
  one('highway', 'Highway', s.highway); one('other', 'Other roads', s.other);
  facts.push(fromHabit(s.cruise, { id: 'cruise', label: 'Cruising speed', unit: 'mps', say: (v) => `${speedText(v, c.units)} by GPS (the dash reads about ${speedText(v * TRIP.dashMphPerGpsMph, c.units)}).` }));
  s.grade.forEach((g, k) => {
    const name = gradeName(k);
    one(`grade-${k}`, `Open road, ${name}`, g.all);
    if (g.heavy) one(`grade-${k}-heavy`, `Heavy, ${name}`, g.heavy);
    if (g.light) one(`grade-${k}-light`, `Light, ${name}`, g.light);
  });
  one('doorToDoor', 'Door to door, stops included', s.doorToDoor);
  one('wholeLoad', 'Whole load, shipper and receiver included', s.wholeLoad);
  for (const k of ['facility', 'urban', 'open'] as const) facts.push(fromHabit(s.timeLostS[k], { id: `lost-${k}`, label: `Time lost ${PLACES[k].toLowerCase()}`, unit: 's', say: (v) => `About ${dur(v)} per load against your cruising speed.` }));
  facts.push(fact({ id: 'flatSlow', label: 'Slowdown on flat road', unit: 'share', value: s.flatSlowdown === null ? null : Math.max(0, 1 - s.flatSlowdown), count: s.cruise.loads, say: (v) => `Traffic and slow stretches cost ${pct(v)} on flat road.` }));
  for (const [state, h] of Object.entries(s.byState)) if (h.value !== null) one(`state-${state}`, `Speed in ${state}`, h);
  one('day', 'By day', s.day); one('night', 'By night', s.night);

  const trips = i.cases.filter((x) => x.row);
  for (const [wet, id, label] of [[true, 'wet', 'Loads with rain or snow'], [false, 'dry', 'Dry loads']] as const) {
    const xs = trips.filter((x) => x.trip.weather && (x.trip.weather.wetS + x.trip.weather.snowS >= DRIVER.onTime.wetS) === wet && x.row!.speed.all.movingS > 0)
      .map((x) => ({ v: x.row!.speed.all.distanceM / x.row!.speed.all.movingS, w: weightOfAge(x.row!.endTs, c.now) }));
    facts.push(fact({ id, label, unit: 'mps', value: weightedQuantile(xs, 0.5), count: xs.length, say: (v) => `${speedText(v, c.units)} while moving.` }));
  }
  const set = i.cruiseSettingMps;
  let over = 0, moving = 0;
  if (set !== null) for (const x of i.samples) if (x.mv > 0) { moving += x.mv; if (x.m / x.mv > set + 0.5 * MPS_PER_MPH) over += x.mv; }
  facts.push(fact({ id: 'overSetting', label: 'Time over your cruise setting', unit: 'share', value: ratio(over, moving), count: i.rows.filter((r) => r.kind === 'trip').length, say: (v) => `${pct(v)} of moving time is faster than your Settings cruise speed.` }));
  // how much the flat cruising minutes spread
  const flat = i.rows.filter((r) => r.speed.cruiseFlat && r.speed.cruise.length);
  const v = flat.flatMap((r) => r.speed.cruise.map((x) => ({ v: x.v, w: x.movingS })));
  const lo = weightedQuantile(v, 0.1), hi = weightedQuantile(v, 0.9);
  facts.push(fact({ id: 'steady', label: 'Steadiness on flat road', unit: 'mps', value: lo === null || hi === null || !(sum(v.map((x) => x.w)) > 0) ? null : hi - lo, count: flat.length, say: (d) => `Most of your flat cruising stays within ${speedText(d, c.units)} (from ${speedText(lo!, c.units)} to ${speedText(hi!, c.units)}).` }));
  return { id: 'speed', title: 'Speed', facts };
}
