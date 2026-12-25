import { TRUCK, TRUCK_OPT, TRUCK_UI } from '../config';
import { calibrateMeasuredFlat } from '../physics/calibration';
import { defaultProfile, type TruckProfile } from '../physics/profile';
import { hpToWatts, lbToKg } from '../physics/units';
import { isTruckId, truckSpec, type TruckId } from '../trucks';
import type { KeyValueStorage } from './truckStore';

/** User-editable settings (the diesel price is not one: it comes from the fill-ups). The truck, three ordinary fields, the rest live under "Advanced". */
export interface FlatRoadReference {
  version: 1;
  speedMph: number;
  mpg: number;
  weightLb: number;
  vehicleId: string;
  source: 'migrated' | 'confirmed';
}

export interface TruckSettings {
  /** The truck driven now: its engine, fill-ups and calibration are the ones used. */
  truck: TruckId;
  weightLb: number;
  /** Historical trip MPG. Flat-road calibration requires opting in with a level-road measurement. */
  typicalMpg: number;
  cruiseMph: number;
  /** Advanced: treat typical MPG at normal cruise as a measured flat-road reference and calibrate to it. */
  flatReference: boolean;
  /** Fixed measurement; null means an invalid or absent measurement. */
  rejectedReference?: unknown;
  flatMeasurement?: FlatRoadReference | null;
  /** Advanced: value of one hour of driving ($/h) for the balanced comparison. */
  hourlyTimeValue: number | null;
  /** Advanced: slider range. */
  minSpeedMph: number;
  maxSpeedMph: number;
  /** Last slider position (mph), restored on reload. */
  selectedMph: number;
}

export const defaultSettings = (): TruckSettings => ({
  truck: 'volvo',
  weightLb: TRUCK_UI.defaults.weightLb,
  typicalMpg: TRUCK_UI.defaults.typicalMpg,
  cruiseMph: TRUCK_UI.defaults.cruiseMph,
  flatReference: false,
  hourlyTimeValue: null,
  minSpeedMph: TRUCK_OPT.minSpeedMph,
  maxSpeedMph: TRUCK_OPT.maxSpeedMph,
  selectedMph: TRUCK_OPT.referenceSpeedMph,
});

