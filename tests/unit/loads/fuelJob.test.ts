import { describe, expect, it } from 'vitest';
import type { Load } from '../../../src/loads/api';
import { createFuelJob, type FuelJobDeps, type FuelSettings } from '../../../src/loads/fuelJob';
import { LocalFuelStore } from '../../../src/loads/fuelStore';
import { buildFuelRecord, loadGrossLb, planWeather } from '../../../src/loads/fuelRecord';
import type { Profile, Route } from '../../../src/types';

const load = (id: string, addedAt: string, over: Partial<Load> = {}): Load => ({
  id, loadNo: null, broker: null, rate: 1000, weight: null, equipment: null, commodity: null, addedAt,
  pickup: { when: null, address: `${id} pickup st`, zip: '07097' },
  delivery: { when: null, address: `${id} delivery st`, zip: '53154' },
  miles: { deadhead: null, loaded: 500, total: 500 }, ...over,
});
const ROUTE = { distance: 804672, coordinates: [[0, 0], [1, 1]] } as unknown as Route;
/** The planned route's elevation profile: only its totals are read (climb, descent, highest point; made up). */
const PROFILE = { stats: { ascent: 812.3, descent: 640, maxElev: 1520 } } as unknown as Profile;
const flush = async (): Promise<void> => { for (let i = 0; i < 40; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };

function setup(over: Partial<FuelJobDeps> = {}) {
  let clock = 1_000_000;
  let visible = true;
  const timers = new Map<number, { fn: () => void; at: number }>();
  let tid = 0;
  const visSubs = new Set<() => void>();
  let settings: FuelSettings = { cruiseMph: 65 };
  const calls = { search: [] as string[], route: 0, profile: 0, simulate: 0, weights: [] as number[], inflight: 0, maxInflight: 0 };
  const track = async <T,>(fn: () => Promise<T> | T): Promise<T> => {
    calls.inflight++;
    calls.maxInflight = Math.max(calls.maxInflight, calls.inflight);
    await Promise.resolve();
    try { return await fn(); } finally { calls.inflight--; }
  };
  const store = new LocalFuelStore(null);
  const deps: FuelJobDeps = {
    store,
    settings: { get: () => settings },
    search: (q) => track(() => { calls.search.push(q); return [1, 2] as [number, number]; }),
    route: () => track(() => { calls.route++; return ROUTE; }),
    profile: () => track(() => { calls.profile++; return PROFILE; }),
    simulate: (_r, _p, _mph, weightLb) => track(() => { calls.simulate++; calls.weights.push(weightLb); return { speedMph: 65, fuelGal: 80, distanceM: 804672, reducedFidelity: false, terrainUsableFraction: 1 }; }),
    now: () => clock,
    setTimer: (fn, ms) => { const id = ++tid; timers.set(id, { fn, at: clock + ms }); return id; },
    clearTimer: (id) => void timers.delete(id),
    isVisible: () => visible,
    onVisibility: (fn) => { visSubs.add(fn); return () => visSubs.delete(fn); },
    retries: 2, backoffMs: [1000, 5000], gapMs: 100, ...over,
  };
  const job = createFuelJob(deps);
  /** Advance the fake clock and fire due timers. */
  const advance = async (ms: number): Promise<void> => {
    clock += ms;
    for (const [id, t] of [...timers]) if (t.at <= clock) { timers.delete(id); t.fn(); }
    await flush();
  };
  return {
    job, store, calls, advance, timers,
    setVisible: async (v: boolean) => { visible = v; for (const f of visSubs) f(); await flush(); },
    setSettings: async (p: Partial<FuelSettings>) => { settings = { ...settings, ...p }; await flush(); },
  };
}

describe('fuelJob', () => {
  it('calculates a load once and never again, even after more refreshes', async () => {
    const t = setup();
    const l = load('a', '2026-12-08T10:00:00Z');
    t.job.setLoads([l]);
    await flush();
    expect(t.store.get('a')?.gallons).toBeCloseTo(80, 1);
    expect(t.job.state('a')).toBe('done');
    t.job.setLoads([l]);
    await t.advance(10_000);
    t.job.setLoads([l, load('b', '2026-12-09T10:00:00Z')]);
    await t.advance(10_000);
    expect(t.calls.simulate).toBe(2); // a once, b once
  });

  it('runs one load at a time, oldest saved first, with one request in flight', async () => {
    const t = setup();
    t.job.setLoads([load('new', '2026-12-09T10:00:00Z'), load('old', '2026-12-01T10:00:00Z'), load('mid', '2026-12-05T10:00:00Z')]);
    await flush();
    expect(t.job.state('old')).toBe('done');
    expect(t.job.state('mid')).toBe('queued');
    await t.advance(200);
    await t.advance(200);
    expect(t.job.state('new')).toBe('done');
    expect(t.calls.maxInflight).toBe(1);
    expect(t.calls.search[0]).toContain('old pickup');
  });

  it('skips loads without both addresses', async () => {
    const t = setup();
    t.job.setLoads([load('x', '2026-12-08T10:00:00Z', { delivery: { when: null, address: null, zip: null } })]);
    await flush();
    expect(t.job.state('x')).toBe('none');
    expect(t.calls.search).toHaveLength(0);
  });

  it('falls back to the ZIP and marks the estimate approximate', async () => {
    const t = setup({ search: async (q) => (/^\d{5}$/.test(q) ? ([1, 2] as [number, number]) : null) });
    t.job.setLoads([load('a', '2026-12-08T10:00:00Z')]);
    await flush();
    expect(t.store.get('a')?.approximate).toBe(true);
  });

  it('saves gallons only: the price and cost come from the fill-ups when shown', async () => {
    const t = setup();
    t.job.setLoads([load('a', '2026-12-08T10:00:00Z')]);
    await flush();
    expect(t.store.get('a')?.gallons).toBeGreaterThan(0);
    expect(t.store.get('a')?.costUsd).toBeNull();
    expect(t.store.get('a')?.pricePerGal).toBeNull();
    expect(t.calls.simulate).toBe(1);
    // v2 (Weeks Part 9): the planned route's climb, descent and highest point are kept with it
    expect(t.store.get('a')).toMatchObject({ v: 2, climbM: 812.3, descentM: 640, maxElevM: 1520 });
  });

  it('marks a record stale when the addresses change and recalculates only on request', async () => {
    const t = setup();
    const l = load('a', '2026-12-08T10:00:00Z');
    t.job.setLoads([l]);
    await flush();
    const changed = { ...l, delivery: { when: null, address: '9 new rd', zip: '53154' } };
    t.job.setLoads([changed]);
    await t.advance(5000);
    expect(t.job.state('a')).toBe('stale');
    expect(t.calls.simulate).toBe(1);
    const before = t.store.get('a')?.addressesHash;
    t.job.recalculate('a');
    await flush();
    expect(t.calls.simulate).toBe(2);
    expect(t.job.state('a')).toBe('done');
    expect(t.store.get('a')?.addressesHash).not.toBe(before);
  });

  it('simulates each load at tare + its own cargo (35,000 + 42,000 lb), typical cargo when unreadable', async () => {
    const t = setup();
    t.job.setLoads([load('a', '2026-12-08T10:00:00Z', { weight: '42,000 lbs' }), load('b', '2026-12-09T10:00:00Z', { weight: 'TBD' })]);
    await flush();
    await t.advance(1000);
    expect(t.calls.weights).toEqual([77000, 55000]);
    expect(t.store.get('a')?.weightLb).toBe(77000);
    expect(t.store.get('b')?.weightLb).toBe(55000);
  });

  it('redoes a saved estimate made at another weight once, on its own, then leaves it', async () => {
    const t = setup();
    const l = load('a', '2026-12-08T10:00:00Z', { weight: '20000 lb' });
    t.job.setLoads([l]);
    await flush();
    expect(t.job.state('a')).toBe('done');
    t.job.setLoads([{ ...l, weight: '44000 lb' }]); // the bot re-read the weight
    expect(t.job.state('a')).not.toBe('done');
    await t.advance(1000);
    expect(t.calls.weights).toEqual([55000, 79000]);
    expect(t.job.state('a')).toBe('done');
    await t.advance(10_000);
    expect(t.calls.simulate).toBe(2);
  });

  it('retries a failure with backoff, gives up after the limit, and Retry starts over', async () => {
    let fail = true;
    const t = setup({ route: async () => { if (fail) throw new Error('down'); return ROUTE; } });
    t.job.setLoads([load('a', '2026-12-08T10:00:00Z')]);
    await flush();
    expect(t.job.state('a')).toBe('queued'); // waiting for the first retry
    await t.advance(500);
    expect(t.job.state('a')).toBe('queued'); // still inside the backoff
    await t.advance(600);
    await t.advance(5100);
    expect(t.job.state('a')).toBe('failed'); // 1 try + 2 retries
    const searches = t.calls.search.length;
    await t.advance(60_000);
    expect(t.calls.search.length).toBe(searches); // no more automatic attempts
    fail = false;
    t.job.retry('a');
    await flush();
    expect(t.job.state('a')).toBe('done');
  });

  it('pauses while the page is hidden and resumes when it is visible again', async () => {
    const t = setup();
    await t.setVisible(false);
    t.job.setLoads([load('a', '2026-12-08T10:00:00Z')]);
    await flush();
    expect(t.calls.search).toHaveLength(0);
    expect(t.job.state('a')).toBe('queued');
    await t.setVisible(true);
    expect(t.job.state('a')).toBe('done');
  });

  it('treats a superseded simulation as a failure to retry, not a saved record', async () => {
    let first = true;
    const t = setup({ simulate: async () => { if (first) { first = false; return null; } return { speedMph: 65, fuelGal: 50, distanceM: 160934, reducedFidelity: false, terrainUsableFraction: 1 }; } });
    t.job.setLoads([load('a', '2026-12-08T10:00:00Z')]);
    await flush();
    expect(t.store.get('a')).toBeNull();
    await t.advance(1100);
    expect(t.store.get('a')?.gallons).toBeCloseTo(50, 1);
  });

  it('redoes a plan made before the weather once, for a load not yet delivered only', async () => {
    const t = setup({ simulate: async () => ({ speedMph: 65, fuelGal: 90, distanceM: 804672, reducedFidelity: false, terrainUsableFraction: 1, weather: true }) });
    const open = load('open', '2026-12-08T10:00:00Z'), done = load('done', '2026-12-07T10:00:00Z', { deliveredAt: '2026-12-08T10:00:00Z' });
    const old = (id: string) => ({ ...buildFuelRecord({ load: id === 'open' ? open : done, sim: { speedMph: 65, fuelGal: 80, distanceM: 804672, reducedFidelity: false, terrainUsableFraction: 1 }, weightLb: loadGrossLb(open).lb, cruiseMph: 65, zipOnly: false, nowIso: '2026-12-08T10:00:00Z' }) });
    await t.store.put(old('open'), { replace: true });
    await t.store.put(old('done'), { replace: true });
    t.job.setLoads([open, done]);
    await t.advance(1000);
    expect(planWeather(t.store.get('open')!)).toBe('weather');
    expect(planWeather(t.store.get('done')!)).toBe('before'); // a delivered load keeps its plan
    t.job.setLoads([open, done]);
    await t.advance(10_000);
    expect(t.job.state('open')).toBe('done');
  });

  it('does not repeat the redo when the run cannot say whether it had the weather', async () => {
    const t = setup();
    const l = load('a', '2026-12-08T10:00:00Z');
    t.job.setLoads([l]);
    await t.advance(10_000);
    expect(t.calls.simulate).toBe(1);
    expect(t.job.state('a')).toBe('done');
  });
});
