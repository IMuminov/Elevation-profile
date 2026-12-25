// Where the calibration lives (PLAN Part 9): a few KB on this device (one row of six numbers per fill-up interval, the
// fitted multipliers and the owner's switch), so it survives a reload and is never recomputed from the raw days. The raw
// days stay in IndexedDB; only these summary rows are kept here. Storage is injected for tests.
import { TRIP } from '../config';
import type { KeyValueStorage } from '../truck/state/truckStore';
import { spanIsTrucks, type TruckId } from '../truck/trucks';
import { FEATURES } from './calibFeatures';
import { fitBest, select, type CalibRow, type CalibStatus, type Fit, type FitKind } from './calibrate';

export interface CalibSaved {
  rows: Record<string, CalibRow>;
  /** The owner's switch for the calibrated profile (only honoured with enough good intervals). */
  enabled: boolean;
  /** The owner has set the switch. Until then the calibrated profile switches itself on once there are enough good
   *  intervals and it predicts them better than the priors (each one by a fit made without it). */
  chosen: boolean;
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
  const out: CalibSaved = { rows: {}, enabled: false, chosen: false };
  if (typeof raw !== 'object' || raw === null) return out;
  const r = raw as Record<string, unknown>;
  if (typeof r.rows === 'object' && r.rows !== null) {
    for (const v of Object.values(r.rows)) { const row = parseRow(v); if (row) out.rows[row.key] = row; }
  }
  out.enabled = r.enabled === true;
  out.chosen = r.chosen === true || out.enabled; // saved before `chosen`: on can only have been the owner's doing
  return out;
}

export function createCalibStore(storage: KeyValueStorage | null): CalibStore {
  let state: CalibSaved = { rows: {}, enabled: false, chosen: false };
  try { if (storage) state = parseSaved(JSON.parse(storage.getItem(TRIP.calib.storageKey) ?? 'null')); } catch { state = { rows: {}, enabled: false, chosen: false }; }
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
    setEnabled(on) { state = { ...state, enabled: on, chosen: true }; save(); },
    clear() { state = { rows: {}, enabled: false, chosen: false }; save(); },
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
  /** The switch: the owner's choice, else on by itself when the fit beats the priors on intervals it did not see. */
  enabled: boolean;
  /** On by itself, not by the owner's hand. */
  auto: boolean;
  rows: CalibRow[];
}
/** One truck's rows (none given: all of them). */
export const truckRows = (saved: CalibSaved, truck?: TruckId): CalibRow[] =>
  Object.values(saved.rows).filter((r) => truck === undefined || spanIsTrucks(r.fromTs, r.toTs, truck));

export function calibView(saved: CalibSaved, basis: string, truck?: TruckId): CalibView {
  const own = truckRows(saved, truck);
  const { good, status } = select(own, basis);
  const best = fitBest(good);
  const fit = best?.fit ?? null;
  const auto = !saved.chosen && status.ready && fit !== null && fit.looMae < fit.priorMae;
  const enabled = saved.chosen ? saved.enabled : auto;
  return { status, fit, fitKind: best?.kind ?? null, active: enabled && status.ready && fit !== null, enabled, auto, rows: own.filter((r) => r.basis === basis).sort((a, b) => a.fromTs - b.fromTs) };
}
