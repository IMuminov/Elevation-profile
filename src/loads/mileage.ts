// Mileage log (pure + a tiny store): the truck's miles since the rental was picked up, compared with the loaded miles
// of the loads done since then. What is left is deadhead and personal driving. The log also keeps the truck changes
// (another truck picked up: its miles start again there, MPG is never measured across it) and the times the owner was
// not in the truck (a rental car to the new truck: no truck miles, fuel, hours or MPG from that drive).
import { MILEAGE } from '../config';
import { readingFactor } from '../fuel/dashMiles';
import type { KeyValueStorage } from '../truck/state/truckStore';
import type { Load } from './api';
import { barMiles } from './summary';
import { parseStopWhen } from './time';

export interface Reading {
  id: string;
  /** Calendar date of the reading, 'YYYY-MM-DD'. */
  date: string;
  /** Dash miles since the truck was picked up, as typed. */
  miles: number;
}
/** Another truck picked up at `ts` (ms). */
export interface TruckSwap { id: string; ts: number; place: string }
/** Not in the truck from `fromTs` to `toTs` (ms): the recording of that time is not the truck's. */
export interface OffTruck { id: string; fromTs: number; toTs: number; note: string }
export interface MileageLog {
  /** When and where the truck was picked up (`ts` when it was a truck change): loads picked up from this date on count. */
  start: { date: string; place: string; ts?: number };
  /** Oldest first. Readings before the start date belong to the truck before. */
  readings: Reading[];
  /** Truck changes, oldest first. */
  swaps: TruckSwap[];
  /** Times not in the truck, oldest first. */
  offTruck: OffTruck[];
}

export const seedLog = (): MileageLog => ({
  start: { ...MILEAGE.seed.start },
  readings: MILEAGE.seed.readings.map((r) => ({ ...r })),
  swaps: [],
  offTruck: [],
});

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (x: unknown): x is string => typeof x === 'string' && DATE.test(x) && !Number.isNaN(Date.parse(`${x}T00:00:00Z`));
const isMiles = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= MILEAGE.maxMiles;
const isTs = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0 && x < 8.64e15;
const objs = (x: unknown): Record<string, unknown>[] =>
  (Array.isArray(x) ? (x as unknown[]) : []).filter((o): o is Record<string, unknown> => typeof o === 'object' && o !== null).slice(0, MILEAGE.maxTruckEvents);
const text = (x: unknown, max: number): string => (typeof x === 'string' ? x.slice(0, max) : '');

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
  const swaps: TruckSwap[] = objs(r.swaps).filter((o) => typeof o.id === 'string' && isTs(o.ts))
    .map((o) => ({ id: o.id as string, ts: o.ts as number, place: text(o.place, 80) })).sort((a, b) => a.ts - b.ts);
  const offTruck: OffTruck[] = objs(r.offTruck).filter((o) => typeof o.id === 'string' && isTs(o.fromTs) && isTs(o.toTs) && (o.toTs as number) > (o.fromTs as number))
    .map((o) => ({ id: o.id as string, fromTs: o.fromTs as number, toTs: o.toTs as number, note: text(o.note, MILEAGE.noteLength) })).sort((a, b) => a.fromTs - b.fromTs);
  const start = { date: s.date, place: text(s.place, 80), ...(isTs(s.ts) ? { ts: s.ts } : {}) };
  return { start, readings: sortReadings(readings), swaps, offTruck };
}

/** The readings of the truck in use now (on or after the start date). */
export const currentReadings = (log: MileageLog): Reading[] => log.readings.filter((r) => r.date >= log.start.date);

/**
 * Adds a truck change. The newest one becomes the log's start (its local date `date`): the miles since pickup start
 * again there; the readings before it stay, as the truck before's.
 */
export function addSwap(log: MileageLog, swap: TruckSwap, date: string): { ok: true; log: MileageLog } | { ok: false; error: string } {
  if (!isTs(swap.ts) || !isDate(date)) return { ok: false, error: 'Pick when the other truck was picked up.' };
  const swaps = [...log.swaps.filter((x) => x.id !== swap.id), { ...swap, place: swap.place.trim().slice(0, 80) }].sort((a, b) => a.ts - b.ts);
  const newest = swaps.at(-1)!;
  const start = newest.id === swap.id ? { date, place: newest.place, ts: newest.ts } : log.start;
  return { ok: true, log: { ...log, start, swaps } };
}

/** Takes a truck change out; the start stays where it is (change it with another truck change). */
export const removeSwap = (log: MileageLog, id: string): MileageLog => ({ ...log, swaps: log.swaps.filter((x) => x.id !== id) });

/** Adds a time not in the truck; it may not overlap another one. */
export function addOffTruck(log: MileageLog, o: OffTruck, now: number): { ok: true; log: MileageLog } | { ok: false; error: string } {
  if (!isTs(o.fromTs) || !isTs(o.toTs)) return { ok: false, error: 'Pick both times.' };
  if (o.toTs <= o.fromTs) return { ok: false, error: 'The end must be after the start.' };
  if (o.fromTs > now) return { ok: false, error: 'The start is in the future.' };
  if (o.toTs - o.fromTs > MILEAGE.maxOffTruckDays * 86_400_000) return { ok: false, error: `At most ${MILEAGE.maxOffTruckDays} days at a time.` };
  const rest = log.offTruck.filter((x) => x.id !== o.id);
  if (rest.some((x) => x.fromTs < o.toTs && o.fromTs < x.toTs)) return { ok: false, error: 'It overlaps another time not in the truck.' };
  const next = { ...o, note: o.note.trim().slice(0, MILEAGE.noteLength) };
  return { ok: true, log: { ...log, offTruck: [...rest, next].sort((a, b) => a.fromTs - b.fromTs) } };
}

export const removeOffTruck = (log: MileageLog, id: string): MileageLog => ({ ...log, offTruck: log.offTruck.filter((x) => x.id !== id) });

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
  const rest = currentReadings(log).filter((x) => x.date !== r.date);
  const older = log.readings.filter((x) => x.date < log.start.date);
  const before = rest.filter((x) => x.date < r.date).at(-1);
  const after = rest.find((x) => x.date > r.date);
  if (before && r.miles < before.miles) return { ok: false, error: `Less than the ${before.date} reading (${before.miles.toLocaleString('en-US')} mi).` };
  if (after && r.miles > after.miles) return { ok: false, error: `More than the ${after.date} reading (${after.miles.toLocaleString('en-US')} mi).` };
  return { ok: true, log: { ...log, readings: sortReadings([...older, ...rest, r]) } };
}

export const removeReading = (log: MileageLog, id: string): MileageLog => ({ ...log, readings: log.readings.filter((r) => r.id !== id) });

export interface LoadMiles { load: Load; loaded: number; listedDeadhead: number | null }

export interface MileageSplit {
  reading: Reading;
  /** The reading in milepost miles (the truck's dash correction applied). */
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
  const driven = reading.miles * readingFactor(log.start.date);
  return {
    reading, driven, loaded, counted, other: driven - loaded,
    listedDeadhead: dh.length ? dh.reduce((s, x) => s + x, 0) : null, inProgress, noMiles,
  };
}

/** Every reading split, newest first, with the miles since the reading before it. */
export function mileageHistory(log: MileageLog, loads: readonly Load[]): (MileageSplit & { sincePrev: { driven: number; loaded: number; other: number } | null })[] {
  const splits = currentReadings(log).map((r) => splitReading(log, r, loads));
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
