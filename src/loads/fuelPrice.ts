// A load's fuel cost: its saved gallons × the diesel price of the fill-ups in the days before its delivery. Pure.
// The price is never saved with the estimate, so a fill-up logged later still corrects the trips it belongs to.
import { dieselPriceAt } from '../fuel/dieselPrice';
import type { Fillup } from '../fuel/fillups';
import type { Load } from './api';
import type { FuelRecord } from './fuelRecord';
import { stopInstant } from './time';

/** The trip's delivery date and time (epoch ms); its pickup's when there is no delivery date; null with neither. */
export const tripEndMs = (load: Pick<Load, 'pickup' | 'delivery'>): number | null =>
  stopInstant(load.delivery, 'end') ?? stopInstant(load.pickup, 'end');

/** The record with the price and cost of its trip. Without a load or a date, today's price; without fill-ups, no cost. */
export function priceRecord(r: FuelRecord, load: Pick<Load, 'pickup' | 'delivery'> | undefined, fillups: readonly Fillup[], now: number): FuelRecord {
  const at = (load && tripEndMs(load)) ?? now;
  const basis = dieselPriceAt(fillups, at);
  if (!basis) return { ...r, pricePerGal: null, costUsd: null, priceBasis: null };
  const milli = Math.round(basis.pricePerGal * 1000);
  return { ...r, pricePerGal: milli / 1000, costUsd: Math.round((r.gallons * milli) / 10) / 100, priceBasis: basis };
}
