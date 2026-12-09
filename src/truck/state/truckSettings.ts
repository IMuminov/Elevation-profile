import { TRUCK, TRUCK_OPT, TRUCK_UI } from '../config';
import { calibrateMeasuredFlat } from '../physics/calibration';
import { defaultProfile, type TruckProfile } from '../physics/profile';
import { lbToKg } from '../physics/units';
import type { KeyValueStorage } from './truckStore';

/** User-editable settings. Four ordinary fields, the rest live under "Advanced". */
export interface TruckSettings {
  weightLb: number;
  /** Historical trip MPG. Flat-road calibration requires opting in with a level-road measurement. */
  typicalMpg: number;
  cruiseMph: number;
  /** US $/gal; null until the user enters one (no assumed price). */
  dieselPrice: number | null;
  /** Advanced: treat typical MPG at normal cruise as a measured flat-road reference and calibrate to it. */
  flatReference: boolean;
  /** Advanced: value of one hour of driving ($/h) for the balanced comparison. */
  hourlyTimeValue: number | null;
  /** Advanced: slider range. */
  minSpeedMph: number;
  maxSpeedMph: number;
  /** Last slider position (mph), restored on reload. */
  selectedMph: number;
}

export const defaultSettings = (): TruckSettings => ({
  weightLb: TRUCK_UI.defaults.weightLb,
  typicalMpg: TRUCK_UI.defaults.typicalMpg,
  cruiseMph: TRUCK_UI.defaults.cruiseMph,
  dieselPrice: null,
  flatReference: false,
  hourlyTimeValue: null,
  minSpeedMph: TRUCK_OPT.minSpeedMph,
  maxSpeedMph: TRUCK_OPT.maxSpeedMph,
  selectedMph: TRUCK_OPT.referenceSpeedMph,
});

export type NumericKey = 'weightLb' | 'typicalMpg' | 'cruiseMph' | 'dieselPrice' | 'hourlyTimeValue' | 'minSpeedMph' | 'maxSpeedMph';
const RANGE: Record<NumericKey, readonly [number, number]> = {
  weightLb: TRUCK_UI.ranges.weightLb,
  typicalMpg: TRUCK_UI.ranges.typicalMpg,
  cruiseMph: TRUCK_UI.ranges.cruiseMph,
  dieselPrice: TRUCK_UI.ranges.dieselPrice,
  hourlyTimeValue: TRUCK_UI.ranges.hourlyTimeValue,
  minSpeedMph: TRUCK_UI.ranges.speedMph,
  maxSpeedMph: TRUCK_UI.ranges.speedMph,
};
const OPTIONAL: ReadonlySet<NumericKey> = new Set(['dieselPrice', 'hourlyTimeValue']);
const LABEL: Record<NumericKey, string> = {
  weightLb: 'Weight', typicalMpg: 'Typical MPG', cruiseMph: 'Normal cruising speed', dieselPrice: 'Diesel price',
  hourlyTimeValue: 'Time value', minSpeedMph: 'Slowest speed', maxSpeedMph: 'Fastest speed',
};

export type FieldResult = { ok: true; value: number | null } | { ok: false; error: string };

/** Validate one field from raw text. Optional fields accept an empty string as "not set". */
export function validateField(key: NumericKey, raw: string): FieldResult {
  const text = raw.trim().replace(/^\$/, '').replace(/,/g, '');
  if (text === '') return OPTIONAL.has(key) ? { ok: true, value: null } : { ok: false, error: `${LABEL[key]} is required.` };
  const v = Number(text);
  const [lo, hi] = RANGE[key];
  if (!Number.isFinite(v)) return { ok: false, error: `${LABEL[key]} must be a number.` };
  if (v < lo || v > hi) return { ok: false, error: `${LABEL[key]} must be between ${lo.toLocaleString('en-US')} and ${hi.toLocaleString('en-US')}.` };
  return { ok: true, value: v };
}

const num = (x: unknown, key: NumericKey): number | null => {
  if (typeof x !== 'number') return null;
  const r = validateField(key, String(x));
  return r.ok ? r.value : null;
};

/** Parse persisted settings; every invalid field falls back to its default on its own. */
export function parseSettings(raw: unknown): TruckSettings {
  const d = defaultSettings();
  if (typeof raw !== 'object' || raw === null) return d;
  const r = raw as Record<string, unknown>;
  const out: TruckSettings = {
    weightLb: num(r.weightLb, 'weightLb') ?? d.weightLb,
    typicalMpg: num(r.typicalMpg, 'typicalMpg') ?? d.typicalMpg,
    cruiseMph: num(r.cruiseMph, 'cruiseMph') ?? d.cruiseMph,
    dieselPrice: num(r.dieselPrice, 'dieselPrice'),
    flatReference: r.flatReference === true,
    hourlyTimeValue: num(r.hourlyTimeValue, 'hourlyTimeValue'),
    minSpeedMph: num(r.minSpeedMph, 'minSpeedMph') ?? d.minSpeedMph,
    maxSpeedMph: num(r.maxSpeedMph, 'maxSpeedMph') ?? d.maxSpeedMph,
    selectedMph: num(r.selectedMph, 'minSpeedMph') ?? d.selectedMph,
  };
  if (out.minSpeedMph >= out.maxSpeedMph) { out.minSpeedMph = d.minSpeedMph; out.maxSpeedMph = d.maxSpeedMph; }
  out.selectedMph = Math.min(out.maxSpeedMph, Math.max(out.minSpeedMph, out.selectedMph));
  return out;
}

/** Truck profile the physics should use for these settings, plus a note when the flat-reference mode fell back. */
export function profileFromSettings(s: TruckSettings, base: TruckProfile = defaultProfile()): { profile: TruckProfile; note: string | null } {
  const massKg = lbToKg(s.weightLb);
  const hist: TruckProfile = {
    ...base, massKg,
    calibration: {
      mode: 'historicalTrip',
      mpg: s.typicalMpg,
      miles: s.typicalMpg === TRUCK.observedTrip.mpg ? TRUCK.observedTrip.miles : null,
      massKg: null,
      isFlatReference: false,
    },
  };
  if (!s.flatReference) return { profile: hist, note: null };
  const r = calibrateMeasuredFlat(hist, { speedMph: s.cruiseMph, mpg: s.typicalMpg, massKg });
  return r.ok ? { profile: r.profile, note: null } : { profile: hist, note: `Flat-road reference not used: ${r.reason}.` };
}

export interface SettingsStore {
  get(): TruckSettings;
  /** Replace the settings (already validated by the caller); persists and notifies. */
  set(patch: Partial<TruckSettings>): void;
  reset(): void;
  subscribe(fn: (s: TruckSettings) => void): () => void;
}

export function createSettingsStore(storage: KeyValueStorage | null): SettingsStore {
  let state = defaultSettings();
  try {
    if (storage) state = parseSettings(JSON.parse(storage.getItem(TRUCK_UI.settingsKey) ?? 'null'));
  } catch {
    state = defaultSettings();
  }
  const subs = new Set<(s: TruckSettings) => void>();
  const apply = (next: TruckSettings): void => {
    state = parseSettings(next);
    try { storage?.setItem(TRUCK_UI.settingsKey, JSON.stringify(state)); } catch { /* private mode / quota */ }
    for (const fn of [...subs]) fn(state);
  };
  return {
    get: () => state,
    set: (patch) => apply({ ...state, ...patch }),
    reset: () => apply(defaultSettings()),
    subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn); },
  };
}
