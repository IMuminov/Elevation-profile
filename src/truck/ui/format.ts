import { formatDuration } from '../simulation/financials';

export const DASH = '—';
const ok = (x: number | null | undefined): x is number => typeof x === 'number' && Number.isFinite(x);

/** Safe formatters: never produce "NaN", "Infinity" or a negative fuel quantity. */
export const fmtMpg = (x: number | null | undefined): string => (ok(x) && x > 0 && x < 99 ? x.toFixed(1) : DASH);
export const fmtGal = (x: number | null | undefined): string =>
  ok(x) && x >= 0 ? (x >= 100 ? Math.round(x).toLocaleString('en-US') : x.toFixed(1)) : DASH;
export const fmtUsd = (x: number | null | undefined): string => {
  if (!ok(x)) return DASH;
  const a = Math.abs(x);
  const s = a >= 100 ? Math.round(a).toLocaleString('en-US') : a.toFixed(2);
  return `${x < 0 ? '−' : ''}$${s}`;
};
export const fmtMph = (x: number | null | undefined): string => (ok(x) && x >= 0 ? `${Math.round(x)} mph` : DASH);

/** Signed gallons: "+6.2 gal", "−1.1 gal", "0 gal". */
export function fmtSignedGal(x: number | null | undefined): string {
  if (!ok(x)) return DASH;
  if (Math.abs(x) < 0.05) return '0 gal';
  return `${x > 0 ? '+' : '−'}${Math.abs(x).toFixed(1)} gal`;
}

/** "7 h 09 min" for moving time; "—" when unusable. */
export function fmtHm(seconds: number | null | undefined): string {
  if (!ok(seconds) || seconds < 0) return DASH;
  const m = Math.round(seconds / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

export type Tone = 'good' | 'bad' | 'neutral';
export interface Delta {
  text: string;
  tone: Tone;
}

/** "33 minutes more driving" / "20 minutes less driving" / "about the same time". */
export function fmtTimeDelta(deltaS: number | null | undefined, nearZeroS = 60): Delta {
  if (!ok(deltaS)) return { text: DASH, tone: 'neutral' };
  if (Math.abs(deltaS) < nearZeroS) return { text: 'about the same time', tone: 'neutral' };
  return deltaS > 0
    ? { text: `${formatDuration(deltaS)} more driving`, tone: 'bad' }
    : { text: `${formatDuration(deltaS)} less driving`, tone: 'good' };
}

/** Money saved (positive) or extra cost (negative) of the selected speed. */
export function fmtMoneyDelta(saved: number | null | undefined, nearZero = 0.5): Delta {
  if (!ok(saved)) return { text: DASH, tone: 'neutral' };
  if (Math.abs(saved) < nearZero) return { text: 'about the same fuel cost', tone: 'neutral' };
  return saved > 0
    ? { text: `${fmtUsd(saved)} saved`, tone: 'good' }
    : { text: `${fmtUsd(-saved)} extra`, tone: 'bad' };
}
