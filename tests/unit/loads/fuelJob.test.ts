import { describe, expect, it } from 'vitest';
import type { Load } from '../../../src/loads/api';
import { createFuelJob, type FuelJobDeps, type FuelSettings } from '../../../src/loads/fuelJob';
import { LocalFuelStore } from '../../../src/loads/fuelStore';
import type { Profile, Route } from '../../../src/types';

const load = (id: string, addedAt: string, over: Partial<Load> = {}): Load => ({
  id, loadNo: null, broker: null, rate: 1000, weight: null, equipment: null, commodity: null, addedAt,
  pickup: { when: null, address: `${id} pickup st`, zip: '07097' },
  delivery: { when: null, address: `${id} delivery st`, zip: '53154' },
  miles: { deadhead: null, loaded: 500, total: 500 }, ...over,
});
const ROUTE = { distance: 804672, coordinates: [[0, 0], [1, 1]] } as unknown as Route;
const PROFILE = {} as unknown as Profile;
const flush = async (): Promise<void> => { for (let i = 0; i < 40; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };

function setup(over: Partial<FuelJobDeps> = {}, price: number | null = 3.85) {
  let clock = 1_000_000;
  let visible = true;
  const timers = new Map<number, { fn: () => void; at: number }>();
  let tid = 0;
  const visSubs = new Set<() => void>();
  const settingsSubs = new Set<(s: FuelSettings) => void>();
  let settings: FuelSettings = { weightLb: 70000, cruiseMph: 65, dieselPrice: price };
  const calls = { search: [] as string[], route: 0, profile: 0, simulate: 0, inflight: 0, maxInflight: 0 };
  const track = async <T,>(fn: () => Promise<T> | T): Promise<T> => {
    calls.inflight++;
    calls.maxInflight = Math.max(calls.maxInflight, calls.inflight);
    await Promise.resolve();
    try { return await fn(); } finally { calls.inflight--; }
  };
  const store = new LocalFuelStore(null);
  const deps: FuelJobDeps = {
    store,
    settings: { get: () => settings, subscribe: (fn) => { settingsSubs.add(fn); return () => settingsSubs.delete(fn); } },
    search: (q) => track(() => { calls.search.push(q); return [1, 2] as [number, number]; }),
    route: () => track(() => { calls.route++; return ROUTE; }),
    profile: () => track(() => { calls.profile++; return PROFILE; }),
    simulate: () => track(() => { calls.simulate++; return { speedMph: 65, fuelGal: 80, distanceM: 804672, reducedFidelity: false, terrainUsableFraction: 1 }; }),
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
    setSettings: async (p: Partial<FuelSettings>) => { settings = { ...settings, ...p }; for (const f of settingsSubs) f(settings); await flush(); },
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

  it('saves gallons with no cost without a price, then fills the cost once when a price appears', async () => {
    const t = setup({}, null);
    t.job.setLoads([load('a', '2026-12-08T10:00:00Z')]);
    await flush();
    expect(t.store.get('a')?.costUsd).toBeNull();
    await t.setSettings({ dieselPrice: 4 });
    expect(t.store.get('a')?.costUsd).toBeCloseTo(320, 1);
    await t.setSettings({ dieselPrice: 5 });
    expect(t.store.get('a')?.costUsd).toBeCloseTo(320, 1); // not recalculated
    expect(t.calls.simulate).toBe(1);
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
});
