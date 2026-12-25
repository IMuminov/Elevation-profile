// Between loads, idling and fuel mileage. Pure.
import { DRIVER } from '../../config';
import { MPS_PER_MPH } from '../../truck/config';
import type { FillupInterval } from '../../trip/intervals';
import { M_PER_MI, type Units } from '../../util/units';
import type { Gap, Trip } from '../../work/types';
import { idlePlan } from '../fuelPlan';
import type { Habits, Row, StopPlace, WeatherBin } from '../types';
import { distText, dur, num, pct, speedText } from '../words';
import { fact, median, ratio, sum, type Fact, type FactContext, type FactGroup } from './kit';

export function betweenFacts(rows: readonly Row[], gaps: readonly Gap[], c: FactContext): FactGroup {
  const done = gaps.filter((g) => g.endTs !== null);
  const miles = done.flatMap((g) => (g.emptyMiles ? [g.emptyMiles.v * M_PER_MI] : []));
  const own = rows.filter((r) => r.kind === 'gap');
  const longest = own.flatMap((r) => r.stops.filter((s) => s.place === 'truckStop' || s.place === 'longRest').map((s) => (s.endTs - s.startTs) / 1000));
  const times = done.flatMap((g) => g.pieces.map((p) => p.time));
  const on = sum(times.map((t) => t.idleS ?? 0)), off = sum(times.map((t) => t.offS ?? 0));
  return { id: 'between', title: 'Between loads', facts: [
    fact({ id: 'gapHours', label: 'Time between loads', unit: 's', value: median(done.map((g) => (g.endTs! - g.startTs) / 1000)), count: done.length, say: (v) => `Usually ${dur(v)}.` }),
    fact({ id: 'gapMiles', label: 'Empty miles between loads', unit: 'm', value: median(miles), count: miles.length, say: (v) => `Usually ${distText(v, c.units)}.` }),
    fact({ id: 'gapStay', label: 'Longest truck-stop stay between loads', unit: 's', value: longest.length ? Math.max(...longest) : null, count: own.length, say: (v) => `${dur(v)}.` }),
    fact({ id: 'gapIdle', label: 'Idling between loads', unit: 'share', value: ratio(on, on + off), count: done.length, say: (v) => `The engine ran ${pct(v)} of the standing time.` }),
  ] };
}

const PLACE_NAMES: Record<StopPlace, string> = {
  shipper: 'At shippers', receiver: 'At receivers', fuel: 'At fuel stops', longRest: 'On long rests', quick: 'On quick stops', traffic: 'Stopped in traffic', truckStop: 'At truck stops',
};
const WEATHER_NAMES: Record<WeatherBin, string> = { cold: 'in cold weather', mild: 'in mild weather', hot: 'in hot weather', unknown: 'any weather' };

export function idleFacts(rows: readonly Row[], habits: Habits, galPerH: number): FactGroup {
  const facts: Fact[] = [];
  const trips = rows.filter((r) => r.kind === 'trip').length;
  for (const [place, bins] of Object.entries(habits.idle.cells)) {
    for (const [bin, x] of Object.entries(bins)) {
      if (x.measuredS < DRIVER.idle.minMeasuredS) continue;
      facts.push(fact({ id: `idle-${place}-${bin}`, label: `${PLACE_NAMES[place as StopPlace]}, ${WEATHER_NAMES[bin as WeatherBin]}`, unit: 'share', value: x.onS / x.measuredS, count: rows.length, min: 1, say: (v) => `The engine runs ${pct(v)} of the time.` }));
    }
  }
  // estimated from every recorded stop and the learned shares
  let idleS = 0;
  for (const r of rows) for (const s of r.stops) idleS += idlePlan({ [s.place]: (s.endTs - s.startTs) / 1000 }, habits.idle, s.weather, galPerH).idleS;
  const days = sum(rows.map((r) => (r.endTs - r.startTs) / 86_400_000));
  const perDay = days > 0 && idleS > 0 ? idleS / days : null;
  facts.push(fact({ id: 'idleDay', label: 'Idling per day', unit: 's', value: perDay, count: trips, say: (v) => `About ${dur(v)}, about ${num((v / 3600) * galPerH, 1)} gallons.` }));
  facts.push(fact({ id: 'idleWeek', label: 'Idling per week', unit: 's', value: perDay === null ? null : perDay * 7, count: trips, say: (v) => `About ${dur(v)}, about ${num((v / 3600) * galPerH, 1)} gallons.` }));
  facts.push(fact({ id: 'dash', label: 'Agreement with the dash', unit: 'factor', of: 'fill-ups', min: 1, value: habits.idle.dashIntervals ? habits.idle.dashFactor : null, count: habits.idle.dashIntervals, say: (v) => `Idle hours are scaled by ${num(v, 2)} to match the engine hours on the dash.` }));
  return { id: 'idle', title: 'Idling', facts };
}

