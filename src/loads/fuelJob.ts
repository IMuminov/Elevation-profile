// The background queue that calculates each load's fuel estimate once (PLAN §2.3). One load at a time, oldest first,
// never two requests at once, paused while the page is hidden. Every dependency is injected.
import type { Profile, Route } from '../types';
import type { LngLat } from '../types';
import type { Load, Stop } from './api';
import { addressesHash, buildFuelRecord, isOutdated, loadGrossLb, planWeather, type FuelRecord, type SimSummary } from './fuelRecord';
import type { FuelStore } from './fuelStore';
import { stopQueries } from './openRoute';
import { exactPinOf, pinsHash } from './pin';
import { placeOf } from './summary';

/** none: nothing to do (no addresses); queued/running: calculating; failed: gave up, offers Retry; stale: addresses changed. */
export type FuelState = 'none' | 'queued' | 'running' | 'failed' | 'stale' | 'done';

/** The cruising speed comes from the truck settings; the weight is each load's own (`loadGrossLb`). */
export interface FuelSettings { cruiseMph: number }

export interface FuelJobDeps {
  store: FuelStore;
  settings: { get(): FuelSettings };
  /** The first match for a query, null when there is none. Throws on a network failure. */
  /** The first hit for the query; with `state` (a two-letter code), the first hit in that state. */
  search(query: string, state?: string | null): Promise<LngLat | null>;
  route(from: LngLat, to: LngLat): Promise<Route | null>;
  profile(route: Route): Promise<Profile>;
  /** The reference scenario (normal cruising speed) at the load's gross weight. Null when the run was superseded. */
  simulate(route: Route, profile: Profile, cruiseMph: number, weightLb: number, loadId: string): Promise<SimSummary | null>;
  now(): number;
  /** Deadhead MPG and idle gallons per loaded mile learned from the fill-ups (src/fuel/measuredMpg.ts); absent: the old guesses. */
  planning?(): { deadheadMpg: number; idleGalPerMile: number };
  setTimer(fn: () => void, ms: number): number;
  clearTimer(id: number): void;
  isVisible(): boolean;
  onVisibility(fn: () => void): () => void;
  retries: number;
  backoffMs: readonly number[];
  gapMs: number;
}

export interface FuelJob {
  /** The current loads (call after every fetch). New loads with addresses are queued, oldest first. */
  setLoads(loads: readonly Load[]): void;
  state(id: string): FuelState;
  /** Retry after a failure. */
  retry(id: string): void;
  /** Recalculate and replace the saved record (the only way an estimate is ever recalculated). */
  recalculate(id: string): void;
  subscribe(fn: () => void): () => void;
  dispose(): void;
}

interface Failure { count: number; nextAt: number; gaveUp: boolean }

const hasStops = (l: Load): boolean => stopQueries(l.pickup).length > 0 && stopQueries(l.delivery).length > 0;
const savedAt = (l: Load): number => Date.parse(l.addedAt ?? l.updatedAt ?? '') || 0;

