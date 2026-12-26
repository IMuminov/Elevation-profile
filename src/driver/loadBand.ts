// How tight a load is: the hours from its start to its delivery target, per 1,000 miles, on the owner's scale. Pure.
import { DRIVER } from '../config';
import type { Stop } from '../loads/api';
import { parseStopWhen, stopInstant } from '../loads/time';
import type { At, Trip } from '../work/types';
import { M_PER_MI } from '../util/units';
import { bandOf } from './bands';
import type { Band, BandLimits, LoadLabel, StartFrom } from './types';

export interface Target {
  /** The aim (null: a date with no time has none) and the latest time still on time. */ aimTs: number | null; deadlineTs: number;
  kind: 'range' | 'single' | 'date';
}

/** What a stop's appointment asks for; null with no readable date. */
export function targetOf(stop: Stop | null | undefined): Target | null {
  const w = parseStopWhen(stop?.when);
  const start = stopInstant(stop, 'start'), end = stopInstant(stop, 'end');
  if (!w || start === null || end === null) return null;
  if (w.minutes === null) return { aimTs: null, deadlineTs: end, kind: 'date' };
  if (w.endMinutes === w.minutes && !w.endDate) return { aimTs: start, deadlineTs: start + DRIVER.singleTimeGraceMin * 60_000, kind: 'single' };
  return { aimTs: start, deadlineTs: end, kind: 'range' };
}

/** A time that really happened (the recorder, a button, a hand correction), not an appointment standing in. */
export const realTs = (m: At | null | undefined): number | null => (m && (m.src === 'gps' || m.src === 'button' || m.src === 'override') ? m.ts : null);

export interface LabelInput {
  trip: Pick<Trip, 'id' | 'load' | 'status' | 'pickup' | 'delivery' | 'miles'>;
  /** The usual time at this shipper (s), once learned. */ usualServiceS: number | null;
  /** Metres driven since leaving the shipper, for a load on the road; null: not known. */ drivenM: number | null;
  now: number;
}

/** The label; null with no scale, no readable delivery date or no miles. */
export function labelLoad(i: LabelInput, limits: BandLimits | null): LoadLabel | null {
  const { trip, now } = i;
  if (!limits) return null;
  const t = targetOf(trip.load.delivery);
  if (!t) return null;
  const targetTs = t.aimTs ?? t.deadlineTs;
  const loaded = trip.load.miles.loaded;
  const totalMi = loaded !== null && loaded > 0 ? loaded : trip.miles.loaded?.v ?? null;
  if (totalMi === null || !(totalMi > 0)) return null;
  let distanceM = totalMi * M_PER_MI;
  const appt = stopInstant(trip.load.pickup, 'start');
  const timedAppt = parseStopWhen(trip.load.pickup?.when)?.minutes != null ? appt : null;
  const departed = realTs(trip.pickup.depart);
  let startTs: number, startFrom: StartFrom;
  if (trip.status === 'loaded' && i.drivenM !== null && departed !== null && distanceM - i.drivenM >= M_PER_MI) {
    startTs = now; startFrom = 'now'; distanceM -= i.drivenM;
  } else if (departed !== null) {
    startTs = departed; startFrom = 'departed';
  } else if (appt !== null) {
    startTs = appt + (i.usualServiceS ?? 0) * 1000; startFrom = i.usualServiceS === null ? 'appointment' : 'usualService';
  } else return null;
  const availableS = (targetTs - startTs) / 1000;
  const miles = distanceM / M_PER_MI;
  const hoursPer1000 = availableS / 3600 / (miles / 1000);
  const band = bandOf(hoursPer1000, limits);
  // leaving on time means arriving on time too
  const arrived = realTs(trip.delivery.arrive) ?? realTs(trip.delivery.depart);
  return {
    loadId: trip.id, band, heroic: band === 'impossible' && arrived !== null && arrived <= t.deadlineTs,
    startTs, targetTs, startFrom, beforeLoading: startFrom === 'appointment', byEndOfDay: t.kind === 'date',
    distanceM, availableS, hoursPer1000, spareS: availableS - limits.floor * (miles / 1000) * 3600,
    givenS: timedAppt === null ? null : (targetTs - timedAppt) / 1000, hadS: departed === null ? null : (targetTs - departed) / 1000,
  };
}

/** "2 tight, 1 normal": the labelled trips of each week by band. */
export function weekBandCounts(trips: readonly Pick<Trip, 'id' | 'weekKey'>[], labels: ReadonlyMap<string, LoadLabel>): Map<string, Partial<Record<Band, number>>> {
  const out = new Map<string, Partial<Record<Band, number>>>();
  for (const t of trips) {
    const l = labels.get(t.id);
    if (!l || !t.weekKey) continue;
    const week = out.get(t.weekKey) ?? {};
    week[l.band] = (week[l.band] ?? 0) + 1;
    out.set(t.weekKey, week);
  }
  return out;
}
