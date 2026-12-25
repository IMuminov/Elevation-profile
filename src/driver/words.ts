// The words and figures shown to the owner. Plain English; conversion for display only. Pure.
import type { Stop } from '../loads/api';
import { destinationTime } from '../loads/time';
import { formatDistance, M_PER_MI, type Units } from '../util/units';
import type { Band, LoadLabel } from './types';

export const BAND_NAMES: Record<Band, string> = {
  impossible: 'Not possible', veryTight: 'Very tight', tight: 'Tight', normal: 'Normal', relaxed: 'Relaxed', open: 'Open',
};
export const BAND_ORDER: readonly Band[] = ['impossible', 'veryTight', 'tight', 'normal', 'relaxed', 'open'];

export const num = (x: number, digits = 0): string => x.toLocaleString('en-US', { maximumFractionDigits: digits });

/** "45 min", "2 h", "1 h 20 min". */
export function dur(seconds: number): string {
  const total = Math.round(Math.abs(seconds) / 60), h = Math.floor(total / 60), m = total % 60;
  return h === 0 ? `${m} min` : m === 0 ? `${num(h)} h` : `${num(h)} h ${m} min`;
}
export const speedIn = (mps: number, units: Units): number => (units === 'metric' ? mps * 3.6 : (mps * 3600) / M_PER_MI);
export const speedText = (mps: number, units: Units): string => `${num(speedIn(mps, units))} ${units === 'metric' ? 'km/h' : 'mph'}`;
export const distText = (m: number, units: Units): string => formatDistance(m, units);
export const pct = (share: number): string => `${num(share * 100)}%`;
export const loadsWord = (n: number): string => (n === 1 ? '1 load' : `${num(n)} loads`);
export const when = (ts: number, stop?: Stop | null): string => destinationTime(ts, stop);

/** "March 2026" from "2026-03". */
export const monthName = (month: string): string => new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.parse(`${month}-15T00:00:00Z`));

/** "Tight" (or "Heroic") and "36 h for 1,500 mi · 9 h spare". */
export function labelText(l: LoadLabel, units: Units): { word: string; detail: string } {
  const spare = l.spareS >= 0 ? `${dur(l.spareS)} spare` : `${dur(l.spareS)} short`;
  return {
    word: l.heroic ? 'Heroic' : BAND_NAMES[l.band],
    detail: `${dur(l.availableS)} for ${distText(l.distanceM, units)} · ${spare}${l.byEndOfDay ? ' · by end of day' : ''}${l.beforeLoading ? ' · before loading' : ''}`,
  };
}
