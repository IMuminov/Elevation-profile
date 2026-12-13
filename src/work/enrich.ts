// Trip enrichment (docs/WEEKS_TRIPS_PLAN.md §4.4 tier `model`, §4.5, §5.1): for a closed trip or gap whose recorded
// days have raw copies on this device, the fuel model's gallons in each slice its fill-up intervals cut it into (the
// `model` weight), and for a trip the parts per cause, the terrain of the loaded phase and the weather. Here the pure
// part: the record, its fingerprint, which trips and gaps need one (newest first), a record from a model run, and the
// `model` tier the fuel allocation weighs slices with. The job that runs the model is `enrichJob.ts`.
import { TRIP, WORK } from '../config';
import { build, stopSeconds } from '../trip/modelTotals';
import type { TripModelRun } from '../trip/tripModel';
import type { TripWeather } from '../trip/tripWeather';
import type { Segment, Stop } from '../trip/types';
import type { TraceParts } from '../truck/simulation/drivenTrace';
import { factsByDate, type DayFacts } from './dayFacts';
import type { Tier } from './fuelAlloc';
import type { GpsOf } from './miles';
import { terrainOf, type TerrainProfile } from './terrainOf';
import type { TripTerrain, TripWeatherSum, WorkModel } from './types';
import { weatherOf } from './weatherOf';

export type EnrichKind = 'trip' | 'gap';
/** The model's gallons in one slice (cut at every fill-up and Monday), and the engine-on stop seconds in it. */
export interface EnrichSlice { fromTs: number; toTs: number; gal: number; onS: number }

export interface EnrichRecord {
  v: 1;
  kind: EnrichKind;
  /** The trip's load; a gap's: the load it leads to. */ loadId: string;
  /** The fingerprint of the inputs; another one means the record is made again. */ fp: string;
  madeAt: number;
  /** The span modelled: the trip (shipper to receiver) or the gap. */ fromTs: number; toTs: number;
  /** The idle rate of the run (gal/h): off-track idle seconds weigh at it. */ idleGalPerH: number;
  slices: EnrichSlice[];
  /** Trip only: the model's gallons by cause over the trip. */ parts: TraceParts | null;
  terrain: TripTerrain | null;
  profile: TerrainProfile | null;
  weather: TripWeatherSum | null;
}

export const enrichKey = (kind: EnrichKind, loadId: string): string => `${kind}:${loadId}`;

/** One trip or gap the job models next. */
export interface EnrichTodo {
  kind: EnrichKind; loadId: string; key: string;
  fromTs: number; toTs: number;
  /** Trip: the loaded phase (cargo on). */ loaded: [number, number] | null;
  /** Gross weight while loaded (lb); a gap runs at tare. */ grossLb: number;
  /** Times the span is cut at: the fill-ups inside it, and a gap's Mondays. */ cuts: number[];
  /** The recorded days the span stands on (each has a raw copy here). */ days: { deviceId: string; date: string }[];
  fp: string;
}

/** FNV-1a of a JSON text, base 36. */
export function hashOf(x: unknown): string {
  const s = JSON.stringify(x);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h.toString(36);
}

/** [fromTs, toTs] cut at every time of `cuts` strictly inside it, in order. */
export function piecesBetween(fromTs: number, toTs: number, cuts: readonly number[]): [number, number][] {
  const inner = [...new Set(cuts)].filter((c) => c > fromTs && c < toTs).sort((a, b) => a - b);
  const edges = [fromTs, ...inner, toTs];
  return edges.slice(1).map((b, i) => [edges[i]!, b]);
}

const overlaps = (f: DayFacts, fromTs: number, toTs: number): boolean =>
  f.samples.some((s) => s.t1 > fromTs && s.t0 < toTs) || f.stops.some((s) => s.endTs > fromTs && s.startTs < toTs);
const rawKey = (deviceId: string, date: string): string => `${deviceId}\u0001${date}`;

export interface TodoInput {
  model: Pick<WorkModel, 'trips' | 'gaps' | 'intervals' | 'fillTs'>;
  facts: readonly DayFacts[];
  /** The raw days on this device. */ raw: readonly { deviceId: string; date: string }[];
  records: Readonly<Record<string, EnrichRecord>>;
  /** `modelBasis` of the prior profile, and whatever else the model's answer depends on (the calibration in use). */ basis: string;
}

