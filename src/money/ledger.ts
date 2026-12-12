// The ONE place that subtracts the company cut, fuel, DEF, tolls, fixed costs, maintenance and one-off expenses. Pure.
// A load or week on a pay settlement uses the statement's figures: they supersede estimates and typed costs (settled.ts).
// Loads, Finance and Trips all call this, so the same load shows the same net everywhere. Missing fuel is never $0.
import { LOADS_UI, TRIP } from '../config';
import type { Load } from '../loads/api';
import { barMiles, truckMilesOf } from '../loads/summary';
import { weeklyFixedTotal, type CostSettings } from './costs';
import type { MeasuredLoad } from './measured';
import type { SettledLookup } from './settled';

/** `measured`: the fill-ups give most of the gallons (TRIP.costs.measuredMinShare); `modelled`: the fuel model on the
 *  recorded track gives most of them; `estimated`: the load's saved estimate (no track). */
export type FuelSource = 'statement' | 'measured' | 'modelled' | 'estimated';

export interface FuelEstimate { costUsd: number | null; gallons?: number }

/** What the ledger reads: the typed costs, the saved estimate of a load, and what Trips measured. */
export interface LedgerInputs {
  costs: CostSettings;
  estimate(loadId: string): FuelEstimate | null | undefined;
  measured(loadId: string): MeasuredLoad | null | undefined;
  /** Default LOADS_UI.companyCutPercent. */
  cutPercent?: number;
  /** The pay settlements: what they charged and paid wins (src/money/settled.ts). */
  settled?: SettledLookup;
}

export interface LoadMoney {
  loadId: string;
  grossUsd: number | null;
  /** The company's share of the gross; null without a rate. */
  cutUsd: number | null;
  fuelUsd: number | null;
  fuelSource: FuelSource | null;
  fuelGal: number | null;
  /** Measured DEF, else gallons × share × price; null while the gallons are unknown. */
  defUsd: number | null;
  tollsUsd: number;
  /** gross − cut − fuel − DEF − tolls; null without a rate or without fuel ("fuel pending"). */
  netUsd: number | null;
  loadedMiles: number | null;
  /** The settlement this load's money comes from, or null (estimates and typed costs). */
  settlementId: string | null;
}

const cutOf = (i: Pick<LedgerInputs, 'cutPercent'>): number => i.cutPercent ?? LOADS_UI.companyCutPercent;

/** The company's cut of a rate. */
export const companyCut = (rate: number, cutPercent: number = LOADS_UI.companyCutPercent): number => rate * (cutPercent / 100);
/** A rate after the company cut. */
export const afterCut = (rate: number, cutPercent: number = LOADS_UI.companyCutPercent): number => rate - companyCut(rate, cutPercent);

/** DEF dollars for some diesel gallons (the typed DEF price, else the assumed one). */
export const defFromGallons = (gal: number, c: CostSettings): number => gal * TRIP.costs.defShareOfDiesel * (c.defPerGal ?? TRIP.costs.defPerGalAssumed);

/** The arithmetic of one load's net; null while the rate or the fuel is missing. */
export function netOf(p: { rate: number | null; fuelUsd: number | null; defUsd: number | null; tollsUsd: number; cutPercent?: number }): number | null {
  if (p.rate === null || p.fuelUsd === null) return null;
  return afterCut(p.rate, p.cutPercent) - p.fuelUsd - (p.defUsd ?? 0) - p.tollsUsd;
}