export type NumericKey = 'weightLb' | 'typicalMpg' | 'cruiseMph' | 'hourlyTimeValue' | 'minSpeedMph' | 'maxSpeedMph';
const RANGE: Record<NumericKey, readonly [number, number]> = {
  weightLb: TRUCK_UI.ranges.weightLb,
  typicalMpg: TRUCK_UI.ranges.typicalMpg,
  cruiseMph: TRUCK_UI.ranges.cruiseMph,
  hourlyTimeValue: TRUCK_UI.ranges.hourlyTimeValue,
  minSpeedMph: TRUCK_UI.ranges.speedMph,
  maxSpeedMph: TRUCK_UI.ranges.speedMph,
};
const OPTIONAL: ReadonlySet<NumericKey> = new Set(['hourlyTimeValue']);
const LABEL: Record<NumericKey, string> = {
  weightLb: 'Weight', typicalMpg: 'Typical MPG', cruiseMph: 'Normal cruising speed',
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

export const referenceFrom = (s: Pick<TruckSettings, 'weightLb' | 'typicalMpg' | 'cruiseMph'>, source: FlatRoadReference['source']): FlatRoadReference => ({
  version: 1, speedMph: s.cruiseMph, mpg: s.typicalMpg, weightLb: s.weightLb, vehicleId: 'cascadia-dd15-dt12', source,
});

function parseReference(x: unknown): FlatRoadReference | null {
  if (!x || typeof x !== 'object') return null;
  const r = x as Record<string, unknown>;
  if (r.version !== 1 || r.vehicleId !== 'cascadia-dd15-dt12' || (r.source !== 'migrated' && r.source !== 'confirmed')) return null;
  const weightLb = num(r.weightLb, 'weightLb'), speedMph = num(r.speedMph, 'cruiseMph'), mpg = num(r.mpg, 'typicalMpg');
  return weightLb !== null && speedMph !== null && mpg !== null ? { version: 1, vehicleId: r.vehicleId, source: r.source, weightLb, speedMph, mpg } : null;
}

/** Parse persisted settings; every invalid field falls back to its default on its own. */
export function parseSettings(raw: unknown): TruckSettings {
  const d = defaultSettings();
  if (typeof raw !== 'object' || raw === null) return d;
  const r = raw as Record<string, unknown>;
  const out: TruckSettings = {
    truck: isTruckId(r.truck) ? r.truck : d.truck,
    weightLb: num(r.weightLb, 'weightLb') ?? d.weightLb,
    typicalMpg: num(r.typicalMpg, 'typicalMpg') ?? d.typicalMpg,
    cruiseMph: num(r.cruiseMph, 'cruiseMph') ?? d.cruiseMph,
    flatReference: r.flatReference === true,
    hourlyTimeValue: num(r.hourlyTimeValue, 'hourlyTimeValue'),
    minSpeedMph: num(r.minSpeedMph, 'minSpeedMph') ?? d.minSpeedMph,
    maxSpeedMph: num(r.maxSpeedMph, 'maxSpeedMph') ?? d.maxSpeedMph,
    selectedMph: num(r.selectedMph, 'minSpeedMph') ?? d.selectedMph,
  };
  if ('flatMeasurement' in r || out.flatReference) out.flatMeasurement = parseReference(r.flatMeasurement);
  if (!('flatMeasurement' in r) && out.flatReference &&
      num(r.weightLb, 'weightLb') !== null && num(r.typicalMpg, 'typicalMpg') !== null && num(r.cruiseMph, 'cruiseMph') !== null) {
    out.flatMeasurement = referenceFrom(out, 'migrated');
  }
  if ('rejectedReference' in r) out.rejectedReference = r.rejectedReference;
  else if (!out.flatMeasurement && (out.flatReference || r.flatMeasurement != null)) {
    out.rejectedReference = r.flatMeasurement ?? { weightLb: r.weightLb, typicalMpg: r.typicalMpg, cruiseMph: r.cruiseMph };
  }
  if (out.minSpeedMph >= out.maxSpeedMph) { out.minSpeedMph = d.minSpeedMph; out.maxSpeedMph = d.maxSpeedMph; }
  out.selectedMph = Math.min(out.maxSpeedMph, Math.max(out.minSpeedMph, out.selectedMph));
  return out;
}

/** Truck profile the physics should use for these settings, plus a note when the flat-reference mode fell back. */
export function profileFromSettings(s: TruckSettings, base: TruckProfile = defaultProfile()): { profile: TruckProfile; note: string | null } {
  const massKg = lbToKg(s.weightLb);
  const spec = truckSpec(s.truck), first = truckSpec('freightliner');
  base = {
    ...base, truck: spec.id, ratedPowerW: hpToWatts(spec.ratedPowerHp),
    ...(spec.maxTorqueLbFt === first.maxTorqueLbFt ? {} : { torqueScale: spec.maxTorqueLbFt / first.maxTorqueLbFt }),
  };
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
  if (s.truck !== 'freightliner') return { profile: hist, note: 'Flat-road reference not used: it was measured in the Freightliner.' };
  const measurement = s.flatMeasurement ?? (s.flatMeasurement === undefined ? referenceFrom(s, 'confirmed') : null);
  if (!measurement) return { profile: hist, note: 'Flat-road reference not used: confirm a valid measurement.' };
  const r = calibrateMeasuredFlat(hist, { speedMph: measurement.speedMph, mpg: measurement.mpg, massKg: lbToKg(measurement.weightLb) });
  return r.ok ? { profile: { ...r.profile, massKg }, note: null } : { profile: hist, note: `Flat-road reference not used: ${r.reason}.` };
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
    if (storage) {
      const raw: unknown = JSON.parse(storage.getItem(TRUCK_UI.settingsKey) ?? 'null');
      state = parseSettings(raw);
      if (raw && typeof raw === 'object' && !('flatMeasurement' in raw) && state.flatReference) {
        try { storage.setItem(TRUCK_UI.settingsKey, JSON.stringify(state)); } catch { /* retain migration in memory */ }
      }
    }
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
    set: (patch) => {
      const next = { ...state, ...patch };
      if (patch.flatReference === true && !state.flatReference && !next.flatMeasurement) next.flatMeasurement = referenceFrom(next, 'confirmed');
      apply(next);
    },
    reset: () => apply(defaultSettings()),
    subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn); },
  };
}
