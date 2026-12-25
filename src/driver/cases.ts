// One record per finished load with what really happened, for lateness, the report card and the facts. Pure.
import { DRIVER } from '../config';
import { exactPinOf } from '../loads/pin';
import { parseStopWhen, stopInstant } from '../loads/time';
import { holesOf, type FactSample } from '../work/dayFacts';
import type { Trip } from '../work/types';
import { samplesBetween } from './halts';
import { realTs, targetOf, type Target } from './loadBand';
import type { LngLat } from '../types';
import type { LoadLabel, Row } from './types';

export interface LoadCase {
  trip: Trip; row: Row | null; label: LoadLabel | null;
  /** The delivery asked for, and when the truck got there. */ target: Target | null; arrivedTs: number | null;
  pickupTarget: Target | null;
  /** The pickup appointment, only when it has a time. */ apptTs: number | null;
  arrivedShipperTs: number | null; leftTs: number | null;
  shipperPin: LngLat | null;
  /** Driving the recording missed: a hole the truck moved across. */ holeS: number; holeM: number;
  /** Stopped on the road: the drive less the time moving (null: no row). */ roadStoppedS: number | null; movingS: number | null;
}

export function casesOf(trips: readonly Trip[], rows: readonly Row[], labels: ReadonlyMap<string, LoadLabel>, samples: readonly FactSample[]): LoadCase[] {
  const byLoad = new Map(rows.filter((r) => r.kind === 'trip').map((r) => [r.loadId, r]));
  return trips.filter((t) => t.status === 'closed').map((trip): LoadCase => {
    const row = byLoad.get(trip.id) ?? null;
    const facility = row?.facility[0];
    const timed = parseStopWhen(trip.load.pickup?.when)?.minutes != null;
    const arrivedTs = realTs(trip.delivery.arrive);
    const leftTs = row ? row.legStartTs : realTs(trip.pickup.depart);
    let holeS = 0, holeM = 0, movingS: number | null = null, roadStoppedS: number | null = null;
    if (row) {
      for (const h of holesOf(samplesBetween(samples, row.legStartTs, row.legEndTs))) {
        if (h.movedM > DRIVER.paceHoleM) { holeS += (h.toTs - h.fromTs) / 1000; holeM += h.movedM; }
      }
      movingS = row.speed.all.movingS + holeS;
      roadStoppedS = (row.legEndTs - row.legStartTs) / 1000 - movingS;
    }
    return {
      trip, row, label: labels.get(trip.id) ?? null, target: targetOf(trip.load.delivery), arrivedTs,
      pickupTarget: targetOf(trip.load.pickup), apptTs: timed ? stopInstant(trip.load.pickup, 'start') : null,
      arrivedShipperTs: facility?.arrivedTs ?? realTs(trip.pickup.arrive), leftTs,
      shipperPin: exactPinOf(trip.load.pickup)?.at ?? null, holeS, holeM, movingS, roadStoppedS,
    };
  });
}
