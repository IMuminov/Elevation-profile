// Offline the fuel model fails at once. It used to clear its key on failure and redraw, which ran it again: a loop
// that stacked "The fuel model could not be run" toasts (owner, 2026-12-15). Now it runs once per change, or on Try again.
import { describe, expect, it, vi } from 'vitest';
import { createTripController } from '../../../src/trip/tripController';
import { TripStore, memoryDayDb } from '../../../src/trip/tripStore';
import type { RecordedDay, TrackPoint } from '../../../src/trip/types';

const toasts: string[] = [];
vi.mock('../../../src/ui/toast', () => ({ toast: (m: string) => { toasts.push(m); } }));

const HOUR = 3_600_000, FRI = Date.UTC(2026, 11, 11);
const M_PER_DEG_LNG = 111_320 * Math.cos((35 * Math.PI) / 180);
function drive(from: number, to: number): TrackPoint[] {
  const out: TrackPoint[] = [];
  for (let t = from, i = 0; t < to; t += 2000, i++) out.push({ ts: t, lng: -100 + (18 * i) / M_PER_DEG_LNG, lat: 35, altM: null, speedMps: 9, bearingDeg: 90, hAccM: 4, pressureHpa: null });
  return out;
}
const day: RecordedDay = { date: '2026-12-11', deviceId: 'p1', source: 'bot', tz: 'UTC', points: drive(FRI, FRI + HOUR), motion: [], events: [], vibration: [] };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('the fuel model offline', () => {
  it('fails once, says so once, and runs again only on Try again', async () => {
    const store = new TripStore(memoryDayDb());
    await store.save([day]);
    const run = vi.fn(() => Promise.reject(new Error('offline')));
    const ctl = createTripController({
      store: Promise.resolve(store), syncDays: async () => 0,
      fillups: { all: () => [], subscribe: () => () => undefined },
      loads: async () => [], search: async () => [], showMap: () => undefined,
      weather: async () => { throw new Error('offline'); },
      model: { sampler: async (pts: unknown[]) => new Float32Array(pts.length).fill(300), client: { run } },
      botContext: { botDays: () => null, botDay: () => Promise.reject(new Error('no')) },
      backfill: false,
    });
    for (let i = 0; i < 200 && ctl.get().modelState !== 'failed'; i++) await wait(10);
    expect(ctl.get().modelState).toBe('failed');
    await wait(300); // a loop would have run it many more times by now
    expect(run).toHaveBeenCalledTimes(1);
    expect(toasts.filter((t) => t.startsWith('The fuel model could not be run'))).toHaveLength(1);
    ctl.retryModel();
    await wait(300);
    expect(run).toHaveBeenCalledTimes(2);
  }, 10_000);
});

describe('offline: each failure is said once while the days come in', () => {
  it('weather and load addresses fail on every recompute, but each message shows once; Refresh may say it again', async () => {
    toasts.length = 0;
    const store = new TripStore(memoryDayDb());
    await store.save([day]);
    const load = { id: 'L1', pickupAt: new Date(FRI).toISOString(), deliveryAt: new Date(FRI + HOUR).toISOString(), stops: [{ address: '1 Main St, Somewhere, TX' }] };
    const ctl = createTripController({
      store: Promise.resolve(store), syncDays: async () => 0,
      fillups: { all: () => [], subscribe: () => () => undefined },
      loads: async () => [load as never], search: async () => { throw new Error('offline'); }, showMap: () => undefined,
      weather: async () => { throw new Error('offline'); },
      model: { sampler: async (pts: unknown[]) => new Float32Array(pts.length).fill(300), client: { run: () => Promise.reject(new Error('offline')) } },
      botContext: { botDays: () => null, botDay: () => Promise.reject(new Error('no')) },
      backfill: false,
    });
    for (let i = 0; i < 200 && ctl.get().modelState !== 'failed'; i++) await wait(10);
    // the phone's days arriving offline: each save works the trip out again
    for (let i = 0; i < 4; i++) { await store.save([{ ...day, points: day.points.slice(0, day.points.length - i - 1) }]); await wait(150); }
    const count = (start: string) => toasts.filter((t) => t.startsWith(start)).length;
    expect(count('The weather could not be loaded')).toBe(1);
    expect(count('The fuel model could not be run')).toBe(1);
    expect(count('Some load addresses')).toBeLessThanOrEqual(1);
    ctl.refresh();
    await wait(300);
    expect(count('The weather could not be loaded')).toBe(2);
  }, 15_000);
});
