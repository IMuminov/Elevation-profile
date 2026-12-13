// The enrichment job (docs/WEEKS_TRIPS_PLAN.md §9 Part 9): for each closed trip and gap whose recorded days have raw
// copies here and whose record is missing or stale (`enrichTodo`), newest first, one at a time, in the background:
// the days through `computeTrip`, their weather, the fuel model at the trip's weight (loaded phase at the load's gross
// weight, the rest and every gap at tare), then the record (`enrichRecord`) is kept and the work model rebuilds from
// it. Every model run also feeds the calibration (`saveIntervals`). A trip or gap that fails is not tried again in
// this visit with the same inputs. Every dependency is injected.
import { TRIP, WORK } from '../config';
import type { Fillup } from '../fuel/fillups';
import type { LoadPlaces } from '../trip/link';
import type { MassAt } from '../trip/loadMass';
import { computeTrip, type DayData, type TripResult } from '../trip/tripData';
import { runTripModel, type TripModelDeps, type TripModelRun } from '../trip/tripModel';
import type { TripWeather } from '../trip/tripWeather';
import type { RecordedDay } from '../trip/types';
import type { DayFacts } from './dayFacts';
import { enrichRecord, enrichTodo, type EnrichRecord, type EnrichTodo } from './enrich';
import type { EnrichStore } from './enrichStore';
import type { WorkModel } from './types';

const KG_PER_LB = 0.45359237;

export interface EnrichJobDeps {
  work(): Pick<WorkModel, 'trips' | 'gaps' | 'intervals' | 'fillTs'>;
  facts(): readonly DayFacts[];
  /** The raw days kept on this device (`TripStore`). */
  raw: { list(): Promise<readonly { deviceId: string; date: string }[]>; get(deviceId: string, date: string): Promise<RecordedDay | null> };
  prepare(day: RecordedDay): DayData;
  fillups(): readonly Fillup[];
  places(): readonly LoadPlaces[];
  /** The weather of the days (the phone's own readings, then a backfill); null when there is none. */
  weather(r: TripResult, signal: AbortSignal): Promise<TripWeather | null>;
  model: TripModelDeps;
  /** What the model's answer depends on besides the inputs (`modelBasis`, the calibration in use). */
  basis(): string;
  store: EnrichStore;
  /** The calibration keeps collecting intervals. */
  calibrate?(run: TripModelRun, r: TripResult): void;
  saveData?(): boolean;
  now?(): number;
}

export interface EnrichJob {
  /** Works through what needs a record; resolves to how many were made. One run at a time. */
  run(): Promise<number>;
  /** The trip or gap being modelled, or null. */
  current(): EnrichTodo | null;
  stop(): void;
}

/** The truck's mass at a time: the load's gross weight inside the loaded phase, tare elsewhere and in a gap. */
export function massOf(todo: Pick<EnrichTodo, 'loaded' | 'grossLb'>): (ts: number) => MassAt {
  const tare: MassAt = { massKg: TRIP.calib.tareLb * KG_PER_LB, kind: 'deadhead' };
  const full: MassAt = { massKg: todo.grossLb * KG_PER_LB, kind: 'loaded' };
  return (ts) => (todo.loaded && ts >= todo.loaded[0] && ts <= todo.loaded[1] ? full : tare);
}

/** A record over `maxBytes` keeps its figures and drops its elevation profile. */
const fit = (r: EnrichRecord): EnrichRecord => (JSON.stringify(r).length > WORK.enrich.maxBytes ? { ...r, profile: null } : r);

export function createEnrichJob(deps: EnrichJobDeps): EnrichJob {
  const now = deps.now ?? Date.now;
  const failed = new Set<string>(); // fingerprints that failed in this visit
  let running: Promise<number> | null = null;
  let current: EnrichTodo | null = null;
  let ctl: AbortController | null = null;

  async function one(todo: EnrichTodo, signal: AbortSignal): Promise<boolean> {
    const days: DayData[] = [];
    for (const d of todo.days) {
      const day = await deps.raw.get(d.deviceId, d.date);
      if (!day) return false;
      days.push(deps.prepare(day));
      await new Promise<void>((r) => setTimeout(r, 0)); // let the page draw between days
    }
    const r = computeTrip({ days, fillups: deps.fillups(), loads: deps.places() });
    const wx = await deps.weather(r, signal).catch(() => null);
    if (signal.aborted) return false;
    const run = await runTripModel(r, wx, deps.model, signal, massOf(todo));
    if (!run || signal.aborted) return false;
    try { deps.calibrate?.(run, r); } catch { /* the calibration is a by-product */ }
    deps.store.put(todo.key, fit(enrichRecord({ todo, run, stops: r.links.stops, segments: r.days.flatMap((d) => d.analysis.segments), wx, now: now() })));
    return true;
  }

  async function loop(): Promise<number> {
    let made = 0;
    for (;;) {
      if (deps.saveData?.()) return made;
      const todo = enrichTodo({ model: deps.work(), facts: deps.facts(), raw: await deps.raw.list(), records: deps.store.all(), basis: deps.basis() })
        .find((t) => !failed.has(t.fp));
      if (!todo) return made;
      current = todo;
      ctl = new AbortController();
      const ok = await one(todo, ctl.signal).catch(() => false);
      if (ctl.signal.aborted) return made;
      if (ok) made++; else failed.add(todo.fp);
    }
  }

  return {
    run() {
      running ??= loop().finally(() => { running = null; current = null; ctl = null; });
      return running;
    },
    current: () => current,
    stop() { ctl?.abort(); },
  };
}
