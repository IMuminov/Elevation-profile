import { describe, expect, it } from 'vitest';
import { createRefresher } from '../../../src/finance/refresh';

function rig(load: (s: AbortSignal) => Promise<number>) {
  let t = 1000;
  let visible = true;
  const timers: { fn: () => void; ms: number; id: number }[] = [];
  let visFn: () => void = () => {};
  let id = 0;
  const r = createRefresher<number>({
    load, pollMs: 20_000, minGapMs: 3000, now: () => t,
    setTimer: (fn, ms) => { timers.push({ fn, ms, id: ++id }); return id; },
    clearTimer: (i) => { const k = timers.findIndex((x) => x.id === i); if (k >= 0) timers.splice(k, 1); },
    isVisible: () => visible, onVisibility: (fn) => { visFn = fn; return () => {}; },
  });
  return { r, timers, advance: (ms: number) => { t += ms; }, hide: () => { visible = false; visFn(); }, show: () => { visible = true; visFn(); } };
}
const flush = () => new Promise((res) => setTimeout(res, 0));

describe('refresher', () => {
  it('loads on start, then polls every 20s while visible', async () => {
    let n = 0;
    const { r, timers, advance } = rig(async () => ++n);
    r.start(); await flush();
    expect(r.get().data).toBe(1);
    expect(timers.map((x) => x.ms)).toEqual([20_000]);
    advance(20_000); timers[0]!.fn(); await flush();
    expect(r.get().data).toBe(2);
  });
  it('keeps the last good data and records the failure; retry recovers', async () => {
    let fail = false, n = 0;
    const { r, advance } = rig(async () => { if (fail) throw new Error('offline'); return ++n; });
    r.start(); await flush();
    fail = true; advance(25_000); await r.refresh(true);
    expect(r.get()).toMatchObject({ data: 1, error: 'offline', loading: false });
    expect(r.get().at).toBe(1000); // last successful refresh time is kept
    fail = false; await r.refresh(true);
    expect(r.get()).toMatchObject({ data: 2, error: null });
  });
  it('stops polling while hidden and refreshes on return (after the minimum gap)', async () => {
    let n = 0;
    const { r, timers, advance, hide, show } = rig(async () => ++n);
    r.start(); await flush();
    hide(); expect(timers).toHaveLength(0);
    advance(1000); show(); await flush();
    expect(n).toBe(1); // returned within minGap: no extra fetch
    hide(); advance(10_000); show(); await flush();
    expect(n).toBe(2);
    expect(timers.length).toBe(1);
  });
  it('ignores a superseded response', async () => {
    const resolvers: ((v: number) => void)[] = [];
    const { r } = rig(() => new Promise<number>((res) => resolvers.push(res)));
    r.start();
    const second = r.refresh(true);
    resolvers[1]!(2); await second;
    resolvers[0]!(1); await flush();
    expect(r.get().data).toBe(2);
  });
});
