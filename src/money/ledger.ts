// The ONE place that subtracts the company cut, fuel, tolls, the carrier's deductions, truck mileage, maintenance and
// the costs added by hand. Pure. A load's fuel is its trip's share of the fill-ups (docs/WEEKS_TRIPS_PLAN.md §4.4, the
// work model); a week's fuel is what was bought in it, as the paycheck deducts it (§4.7). A load or week on a pay
// settlement uses the statement's figures: they supersede the rate and the typed costs (settled.ts, I7). Loads, Money,
// Today and the work model all call this, so the same load shows the same figures everywhere. Missing fuel is never $0.
import { LOADS_UI, TRIP } from '../config';
import type { Load } from '../loads/api';
import { barMiles, truckMilesOf } from '../loads/summary';
import { weeklyFixedTotal, type CostSettings } from './costs';
import type { SettledLookup } from './settled';
import { betweenMoney } from '../work/betweenMoney';

/** By the share of the trip's gallons that come from closed fill-up intervals: at least `TRIP.costs.measuredMinShare`
 *  → measured; none → estimated; between → mixed. */
export type FuelSource = 'measured' | 'mixed' | 'estimated';

/** A trip's fuel as the ledger reads it (`FuelShare` of the work model). */
export interface TripFuelIn { gal: number | null; usd: number | null; measuredShare: number; pendingUsd: number }

/** A trip's money as the week's work view reads it (§4.6). */
export interface TripMoneyIn { grossUsd: number | null; cutUsd: number | null; fuelUsd: number | null; tollsUsd: number; truckUsd: number | null; fixedUsd: number | null; netUsd: number | null }

/** What the work model knows about one week (§3.3): the fuel bought in it, between loads, its miles. */
export interface WeekFacts {
  /** Σ of the fill-ups whose day is in the week. */ boughtUsd: number;
  /** Fuel burned between loads in the week (Σ of its gap pieces); null when a piece's is unknown. */ betweenFuelUsd: number | null;
  loadedMiles: number; /** Null when a gap piece's empty miles are unknown. */ emptyMiles: number | null;
  /** Fuel dollars of the open stretch inside the week (final at the next full fill-up), plus the plans of booked trips. */ pendingUsd: number;
}

/** What the ledger reads: the typed costs, each trip's fuel, and the work model's weeks. */
export interface LedgerInputs {
  costs: CostSettings;
  /** The fuel of a load's trip (§4.4); null while the trip has none (not started and no plan, no price). */
  fuelOf(loadId: string): TripFuelIn | null | undefined;
  /** Default LOADS_UI.companyCutPercent. */
  cutPercent?: number;
  /** The pay settlements: what they charged and paid wins (src/money/settled.ts). */
  settled?: SettledLookup;
  /** The work model's weeks and trips; without it a week has bought no fuel and has no work view. */
  work?: { week(monday: string): WeekFacts | null; trip(loadId: string): { money: TripMoneyIn; label: string } | null };
}

export interface LoadMoney {
  loadId: string;
  grossUsd: number | null;
  /** The company's share of the gross; null without a rate. */
  cutUsd: number | null;
  fuelUsd: number | null;
  fuelSource: FuelSource | null;
  fuelGal: number | null;
  tollsUsd: number;
  /** False while nothing says what the tolls were (not typed, not on a statement): `tollsUsd` is then 0 but not "no tolls" (I6). */ tollsKnown: boolean;
  /** gross − cut − fuel − tolls (the trip's "earned"); null without a rate or without fuel ("fuel pending"). */
  netUsd: number | null;
  loadedMiles: number | null;
  /** The settlement this load's gross, cut and tolls come from, or null (the rate and typed tolls). */
  settlementId: string | null;
}

const cutOf = (i: Pick<LedgerInputs, 'cutPercent'>): number => i.cutPercent ?? LOADS_UI.companyCutPercent;

/** The company's cut of a rate. */
export const companyCut = (rate: number, cutPercent: number = LOADS_UI.companyCutPercent): number => rate * (cutPercent / 100);
/** A rate after the company cut. */
export const afterCut = (rate: number, cutPercent: number = LOADS_UI.companyCutPercent): number => rate - companyCut(rate, cutPercent);

/** The arithmetic of one load's net (earned): gross − cut − fuel − tolls; null while the gross or the fuel is missing. */
export function netOf(p: { grossUsd: number | null; cutUsd: number | null; fuelUsd: number | null; tollsUsd: number }): number | null {
  if (p.grossUsd === null || p.cutUsd === null || p.fuelUsd === null) return null;
  return p.grossUsd - p.cutUsd - p.fuelUsd - p.tollsUsd;
}

/** The fuel's source by its measured share. */
export function fuelSourceOf(measuredShare: number): FuelSource {
  return measuredShare >= TRIP.costs.measuredMinShare ? 'measured' : measuredShare > 0 ? 'mixed' : 'estimated';
}