export function loadMoney(load: Load, inp: LedgerInputs): LoadMoney {
  const st = inp.settled?.load(load.id) ?? null;
  if (st) {
    const m = inp.measured(load.id) ?? null;
    const defUsd = m ? m.defUsd : defFromGallons(st.fuelGal, inp.costs); // DEF is not on the statement
    return {
      loadId: load.id, grossUsd: st.grossUsd, cutUsd: st.cutUsd, fuelUsd: st.fuelUsd, fuelSource: 'statement', fuelGal: st.fuelGal,
      defUsd, tollsUsd: st.tollsUsd, netUsd: st.grossUsd - st.cutUsd - st.fuelUsd - defUsd - st.tollsUsd,
      loadedMiles: m?.loadedMiles ?? barMiles(load), settlementId: st.settlementId,
    };
  }
  const m = inp.measured(load.id) ?? null;
  const est = inp.estimate(load.id) ?? null;
  const rate = typeof load.rate === 'number' ? load.rate : null;
  let fuelUsd: number | null = null, fuelSource: FuelSource | null = null, fuelGal: number | null = null;
  if (m) { fuelUsd = m.fuelUsd; fuelSource = m.measuredShare >= TRIP.costs.measuredMinShare ? 'measured' : 'modelled'; fuelGal = m.fuelGal; }
  else if (est && typeof est.costUsd === 'number') { fuelUsd = est.costUsd; fuelSource = 'estimated'; fuelGal = est.gallons ?? null; }
  const defUsd = m ? m.defUsd : fuelGal !== null ? defFromGallons(fuelGal, inp.costs) : null;
  const tollsUsd = inp.costs.tolls[load.id] ?? 0;
  const cutPercent = inp.cutPercent;
  return {
    loadId: load.id, grossUsd: rate, cutUsd: rate === null ? null : companyCut(rate, cutOf(inp)),
    fuelUsd, fuelSource, fuelGal, defUsd, tollsUsd,
    netUsd: netOf({ rate, fuelUsd, defUsd, tollsUsd, cutPercent }),
    loadedMiles: m?.loadedMiles ?? barMiles(load), settlementId: null,
  };
}

