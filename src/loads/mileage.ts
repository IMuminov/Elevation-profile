// Mileage log (pure + a tiny store): the truck's miles since the rental was picked up, compared with the loaded miles
// of the loads done since then. What is left is deadhead and personal driving.
import { MILEAGE } from '../config';
import type { KeyValueStorage } from '../truck/state/truckStore';
import type { Load } from './api';
import { barMiles } from './summary';
import { parseStopWhen } from './time';

export interface Reading {
  id: string;
  /** Calendar date of the reading, 'YYYY-MM-DD'. */
  date: string;
  /** Miles driven since the rental was picked up. */
  miles: number;
}
export interface MileageLog {
  /** When and where the truck was picked up: loads picked up from this date on count. */
  start: { date: string; place: string };
  /** Oldest first. */
  readings: Reading[];
}

export const seedLog = (): MileageLog => ({
  start: { ...MILEAGE.seed.start },
  readings: MILEAGE.seed.readings.map((r) => ({ ...r })),
});

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (x: unknown): x is string => typeof x === 'string' && DATE.test(x) && !Number.isNaN(Date.parse(`${x}T00:00:00Z`));
const isMiles = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= MILEAGE.maxMiles;

/** Readings oldest first; same date: the smaller reading first. */
const sortReadings = (rs: Reading[]): Reading[] => [...rs].sort((a, b) => a.date.localeCompare(b.date) || a.miles - b.miles);

/** Stored JSON → a log; anything unreadable falls back to the seed, a bad reading is dropped. */
export function parseLog(raw: unknown): MileageLog {
  if (typeof raw !== 'object' || raw === null) return seedLog();
  const r = raw as Record<string, unknown>;
  const s = typeof r.start === 'object' && r.start !== null ? (r.start as Record<string, unknown>) : {};
  if (!isDate(s.date)) return seedLog();
  const readings: Reading[] = [];
  for (const x of Array.isArray(r.readings) ? (r.readings as unknown[]) : []) {
    if (typeof x !== 'object' || x === null) continue;
    const o = x as Record<string, unknown>;
    if (typeof o.id === 'string' && isDate(o.date) && isMiles(o.miles)) readings.push({ id: o.id, date: o.date, miles: o.miles });
  }
  return { start: { date: s.date, place: typeof s.place === 'string' ? s.place.slice(0, 80) : '' }, readings: sortReadings(readings) };
}

/** Text typed in the miles box → miles ("6,246.9" reads). */
export function parseMilesText(text: string): { ok: true; value: number } | { ok: false; error: string } {
  const t = text.trim().replace(/,/g, '').replace(/\s*mi(les)?$/i, '');
  const v = Number(t);
  if (t === '' || !Number.isFinite(v) || v < 0) return { ok: false, error: 'Enter the miles driven since pickup, like 6246.9.' };
  if (v > MILEAGE.maxMiles) return { ok: false, error: `Enter at most ${MILEAGE.maxMiles.toLocaleString('en-US')} miles.` };
  return { ok: true, value: Math.round(v * 10) / 10 };
}

/** Adds a reading; one reading per date (a new one on the same date replaces it). Errors when it goes backwards. */
export function addReading(log: MileageLog, r: Reading): { ok: true; log: MileageLog } | { ok: false; error: string } {
  if (!isDate(r.date)) return { ok: false, error: 'Pick the date of the reading.' };
  if (r.date < log.start.date) return { ok: false, error: 'The reading is before the truck was picked up.' };
  const rest = log.readings.filter((x) => x.date !== r.date);
  const before = rest.filter((x) => x.date < r.date).at(-1);
  const after = rest.find((x) => x.date > r.date);
  if (before && r.miles < before.miles) return { ok: false, error: `Less than the ${before.date} reading (${before.miles.toLocaleString('en-US')} mi).` };
  if (after && r.miles > after.miles) return { ok: false, error: `More than the ${after.date} reading (${after.miles.toLocaleString('en-US')} mi).` };
  return { ok: true, log: { ...log, readings: sortReadings([...rest, r]) } };
}

export const removeReading = (log: MileageLog, id: string): MileageLog => ({ ...log, readings: log.readings.filter((r) => r.id !== id) });

export interface LoadMiles { load: Load; loaded: number; listedDeadhead: number | null }

export interface MileageSplit {
  reading: Reading;
  driven: number;
  /** Loaded miles of the loads picked up on or after the start and delivered by the reading's date. */
  loaded: number;
  counted: LoadMiles[];
  /** driven − loaded: deadhead and personal miles. */
  other: number;
  /** The deadhead the load board listed for the counted loads (its own estimate); null when none listed any. */
  listedDeadhead: number | null;
  /** Picked up by the reading's date but delivered after it: not counted yet. */
  inProgress: Load[];
  /** Counted loads that have no miles in their message. */
  noMiles: number;
}

/**
 * Splits one reading: which loads count (pickup on/after the start date, delivery — or pickup when there is no
 * delivery date — on/before the reading date), their loaded miles, and what is left of the miles driven.
 */
export function splitReading(log: MileageLog, reading: Reading, loads: readonly Load[]): MileageSplit {
  const counted: LoadMiles[] = [];
  const inProgress: Load[] = [];
  let noMiles = 0;
  for (const l of loads) {
    const pick = parseStopWhen(l.pickup?.when)?.date;
    const del = parseStopWhen(l.delivery?.when)?.date;
    if (!pick || pick < log.start.date || pick > reading.date) continue;
    if ((del ?? pick) > reading.date) { inProgress.push(l); continue; }
    const m = barMiles(l);
    if (m === null) noMiles++;
    counted.push({ load: l, loaded: m ?? 0, listedDeadhead: l.miles?.deadhead ?? null });
  }
  const loaded = counted.reduce((s, c) => s + c.loaded, 0);
  const dh = counted.map((c) => c.listedDeadhead).filter((x): x is number => x !== null);
  return {
    reading, driven: reading.miles, loaded, counted, other: reading.miles - loaded,
    listedDeadhead: dh.length ? dh.reduce((s, x) => s + x, 0) : null, inProgress, noMiles,
  };
}

/** Every reading split, newest first, with the miles since the reading before it. */
export function mileageHistory(log: MileageLog, loads: readonly Load[]): (MileageSplit & { sincePrev: { driven: number; loaded: number; other: number } | null })[] {
  const splits = log.readings.map((r) => splitReading(log, r, loads));
  return splits.map((s, i) => {
    const p = splits[i - 1];
    return { ...s, sincePrev: p ? { driven: s.driven - p.driven, loaded: s.loaded - p.loaded, other: s.other - p.other } : null };
  }).reverse();
}

export interface MileageStore { get(): MileageLog; set(next: MileageLog): void; subscribe(fn: () => void): () => void }

export function createMileageStore(storage: KeyValueStorage | null): MileageStore {
  let state = seedLog();
  try { const raw = storage?.getItem(MILEAGE.storageKey); if (raw) state = parseLog(JSON.parse(raw)); } catch { state = seedLog(); }
  const subs = new Set<() => void>();
  return {
    get: () => state,
    set(next) {
      state = parseLog(next);
      try { storage?.setItem(MILEAGE.storageKey, JSON.stringify(state)); } catch { /* private mode / quota: kept this session */ }
      for (const fn of [...subs]) fn();
    },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}

let shared: MileageStore | null = null;
/** The app's log, in localStorage. */
export function sharedMileage(): MileageStore {
  if (!shared) {
    let s: KeyValueStorage | null;
    try { s = window.localStorage; } catch { s = null; }
    shared = createMileageStore(s);
  }
  return shared;
}