interface Mix { grossLb: number | null; tempC: number | null; climbPerM: number | null }
/** What an interval was like, from the trips inside it, by their share of the time. */
function mixOf(k: FillupInterval, trips: readonly Trip[]): Mix {
  const acc = { grossLb: [0, 0], tempC: [0, 0], climbPerM: [0, 0] };
  for (const t of trips) {
    if (t.startTs === null || t.endTs === null) continue;
    const w = Math.max(0, Math.min(t.endTs, k.toTs) - Math.max(t.startTs, k.fromTs));
    if (!w) continue;
    const add = (key: keyof Mix, v: number | null | undefined): void => { if (v != null) { acc[key][0]! += v * w; acc[key][1]! += w; } };
    add('grossLb', t.weight?.grossLb.v);
    add('tempC', t.weather?.tempMeanC);
    const miles = t.miles.gps ?? t.miles.loaded?.v;
    add('climbPerM', t.terrain && miles ? t.terrain.climbM / (miles * M_PER_MI) : null);
  }
  const get = (x: number[]): number | null => (x[1]! > 0 ? x[0]! / x[1]! : null);
  return { grossLb: get(acc.grossLb), tempC: get(acc.tempC), climbPerM: get(acc.climbPerM) };
}

export interface FuelFactsInput { intervals: readonly FillupInterval[]; trips: readonly Trip[]; gaps: readonly Gap[] }

export function fuelFacts(i: FuelFactsInput, c: { units: Units }): FactGroup {
  const usable = i.intervals.filter((k) => k.usable && k.mpg !== null).map((k) => {
    const secs = k.engineTime?.trackDrivingS ?? 0;
    return { mpg: k.mpg!, mps: k.milesGps !== null && secs > 0 ? (k.milesGps * M_PER_MI) / secs : null, ...mixOf(k, i.trips) };
  });
  type U = (typeof usable)[number];
  const bars: [string, string, (u: U) => boolean][] = [
    ['speed-slow', `Under ${speedText(DRIVER.facts.mpgSplitMph * MPS_PER_MPH, c.units)} average`, (u) => u.mps !== null && u.mps < DRIVER.facts.mpgSplitMph * MPS_PER_MPH],
    ['speed-fast', `${speedText(DRIVER.facts.mpgSplitMph * MPS_PER_MPH, c.units)} or more`, (u) => u.mps !== null && u.mps >= DRIVER.facts.mpgSplitMph * MPS_PER_MPH],
    ['weight-light', 'Lighter loads', (u) => u.grossLb !== null && u.grossLb <= DRIVER.heavyGrossLb],
    ['weight-heavy', 'Heavier loads', (u) => u.grossLb !== null && u.grossLb > DRIVER.heavyGrossLb],
    ['temp-cold', 'Cold weather', (u) => u.tempC !== null && (u.tempC * 9) / 5 + 32 < DRIVER.idle.coldF],
    ['temp-mild', 'Mild weather', (u) => u.tempC !== null && (u.tempC * 9) / 5 + 32 >= DRIVER.idle.coldF && (u.tempC * 9) / 5 + 32 <= DRIVER.idle.hotF],
    ['temp-hot', 'Hot weather', (u) => u.tempC !== null && (u.tempC * 9) / 5 + 32 > DRIVER.idle.hotF],
    ['terrain-flat', 'Flatter country', (u) => u.climbPerM !== null && u.climbPerM < DRIVER.facts.hillyClimbPerM],
    ['terrain-hilly', 'Hillier country', (u) => u.climbPerM !== null && u.climbPerM >= DRIVER.facts.hillyClimbPerM],
  ];
  const facts: Fact[] = bars.map(([id, label, test]) => {
    const xs = usable.filter(test).map((u) => u.mpg);
    return fact({ id: `mpg-${id}`, label: `Fuel mileage: ${label.toLowerCase()}`, unit: 'mpg', of: 'fill-ups', min: DRIVER.facts.fuelIntervals, value: median(xs), count: xs.length, say: (v) => `${num(v, 1)} miles per gallon.` });
  });
  const loaded = i.trips.filter((t) => t.status === 'closed' && t.fuel?.gal != null && t.miles.loaded);
  const empty = i.gaps.flatMap((g) => g.pieces).filter((p) => p.fuel.gal !== null && p.emptyMiles !== null && p.emptyMiles.v > 0);
  const per = (gal: number, miles: number): number | null => ratio(gal * 1000, miles);
  facts.push(fact({ id: 'galLoaded', label: 'Fuel per 1,000 miles on loads', unit: 'gal', value: per(sum(loaded.map((t) => t.fuel.gal!)), sum(loaded.map((t) => t.miles.loaded!.v))), count: loaded.length, say: (v) => `${num(v)} gallons.` }));
  facts.push(fact({ id: 'galEmpty', label: 'Fuel per 1,000 miles empty', unit: 'gal', value: per(sum(empty.map((p) => p.fuel.gal!)), sum(empty.map((p) => p.emptyMiles!.v))), count: empty.length, say: (v) => `${num(v)} gallons.` }));
  const withIdle = i.trips.filter((t) => t.status === 'closed' && t.fuel?.gal != null && t.fuel.idleGal != null);
  facts.push(fact({ id: 'idleFuel', label: 'Fuel spent idling on loads', unit: 'share', value: ratio(sum(withIdle.map((t) => t.fuel.idleGal!)), sum(withIdle.map((t) => t.fuel.gal!))), count: withIdle.length, say: (v) => `${pct(v)} of the fuel went to idling, ${pct(1 - v)} to driving.` }));
  return { id: 'fuel', title: 'Fuel', facts };
}