const DAY_MS = 86_400_000;
/** Days of the week starting `monday` that have begun by `today` (both local dates), 1–7. */
export function daysSoFar(monday: string, today: string): number {
  const d = Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${monday}T00:00:00Z`)) / DAY_MS) + 1;
  return Math.max(1, Math.min(TRIP.costs.daysPerWeek, Number.isFinite(d) ? d : TRIP.costs.daysPerWeek));
}

/** Days counted for the week's fixed costs: 7 for a past week, the days so far for the current one (and for a future one, 1). */
export const daysCounted = (monday: string, today: string): number => daysSoFar(monday, today);

const addDays = (date: string, n: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

export interface WeekMoney {
  loads: LoadMoney[];
  grossUsd: number;
  cutUsd: number;
  /** Fuel and DEF of the loads whose fuel is known. */
  fuelUsd: number | null;
  defUsd: number;
  tollsUsd: number;
  /** Σ loadNet over the loads whose net is known; null when none is. */
  loadsNetUsd: number | null;
  /** Loads with a rate but no fuel yet (their net is pending, never counted as $0 fuel). */
  pendingFuel: number;
  noRate: number;
  miles: number;
  fixedUsd: number;
  /** The carrier's truck mileage charge: the statement's for a settled week, else the week's miles × the newest rate. */
  truckMileageUsd: number;
  /** The truck miles it is for (a settled week: charge ÷ rate; else the loads' loaded + deadhead miles); null without a rate. */
  truckMiles: number | null;
  maintUsd: number;
  oneOffUsd: number;
  daysCounted: number;
  /** Σ loadNet − fixed × days/7 − truck mileage − maintenance × truck miles − one-offs; null when no load net is known. */
  netUsd: number | null;
  /** The costs of the loads whose fuel is known (fuel, DEF, tolls, per-mile costs) + the week's fixed and one-off costs, per
   *  loaded mile of those loads: the gross after the cut each loaded mile must earn. Null without those or without any fuel. */
  breakEvenPerMile: number | null;
  /** The break-even's parts, so weeks can be combined (Σ costs ÷ Σ miles): its costs (null without any fuel known) and the
   *  loaded miles of the loads whose fuel is known (not `miles`, which also holds the loads waiting for fuel). */
  breakEvenCostsUsd: number | null;
  breakEvenMiles: number;
  /** Gross after the cut, per loaded mile of the loads with a rate; null without such miles. */
  earnedPerMile: number | null;
  /** The pay settlement this week's money comes from, or null. */
  settlementId: string | null;
}

/** Σ(gross − cut) ÷ Σ loaded miles over the loads that have both a rate and loaded miles (a load with no rate adds no miles). */
function earnedPerMileOf(per: readonly LoadMoney[]): number | null {
  const paid = per.filter((m) => m.grossUsd !== null && m.cutUsd !== null && (m.loadedMiles ?? 0) > 0);
  const mi = paid.reduce((t, m) => t + m.loadedMiles!, 0);
  return mi > 0 ? paid.reduce((t, m) => t + m.grossUsd! - m.cutUsd!, 0) / mi : null;
}

/**
 * One week's money. `monday` is the week's key (null = the Undated group: no fixed costs); `today` a local date.
 * `loads` are the week's members (groupByWeek decides that, not this function).
 */
export function weekMoney(monday: string | null, loads: readonly Load[], inp: LedgerInputs, today: string): WeekMoney {
  const sw = monday === null ? null : inp.settled?.week(monday) ?? null;
  if (sw && monday !== null) return settledWeekMoney(monday, loads, inp, sw);
  const per = loads.map((l) => loadMoney(l, inp));
  const sum = (f: (m: LoadMoney) => number | null): number => per.reduce((t, m) => t + (f(m) ?? 0), 0);
  const known = per.filter((m) => m.netUsd !== null);
  const withFuel = per.filter((m) => m.fuelUsd !== null);
  const miles = loads.reduce((t, l) => t + (barMiles(l) ?? 0), 0);
  // the per-mile costs are charged on every mile the truck drives: loaded + deadhead
  const truckMi = loads.map((l) => truckMilesOf(l) ?? 0);
  const truckMiles = truckMi.reduce((t, x) => t + x, 0);
  const fuelMiles = withFuel.reduce((t, m) => t + (m.loadedMiles ?? 0), 0);
  const days = monday === null ? 0 : daysCounted(monday, today);
  const rate = inp.settled?.mileageRate() ?? null;
  const fixedUsd = monday === null ? 0 : weeklyFixedTotal(inp.costs, rate !== null) * (days / TRIP.costs.daysPerWeek);
  const perMile = (rate && monday !== null ? rate.perMi : 0) + inp.costs.maintPerMile;
  const truckMileageUsd = rate && monday !== null ? truckMiles * rate.perMi : 0;
  const maintUsd = truckMiles * inp.costs.maintPerMile;
  const oneOffUsd = monday === null ? 0 : inp.costs.oneOffs.filter((e) => e.date >= monday && e.date <= addDays(monday, 6)).reduce((t, e) => t + e.usd, 0);
  const loadsNetUsd = known.length ? known.reduce((t, m) => t + (m.netUsd ?? 0), 0) : null;
  const grossUsd = sum((m) => m.grossUsd), cutUsd = sum((m) => m.cutUsd);
  const fuelUsd = withFuel.length ? withFuel.reduce((t, m) => t + (m.fuelUsd ?? 0), 0) : null;
  const defUsd = withFuel.reduce((t, m) => t + (m.defUsd ?? 0), 0), tollsUsd = sum((m) => m.tollsUsd);
  // break-even: only the loads whose fuel is known (their fuel, DEF, tolls and per-mile costs) + the week's fixed and one-off
  // costs; a load waiting for fuel would add miles or costs without the rest and skew it
  const fuelTruckMiles = per.reduce((t, m, i) => t + (m.fuelUsd !== null ? truckMi[i]! : 0), 0);
  const costs = fuelUsd === null ? null
    : fuelUsd + defUsd + withFuel.reduce((t, m) => t + m.tollsUsd, 0) + fuelTruckMiles * perMile + fixedUsd + oneOffUsd;
  return {
    loads: per, grossUsd, cutUsd, fuelUsd, defUsd, tollsUsd, loadsNetUsd,
    pendingFuel: per.filter((m) => m.grossUsd !== null && m.fuelUsd === null).length,
    noRate: per.filter((m) => m.grossUsd === null).length, miles, fixedUsd, truckMileageUsd, truckMiles: rate && monday !== null ? truckMiles : null,
    maintUsd, oneOffUsd, daysCounted: days,
    netUsd: loadsNetUsd === null ? null : loadsNetUsd - fixedUsd - truckMileageUsd - maintUsd - oneOffUsd,
    breakEvenPerMile: costs !== null && fuelMiles > 0 ? costs / fuelMiles : null,
    breakEvenCostsUsd: costs, breakEvenMiles: fuelMiles,
    earnedPerMile: earnedPerMileOf(per),
    settlementId: null,
  };
}

/**
 * A settled week: the statement's gross, cut, fuel, tolls and other deductions (they replace the typed weekly costs),
 * plus any load the app counts in the week that is not on the statement (its estimate, as before), minus DEF,
 * maintenance and one-off costs, which are not on the statement. So net = earnings − deductions + reimbursements and other
 * pay − DEF − maintenance − one-offs (+ the nets of loads not on it); advances are pay received early, not profit or cost.
 * A statement load the app does not have still counts: the week's figures come from the statement.
 */
function settledWeekMoney(monday: string, loads: readonly Load[], inp: LedgerInputs, sw: NonNullable<ReturnType<SettledLookup['week']>>): WeekMoney {
  const per = loads.map((l) => loadMoney(l, inp));
  const onIt = per.filter((m) => m.settlementId === sw.settlement.id);
  const extra = per.filter((m) => m.settlementId !== sw.settlement.id);
  const sum = (xs: LoadMoney[], f: (m: LoadMoney) => number | null): number => xs.reduce((t, m) => t + (f(m) ?? 0), 0);
  const extraKnown = extra.filter((m) => m.netUsd !== null);
  const extraFuel = extra.filter((m) => m.fuelUsd !== null);
  const miles = loads.reduce((t, l) => t + (barMiles(l) ?? 0), 0);
  // maintenance on every truck mile: the statement's (its mileage charge ÷ rate), else the loads' loaded + deadhead
  const truckMi = sw.truckMiles ?? loads.reduce((t, l) => t + (truckMilesOf(l) ?? 0), 0);
  const defSettled = sum(onIt, (m) => m.defUsd) + (onIt.length ? 0 : defFromGallons(sw.fuelGal, inp.costs));
  const defUsd = defSettled + sum(extraFuel, (m) => m.defUsd);
  const maintUsd = truckMi * inp.costs.maintPerMile;
  // a one-off named after this statement (an earlier copy of its truck mileage) is already in its deductions
  const oneOffUsd = inp.costs.oneOffs.filter((e) => e.date >= monday && e.date <= addDays(monday, 6) && !e.name.endsWith(`(${sw.settlement.id})`)).reduce((t, e) => t + e.usd, 0);
  const grossUsd = sw.grossUsd + sum(extra, (m) => m.grossUsd);
  const cutUsd = sw.cutUsd + sum(extra, (m) => m.cutUsd);
  const fuelUsd = sw.fuelUsd + sum(extraFuel, (m) => m.fuelUsd);
  const tollsUsd = sw.tollsUsd + sum(extra, (m) => m.tollsUsd);
  // the statement's loads: earnings − billed fuel − tolls − DEF (the same as the sum of their load nets)
  const loadsNetUsd = sw.grossUsd - sw.cutUsd - sw.fuelUsd - sw.tollsUsd - defSettled + sum(extraKnown, (m) => m.netUsd);
  const netUsd = loadsNetUsd - sw.otherUsd - sw.truckMileageUsd - maintUsd - oneOffUsd;
  const fuelMiles = sum([...onIt, ...extraFuel], (m) => m.loadedMiles);
  const costs = sw.fuelUsd + defSettled + sw.tollsUsd + sum(extraFuel, (m) => (m.fuelUsd ?? 0) + (m.defUsd ?? 0) + m.tollsUsd)
    + sw.otherUsd + sw.truckMileageUsd + maintUsd + oneOffUsd;
  return {
    loads: per, grossUsd, cutUsd, fuelUsd, defUsd, tollsUsd, loadsNetUsd,
    pendingFuel: extra.filter((m) => m.grossUsd !== null && m.fuelUsd === null).length,
    noRate: extra.filter((m) => m.grossUsd === null).length, miles, fixedUsd: sw.otherUsd,
    truckMileageUsd: sw.truckMileageUsd, truckMiles: sw.truckMiles, maintUsd, oneOffUsd,
    daysCounted: TRIP.costs.daysPerWeek, netUsd,
    breakEvenPerMile: fuelMiles > 0 ? costs / fuelMiles : null,
    breakEvenCostsUsd: costs, breakEvenMiles: fuelMiles,
    earnedPerMile: earnedPerMileOf(per),
    settlementId: sw.settlement.id,
  };
}

/** Inputs from a fuel lookup (the saved estimates of the loads service), the typed costs and the measured store. */
export function ledgerInputs(
  fuel: ReadonlyMap<string, FuelEstimate>, costs: CostSettings, measured: (id: string) => MeasuredLoad | null | undefined = () => null,
  settled?: SettledLookup,
): LedgerInputs {
  return { costs, estimate: (id) => fuel.get(id), measured, ...(settled ? { settled } : {}) };
}