export function loadMoney(load: Load, inp: LedgerInputs): LoadMoney {
  const st = inp.settled?.load(load.id) ?? null;
  const f = inp.fuelOf(load.id) ?? null;
  const fuelUsd = f?.usd ?? null;
  const fuelSource = fuelUsd === null ? null : fuelSourceOf(f!.measuredShare);
  const fuelGal = f?.gal ?? null;
  const rate = typeof load.rate === 'number' ? load.rate : null;
  // the statement's gross, cut (gross − paid) and the tolls it lists with this load number win (I7)
  const grossUsd = st ? st.grossUsd : rate;
  const cutUsd = st ? st.cutUsd : rate === null ? null : companyCut(rate, cutOf(inp));
  const tollsUsd = st ? st.tollsUsd : inp.costs.tolls[load.id] ?? 0;
  return {
    loadId: load.id, grossUsd, cutUsd, fuelUsd, fuelSource, fuelGal, tollsUsd,
    tollsKnown: st !== null || inp.costs.tolls[load.id] !== undefined,
    netUsd: netOf({ grossUsd, cutUsd, fuelUsd, tollsUsd }),
    loadedMiles: barMiles(load), settlementId: st?.settlementId ?? null,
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

/** The week by the work (§4.7): trips − between loads − other costs + tank = the same net (I8). */
export interface WorkView { tripsUsd: number; betweenUsd: number; otherCostsUsd: number; tankUsd: number; netUsd: number }
/** Between loads in money (§4.6): the residuals of the week's truck and fixed costs after the trips' shares. */
export interface BetweenMoney { fuelUsd: number | null; truckUsd: number; fixedUsd: number; costUsd: number | null }

export interface WeekMoney {
  loads: LoadMoney[];
  grossUsd: number;
  cutUsd: number;
  /** Settled: the statement's fuel deduction; else Σ of the fill-ups dated in the week. */
  fuelBoughtUsd: number;
  /** Σ of the trips' fuel + the fuel burned between loads; null when one is unknown. */
  fuelBurnedUsd: number | null;
  /** fuelBurned − fuelBought: what the tank gave (+) or took (−) this week; null with fuelBurned. */
  tankDeltaUsd: number | null;
  tollsUsd: number;
  /** The carrier's deductions: settled, every other deduction − other pay; else the typed weekly costs × days ÷ 7. */
  fixedUsd: number;
  /** The carrier's truck mileage charge: the statement's for a settled week, else (loaded + empty miles) × the newest rate. */
  truckMileageUsd: number;
  /** The truck miles it is for (a settled week: charge ÷ rate; else loaded + empty miles); null without a rate. */
  truckMiles: number | null;
  /** gross − cut − fuel bought − tolls − deductions − truck mileage: the paycheck. */
  netPayUsd: number;
  maintUsd: number;
  /** The costs added by hand dated in the week. */
  otherCostsUsd: number;
  /** netPay − maintenance − other costs (§4.7). Null only for the Undated group's empty list (never for a week). */
  netUsd: number | null;
  /** The current week: net − the fuel dollars still pending (the open stretch, booked trips' plans); else null. */
  netAfterRefillUsd: number | null;
  pendingFuelUsd: number;
  /** Between loads (§4.6); null without the work model. */
  between: BetweenMoney | null;
  /** The cost of between loads (fuel + truck + fixed); null when unknown. */
  betweenUsd: number | null;
  /** The week by the work; null when a trip of the week has no net (`workMissing` names it) or without the work model. */
  work: WorkView | null;
  workMissing: string | null;
  /** Σ of the loads' net (earned) over the loads whose net is known; null when none is. */
  loadsNetUsd: number | null;
  /** Loads with a rate but no fuel yet (their earned is pending, never counted as $0 fuel). */
  pendingFuel: number;
  noRate: number;
  miles: number;
  daysCounted: number;
  /** All the week's costs but the cut, per loaded mile: (gross − cut − net) ÷ loaded miles. Null without loaded miles. */
  breakEvenPerMile: number | null;
  /** The break-even's parts, so weeks can be combined (Σ costs ÷ Σ miles). */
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

const sumOf = (xs: readonly LoadMoney[], f: (m: LoadMoney) => number | null): number => xs.reduce((t, m) => t + (f(m) ?? 0), 0);
const inWeek = (date: string, monday: string): boolean => date >= monday && date <= addDays(monday, 6);

/** The paycheck's lines before the net, by the two paths below. */
interface Paycheck {
  per: LoadMoney[]; grossUsd: number; cutUsd: number; fuelBoughtUsd: number; tollsUsd: number; fixedUsd: number;
  truckMileageUsd: number; truckMiles: number | null; maintUsd: number; otherCostsUsd: number; daysCounted: number;
  pendingFuel: number; noRate: number; settlementId: string | null;
}

/**
 * One week's money (§4.7): by the paycheck, and by the work when the work model is given. `monday` is the week's key
 * (null = the Undated group: no fixed costs, nothing bought); `today` a local date. `loads` are the week's members.
 */
export function weekMoney(monday: string | null, loads: readonly Load[], inp: LedgerInputs, today: string): WeekMoney {
  const facts = monday === null ? null : inp.work?.week(monday) ?? null;
  const sw = monday === null ? null : inp.settled?.week(monday) ?? null;
  const p = sw && monday !== null ? settledPaycheck(monday, loads, inp, sw, facts) : openPaycheck(monday, loads, inp, today, facts);
  const netPayUsd = p.grossUsd - p.cutUsd - p.fuelBoughtUsd - p.tollsUsd - p.fixedUsd - p.truckMileageUsd;
  const netUsd = netPayUsd - p.maintUsd - p.otherCostsUsd;
  const known = p.per.filter((m) => m.netUsd !== null);
  const loadedMiles = facts?.loadedMiles ?? loads.reduce((t, l) => t + (barMiles(l) ?? 0), 0);
  const current = monday !== null && today >= monday && today <= addDays(monday, 6);
  const pendingFuelUsd = facts?.pendingUsd ?? 0;
  const tripFuel = p.per.every((m) => m.fuelUsd !== null || m.grossUsd === null) ? sumOf(p.per, (m) => m.fuelUsd) : null;
  const fuelBurnedUsd = facts && tripFuel !== null && facts.betweenFuelUsd !== null ? tripFuel + facts.betweenFuelUsd : null;
  const w = workOf(loads, inp, p, facts, netUsd);
  const costs = p.grossUsd - p.cutUsd - netUsd;
  return {
    loads: p.per, grossUsd: p.grossUsd, cutUsd: p.cutUsd, fuelBoughtUsd: p.fuelBoughtUsd, fuelBurnedUsd,
    tankDeltaUsd: fuelBurnedUsd === null ? null : fuelBurnedUsd - p.fuelBoughtUsd,
    tollsUsd: p.tollsUsd, fixedUsd: p.fixedUsd, truckMileageUsd: p.truckMileageUsd, truckMiles: p.truckMiles,
    netPayUsd, maintUsd: p.maintUsd, otherCostsUsd: p.otherCostsUsd, netUsd,
    netAfterRefillUsd: current ? netUsd - pendingFuelUsd : null, pendingFuelUsd,
    between: w.between, betweenUsd: w.between?.costUsd ?? null, work: w.view, workMissing: w.missing,
    loadsNetUsd: known.length ? sumOf(known, (m) => m.netUsd) : null,
    pendingFuel: p.pendingFuel, noRate: p.noRate, miles: loadedMiles, daysCounted: p.daysCounted,
    breakEvenPerMile: loadedMiles > 0 ? costs / loadedMiles : null, breakEvenCostsUsd: costs, breakEvenMiles: loadedMiles,
    earnedPerMile: earnedPerMileOf(p.per), settlementId: p.settlementId,
  };
}

/** The truck miles a week's per-mile charges are on: loaded + empty from the work model, else the loads' board miles. */
function truckMilesIn(loads: readonly Load[], facts: WeekFacts | null): number {
  if (facts) return facts.loadedMiles + (facts.emptyMiles ?? 0);
  return loads.reduce((t, l) => t + (truckMilesOf(l) ?? 0), 0);
}

function openPaycheck(monday: string | null, loads: readonly Load[], inp: LedgerInputs, today: string, facts: WeekFacts | null): Paycheck {
  const per = loads.map((l) => loadMoney(l, inp));
  const days = monday === null ? 0 : daysCounted(monday, today);
  const rate = monday === null ? null : inp.settled?.mileageRate() ?? null;
  const truckMiles = truckMilesIn(loads, facts);
  return {
    per, grossUsd: sumOf(per, (m) => m.grossUsd), cutUsd: sumOf(per, (m) => m.cutUsd), fuelBoughtUsd: facts?.boughtUsd ?? 0,
    tollsUsd: sumOf(per, (m) => m.tollsUsd),
    fixedUsd: monday === null ? 0 : weeklyFixedTotal(inp.costs, rate !== null) * (days / TRIP.costs.daysPerWeek),
    truckMileageUsd: rate ? truckMiles * rate.perMi : 0, truckMiles: rate ? truckMiles : null,
    maintUsd: truckMiles * inp.costs.maintPerMile,
    otherCostsUsd: monday === null ? 0 : inp.costs.oneOffs.filter((e) => inWeek(e.date, monday)).reduce((t, e) => t + e.usd, 0),
    daysCounted: days,
    pendingFuel: per.filter((m) => m.grossUsd !== null && m.fuelUsd === null).length, noRate: per.filter((m) => m.grossUsd === null).length,
    settlementId: null,
  };
}

/**
 * A settled week: the statement's gross, cut, fuel, tolls, other deductions and truck mileage (they replace the fill-ups
 * and the typed weekly costs), plus the loads the app counts in the week that are not on it (their rate and typed tolls),
 * minus maintenance and the costs added by hand, which are not on the statement. So the net pay is the statement's
 * (earnings − deductions + other pay; advances are pay received early, not profit or cost). A statement load the app does
 * not have still counts: the week's figures come from the statement.
 */
function settledPaycheck(monday: string, loads: readonly Load[], inp: LedgerInputs, sw: NonNullable<ReturnType<SettledLookup['week']>>, facts: WeekFacts | null): Paycheck {
  const per = loads.map((l) => loadMoney(l, inp));
  const extra = per.filter((m) => m.settlementId !== sw.settlement.id);
  const truckMi = sw.truckMiles ?? truckMilesIn(loads, facts);
  return {
    per, grossUsd: sw.grossUsd + sumOf(extra, (m) => m.grossUsd), cutUsd: sw.cutUsd + sumOf(extra, (m) => m.cutUsd),
    fuelBoughtUsd: sw.fuelUsd, tollsUsd: sw.tollsUsd + sumOf(extra, (m) => m.tollsUsd), fixedUsd: sw.otherUsd,
    truckMileageUsd: sw.truckMileageUsd, truckMiles: sw.truckMiles, maintUsd: truckMi * inp.costs.maintPerMile,
    // a cost named after this statement (an earlier copy of its truck mileage) is already in its deductions
    otherCostsUsd: inp.costs.oneOffs.filter((e) => inWeek(e.date, monday) && !e.name.endsWith(`(${sw.settlement.id})`)).reduce((t, e) => t + e.usd, 0),
    daysCounted: TRIP.costs.daysPerWeek,
    pendingFuel: extra.filter((m) => m.grossUsd !== null && m.fuelUsd === null).length, noRate: extra.filter((m) => m.grossUsd === null).length,
    settlementId: sw.settlement.id,
  };
}

/**
 * Between loads and the week by the work (§4.6, §4.7). Between loads takes what the trips did not: the week's truck
 * mileage and maintenance less the trips' truck costs, the week's deductions less the trips' fixed shares. Other costs
 * take, besides the costs added by hand, what the paycheck has and no trip of the week does (statement tolls that name
 * no load, a statement load the app does not have). The tank turns the fuel the trips and between loads burned into the
 * fuel bought. So the work view ends on the paycheck's net (I8).
 */
function workOf(loads: readonly Load[], inp: LedgerInputs, p: Paycheck, facts: WeekFacts | null, netUsd: number): { between: BetweenMoney | null; view: WorkView | null; missing: string | null } {
  if (!facts || !inp.work) return { between: null, view: null, missing: null };
  const trips = loads.map((l) => inp.work!.trip(l.id)).filter((t): t is NonNullable<typeof t> => t !== null);
  const s = (f: (m: TripMoneyIn) => number | null): number => trips.reduce((t, x) => t + (f(x.money) ?? 0), 0);
  const between = betweenMoney({ truckUsd: p.truckMileageUsd + p.maintUsd, fixedUsd: p.fixedUsd, betweenFuelUsd: facts.betweenFuelUsd }, trips.map((t) => t.money));
  const lacking = trips.find((t) => t.money.netUsd === null);
  if (lacking) return { between, view: null, missing: lacking.label };
  if (between.costUsd === null) return { between, view: null, missing: 'between loads (fuel unknown)' };
  const other = p.otherCostsUsd + (p.tollsUsd - s((m) => m.tollsUsd)) - (p.grossUsd - s((m) => m.grossUsd)) + (p.cutUsd - s((m) => m.cutUsd));
  const tank = s((m) => m.fuelUsd) + between.fuelUsd! - p.fuelBoughtUsd;
  const tripsUsd = s((m) => m.netUsd);
  const view: WorkView = { tripsUsd, betweenUsd: between.costUsd, otherCostsUsd: other, tankUsd: tank, netUsd: tripsUsd - between.costUsd - other + tank };
  // I8 holds by construction; a difference above a cent would be a bug in the parts, so the paycheck's net is shown
  return { between, view: Math.abs(view.netUsd - netUsd) < 0.005 ? { ...view, netUsd } : view, missing: null };
}

/** Inputs from each trip's fuel and the typed costs (the work model adds `work`). */
export function ledgerInputs(fuelOf: LedgerInputs['fuelOf'], costs: CostSettings, settled?: SettledLookup, work?: LedgerInputs['work']): LedgerInputs {
  return { costs, fuelOf, ...(settled ? { settled } : {}), ...(work ? { work } : {}) };
}
