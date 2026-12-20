// The one work model of the app (docs/WEEKS_TRIPS_PLAN.md §5.1, I5): every screen that shows a trip or a week reads it
// from here, and nothing recomputes a figure of its own. It is rebuilt when the loads, the fill-ups, the costs, the
// statements, the saved fuel estimates, the hand corrections, the day facts, the loads' places or the trip enrichment change, and when it is older than `WORK.service.maxAgeMs`
// (a live trip and the open gap grow with the clock). Sources are injected, so it is tested without the app.
import { WORK } from '../config';
import type { Fillup } from '../fuel/fillups';
import type { Load } from '../loads/api';
import type { FuelRecord } from '../loads/fuelRecord';
import type { CostSettings } from '../money/costs';
import type { Settlement } from '../money/settlement';
import type { LoadPlaces } from '../trip/link';
import type { DayFacts } from './dayFacts';
import type { Span } from './offTruck';
import type { EnrichRecord } from './enrich';
import { buildWork } from './model';
import { sameEdit } from './editsStore';
import type { TripEdit, WorkModel } from './types';

interface Source<T> { get(): T; subscribe(fn: () => void): () => void }

export interface WorkSources {
  loads: Source<readonly Load[]>;
  fillups: Source<readonly Fillup[]>;
  costs: Source<CostSettings>;
  settlements: Source<readonly Settlement[]>;
  /** The saved (priced) fuel estimates by load id. */ estimates: Source<ReadonlyMap<string, FuelRecord>>;
  /** Hand corrections by load id (Part 12 writes them); none: no corrections. */ edits?: Source<Readonly<Record<string, TripEdit>>>;
  /** The moments seen at the pins that are kept (the bot's copy too): the model's final ones are written back here. */
  seen?: Source<Readonly<Record<string, TripEdit>>> & { set(loadId: string, moments: TripEdit | null): void };
  /** The day facts of the recorded days (the pipeline keeps them); none: no track. */ facts?: Source<readonly DayFacts[]>;
  /** The loads' geocoded places (the pipeline finds them). */ places?: Source<readonly LoadPlaces[]>;
  /** The trip enrichment by `enrichKey` (the enrichment job makes it, Part 9); none: tier `model` is not used. */ enrich?: Source<Readonly<Record<string, EnrichRecord>>>;
  /** The mileage log's truck changes and times not in the truck; none: one truck, always in it. */
  truck?: Source<{ swaps: readonly number[]; offTruck: readonly Span[] }>;
  now?(): number;
}

export interface WorkService {
  /** The model, rebuilt first when a source changed or it is older than `WORK.service.maxAgeMs`. */
  get(): WorkModel;
  /** Called after a source changed (the next `get` rebuilds). */
  subscribe(fn: () => void): () => void;
  /** The loads' geocoded places the model is built with (the audit's stop matching). */
  places(): readonly LoadPlaces[];
  /** How many times the model was built (for tests). */
  builds(): number;
}

export function createWorkService(src: WorkSources): WorkService {
  const now = src.now ?? Date.now;
  const subs = new Set<() => void>();
  let model: WorkModel | null = null;
  let builtAt = 0;
  let count = 0;
  const changed = (): void => {
    model = null;
    for (const fn of [...subs]) fn();
  };
  for (const s of [src.loads, src.fillups, src.costs, src.settlements, src.estimates, src.edits, src.seen, src.facts, src.places, src.enrich, src.truck]) s?.subscribe(changed);
  /** Keeps the final moments seen at the pins (after the build: a change rebuilds, and the same moments are not written again). */
  const keep = (m: WorkModel): void => {
    const store = src.seen;
    if (!store || !m.seen) return;
    const had = store.get();
    const todo = [...m.seen].filter(([id, s]) => s.settled && !sameEdit(had[id], s.moments));
    if (todo.length) queueMicrotask(() => { for (const [id, s] of todo) store.set(id, s.moments); });
  };
  return {
    get() {
      const t = now();
      if (model && t - builtAt < WORK.service.maxAgeMs) return model;
      count++;
      builtAt = t;
      model = buildWork({
        loads: src.loads.get(), fillups: src.fillups.get(), settlements: src.settlements.get(), costs: src.costs.get(),
        estimates: Object.fromEntries(src.estimates.get()), edits: src.edits?.get() ?? {}, seen: src.seen?.get() ?? {},
        facts: src.facts?.get() ?? [], places: src.places?.get() ?? [], enrich: src.enrich?.get() ?? {}, truck: src.truck?.get(), now: t,
      });
      keep(model);
      return model;
    },
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
    builds: () => count,
    places: () => src.places?.get() ?? [],
  };
}