export function createFuelJob(deps: FuelJobDeps): FuelJob {
  let loads = new Map<string, Load>();
  let order: string[] = []; // oldest saved first
  const failures = new Map<string, Failure>();
  const revisions = new Map<string, number>();
  const forced = new Set<string>(); // loads the user asked to recalculate
  const subs = new Set<() => void>();
  let running: string | null = null;
  let timer: number | null = null;
  let disposed = false;
  let runToken = 0;

  const emit = (): void => { for (const fn of [...subs]) fn(); };
  const record = (id: string): FuelRecord | null => deps.store.get(id);

  const stale = (r: FuelRecord, l: Load) => isOutdated(r,l) || (!l.deliveredAt && !l.settlementId &&
    (r.deadheadMiles !== Math.max(0,l.miles.deadhead ?? 0) || r.cruiseMph !== deps.settings.get().cruiseMph));
  const newPins = (r: FuelRecord, l: Load): boolean => { const h = pinsHash(l); return h !== null && r.pinsHash !== h; };
  // a plan from before plans had the weather is redone once for a load not yet delivered (owner, 2026-12-18); once per
  // session, so a run that still cannot say (no weather lookup) is not repeated
  const weatherTried = new Set<string>();
  const noWeather = (r: FuelRecord, l: Load): boolean => !l.deliveredAt && !l.settlementId && planWeather(r) === 'before' && !weatherTried.has(l.id);
  const wanted = (id: string): boolean => {
    const l = loads.get(id);
    if (!l || !hasStops(l)) return false;
    if (forced.has(id)) return true;
    const r = record(id);
    // a saved estimate made at another weight or with an older model is redone once, on its own (model audit M1);
    // so is one made before the bot found the exact pickup and delivery pins (2026-12-16)
    return r === null || (r.addressesHash === addressesHash(l) && (stale(r, l) || newPins(r, l) || noWeather(r, l)));
  };

  function state(id: string): FuelState {
    const l = loads.get(id);
    if (!l) return record(id) ? 'done' : 'none';
    const r = record(id);
    if (running === id) return 'running';
    if (r && forced.has(id)) return failures.get(id)?.gaveUp ? 'failed' : 'queued';
    if (r && r.addressesHash !== addressesHash(l)) return 'stale';
    if (r && (stale(r, l) || newPins(r, l) || noWeather(r, l))) return failures.get(id)?.gaveUp ? 'failed' : 'queued';
    if (r) return 'done';
    if (!hasStops(l)) return 'none';
    return failures.get(id)?.gaveUp ? 'failed' : 'queued';
  }

  async function locate(stop: Stop | null): Promise<{ at: LngLat; zip: boolean } | null> {
    const pin = exactPinOf(stop); // the bot's exact pin of the address
    if (pin) return { at: pin.at, zip: false };
    const queries = stopQueries(stop);
    const state = placeOf(stop)?.state ?? null; // never a street of the same name in another state
    for (let i = 0; i < queries.length; i++) {
      const at = await deps.search(queries[i]!, state);
      if (at) return { at, zip: i > 0 || !stop?.address };
    }
    return null;
  }

  async function calculate(l: Load): Promise<FuelRecord> {
    const from = await locate(l.pickup);
    if (!from) throw new Error('pickup not found');
    const to = await locate(l.delivery);
    if (!to) throw new Error('delivery not found');
    const route = await deps.route(from.at, to.at);
    if (!route) throw new Error('no route');
    const profile = await deps.profile(route);
    const set = deps.settings.get();
    const weightLb = loadGrossLb(l).lb;
    const sim = await deps.simulate(route, profile, set.cruiseMph, weightLb, l.id);
    if (!sim) throw new Error('simulation superseded');
    return buildFuelRecord({
      load: l, sim, weightLb, cruiseMph: set.cruiseMph,
      zipOnly: from.zip || to.zip, nowIso: new Date(deps.now()).toISOString(), planning: deps.planning?.(),
      terrain: { climbM: profile.stats.ascent, descentM: profile.stats.descent, maxElevM: profile.stats.maxElev },
    });
  }

  function arm(ms: number): void {
    if (timer !== null) deps.clearTimer(timer);
    timer = deps.setTimer(() => { timer = null; pump(); }, ms);
  }

  function pump(): void {
    if (disposed || running !== null || !deps.isVisible()) return;
    const now = deps.now();
    let soonest = Infinity;
    for (const id of order) {
      if (!wanted(id)) continue;
      const f = failures.get(id);
      if (f?.gaveUp) continue;
      if (f && f.nextAt > now) { soonest = Math.min(soonest, f.nextAt); continue; }
      void run(id);
      return;
    }
    if (Number.isFinite(soonest)) arm(soonest - now);
  }

  async function run(id: string): Promise<void> {
    const l = loads.get(id);
    if (!l) return;
    running = id;
    weatherTried.add(id);
    const mine = ++runToken;
    const revision = revisions.get(id);
    emit();
    const replace = forced.has(id) || record(id) !== null;
    try {
      const r = await calculate(l);
      if (disposed || mine !== runToken) return;
      const current = loads.get(id);
      if (!current || revision !== revisions.get(id) || addressesHash(current) !== r.addressesHash || stale(r, current)) return;
      await deps.store.put(r, { replace });
      failures.delete(id);
      if (revision === revisions.get(id)) forced.delete(id);
    } catch {
      if (disposed || mine !== runToken || revision !== revisions.get(id)) return;
      const f = failures.get(id) ?? { count: 0, nextAt: 0, gaveUp: false };
      f.count += 1;
      if (f.count > deps.retries) f.gaveUp = true;
      else f.nextAt = deps.now() + (deps.backoffMs[Math.min(f.count, deps.backoffMs.length) - 1] ?? 0);
      failures.set(id, f);
    } finally {
      if (mine === runToken) running = null;
    }
    emit();
    arm(deps.gapMs);
  }

  const unsubStore = deps.store.subscribe(emit);
  const unsubVis = deps.onVisibility(() => pump());

  return {
    setLoads(list) {
      loads = new Map(list.map((l) => [l.id, l]));
      order = [...loads.keys()].sort((a, b) => savedAt(loads.get(a)!) - savedAt(loads.get(b)!));
      for (const id of [...failures.keys()]) if (!loads.has(id)) failures.delete(id);
      emit();
      pump();
    },
    state,
    retry(id) {
      failures.delete(id);
      emit();
      pump();
    },
    recalculate(id) {
      if (!loads.has(id)) return;
      revisions.set(id, (revisions.get(id) ?? 0) + 1);
      forced.add(id);
      failures.delete(id);
      emit();
      pump();
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    dispose() {
      disposed = true;
      if (timer !== null) deps.clearTimer(timer);
      unsubStore();
      unsubVis();
      subs.clear();
    },
  };
}
