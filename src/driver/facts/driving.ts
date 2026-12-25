// When the driving happens, and how: hours of the day, weekdays, nights, long runs, harsh braking. Pure.
import { DRIVER, WORK } from '../../config';
import { habitDays, type Stay } from '../../habits/days';
import { M_PER_MI } from '../../util/units';
import { factsByDate, holesOf, type DayFacts, type FactSample } from '../../work/dayFacts';
import { dateIn } from '../../work/clock';
import { zoneOfFacts } from '../../work/trackTrip';
import type { Segment } from '../../trip/types';
import type { Row } from '../types';
import { dur, num, pct } from '../words';
import { clockText, fact, localClock, median, ratio, sum, type Fact, type FactGroup } from './kit';

/** The longest driving between two stops of 10 minutes or more (or holes the truck moved across). */
export function longestRunS(samples: readonly FactSample[], stays: readonly Stay[]): number {
  const cuts = [...stays.filter((s) => (s.endTs - s.startTs) / 1000 >= DRIVER.paceStopS).map((s) => s.startTs),
    ...holesOf(samples).filter((h) => h.movedM > DRIVER.paceHoleM).map((h) => h.fromTs)].sort((a, b) => a - b);
  let run = 0, best = 0, c = 0;
  for (const s of samples) {
    while (c < cuts.length && cuts[c]! <= s.t0) { run = 0; c++; }
    run += s.mv;
    best = Math.max(best, run);
  }
  return best;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export interface DrivingInput { rows: readonly Row[]; samples: readonly FactSample[]; segments: readonly Segment[]; days: readonly DayFacts[]; now: number }

export function drivingFacts(i: DrivingInput): FactGroup {
  const facts: Fact[] = [];
  const zone = zoneOfFacts(factsByDate(i.days));
  const zones = new Map<number, string>();
  const zoneAt = (ts: number): string => {
    const hour = Math.floor(ts / 3_600_000);
    let z = zones.get(hour);
    if (z === undefined) zones.set(hour, (z = zone(dateIn(ts, WORK.weekZone))));
    return z;
  };
  const clock = localClock();
  const hours = Array.from({ length: 24 }, () => 0), week = Array.from({ length: 7 }, () => 0);
  const dates = new Set<string>();
  for (const s of i.samples) {
    if (!(s.mv > 0)) continue;
    const tz = zoneAt(s.t0), at = clock(s.t0, tz);
    hours[Math.floor(at / 3600) % 24]! += s.mv;
    // the local date, from the local clock
    const date = new Date(Math.round((s.t0 / 1000 - at) / 3600 / 12) * 12 * 3600_000 + 12 * 3600_000).toISOString().slice(0, 10);
    week[new Date(`${date}T12:00:00Z`).getUTCDay()]! += s.mv;
    dates.add(date);
  }
  const total = sum(hours), days = dates.size;
  const peak = hours.indexOf(Math.max(...hours)), busiest = week.indexOf(Math.max(...week));
  facts.push(fact({ id: 'byHour', label: 'Driving by hour of day', unit: 's', of: 'days', count: days, value: total > 0 ? hours[peak]! : null, series: hours.map((v, h) => ({ label: clockText(h * 3600), value: v })), say: () => `You drive most around ${clockText(peak * 3600)}.` }));
  facts.push(fact({ id: 'byWeekday', label: 'Driving by weekday', unit: 's', of: 'days', count: days, value: total > 0 ? week[busiest]! : null, series: week.map((v, d) => ({ label: WEEKDAYS[d]!, value: v })), say: () => `${WEEKDAYS[busiest]} has the most driving.` }));
  const night = sum(i.rows.map((r) => r.speed.night.movingS)), day = sum(i.rows.map((r) => r.speed.day.movingS));
  facts.push(fact({ id: 'night', label: 'Driving at night', unit: 'share', value: ratio(night, night + day), count: i.rows.filter((r) => r.kind === 'trip').length, say: (v) => `${pct(v)} of your driving is after dark.` }));
  const habit = habitDays(i.days, i.now);
  const done = habit.days.filter((d) => !d.open && d.driveS > 0);
  const first = done.map((d) => clock(d.startTs, d.tz)), last = done.map((d) => clock(d.endTs, d.tz));
  facts.push(fact({ id: 'firstDrive', label: 'First drive of the day', unit: 'clockS', of: 'days', count: done.length, value: median(first), say: (v) => `Usually around ${clockText(v)}.` }));
  facts.push(fact({ id: 'lastDrive', label: 'Last drive of the day ends', unit: 'clockS', of: 'days', count: done.length, value: median(last), say: (v) => `Usually around ${clockText(v)}.` }));
  const run = longestRunS(i.samples, habit.stays);
  facts.push(fact({ id: 'longestRun', label: 'Longest drive without a stop over 10 minutes', unit: 's', of: 'days', count: days, value: run > 0 ? run : null, say: (v) => `${dur(v)} of driving.` }));
  const trips = i.rows.filter((r) => r.kind === 'trip');
  const events = sum(i.segments.map((s) => s.harshEvents)), metres = sum(i.segments.map((s) => s.distanceM));
  facts.push(fact({ id: 'harsh', label: 'Hard braking, speeding up and cornering', unit: 'count', value: ratio(events * 100 * M_PER_MI, metres), count: trips.length, say: (v) => `${num(v, 1)} per 100 miles.` }));
  return { id: 'driving', title: 'When and how you drive', facts };
}
