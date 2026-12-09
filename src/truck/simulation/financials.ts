import { TRUCK_OPT } from '../config';

/** Physical outcome of one scenario; the only inputs financial maths needs (no physics here). */
export interface ScenarioOutcome {
  speedMph: number;
  fuelGal: number;
  timeS: number;
}

export interface FinancialInputs {
  dieselPricePerGal: number;
  /** Optional value of one hour of driving ($/h). Used only by the balanced cost. */
  hourlyTimeValue?: number;
}

export interface Comparison {
  /** reference − selected (positive = selected burns less fuel). */
  fuelSavedGal: number;
  moneySaved: number;
  /** selected − reference (positive = selected takes longer). */
  extraHours: number;
  /** Only when the selected scenario takes meaningfully longer; otherwise null. */
  savingsPerExtraHour: number | null;
  sentence: string;
}

export type OptimizeMode = 'fuel' | 'balanced' | 'time';

const finite = (...xs: number[]): boolean => xs.every(Number.isFinite);

export function fuelCost(o: ScenarioOutcome, f: FinancialInputs): number {
  return o.fuelGal * f.dieselPricePerGal;
}

/** fuelCost + drivingHours × hourlyTimeValue (maintenance, depreciation, etc. are not included). */
export function balancedCost(o: ScenarioOutcome, f: FinancialInputs): number {
  return fuelCost(o, f) + (o.timeS / 3600) * (f.hourlyTimeValue ?? 0);
}

export function formatMoney(x: number): string {
  const a = Math.abs(x);
  return `$${a >= 10 ? Math.round(a).toLocaleString('en-US') : a.toFixed(2)}`;
}

export function formatDuration(seconds: number): string {
  const min = Math.round(Math.abs(seconds) / 60);
  if (min < 60) return `${min} minute${min === 1 ? '' : 's'}`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m === 0 ? `${h} hour${h === 1 ? '' : 's'}` : `${h} h ${m} min`;
}

/** Plain-language sentence that is correct for every sign combination of fuel and time. */
export function describeComparison(
  reference: ScenarioOutcome, selected: ScenarioOutcome, f: FinancialInputs,
): string {
  const at = `At ${selected.speedMph} mph`;
  const vs = `than at ${reference.speedMph} mph`;
  if (selected.speedMph === reference.speedMph) return `${selected.speedMph} mph is the reference speed.`;
  const money = (reference.fuelGal - selected.fuelGal) * f.dieselPricePerGal;
  const dt = selected.timeS - reference.timeS;
  const sameFuel = Math.abs(money) < TRUCK_OPT.nearZeroMoney;
  const sameTime = Math.abs(dt) < TRUCK_OPT.nearZeroTimeS;
  if (sameFuel && sameTime) return `${at} the modelled fuel and moving time are about the same ${vs}.`;
  const fuelPart = sameFuel
    ? 'use about the same fuel'
    : money > 0 ? `save ${formatMoney(money)} in fuel` : `spend ${formatMoney(money)} more on fuel`;
  if (sameTime) return `${at} you could ${fuelPart} with about the same driving time as at ${reference.speedMph} mph.`;
  const timePart = dt > 0
    ? `spend ${formatDuration(dt)} more driving`
    : `spend ${formatDuration(dt)} less driving`;
  return `${at} you could ${fuelPart} and ${timePart} ${vs}.`;
}

/** Fuel/money/time deltas of `selected` relative to `reference`. */
export function compareScenarios(
  reference: ScenarioOutcome, selected: ScenarioOutcome, f: FinancialInputs,
): Comparison | null {
  if (!finite(reference.fuelGal, reference.timeS, selected.fuelGal, selected.timeS, f.dieselPricePerGal)) return null;
  const fuelSavedGal = reference.fuelGal - selected.fuelGal;
  const moneySaved = fuelSavedGal * f.dieselPricePerGal;
  const extraS = selected.timeS - reference.timeS;
  const extraHours = extraS / 3600;
  return {
    fuelSavedGal, moneySaved, extraHours,
    savingsPerExtraHour: extraS >= TRUCK_OPT.nearZeroTimeS ? moneySaved / extraHours : null,
    sentence: describeComparison(reference, selected, f),
  };
}

/** Best feasible scenario for a mode (minimum fuel, minimum balanced cost, or minimum moving time). */
export function bestScenario<T extends ScenarioOutcome>(
  list: readonly T[], mode: OptimizeMode, f: FinancialInputs,
): T | null {
  let best: T | null = null;
  let bestV = Infinity;
  for (const o of list) {
    const v = mode === 'fuel' ? o.fuelGal : mode === 'time' ? o.timeS : balancedCost(o, f);
    if (!Number.isFinite(v)) continue;
    if (v < bestV) { best = o; bestV = v; }
  }
  return best;
}
