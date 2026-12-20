import { TOLL_DEFAULTS, TRANSPONDERS } from '../config';
import type { RouteTolls } from './match';
import type { PaymentMethod } from './types';

/** Inputs for the cost comparison. Vehicle dimensions/weight come from the main settings. */
export interface TollSettings {
  axles: number;
  payment: PaymentMethod;
  /** transponder issuing agency: 'NJ' | 'PA' | 'OH' | 'NY' | 'NH' | 'other' */
  agency: string;
  /** "My transponder": where a facility does not accept it, the plate-billed rate applies */
  transponder: string;
  /** planned departure (ms epoch); null = now */
  departure: number | null;
  /** dollars per gallon */
  dieselPrice: number;
  /** miles per gallon */
  mpg: number;
}

export interface TollFree {
  free: boolean;
  /** the loaded tariffs cover this route's area */
  checked: boolean;
  suspect: string[];
}

export interface TollState {
  settings: TollSettings;
  status: 'idle' | 'loading' | 'ready' | 'error';
  /** per route index: matched charges, or null when the provider gives no toll data */
  results: Array<RouteTolls | null>;
  /** per route index: toll-free verification for routes with no flagged stretch */
  free: Array<TollFree | null>;
  /** the extra toll-avoiding request for long trips */
  avoid: 'idle' | 'loading' | 'added' | 'same' | 'none' | 'error';
  /** the search for other ways to go when the router offered too few routes (src/routing/controller.ts) */
  more: 'idle' | 'loading' | 'added' | 'none';
}

const KEY = 'ep:tolls:v1';

export function defaultTollSettings(): TollSettings {
  return { ...TOLL_DEFAULTS, payment: TOLL_DEFAULTS.payment as PaymentMethod, departure: null };
}

/** Saved settings, validated field by field (bad values fall back to defaults). */
export function loadTollSettings(raw: string | null): TollSettings {
  const d = defaultTollSettings();
  let v: Record<string, unknown> = {};
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === 'object') v = parsed as Record<string, unknown>;
  } catch {
    return d;
  }
  const num = (x: unknown, lo: number, hi: number, dflt: number) =>
    typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi ? x : dflt;
  return {
    axles: Math.round(num(v.axles, 2, 7, d.axles)),
    payment: v.payment === 'plate' || v.payment === 'cash' || v.payment === 'ezpass' ? v.payment : d.payment,
    agency: typeof v.agency === 'string' && /^(NJ|PA|OH|NY|NH|other)$/.test(v.agency) ? v.agency : d.agency,
    transponder: typeof v.transponder === 'string' && TRANSPONDERS.some(([k]) => k === v.transponder) ? v.transponder : d.transponder,
    departure: null, // a planned departure is per trip, never restored
    dieselPrice: num(v.dieselPrice, 0.5, 20, d.dieselPrice),
    mpg: num(v.mpg, 1, 30, d.mpg),
  };
}

export interface TollStore {
  get(): TollState;
  set(patch: Partial<TollState>): void;
  subscribe(fn: (s: TollState) => void): () => void;
}

export function createTollStore(storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeStorage()): TollStore {
  let state: TollState = {
    settings: loadTollSettings(storage?.getItem(KEY) ?? null),
    status: 'idle',
    results: [],
    free: [],
    avoid: 'idle',
    more: 'idle',
  };
  const subs = new Set<(s: TollState) => void>();
  return {
    get: () => state,
    set(patch) {
      state = { ...state, ...patch };
      if (patch.settings) {
        try {
          storage?.setItem(KEY, JSON.stringify({ ...patch.settings, departure: null }));
        } catch {
          /* quota / private mode */
        }
      }
      for (const fn of [...subs]) fn(state);
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

function safeStorage(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}
