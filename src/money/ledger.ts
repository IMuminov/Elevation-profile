// The ONE place that subtracts the company cut, fuel, DEF, tolls, fixed costs, maintenance and one-off expenses. Pure.
// Loads, Finance and Trips all call this, so the same load shows the same net everywhere. Missing fuel is never $0.
import { LOADS_UI, TRIP } from '../config';
import type { Load } from '../loads/api';
import { barMiles } from '../loads/summary';
import { weeklyFixedTotal, type CostSettings } from './costs';
import type { MeasuredLoad } from './measured';

export type FuelSource = 'measured' | 'estimated';

export interface FuelEstimate { costUsd: number | null; gallons?: number }

/** What the ledger reads: the typed costs, the saved estimate of a load, and what Trips measured. */
export interface LedgerInputs {
  costs: CostSettings;
  estimate(loadId: string): FuelEstimate | null | undefined;
  measured(loadId: string): MeasuredLoad | null | undefined;
  /** Default LOADS_UI.companyCutPercent. */
  cutPercent?: number;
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
  const m = inp.measured(load.id) ?? null;
  const est = inp.estimate(load.id) ?? null;
  const rate = typeof load.rate === 'number' ? load.rate : null;
  let fuelUsd: number | null = null, fuelSource: FuelSource | null = null, fuelGal: number | null = null;
  if (m) { fuelUsd = m.fuelUsd; fuelSource = 'measured'; fuelGal = m.fuelGal; }
  else if (est && typeof est.costUsd === 'number') { fuelUsd = est.costUsd; fuelSource = 'estimated'; fuelGal = est.gallons ?? null; }
  const defUsd = m ? m.defUsd : fuelGal !== null ? defFromGallons(fuelGal, inp.costs) : null;
  const tollsUsd = inp.costs.tolls[load.id] ?? 0;
  const cutPercent = inp.cutPercent;
  return {
    loadId: load.id, grossUsd: rate, cutUsd: rate === null ? null : companyCut(rate, cutOf(inp)),
    fuelUsd, fuelSource, fuelGal, defUsd, tollsUsd,
    netUsd: netOf({ rate, fuelUsd, defUsd, tollsUsd, cutPercent }),
    loadedMiles: m?.loadedMiles ?? barMiles(load),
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
  maintUsd: number;
  oneOffUsd: number;
  daysCounted: number;
  /** Σ loadNet − fixed × days/7 − maintenance × miles − one-offs; null when no load net is known. */
  netUsd: number | null;
  /** Every cost except the company cut, per loaded mile of the loads whose fuel is known; null without those or without any fuel. */
  breakEvenPerMile: number | null;
  /** Gross after the cut, per loaded mile; null without loaded miles. */
  earnedPerMile: number | null;
}

/**
 * One week's money. `monday` is the week's key (null = the Undated group: no fixed costs); `today` a local date.
 * `loads` are the week's members (groupByWeek decides that, not this function).
 */
export function weekMoney(monday: string | null, loads: readonly Load[], inp: LedgerInputs, today: string): WeekMoney {
  const per = loads.map((l) => loadMoney(l, inp));
  const sum = (f: (m: LoadMoney) => number | null): number => per.reduce((t, m) => t + (f(m) ?? 0), 0);
  const known = per.filter((m) => m.netUsd !== null);
  const withFuel = per.filter((m) => m.fuelUsd !== null);
  const miles = loads.reduce((t, l) => t + (barMiles(l) ?? 0), 0);
  const loadedMiles = per.reduce((t, m) => t + (m.loadedMiles ?? 0), 0);
  const fuelMiles = withFuel.reduce((t, m) => t + (m.loadedMiles ?? 0), 0);
  const days = monday === null ? 0 : daysCounted(monday, today);
  const fixedUsd = monday === null ? 0 : weeklyFixedTotal(inp.costs) * (days / TRIP.costs.daysPerWeek);
  const maintUsd = miles * inp.costs.maintPerMile;
  const oneOffUsd = monday === null ? 0 : inp.costs.oneOffs.filter((e) => e.date >= monday && e.date <= addDays(monday, 6)).reduce((t, e) => t + e.usd, 0);
  const loadsNetUsd = known.length ? known.reduce((t, m) => t + (m.netUsd ?? 0), 0) : null;
  const grossUsd = sum((m) => m.grossUsd), cutUsd = sum((m) => m.cutUsd);
  const fuelUsd = withFuel.length ? withFuel.reduce((t, m) => t + (m.fuelUsd ?? 0), 0) : null;
  const defUsd = withFuel.reduce((t, m) => t + (m.defUsd ?? 0), 0), tollsUsd = sum((m) => m.tollsUsd);
  const costs = fuelUsd === null ? null : fuelUsd + defUsd + tollsUsd + fixedUsd + maintUsd + oneOffUsd;
  return {
    loads: per, grossUsd, cutUsd, fuelUsd, defUsd, tollsUsd, loadsNetUsd,
    pendingFuel: per.filter((m) => m.grossUsd !== null && m.fuelUsd === null).length,
    noRate: per.filter((m) => m.grossUsd === null).length, miles, fixedUsd, maintUsd, oneOffUsd, daysCounted: days,
    netUsd: loadsNetUsd === null ? null : loadsNetUsd - fixedUsd - maintUsd - oneOffUsd,
    // only the loads whose fuel is known: a load waiting for fuel adds miles but no costs, which would understate it
    breakEvenPerMile: costs !== null && fuelMiles > 0 ? costs / fuelMiles : null,
    earnedPerMile: loadedMiles > 0 ? (grossUsd - cutUsd) / loadedMiles : null,
  };
}

/** Inputs from a fuel lookup (the Loads page's saved estimates), the typed costs and the measured store. */
export function ledgerInputs(
  fuel: ReadonlyMap<string, FuelEstimate>, costs: CostSettings, measured: (id: string) => MeasuredLoad | null | undefined = () => null,
): LedgerInputs {
  return { costs, estimate: (id) => fuel.get(id), measured };
}