/** The closed trips and gaps that need a record (none, or one with another fingerprint), newest first. */
export function enrichTodo(input: TodoInput): EnrichTodo[] {
  const { model } = input;
  const days = factsByDate(input.facts);
  const raw = new Set(input.raw.map((d) => rawKey(d.deviceId, d.date)));
  const spans: Omit<EnrichTodo, 'days' | 'fp' | 'key'>[] = [];
  for (const t of model.trips) {
    if (t.status !== 'closed' || t.startTs === null || t.endTs === null) continue;
    const ld = t.phases[1];
    spans.push({ kind: 'trip', loadId: t.id, fromTs: t.startTs, toTs: t.endTs, loaded: ld && ld.endTs !== null ? [ld.startTs, ld.endTs] : null, grossLb: t.weight.grossLb.v, cuts: [] });
  }
  for (const g of model.gaps) {
    if (g.endTs === null || g.toTripId === null || !(g.endTs > g.startTs)) continue;
    spans.push({ kind: 'gap', loadId: g.toTripId, fromTs: g.startTs, toTs: g.endTs, loaded: null, grossLb: TRIP.calib.tareLb, cuts: g.pieces.map((p) => p.startTs) });
  }
  const out: EnrichTodo[] = [];
  for (const s of spans) {
    const on = days.filter((f) => overlaps(f, s.fromTs, s.toTs));
    if (!on.length || on.some((f) => !raw.has(rawKey(f.deviceId, f.date)))) continue;
    const cuts = [...s.cuts, ...model.fillTs].filter((c) => c > s.fromTs && c < s.toTs).sort((a, b) => a - b);
    const ids = s.kind === 'trip' ? new Set([s.loadId]) : new Set(model.gaps.filter((g) => g.toTripId === s.loadId).flatMap((g) => g.pieces.map((p) => `${p.gapId}@${p.startTs}`)));
    const intervals = model.intervals.filter((k) => k.slices.some((x) => ids.has(x.spanId))).map((k) => [k.id, Math.round(k.gal * 1000)]);
    const key = enrichKey(s.kind, s.loadId);
    const fp = hashOf([WORK.enrich.recordVersion, s.kind, s.fromTs, s.toTs, s.loaded, s.grossLb, cuts, on.map((f) => [f.deviceId, f.date, f.rows, f.madeAt]), intervals, input.basis]);
    if (input.records[key]?.fp === fp) continue;
    out.push({ ...s, key, cuts, days: on.map((f) => ({ deviceId: f.deviceId, date: f.date })), fp });
  }
  return out.sort((a, b) => b.toTs - a.toTs);
}

export interface RecordInput {
  todo: EnrichTodo;
  run: TripModelRun;
  /** The recorded stops of the days (engine state settled): engine-on stop time is idle fuel. */ stops: readonly Stop[];
  /** The days' driving segments, in the order `wx.segs` follows. */ segments: readonly Segment[];
  wx: TripWeather | null;
  now: number;
}

/** The record of one trip or gap from a model run over its days. */
export function enrichRecord({ todo, run, stops, segments, wx, now }: RecordInput): EnrichRecord {
  const pieces = piecesBetween(todo.fromTs, todo.toTs, todo.cuts);
  const slices = pieces.map(([a, b], i): EnrichSlice => ({
    fromTs: a, toTs: b,
    gal: build('s', '', a, b, run, stops, i < pieces.length - 1).parts.total,
    onS: stopSeconds(stops, a, b).onS,
  }));
  const trip = todo.kind === 'trip';
  const ground = trip && todo.loaded ? terrainOf(run.tracks ?? [], todo.loaded[0], todo.loaded[1]) : null;
  return {
    v: 1, kind: todo.kind, loadId: todo.loadId, fp: todo.fp, madeAt: now, fromTs: todo.fromTs, toTs: todo.toTs,
    idleGalPerH: run.idleGalPerH, slices,
    parts: trip ? build('trip', '', todo.fromTs, todo.toTs, run, stops).parts : null,
    terrain: ground?.terrain ?? null, profile: ground?.profile ?? null,
    weather: trip && wx ? weatherOf(wx, segments, todo.fromTs, todo.toTs) : null,
  };
}

/** The record when it was made for this span (a record of a span that has since moved is not used until made again). */
export function recordFor(records: Readonly<Record<string, EnrichRecord>>, key: string, fromTs: number, toTs: number): EnrichRecord | null {
  const r = records[key];
  const tol = WORK.enrich.spanToleranceMs;
  return r && Math.abs(r.fromTs - fromTs) <= tol && Math.abs(r.toTs - toTs) <= tol ? r : null;
}

/**
 * Tier `model` (§4.4): the model's gallons in the slice (its record's slices inside it) plus the slice's off-track idle
 * (its idle seconds beyond the engine-on stop time the model already counts) at the run's idle rate. Only for an
 * interval the track covers to `TRIP.link.minCoverage`; null for a slice without a record covering it.
 */
export function modelTier(bySpan: ReadonlyMap<string, EnrichRecord>, gpsOf: GpsOf | null): Tier {
  const tol = WORK.enrich.spanToleranceMs;
  return {
    method: 'model',
    accepts: (k) => !!gpsOf && (gpsOf(k.fromTs, k.toTs)?.coverage ?? 0) >= TRIP.link.minCoverage,
    weigh: (s) => {
      const r = bySpan.get(s.spanId);
      if (!r) return null;
      const inside = r.slices.filter((x) => x.fromTs >= s.startTs - tol && x.toTs <= s.endTs + tol);
      const covered = inside.reduce((t, x) => t + (x.toTs - x.fromTs), 0);
      if (!inside.length || Math.abs(covered - (s.endTs - s.startTs)) > tol * (inside.length + 1)) return null;
      const onS = inside.reduce((t, x) => t + x.onS, 0);
      const offS = Math.max(0, (s.idleS ?? 0) - onS);
      return inside.reduce((t, x) => t + x.gal, 0) + (offS * r.idleGalPerH) / 3600;
    },
  };
}
