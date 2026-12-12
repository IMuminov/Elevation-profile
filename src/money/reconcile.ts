// A pay settlement compared with what was typed into the app for the same week. The statement wins (src/money/settled.ts
// applies it); this lists where the typed figures differed, so the owner sees what changed: a load's rate, a load the
// app does not have or counted in another week, the fuel the card was billed against the fill-ups as typed, the tolls,
// the company cut. Also turns a settlement's deductions into weekly cost estimates for weeks not settled yet. Pure.
import { LOADS_UI } from '../config';
import type { Load } from '../loads/api';
import { mondayOf, weekKeyOf } from '../loads/weeks';
import type { Fillup } from '../fuel/fillups';
import type { CostSettings, FixedKey } from './costs';
import { deductionName, type Settlement, type SettlementFuel, type SettlementLoad } from './settlement';
import { fillupDay as dayOf } from './settled';

const DAY_MS = 86_400_000;
const cents = (n: number): number => Math.round(n * 100) / 100;
const norm = (s: string | null | undefined): string => (s ?? '').trim().toUpperCase();

export interface LoadCheck {
  statement: SettlementLoad;
  /** The app's load with the same load number, or null when the app does not have it. */
  load: Load | null;
  /** Typed rate − statement gross; null without the load or a typed rate. */
  grossDiffUsd: number | null;
  /** The Monday of the week the load would count in by its delivery date (the statement goes by its pay week). */
  appWeek: string | null;
  sameWeek: boolean;
  /** The statement's tolls for this load. */
  tollsUsd: number;
}

export interface FuelCheck {
  billedUsd: number;
  billedGal: number;
  /** The fill-ups the app has in the pay week. */
  appUsd: number;
  appGal: number;
  /** Fuel transactions no fill-up was typed for (same day, within 1 gal); they are added from the statement. */
  missing: SettlementFuel[];
  /** Fill-ups whose typed total differed from the billed amount by a cent or more (the billed one is used). */
  priceDiffs: { date: string; billedUsd: number; appUsd: number }[];
}

export interface Reconciliation {
  loads: LoadCheck[];
  /** Loads the app counts in this week that are not on the statement. */
  extra: Load[];
  fuel: FuelCheck;
  tollsUsd: number;
  /** The tolls typed in the app for the statement's loads (no longer counted: the statement's are). */
  appTollsUsd: number;
  /** The company cut the statement used (100 − tariff) and the app's. */
  cutPercent: { statement: number; app: number };
  /** Everything deducted except fuel and tolls (insurance, rental, truck mileage, fees, deposit). */
  otherDeductionsUsd: number;
}

const sameFill = (f: Fillup, t: SettlementFuel): boolean => dayOf(f) === t.date && Math.abs(f.gallons - t.gallons) <= 1;

