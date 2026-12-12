// Pure text and numbers for the Finance page: whole dollars, the week's stacked bar, per-mile and per-hour figures.
import type { Load } from '../loads/api';
import { stopInstant } from '../loads/time';
import type { LoadMoney, WeekMoney } from './ledger';

/** `$1,487`; whole dollars for lists and heroes. A negative amount keeps its sign in front of the `$` (`-$120`). */
export function usdWhole(n: number): string {
  const r = Math.round(n);
  return `${r < 0 ? '-' : ''}$${Math.abs(r).toLocaleString('en-US')}`;
}
/** `$1,487.25`: cents only in breakdowns. */
export function usdCents(n: number): string {
  const r = Math.round(n * 100) / 100;
  return `${r < 0 ? '-' : ''}$${Math.abs(r).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** One colour per part: the three status tones, the accent, grey and three extra hues so no two parts share a colour. */
export interface BarPart { label: string; value: number; tone: 'ok' | 'primary' | 'warn' | 'muted' | 'violet' | 'teal' | 'rose' }

/** The week's money as a stacked bar: Net / Company / Fuel + DEF / Tolls / Fixed / Truck mileage / Maintenance (one-offs join the last). */
export function weekBarParts(m: WeekMoney): BarPart[] {
  const parts: BarPart[] = [
    { label: 'Net', value: Math.max(0, m.netUsd ?? 0), tone: 'ok' },
    { label: 'Company', value: m.cutUsd, tone: 'primary' },
    { label: 'Fuel + DEF', value: (m.fuelUsd ?? 0) + m.defUsd, tone: 'warn' },
    { label: 'Tolls', value: m.tollsUsd, tone: 'muted' },
    { label: 'Fixed', value: m.fixedUsd, tone: 'violet' },
    { label: 'Truck mileage', value: m.truckMileageUsd, tone: 'teal' },
    { label: 'Maintenance', value: m.maintUsd + m.oneOffUsd, tone: 'rose' },
  ];
  return parts.filter((p) => p.value > 0);
}

/**
 * What keeps a week's net from being final: loads with a rate but no fuel yet, and loads with no rate. Null when nothing is
 * missing. Shown as a chip beside the net so an unfinished week does not read as a bad one.
 */
export function waitingText(pendingFuel: number, noRate: number): string | null {
  const n = (k: number, what: string): string => `${k} ${k === 1 ? 'load' : 'loads'} ${what}`;
  const bits = [pendingFuel > 0 ? n(pendingFuel, 'waiting for fuel') : null, noRate > 0 ? n(noRate, 'with no rate') : null].filter((b): b is string => b !== null);
  return bits.length ? bits.join(' · ') : null;
}

/** Hours from the pickup's start to the delivery's end; null when either date is missing or the result is not positive. */
export function loadHours(l: Load): number | null {
  const a = stopInstant(l.pickup, 'start');
  const b = stopInstant(l.delivery, 'end');
  if (a === null || b === null || b <= a) return null;
  return (b - a) / 3_600_000;
}

/** Net per loaded mile and per hour of the load; null while the net or the divisor is missing. */
export function loadRates(l: Load, m: Pick<LoadMoney, 'netUsd' | 'loadedMiles'>): { perMile: number | null; perHour: number | null } {
  const hours = loadHours(l);
  return {
    perMile: m.netUsd !== null && m.loadedMiles ? m.netUsd / m.loadedMiles : null,
    perHour: m.netUsd !== null && hours ? m.netUsd / hours : null,
  };
}
