// Fuel-ups: fill-ups actually bought at the pump (from receipts), as opposed to the modelled estimates on the other views.
// Pure helpers only; the records are seed data in this file.

export interface FuelUp {
  /** Receipt number. */
  id: string;
  /** Local date of the fill, `YYYY-MM-DD`. */
  date: string;
  location: string;
  gallons: number;
  /** Pump (retail) price per gallon, USD. */
  retailPerGal: number;
  /** Price per gallon after the fleet discount, USD (not printed on the receipt). */
  discountedPerGal: number;
}

export const FUEL_UPS: readonly FuelUp[] = [
  { id: '6851639', date: '2026-12-04', location: 'Store 697, 2226 N Main St, Hubbard, OH 44425', gallons: 139.478, retailPerGal: 5.079, discountedPerGal: 4.2 },
  { id: '1448858', date: '2026-12-09', location: 'Store 697, 2226 N Main St, Hubbard, OH 44425', gallons: 127.081, retailPerGal: 5.039, discountedPerGal: 3.92 },
];

const cents = (x: number): number => Math.round(x * 100);

export const retailCostCents = (f: FuelUp): number => cents(f.gallons * f.retailPerGal);
export const discountedCostCents = (f: FuelUp): number => cents(f.gallons * f.discountedPerGal);
export const savingsCents = (f: FuelUp): number => retailCostCents(f) - discountedCostCents(f);

export interface FuelUpTotals { fills: number; gallons: number; retailCents: number; discountedCents: number; savingsCents: number }

export function totalFuelUps(list: readonly FuelUp[]): FuelUpTotals {
  const t: FuelUpTotals = { fills: list.length, gallons: 0, retailCents: 0, discountedCents: 0, savingsCents: 0 };
  for (const f of list) {
    t.gallons += f.gallons;
    t.retailCents += retailCostCents(f);
    t.discountedCents += discountedCostCents(f);
    t.savingsCents += savingsCents(f);
  }
  return t;
}

/** Newest first. */
export const sortFuelUps = (list: readonly FuelUp[]): FuelUp[] => [...list].sort((a, b) => b.date.localeCompare(a.date));