export function reconcile(s: Settlement, loads: readonly Load[], fillups: readonly Fillup[], costs: CostSettings, weekLoads: readonly Load[] = []): Reconciliation {
  const byNo = new Map(loads.filter((l) => l.loadNo).map((l) => [norm(l.loadNo), l]));
  const tollsFor = (no: string): number => cents(s.tolls.filter((t) => norm(t.loadNo) === norm(no)).reduce((a, t) => a + t.usd, 0));
  const checks: LoadCheck[] = s.loads.map((st) => {
    const load = byNo.get(norm(st.loadNo)) ?? null;
    const appWeek = load ? weekKeyOf({ ...load, settledWeek: undefined }) : null;
    const typed = load ? (load.typedRate !== undefined ? load.typedRate : load.rate) : null;
    return {
      statement: st, load, appWeek, sameWeek: appWeek === mondayOf(s.periodStart), tollsUsd: tollsFor(st.loadNo),
      grossDiffUsd: typeof typed === 'number' ? cents(typed - st.grossUsd) : null,
    };
  });
  const onStatement = new Set(s.loads.map((l) => norm(l.loadNo)));
  const inWeek = fillups.filter((f) => dayOf(f) >= s.periodStart && dayOf(f) <= s.periodEnd);
  const fuel: FuelCheck = {
    billedUsd: cents(s.fuel.reduce((a, t) => a + t.invoiceUsd, 0)),
    billedGal: cents(s.fuel.reduce((a, t) => a + t.gallons, 0)),
    appUsd: cents(inWeek.reduce((a, f) => a + f.totalUsd, 0)),
    appGal: cents(inWeek.reduce((a, f) => a + f.gallons, 0)),
    // a fill-up the statement added (id S…) or none at all: nothing was typed for it
    missing: s.fuel.filter((t) => !inWeek.some((f) => sameFill(f, t) && !(f.settlement && f.typedTotalUsd === undefined))),
    priceDiffs: s.fuel.flatMap((t) => {
      const f = inWeek.find((x) => sameFill(x, t));
      const typed = f ? f.typedTotalUsd ?? (f.settlement ? undefined : f.totalUsd) : undefined;
      return typed !== undefined && Math.abs(typed - t.invoiceUsd) >= 0.01 ? [{ date: t.date, billedUsd: t.invoiceUsd, appUsd: typed }] : [];
    }),
  };
  const sum = (kinds: readonly string[], include: boolean): number =>
    cents(s.deductions.filter((d) => kinds.includes(d.kind) === include).reduce((a, d) => a + d.usd, 0));
  return {
    loads: checks,
    extra: weekLoads.filter((l) => !onStatement.has(norm(l.loadNo))),
    fuel,
    tollsUsd: cents(s.tolls.reduce((a, t) => a + t.usd, 0)),
    appTollsUsd: cents(checks.reduce((a, c) => a + (c.load ? costs.tolls[c.load.id] ?? 0 : 0), 0)),
    cutPercent: { statement: s.tariffPercent ? 100 - s.tariffPercent : LOADS_UI.companyCutPercent, app: LOADS_UI.companyCutPercent },
    otherDeductionsUsd: sum(['fuel', 'toll'], false),
  };
}

const daysInclusive = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;
const FIXED_OF: Partial<Record<string, FixedKey>> = { insurance: 'insurance', ifta: 'iftaFee', rental: 'truckPayment' };
/** Deductions that are per week, kept as named rows of their own. */
const CUSTOM_KINDS = new Set(['eld', 'fee', 'deposit']); // truck mileage is per mile (the ledger's mileage rate), not weekly

/**
 * The settlement's deductions as weekly cost estimates (Finance → Costs) for the weeks that are not settled yet; a settled
 * week uses its own statement instead. Insurance, IFTA and the truck rental (scaled to 7 days when the statement charged
 * part of a week) become the fixed weekly costs; ELD, the fees and the deposit become named weekly rows (a row of the same
 * name is updated, not repeated). Fuel and tolls differ by load and truck mileage is charged per mile: not copied.
 */
export function costsFromSettlement(s: Settlement, c: CostSettings, newId: () => string): CostSettings {
  const fixedWeekly = { ...c.fixedWeekly };
  const customWeekly = [...c.customWeekly];
  const fixedSum: Partial<Record<FixedKey, number>> = {};
  for (const d of s.deductions) {
    const key = FIXED_OF[d.kind];
    if (key) {
      const days = d.kind === 'rental' && d.from && d.to ? daysInclusive(d.from, d.to) : 7;
      fixedSum[key] = (fixedSum[key] ?? 0) + (days > 0 && days < 7 ? (d.usd / days) * 7 : d.usd);
    } else if (CUSTOM_KINDS.has(d.kind)) {
      const name = deductionName(d);
      const at = customWeekly.findIndex((x) => norm(x.name) === norm(name));
      if (at >= 0) customWeekly[at] = { ...customWeekly[at]!, usdPerWeek: d.usd };
      else customWeekly.push({ id: newId(), name, usdPerWeek: d.usd });
    }
  }
  for (const [k, v] of Object.entries(fixedSum) as [FixedKey, number][]) fixedWeekly[k] = cents(v);
  return { ...c, fixedWeekly, customWeekly };
}
