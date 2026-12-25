// The sentences and lists of the screens, from the worked-out figures. Plain English. Pure.
import type { PastPrediction, Score } from '../driver/backtest';
import type { Method } from '../driver/arrival';
import type { Fact, FactUnit } from '../driver/facts/kit';
import type { Prediction } from '../driver/predict';
import type { StopPlace } from '../driver/types';
import { distText, dur, num, pct, speedText, when } from '../driver/words';
import { stopInstant } from '../loads/time';
import { placeName, placeOf } from '../loads/summary';
import type { Units } from '../util/units';
import type { Trip } from '../work/types';

export const lane = (t: Trip): string => `${placeName(placeOf(t.load.pickup))} → ${placeName(placeOf(t.load.delivery))}`;

const tripTs = (t: Trip): number => t.delivery.arrive?.ts ?? t.endTs ?? t.startTs ?? stopInstant(t.load.pickup, 'start') ?? 0;
/** Finished loads, newest first. */
export const pastTrips = (trips: readonly Trip[]): Trip[] => trips.filter((t) => t.status === 'closed').sort((a, b) => tripTs(b) - tripTs(a));
/** Loads not finished, the next one first. */
export const aheadTrips = (trips: readonly Trip[]): Trip[] => trips.filter((t) => t.status !== 'closed').sort((a, b) => tripTs(a) - tripTs(b));

export const dayText = (ts: number): string => new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
export const tripDay = (t: Trip): string => { const ts = tripTs(t); return ts ? dayText(ts) : 'Date not known'; };

export const PLACE_WORDS: Record<StopPlace, string> = {
  shipper: 'At the shipper', receiver: 'At the receiver', fuel: 'Fuel stops', longRest: 'Long rests', quick: 'Quick stops', traffic: 'In traffic', truckStop: 'Truck stops',
};

/** The arrival at the cruising speed with no stops, for when habits are off. Null: not enough to go on. */
export function plainArrival(t: Trip, p: Prediction, now: number): { driveS: number; arriveTs: number } | null {
  const driveS = p.road?.plainS ?? null;
  if (driveS === null) return null;
  const appt = stopInstant(t.load.pickup, 'start');
  const left = t.status === 'loaded' ? now : appt === null ? p.shipper.leaveTs : Math.max(now, appt);
  return left === null ? null : { driveS, arriveTs: left + driveS * 1000 };
}

export const METHOD_WORDS: Record<Method, string> = {
  arrival: 'What this screen tells you', plain: 'Just miles at your cruising speed', pace: 'From your usual pace', buildUp: 'Adding up the road and your stops',
};
export const METHOD_ORDER: readonly Method[] = ['arrival', 'plain', 'pace', 'buildUp'];

/** "Usually off by 35 min. It tends to guess 10 min too late." */
export function scoreText(s: Pick<Score, 'offByS' | 'leansS'>): string {
  if (s.offByS === null) return 'Not enough loads yet.';
  const lean = s.leansS === null || Math.abs(s.leansS) < 60 ? '' : ` It tends to guess ${dur(s.leansS)} too ${s.leansS > 0 ? 'late' : 'early'}.`;
  return `Usually off by ${dur(s.offByS)}.${lean}`;
}

export function pastGuessText(p: PastPrediction, stop: Trip['load']['delivery']): string | null {
  if (p.predictedArrivalTs === null) return null;
  return `Worked out afterwards: from what was known at the shipper, the guess was ${when(p.predictedArrivalTs, stop)}. You got there ${when(p.actualArrivalTs, stop)}.`;
}

export function valueText(v: number, unit: FactUnit, units: Units): string {
  switch (unit) {
    case 's': return dur(v);
    case 'share': return pct(v);
    case 'mps': return speedText(v, units);
    case 'm': return distText(v, units);
    default: return num(v, 1);
  }
}

/** The bars of a fact's chart: only what is above nothing, with each bar's share of the longest. */
export function bars(f: Fact, units: Units): { label: string; text: string; share: number }[] {
  const xs = (f.series ?? []).filter((x) => x.value > 0);
  const max = Math.max(...xs.map((x) => x.value), 0);
  return xs.map((x) => ({ label: x.label, text: valueText(x.value, f.unit, units), share: x.value / max }));
}
