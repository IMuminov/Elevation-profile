// Totals of the saved fuel estimates of one week (pure): gallons, miles, mpg and the cost of the loads that have one.
import type { FuelRecord } from '../loads/fuelRecord';
import type { Week } from '../loads/weeks';

export interface WeekFuel {
  /** Loads of the week with a saved estimate. */
  estimated: number;
  gallons: number;
  miles: number;
  /** miles ÷ gallons over the estimated loads; null when there are none. */
  mpg: number | null;
  /** Sum of the saved costs; null while none has a cost. */
  costUsd: number | null;
}

export function weekFuel(w: Week, records: ReadonlyMap<string, FuelRecord>): WeekFuel {
  let estimated = 0;
  let gallons = 0;
  let miles = 0;
  let cost = 0;
  let priced = 0;
  for (const l of w.loads) {
    const r = records.get(l.id);
    if (!r) continue;
    estimated++;
    gallons += r.gallons;
    miles += r.loadedMiles + r.deadheadMiles;
    if (r.costUsd !== null) { cost += r.costUsd; priced++; }
  }
  return { estimated, gallons, miles, mpg: gallons > 0 ? miles / gallons : null, costUsd: priced ? cost : null };
}
