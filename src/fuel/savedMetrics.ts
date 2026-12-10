// A load's saved fuel estimate replaces the live forecast figures of the trip card (pure).
import type { FuelRecord } from '../loads/fuelRecord';
import { fmtGal, fmtMpg, fmtUsd } from '../truck/ui/format';
import type { Metric } from '../truck/ui/viewModel';

const NOTE = 'Saved with the load';

/** Trip cost, fuel and MPG from the saved record; the cost stays the forecast's while the record has no price. */
export function savedMetrics(base: readonly Metric[], r: FuelRecord): Metric[] {
  return base.map((m) => {
    if (m.id === 'tripCost' && r.costUsd !== null) {
      const price = r.pricePerGal !== null ? ` · $${r.pricePerGal.toFixed(2)}/gal` : '';
      return { ...m, value: fmtUsd(r.costUsd), unit: '', empty: false, note: `${NOTE}${price}` };
    }
    if (m.id === 'totalFuel') return { ...m, value: fmtGal(r.gallons), unit: 'gal', empty: false, note: NOTE };
    if (m.id === 'tripMpg') return { ...m, value: fmtMpg(r.mpg), unit: 'mpg', empty: false, note: NOTE };
    return m;
  });
}
