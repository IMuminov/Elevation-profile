// The trip enrichment kept on this device (docs/WEEKS_TRIPS_PLAN.md §5.1): localStorage, one map keyed by
// `enrichKey` (trips by load id, gaps by the id of the load they lead to). Read back field by field; a record that is
// not one, or is over `WORK.enrich.maxBytes`, is dropped; only the newest `WORK.enrich.maxRecords` are kept. Part 10
// copies it to the bot.
import { GRADE_CLASSES, WORK } from '../config';
import type { TraceParts } from '../truck/simulation/drivenTrace';
import type { EnrichKind, EnrichRecord, EnrichSlice } from './enrich';
import type { TerrainProfile } from './terrainOf';
import type { TripTerrain, TripWeatherSum } from './types';

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const fin = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const numOrNull = (x: unknown): number | null | undefined => (x === null ? null : fin(x) ? x : undefined);

function slice(o: unknown): EnrichSlice | null {
  if (!isObj(o) || !fin(o.fromTs) || !fin(o.toTs) || !fin(o.gal) || !fin(o.onS) || o.gal < 0 || o.onS < 0 || o.toTs < o.fromTs) return null;
  return { fromTs: o.fromTs, toTs: o.toTs, gal: o.gal, onS: o.onS };
}
const PARTS = ['baseline', 'terrain', 'wind', 'idle', 'speed', 'stopGo', 'total'] as const;
function parts(o: unknown): TraceParts | null | undefined {
  if (o === null) return null;
  if (!isObj(o) || !PARTS.every((k) => fin(o[k]))) return undefined;
  return Object.fromEntries(PARTS.map((k) => [k, o[k]])) as unknown as TraceParts;
}
function terrain(o: unknown): TripTerrain | null | undefined {
  if (o === null) return null;
  if (!isObj(o) || (o.src !== 'gps' && o.src !== 'route') || !fin(o.climbM) || !fin(o.descentM)) return undefined;
  const maxElevM = numOrNull(o.maxElevM), minElevM = numOrNull(o.minElevM), steepestPct = numOrNull(o.steepestPct);
  const trustedShare = o.trustedShare === undefined ? null : numOrNull(o.trustedShare); // absent in older records
  const m = o.milesByGrade;
  if (maxElevM === undefined || minElevM === undefined || steepestPct === undefined || trustedShare === undefined || !Array.isArray(m) || m.length !== GRADE_CLASSES.length || !m.every(fin)) return undefined;
  return { src: o.src, climbM: o.climbM, descentM: o.descentM, maxElevM, minElevM, steepestPct, milesByGrade: m as number[], trustedShare };
}
function weather(o: unknown): TripWeatherSum | null | undefined {
  if (o === null) return null;
  if (!isObj(o) || !fin(o.wetS) || !fin(o.snowS)) return undefined;
  const v = [o.tempMinC, o.tempMaxC, o.tempMeanC, o.headMps].map(numOrNull);
  if (v.some((x) => x === undefined)) return undefined;
  return { tempMinC: v[0]!, tempMaxC: v[1]!, tempMeanC: v[2]!, headMps: v[3]!, wetS: o.wetS, snowS: o.snowS };
}
/** NaN is kept as null in JSON: read back as NaN. */
const nanList = (x: unknown): number[] | null => (Array.isArray(x) && x.every((v) => v === null || fin(v)) ? x.map((v) => (v === null ? NaN : (v as number))) : null);
function profile(o: unknown): TerrainProfile | null | undefined {
  if (o === null) return null;
  if (!isObj(o)) return undefined;
  const d = nanList(o.d), e = nanList(o.e), g = nanList(o.g);
  if (!d || !e || !g || e.length !== d.length || g.length !== d.length || d.some((x) => !Number.isFinite(x))) return undefined;
  return { d, e, g };
}

/** A stored record back as `EnrichRecord`; null when it is not one. */
export function parseEnrich(x: unknown): EnrichRecord | null {
  if (!isObj(x) || x.v !== 1 || (x.kind !== 'trip' && x.kind !== 'gap') || typeof x.loadId !== 'string' || !x.loadId || typeof x.fp !== 'string') return null;
  if (!fin(x.madeAt) || !fin(x.fromTs) || !fin(x.toTs) || !fin(x.idleGalPerH) || !Array.isArray(x.slices)) return null;
  const slices = x.slices.map(slice);
  const p = parts(x.parts), t = terrain(x.terrain), pr = profile(x.profile), w = weather(x.weather);
  if (slices.some((s) => s === null) || p === undefined || t === undefined || pr === undefined || w === undefined) return null;
  return {
    v: 1, kind: x.kind as EnrichKind, loadId: x.loadId, fp: x.fp, madeAt: x.madeAt, fromTs: x.fromTs, toTs: x.toTs, idleGalPerH: x.idleGalPerH,
    slices: slices as EnrichSlice[], parts: p, terrain: t, profile: pr, weather: w,
  };
}

export interface EnrichStore {
  all(): Readonly<Record<string, EnrichRecord>>;
  put(key: string, r: EnrichRecord): void;
  /** Records from elsewhere (the bot): each kept where this device has none or an older one; one change for the subscribers. */
  merge(records: Readonly<Record<string, EnrichRecord>>): void;
  subscribe(fn: () => void): () => void;
}

export interface KeyValue { getItem(k: string): string | null; setItem(k: string, v: string): void }

export function createEnrichStore(storage: KeyValue | null = typeof localStorage === 'undefined' ? null : localStorage, key: string = WORK.storage.enrichKey): EnrichStore {
  const subs = new Set<() => void>();
  let map: Record<string, EnrichRecord> = {};
  try {
    const raw: unknown = JSON.parse(storage?.getItem(key) ?? '{}');
    if (isObj(raw)) for (const [k, v] of Object.entries(raw)) { const r = parseEnrich(v); if (r) map[k] = r; }
  } catch { /* nothing kept */ }
  const save = (): void => {
    const kept = Object.entries(map).sort((a, b) => b[1].madeAt - a[1].madeAt).slice(0, WORK.enrich.maxRecords);
    map = Object.fromEntries(kept);
    try { storage?.setItem(key, JSON.stringify(map)); } catch { /* storage full: kept in memory for this visit */ }
  };
  return {
    all: () => map,
    put(k, r) {
      if (JSON.stringify(r).length > WORK.enrich.maxBytes) return;
      map = { ...map, [k]: r };
      save();
      for (const fn of [...subs]) fn();
    },
    merge(records) {
      const add = Object.entries(records).filter(([k, r]) => (map[k]?.madeAt ?? -Infinity) < r.madeAt && JSON.stringify(r).length <= WORK.enrich.maxBytes);
      if (!add.length) return;
      map = { ...map, ...Object.fromEntries(add) };
      save();
      for (const fn of [...subs]) fn();
    },
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
  };
}

let shared: EnrichStore | null = null;
export const sharedEnrichStore = (): EnrichStore => (shared ??= createEnrichStore());
