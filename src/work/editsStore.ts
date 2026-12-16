// The hand corrections of the four moments (docs/WEEKS_TRIPS_PLAN.md §5.1), by load id: localStorage under
// `WORK.storage.editsKey`, copied to the bot by `sync.ts` (Part 10). Part 12 adds the sheet that writes them.
import { WORK } from '../config';
import type { KeyValue } from './enrichStore';
import type { TripEdit } from './types';

export const EDIT_MOMENTS = ['pickupTs', 'pickupEndTs', 'deliveryTs', 'deliveryEndTs'] as const;
export type EditMoment = (typeof EDIT_MOMENTS)[number];

const ts = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0 && x < 8.64e15;

/** A stored or received correction back as `TripEdit`; null when it is not one or holds no moment. */
export function parseEdit(x: unknown): TripEdit | null {
  if (typeof x !== 'object' || x === null || Array.isArray(x) || (x as { v?: unknown }).v !== 1) return null;
  const o = x as Record<string, unknown>;
  const out: TripEdit = { v: 1 };
  for (const k of EDIT_MOMENTS) { const v = o[k]; if (ts(v)) out[k] = v; }
  return EDIT_MOMENTS.some((k) => k in out) ? out : null;
}

/** A map of corrections, read field by field (bad ones dropped). */
export function parseEdits(x: unknown): Record<string, TripEdit> {
  const out: Record<string, TripEdit> = {};
  if (typeof x !== 'object' || x === null || Array.isArray(x)) return out;
  for (const [k, v] of Object.entries(x)) { const e = parseEdit(v); if (k && e) out[k] = e; }
  return out;
}

export const sameEdit = (a: TripEdit | null | undefined, b: TripEdit | null | undefined): boolean =>
  EDIT_MOMENTS.every((k) => (a?.[k] ?? null) === (b?.[k] ?? null));

export interface EditsStore {
  all(): Readonly<Record<string, TripEdit>>;
  /** Sets (or with null removes) the correction of one load. */
  set(loadId: string, edit: TripEdit | null): void;
  /** Replaces every correction at once (one change for the subscribers). */
  replace(all: Readonly<Record<string, TripEdit>>): void;
  subscribe(fn: () => void): () => void;
}

export function createEditsStore(storage: KeyValue | null = typeof localStorage === 'undefined' ? null : localStorage, key: string = WORK.storage.editsKey): EditsStore {
  const subs = new Set<() => void>();
  let map: Record<string, TripEdit> = {};
  try { map = parseEdits(JSON.parse(storage?.getItem(key) ?? '{}')); } catch { /* nothing kept */ }
  const save = (): void => {
    try { storage?.setItem(key, JSON.stringify(map)); } catch { /* storage full: kept in memory for this visit */ }
    for (const fn of [...subs]) fn();
  };
  return {
    all: () => map,
    set(loadId, edit) {
      const e = edit ? parseEdit(edit) : null;
      if (sameEdit(map[loadId], e)) return;
      const rest = Object.fromEntries(Object.entries(map).filter(([k]) => k !== loadId));
      map = e ? { ...rest, [loadId]: e } : rest;
      save();
    },
    replace(all) { map = parseEdits(all); save(); },
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
  };
}

let shared: EditsStore | null = null;
export const sharedEditsStore = (): EditsStore => (shared ??= createEditsStore());
/** The moments seen at the pins and kept (src/work/atPin.ts): the same shape, kept apart (they are not corrections). */
let sharedSeen: EditsStore | null = null;
export const sharedSeenStore = (): EditsStore =>
  (sharedSeen ??= createEditsStore(typeof localStorage === 'undefined' ? null : localStorage, WORK.storage.seenKey));
