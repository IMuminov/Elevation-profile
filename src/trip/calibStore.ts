// Where the calibration lives (PLAN Part 9): a few KB on this device (one row of six numbers per fill-up interval, the
// fitted multipliers and the owner's switch), so it survives a reload and is never recomputed from the raw days. The raw
// days stay in IndexedDB; only these summary rows are kept here. Storage is injected for tests.
import { TRIP } from '../config';
import type { KeyValueStorage } from '../truck/state/truckStore';
import { FEATURES } from './calibFeatures';
import { fitBest, select, type CalibRow, type CalibStatus, type Fit, type FitKind } from './calibrate';

export interface CalibSaved {
  rows: Record<string, CalibRow>;
  /** The owner's switch for the calibrated profile (only honoured with enough good intervals). */
  enabled: boolean;
}

export interface CalibStore {
  get(): CalibSaved;
  /** Add or replace rows (newest save wins); keeps the newest `maxRows`. */
  upsert(rows: readonly CalibRow[]): void;
  setEnabled(on: boolean): void;
  /** Forget every row (the switch goes off). */
  clear(): void;
  subscribe(fn: () => void): () => void;
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
export function parseRow(raw: unknown): CalibRow | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const nums = ['fromTs', 'toTs', 'measuredGal', 'miles', 'gradeGapShare', 'noWeatherShare', 'massKnownShare', 'assumedCargoShare', 'unknownIdleGal', 'savedAt'] as const;
  if (typeof r.key !== 'string' || typeof r.basis !== 'string' || typeof r.usable !== 'boolean') return null;
  if (!nums.every((k) => isNum(r[k]))) return null;
  if (!Array.isArray(r.x) || r.x.length !== FEATURES.length || !r.x.every(isNum)) return null;
  return r as unknown as CalibRow;
}

export function parseSaved(raw: unknown): CalibSaved {
  const out: CalibSaved = { rows: {}, enabled: false };
  if (typeof raw !== 'object' || raw === null) return out;
  const r = raw as Record<string, unknown>;
  if (typeof r.rows === 'object' && r.rows !== null) {
    for (const v of Object.values(r.rows)) { const row = parseRow(v); if (row) out.rows[row.key] = row; }
  }
  out.enabled = r.enabled === true;
  return out;
}

export function createCalibStore(storage: KeyValueStorage | null): CalibStore {
  let state: CalibSaved = { rows: {}, enabled: false };
  try { if (storage) state = parseSaved(JSON.parse(storage.getItem(TRIP.calib.storageKey) ?? 'null')); } catch { state = { rows: {}, enabled: false }; }
  const subs = new Set<() => void>();
  const save = (): void => {
    try { storage?.setItem(TRIP.calib.storageKey, JSON.stringify(state)); } catch { /* private mode / quota: kept in memory this session */ }
    for (const fn of [...subs]) fn();
  };
  return {
    get: () => state,
    upsert(rows) {
      const next = { ...state.rows };
      for (const r of rows) next[r.key] = r;
      const keep = Object.values(next).sort((a, b) => b.toTs - a.toTs).slice(0, TRIP.calib.maxRows);
      state = { ...state, rows: Object.fromEntries(keep.map((r) => [r.key, r])) };
      save();
    },
    setEnabled(on) { state = { ...state, enabled: on }; save(); },
    clear() { state = { rows: {}, enabled: false }; save(); },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}

let shared: CalibStore | null = null;
export const sharedCalibStore = (): CalibStore => (shared ??= createCalibStore(typeof localStorage === 'undefined' ? null : localStorage));

/** The calibration as the UI and the model need it, for the current prior basis. */
export interface CalibView {
  status: CalibStatus;
  fit: Fit | null;
  /** 'scale': one overall multiplier; 'six': the six causes apart (model audit M9). */
  fitKind: FitKind | null;
  /** The switch is on AND there are enough good intervals. */
  active: boolean;
  enabled: boolean;
  rows: CalibRow[];
}
export function calibView(saved: CalibSaved, basis: string): CalibView {
  const { good, status } = select(Object.values(saved.rows), basis);
  const best = fitBest(good);
  const fit = best?.fit ?? null;
  return { status, fit, fitKind: best?.kind ?? null, active: saved.enabled && status.ready && fit !== null, enabled: saved.enabled, rows: Object.values(saved.rows).filter((r) => r.basis === basis).sort((a, b) => a.fromTs - b.fromTs) };
}
