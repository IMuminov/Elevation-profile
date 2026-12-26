// A trip's money (docs/WEEKS_TRIPS_PLAN.md §4.6): gross − cut − fuel − tolls = earned (the ledger's load net), then
// − the truck's costs for the loaded miles − its share of the week's fixed costs by its hours = net. Pure.
import { WORK } from '../config';
import type { FuelRecord } from '../loads/fuelRecord';
import { weeklyFixedTotal } from '../money/costs';
import { loadMoney, type LedgerInputs } from '../money/ledger';
import { noFuel } from './gaps';
import { tripRates } from './rates';
import type { FuelShare, Trip, TripMoney } from './types';

export interface TripMoneyCtx {
  /** The ledger's inputs: the typed costs, the statements, and every trip's fuel. */ ledger: LedgerInputs;
  now: number;
}

/** The carrier's truck-mileage rate for a week: the statement's charge ÷ its miles when settled, else the newest rate; 0 without one. */
export function mileageRateFor(inp: LedgerInputs, weekKey: string | null): number {
  const sw = weekKey ? inp.settled?.week(weekKey) ?? null : null;
  if (sw?.truckMiles) return sw.truckMileageUsd / sw.truckMiles;
  return inp.settled?.mileageRate()?.perMi ?? 0;
}

/** A week's fixed costs for the hours of its trips: a settled week's other deductions, else the typed weekly costs. */
export function weekFixedFor(inp: LedgerInputs, weekKey: string | null): number {
  if (weekKey === null) return 0;
  const sw = inp.settled?.week(weekKey) ?? null;
  return sw ? sw.otherUsd : weeklyFixedTotal(inp.costs, (inp.settled?.mileageRate() ?? null) !== null);
}

/** The trip's hours up to now (from arriving at the shipper to leaving the receiver). */
export const tripHours = (t: Pick<Trip, 'startTs' | 'endTs'>, now: number): number =>
  t.startTs === null ? 0 : Math.max(0, Math.min(t.endTs ?? now, now) - t.startTs) / 3_600_000;

/** Moving seconds over the trip's phases; null without a track. */
const movingOf = (t: Pick<Trip, 'phases'>): number | null => (t.phases.length && t.phases.every((p) => p.time.movingS !== null) ? t.phases.reduce((s, p) => s + p.time.movingS!, 0) : null);

export function tripMoney(t: Trip, ctx: TripMoneyCtx): TripMoney {
  const inp = ctx.ledger;
  const m = loadMoney(t.load, inp);
  const loaded = t.miles.loaded?.v ?? null;
  const truckUsd = loaded === null ? null : loaded * (mileageRateFor(inp, t.weekKey) + inp.costs.maintPerMile);
  const hours = tripHours(t, ctx.now);
  const fixedUsd = (weekFixedFor(inp, t.weekKey) / WORK.hoursPerWeek) * hours;
  const netUsd = m.netUsd === null || truckUsd === null ? null : m.netUsd - truckUsd - fixedUsd;
  const money = { grossUsd: m.grossUsd, cutUsd: m.cutUsd, fuelUsd: m.fuelUsd, tollsUsd: m.tollsUsd, earnedUsd: m.netUsd, truckUsd, fixedUsd, netUsd, settlementId: m.settlementId ?? t.load.settlementId ?? null, tollsKnown: m.tollsKnown };
  // per hour only once the trip is over: the whole load's net over the hours so far is not a rate
  const over = t.status === 'closed';
  return { ...money, rates: tripRates(money, loaded, over && hours > 0 ? hours : null, over ? movingOf(t) : null) };
}

/** Why a trip has no net (for "the work view lacks …"), or null when it has one. */
export function lacking(t: Trip): string | null {
  const name = t.load.loadNo ?? t.id;
  if (t.money.grossUsd === null) return `${name}: no rate`;
  if (t.money.fuelUsd === null) return `${name}: fuel not known yet`;
  if (t.money.truckUsd === null) return `${name}: no loaded miles`;
  return t.money.netUsd === null ? name : null;
}

/**
 * The fuel plan of a booked trip (§4.4): the saved estimate's share for the loaded miles, all of it pending. Null without
 * a priced estimate.
 */
export function fuelPlanOf(rec: FuelRecord | null | undefined): FuelShare | null {
  if (!rec || rec.costUsd === null || !(rec.gallons > 0)) return null;
  const all = rec.loadedMiles + rec.deadheadMiles;
  const share = all > 0 ? rec.loadedMiles / all : 1;
  const gal = rec.gallons * share, usd = rec.costUsd * share;
  return { ...noFuel(), gal, usd, method: 'estimate', pendingGal: gal, pendingUsd: usd };
}
