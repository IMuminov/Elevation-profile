// At the shipper and the receiver: arriving, waiting, service, leaving. Built on the moments the work model already has
// (seen at the pins, the Picked up tap, hand corrections). Pure.
import { DRIVER } from '../config';
import { exactPinOf } from '../loads/pin';
import { parseStopWhen, stopInstant } from '../loads/time';
import { MPS_PER_MPH } from '../truck/config';
import type { LngLat } from '../types';
import { haversine } from '../util/geo';
import type { Seen } from '../work/atPin';
import type { FactSample } from '../work/dayFacts';
import type { Trip } from '../work/types';
import { weightedMedian } from '../habits/days';
import { habit, weightedMean, weightedQuantile, weightOfAge } from './stats';
import type { FacilityFigures, FacilityMoments, FacilityStats, Habit, Row } from './types';

/** The slow unbroken time just before arriving, near the pin. */
export function gateCrawlS(samples: readonly FactSample[], at: LngLat, arrivedTs: number): number {
  let from = arrivedTs;
  for (let i = samples.length - 1; i >= 0; i--) {
    const s = samples[i]!;
    if (s.t1 > arrivedTs + 1000) continue;
    if (from - s.t1 > 1000 || s.v >= DRIVER.gate.speedMph * MPS_PER_MPH || haversine([s.lng, s.lat], at) > DRIVER.gate.radiusM) break;
    from = s.t0;
  }
  return (arrivedTs - from) / 1000;
}

type TripMoments = Pick<Trip, 'id' | 'load' | 'pickup' | 'delivery'>;

/** Both ends of a trip. A time seen at the pin beats the button for leaving; a hand correction beats both. */
export function facilityOf(trip: TripMoments, seen: Seen | undefined, samples: readonly FactSample[]): FacilityMoments[] {
  return (['shipper', 'receiver'] as const).map((role) => {
    const shipper = role === 'shipper';
    const stop = shipper ? trip.load.pickup : trip.load.delivery;
    const m = shipper ? trip.pickup : trip.delivery;
    const at = exactPinOf(stop)?.at ?? null;
    const apptTs = stopInstant(stop, 'start');
    const timed = parseStopWhen(stop?.when)?.minutes != null;
    const arrivedTs = m.arrive?.src === 'gps' || m.arrive?.src === 'override' ? m.arrive.ts : null;
    const seenLeft = shipper ? seen?.moments.pickupEndTs : seen?.moments.deliveryEndTs;
    const d = m.depart;
    const leftTs = d?.src === 'override' ? d.ts : seenLeft ?? (d && (d.src === 'gps' || d.src === 'button') ? d.ts : null);
    const tap = shipper ? Date.parse(trip.load.pickedUpAt ?? '') : NaN;
    return {
      role, loadId: trip.id, at, apptTs, timed, arrivedTs, leftTs,
      gateCrawlS: at && arrivedTs !== null ? gateCrawlS(samples, at, arrivedTs) : null,
      serviceS: arrivedTs !== null && leftTs !== null && apptTs !== null ? (leftTs - Math.max(arrivedTs, apptTs)) / 1000 : null,
      earlyByS: arrivedTs !== null && apptTs !== null && timed ? (apptTs - arrivedTs) / 1000 : null,
      afterPickupS: Number.isFinite(tap) && leftTs !== null && leftTs > tap ? (leftTs - tap) / 1000 : null,
    };
  });
}

interface Visit extends FacilityMoments { w: number }
type Key = 'serviceS' | 'afterPickupS' | 'gateCrawlS' | 'earlyByS';
const values = (xs: readonly Visit[], k: Key): { id: string; v: number; w: number }[] =>
  xs.flatMap((x) => { const v = x[k]; return v === null ? [] : [{ id: x.loadId, v, w: x.w }]; });

/** Overall figures, or a facility's own pulled toward the overall ones. */
function figures(xs: readonly Visit[], overall: FacilityFigures | null): FacilityFigures {
  const one = (k: Key, base: Habit | undefined): Habit => {
    const own = values(xs, k);
    if (!overall) return habit(own);
    const n = own.length, p = DRIVER.facility.priorVisits;
    if (n < DRIVER.facility.minVisits || !base) return { ...(base ?? { value: null, average: null }), loads: n };
    const pull = (v: number | null, b: number | null): number | null => (v === null ? b : b === null ? v : (n * v + p * b) / (n + p));
    return { value: pull(weightedMedian(own), base.value), average: pull(weightedMean(own), base.average), loads: n };
  };
  const service = values(xs, 'serviceS');
  const lo = weightedQuantile(service, 0.1), hi = weightedQuantile(service, 0.9);
  return {
    service: one('serviceS', overall?.service), afterPickup: one('afterPickupS', overall?.afterPickup),
    gateCrawl: one('gateCrawlS', overall?.gateCrawl), earlyBy: one('earlyByS', overall?.earlyBy),
    serviceRange: service.length >= (overall ? DRIVER.facility.minVisits : DRIVER.minLoads) && lo !== null && hi !== null ? [lo, hi] : null,
  };
}

export function learnFacility(rows: readonly Pick<Row, 'endTs' | 'facility'>[], now: number): FacilityStats {
  const all: Visit[] = rows.flatMap((r) => r.facility.map((f) => ({ ...f, w: weightOfAge(r.endTs, now) })));
  const of = (role: 'shipper' | 'receiver'): Visit[] => all.filter((v) => v.role === role);
  const shipper = figures(of('shipper'), null), receiver = figures(of('receiver'), null);
  const groups: { role: 'shipper' | 'receiver'; at: LngLat; xs: Visit[] }[] = [];
  for (const v of all) {
    if (!v.at) continue;
    const g = groups.find((x) => x.role === v.role && haversine(x.at, v.at!) <= DRIVER.facility.sameM);
    if (g) g.xs.push(v); else groups.push({ role: v.role, at: v.at, xs: [v] });
  }
  const places = groups.filter((g) => g.xs.length >= DRIVER.facility.minVisits)
    .map((g) => ({ role: g.role, at: g.at, visits: g.xs.length, figures: figures(g.xs, g.role === 'shipper' ? shipper : receiver) }));
  return { shipper, receiver, places };
}

/** The facility's own figures when it has been visited enough, else the overall ones. */
export function figuresFor(stats: FacilityStats, role: 'shipper' | 'receiver', at: LngLat | null): FacilityFigures {
  const own = at ? stats.places.find((p) => p.role === role && haversine(p.at, at) <= DRIVER.facility.sameM) : undefined;
  return own?.figures ?? stats[role];
}
