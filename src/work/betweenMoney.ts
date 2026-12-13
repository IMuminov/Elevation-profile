// What between loads costs in a week (docs/WEEKS_TRIPS_PLAN.md §4.6): the fuel of its gap pieces, and the residuals of
// the week's truck and fixed costs once every trip of the week has taken its share. Pure.
import type { BetweenMoney, TripMoneyIn } from '../money/ledger';

export interface WeekCosts {
  /** The week's truck mileage + maintenance (§4.7). */ truckUsd: number;
  /** The week's fixed costs (the carrier's deductions, or the typed weekly costs for the days counted). */ fixedUsd: number;
  /** Σ of the week's gap pieces' fuel; null when one is unknown. */ betweenFuelUsd: number | null;
}

/**
 * fuel  = Σ of the gap pieces
 * truck = the week's truck mileage and maintenance − Σ trips' truck     (the empty miles' share)
 * fixed = the week's fixed costs − Σ trips' fixed                       (the hours not on a load)
 * cost  = fuel + truck + fixed; null while the fuel is unknown.
 */
export function betweenMoney(week: WeekCosts, trips: readonly Pick<TripMoneyIn, 'truckUsd' | 'fixedUsd'>[]): BetweenMoney {
  const truckUsd = week.truckUsd - trips.reduce((t, m) => t + (m.truckUsd ?? 0), 0);
  const fixedUsd = week.fixedUsd - trips.reduce((t, m) => t + (m.fixedUsd ?? 0), 0);
  return { fuelUsd: week.betweenFuelUsd, truckUsd, fixedUsd, costUsd: week.betweenFuelUsd === null ? null : week.betweenFuelUsd + truckUsd + fixedUsd };
}

/** What the empty running adds to every loaded mile (§4.8); null without loaded miles or a cost. */
export const betweenPerLoadedMile = (costUsd: number | null, loadedMiles: number): number | null => (costUsd !== null && loadedMiles > 0 ? costUsd / loadedMiles : null);
