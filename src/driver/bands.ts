// The tightness scale: hours a load gives per 1,000 miles. The limits are the owner's, typed on this device and kept in
// localStorage; none are built in. With none set there are no labels.
import { DRIVER } from '../config';
import type { Band, BandLimits } from './types';

export const BAND_KEYS: readonly (keyof BandLimits)[] = ['floor', 'veryTight', 'tight', 'relaxed', 'open'];

export type BandsRead = { ok: true; limits: BandLimits } | { ok: false; message: string };

/** Five positive numbers, each bigger than the one before. */
export function validateBands(x: unknown): BandsRead {
  if (typeof x !== 'object' || x === null) return { ok: false, message: 'Type all five numbers.' };
  const o = x as Record<string, unknown>;
  const out: BandLimits = { floor: 0, veryTight: 0, tight: 0, relaxed: 0, open: 0 };
  let last = 0;
  for (const k of BAND_KEYS) {
    const v = o[k];
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return { ok: false, message: 'Type all five numbers, each above zero.' };
    if (v <= last) return { ok: false, message: 'Each number must be bigger than the one before it.' };
    out[k] = last = v;
  }
  return { ok: true, limits: out };
}

export function bandOf(hoursPer1000: number, b: BandLimits): Band {
  const h = Math.round(hoursPer1000 * 1e6) / 1e6; // a border value stays on its border
  if (h < b.floor) return 'impossible';
  if (h <= b.veryTight) return 'veryTight';
  if (h <= b.tight) return 'tight';
  if (h < b.relaxed) return 'normal';
  return h < b.open ? 'relaxed' : 'open';
}

/** The bands where the driver is pushing. */
export const isPushing = (b: Band | null): boolean => b === 'impossible' || b === 'veryTight' || b === 'tight';

export interface BandStore {
  get(): BandLimits | null;
  /** Saves them when they are valid. */ set(x: unknown): BandsRead;
  clear(): void;
  subscribe(fn: () => void): () => void;
}
interface Storage { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

export function createBandStore(storage: Storage | null = typeof localStorage === 'undefined' ? null : localStorage): BandStore {
  const subs = new Set<() => void>();
  let limits: BandLimits | null = null;
  try {
    const r = validateBands(JSON.parse(storage?.getItem(DRIVER.bandsKey) ?? 'null'));
    if (r.ok) limits = r.limits;
  } catch { /* nothing kept */ }
  const emit = (): void => { for (const f of [...subs]) f(); };
  return {
    get: () => limits,
    set(x) {
      const r = validateBands(x);
      if (!r.ok) return r;
      limits = r.limits;
      try { storage?.setItem(DRIVER.bandsKey, JSON.stringify(limits)); } catch { /* kept for this visit */ }
      emit();
      return r;
    },
    clear() {
      limits = null;
      try { storage?.removeItem(DRIVER.bandsKey); } catch { /* nothing to remove */ }
      emit();
    },
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
  };
}
