// A pay settlement checked against what the app has for the same week: the loads (found? same gross? counted in that
// week?), the fill-ups against the fuel the card was billed, the tolls, the company cut and the net. Also turns a
// settlement's deductions into the Finance → Costs settings. Pure.
import { LOADS_UI } from '../config';
import type { Load } from '../loads/api';
import { weekKeyOf } from '../loads/weeks';
import type { Fillup } from '../fuel/fillups';
import type { CostSettings, FixedKey } from './costs';
import { deductionName, type Settlement, type SettlementFuel, type SettlementLoad } from './settlement';

const DAY_MS = 86_400_000;
const cents = (n: number): number => Math.round(n * 100) / 100;
const norm = (s: string | null | undefined): string => (s ?? '').trim().toUpperCase();
const dayOf = (f: Fillup): string => f.when.slice(0, 10);

export interface LoadCheck {
  statement: SettlementLoad;
  /** The app's load with the same load number, or null when the app does not have it. */
  load: Load | null;
  /** App gross − statement gross; null without the load or its rate. */
  grossDiffUsd: number | null;
  /** The Monday of the week the app counts the load in (it goes by delivery; the statement by pickup). */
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
  /** Fuel transactions the app has no fill-up for (same day, within 1 gal). */
  missing: SettlementFuel[];
  /** Fill-ups whose saved total differs from the billed amount by a cent or more. */
  priceDiffs: { date: string; billedUsd: number; appUsd: number }[];
}

export interface Reconciliation {
  loads: LoadCheck[];
  /** Loads the app counts in this week that are not on the statement. */
  extra: Load[];
  fuel: FuelCheck;
  tollsUsd: number;
  /** The tolls typed in the app for the statement's loads. */
  appTollsUsd: number;
  /** The company cut the statement used (100 − tariff) and the app's. */
  cutPercent: { statement: number; app: number };
  /** Everything deducted except fuel and tolls (insurance, rental, mileage, fees, deposit). */
  otherDeductionsUsd: number;
}

const sameFill = (f: Fillup, t: SettlementFuel): boolean => dayOf(f) === t.date && Math.abs(f.gallons - t.gallons) <= 1;

export function reconcile(s: Settlement, loads: readonly Load[], fillups: readonly Fillup[], costs: CostSettings, weekLoads: readonly Load[] = []): Reconciliation {
  const byNo = new Map(loads.filter((l) => l.loadNo).map((l) => [norm(l.loadNo), l]));
  const tollsFor = (no: string): number => cents(s.tolls.filter((t) => norm(t.loadNo) === norm(no)).reduce((a, t) => a + t.usd, 0));
  const checks: LoadCheck[] = s.loads.map((st) => {
    const load = byNo.get(norm(st.loadNo)) ?? null;
    const appWeek = load ? weekKeyOf(load) : null;
    return {
      statement: st, load, appWeek, sameWeek: appWeek === s.periodStart, tollsUsd: tollsFor(st.loadNo),
      grossDiffUsd: load && typeof load.rate === 'number' ? cents(load.rate - st.grossUsd) : null,
    };
  });
  const onStatement = new Set(s.loads.map((l) => norm(l.loadNo)));
  const inWeek = fillups.filter((f) => dayOf(f) >= s.periodStart && dayOf(f) <= s.periodEnd);
  const fuel: FuelCheck = {
    billedUsd: cents(s.fuel.reduce((a, t) => a + t.invoiceUsd, 0)),
    billedGal: cents(s.fuel.reduce((a, t) => a + t.gallons, 0)),
    appUsd: cents(inWeek.reduce((a, f) => a + f.totalUsd, 0)),
    appGal: cents(inWeek.reduce((a, f) => a + f.gallons, 0)),
    missing: s.fuel.filter((t) => !inWeek.some((f) => sameFill(f, t))),
    priceDiffs: s.fuel.flatMap((t) => {
      const f = inWeek.find((x) => sameFill(x, t));
      return f && Math.abs(f.totalUsd - t.invoiceUsd) >= 0.01 ? [{ date: t.date, billedUsd: t.invoiceUsd, appUsd: f.totalUsd }] : [];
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
const CUSTOM_KINDS = new Set(['eld', 'fee', 'deposit']);

/**
 * The settlement's deductions as Finance → Costs settings: insurance, IFTA and the truck rental (scaled to 7 days when
 * the statement charged part of a week) become the fixed weekly costs; ELD, the fees and the security deposit become
 * named weekly rows (a row of the same name is updated, not repeated); the truck mileage charge becomes a one-off on the
 * last day of the pay week; and each load's tolls go on that load. Fuel is not a cost here (it comes from the fill-ups).
 */
export function costsFromSettlement(s: Settlement, c: CostSettings, loads: readonly Load[], newId: () => string): CostSettings {
  const fixedWeekly = { ...c.fixedWeekly };
  const customWeekly = [...c.customWeekly];
  const oneOffs = [...c.oneOffs];
  const tolls = { ...c.tolls };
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
    } else if (d.kind === 'mileage') {
      const name = `${deductionName(d)} (${s.id})`;
      if (!oneOffs.some((o) => o.name === name)) oneOffs.push({ id: newId(), date: s.periodEnd, name, usd: d.usd });
    }
  }
  for (const [k, v] of Object.entries(fixedSum) as [FixedKey, number][]) fixedWeekly[k] = cents(v);
  const byNo = new Map(loads.filter((l) => l.loadNo).map((l) => [norm(l.loadNo), l.id]));
  for (const t of s.tolls) {
    const id = byNo.get(norm(t.loadNo));
    if (id) tolls[id] = 0;
  }
  for (const t of s.tolls) {
    const id = byNo.get(norm(t.loadNo));
    if (id) tolls[id] = cents((tolls[id] ?? 0) + t.usd);
  }
  return { ...c, fixedWeekly, customWeekly, oneOffs, tolls };
}
