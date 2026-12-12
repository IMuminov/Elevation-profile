import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { TRIP } from '../../../src/config';
import type { Fillup } from '../../../src/fuel/fillups';
import type { Load } from '../../../src/loads/api';
import { createCostStore } from '../../../src/money/costs';
import { createMeasuredStore } from '../../../src/money/measured';
import { createCalibBackfill, createTriedStore, planBackfill } from '../../../src/trip/calibBackfill';
import { createCalibStore } from '../../../src/trip/calibStore';
import type { CalibRow } from '../../../src/trip/calibrate';
import { importFiles } from '../../../src/trip/importFiles';
import { createTripController } from '../../../src/trip/tripController';
import { modelBasis } from '../../../src/trip/tripModel';
import { TripStore, memoryDayDb } from '../../../src/trip/tripStore';
import type { DaySummary } from '../../../src/trip/types';
import { defaultProfile } from '../../../src/truck/physics/profile';
import { handleTripModelRequest } from '../../../src/truck/worker/handler';
import type { TripModelPayload } from '../../../src/truck/worker/tripModelClient';

vi.mock('../../../src/ui/toast', () => ({ toast: () => undefined })); // no DOM here

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };
const fill = (id: string, when: string, gallons = 100, odometer: number | null = null): Fillup => ({
  id, gallons, pricePerGal: 3.5, totalUsd: gallons * 3.5, retailPerGal: null, receiptNo: null, odometer, when, whenIsNow: false,
  location: { lat: 35, lng: -100, label: 'Pilot' }, addedAt: '2026-12-01T00:00:00.000Z',
} as Fillup);
const day = (date: string, savedAt = 1, points = 100, deviceId = 'p1'): DaySummary => ({
  key: `trip:day:${deviceId}:${date}`, date, deviceId, source: 'bot', points, motion: 0, events: 0, vibration: 0, distanceM: 1000,
  firstTs: null, lastTs: null, savedAt,
});
const row = (key: string, basis: string): CalibRow => ({ key, basis } as CalibRow);

describe('planBackfill: which fill-up intervals to model', () => {
  const fills = [fill('a', '2026-12-01T08:00'), fill('b', '2026-12-03T09:00'), fill('c', '2026-12-04T18:30')];
  const days = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'].map((d) => day(d));

  it('every interval whose days are all saved, newest first', () => {
    const p = planBackfill(fills, days, {}, 'B', {});
    expect(p.map((x) => x.key)).toEqual(['b>c', 'a>b']);
    expect(p[1]!.days.map((d) => d.date)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
  });

  it('a missing day in between leaves the interval out', () => {
    expect(planBackfill(fills, days.filter((d) => d.date !== '2026-12-02'), {}, 'B', {}).map((x) => x.key)).toEqual(['b>c']);
  });

  it('an interval with a row for the current settings is done; one made with other settings is redone', () => {
    expect(planBackfill(fills, days, { 'b>c': row('b>c', 'B') }, 'B', {}).map((x) => x.key)).toEqual(['a>b']);
    expect(planBackfill(fills, days, { 'b>c': row('b>c', 'old') }, 'B', {}).map((x) => x.key)).toEqual(['b>c', 'a>b']);
  });

  it('a tried interval is skipped until its days, fill-ups or settings change', () => {
    const sig = planBackfill(fills, days, {}, 'B', {})[0]!.signature;
    expect(planBackfill(fills, days, {}, 'B', { 'b>c': sig }).map((x) => x.key)).toEqual(['a>b']);
    const resaved = days.map((d) => (d.date === '2026-12-04' ? day(d.date, 2) : d)); // the bot had more of that day
    expect(planBackfill(fills, resaved, {}, 'B', { 'b>c': sig }).map((x) => x.key)).toEqual(['b>c', 'a>b']);
    const edited = [fills[0]!, fills[1]!, fill('c', '2026-12-04T18:30', 120)];
    expect(planBackfill(edited, days, {}, 'B', { 'b>c': sig }).map((x) => x.key)).toEqual(['b>c', 'a>b']);
    expect(planBackfill(fills, days, {}, 'B2', { 'b>c': sig }).map((x) => x.key)).toEqual(['b>c', 'a>b']);
  });

  it('date-only fill-ups and very long intervals are left out', () => {
    expect(planBackfill([fill('a', '2026-12-01'), fills[1]!, fills[2]!], days, {}, 'B', {}).map((x) => x.key)).toEqual(['b>c']);
    const long = [fill('a', '2026-11-01T08:00'), fill('b', `2026-11-${String(2 + TRIP.calib.autoMaxDays).padStart(2, '0')}T08:00`)];
    const many = Array.from({ length: 20 }, (_, i) => day(`2026-11-${String(i + 1).padStart(2, '0')}`));
    expect(planBackfill(long, many, {}, 'B', {})).toEqual([]);
  });

  it('a fill split over two receipts is one fill-up (the later receipt\'s id), as the Days view keys it', () => {
    const split = [fills[0]!, fill('b1', '2026-12-03T09:00', 60), fill('b2', '2026-12-03T09:10', 40), fills[2]!];
    expect(planBackfill(split, days, {}, 'B', {}).map((x) => x.key)).toEqual(['b2>c', 'a>b2']);
  });

  it('of two copies of a date, the one with more fixes is used; empty days do not count', () => {
    const two = [...days, day('2026-12-04', 1, 500, 'p2')];
    expect(planBackfill(fills, two, {}, 'B', {})[0]!.days.at(-1)!.deviceId).toBe('p2');
    expect(planBackfill(fills, days.map((d) => (d.date === '2026-12-02' ? day(d.date, 1, 0) : d)), {}, 'B', {}).map((x) => x.key)).toEqual(['b>c']);
  });
});

describe('the tried list', () => {
  it('survives a reload and keeps only the newest entries', () => {
    const s = mem();
    const t = createTriedStore(s);
    for (let i = 0; i < TRIP.calib.autoTriedMax + 5; i++) t.add(`k${i}`, 'x');
    const again = createTriedStore(s).get();
    expect(Object.keys(again)).toHaveLength(TRIP.calib.autoTriedMax);
    expect(again.k0).toBeUndefined();
    expect(again[`k${TRIP.calib.autoTriedMax + 4}`]).toBe('x');
  });
});

describe('createCalibBackfill: one interval at a time, each tried once', () => {
  it('models every pending interval, then stops; a failure is not retried in a loop', async () => {
    vi.useFakeTimers();
    try {
      const fills = [fill('a', '2026-12-01T08:00'), fill('b', '2026-12-02T09:00'), fill('c', '2026-12-03T18:30')];
      const days = ['2026-12-01', '2026-12-02', '2026-12-03'].map((d) => day(d));
      const rows: Record<string, CalibRow> = {};
      const seen: string[] = [];
      const tried = createTriedStore(mem());
      const bf = createCalibBackfill({
        days: async () => days, fillups: () => fills, rows: () => rows, basis: () => 'B', tried, delayMs: 10,
        model: async (ds) => {
          const key = ds[0]!.date === '2026-12-01' ? 'a>b' : 'b>c';
          seen.push(key);
          if (key === 'b>c') throw new Error('no weather');
          rows[key] = row(key, 'B');
        },
      });
      await vi.advanceTimersByTimeAsync(50);
      expect(seen).toEqual(['b>c', 'a>b']);
      bf.poke();
      await vi.advanceTimersByTimeAsync(50);
      expect(seen).toEqual(['b>c', 'a>b']); // nothing new
      fills.push(fill('d', '2026-12-03T23:00')); // a new fill-up the same day
      bf.poke();
      await vi.advanceTimersByTimeAsync(50);
      expect(seen).toEqual(['b>c', 'a>b', 'b>c']); // c>d is modelled with the 12-03 day (the stub names it b>c)
      bf.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the Trips controller picks up a new fill-up interval on its own', () => {
  it('the story day\'s usable interval becomes a calibration row without picking any day', async () => {
    const FX = 'tests/fixtures/trip/';
    const story = JSON.parse(readFileSync(`${FX}story.json`, 'utf8')) as { places: Record<'pickup' | 'delivery', [number, number]>; fillups: Fillup[]; load: Load };
    const { days } = await importFiles([{ name: 'a.zip', bytes: new Uint8Array(readFileSync(`${FX}trip-story-2026-12-09.zip`)) }]);
    const store = new TripStore(memoryDayDb());
    await store.save([{ ...days[0]!, tz: 'America/Chicago' }]);
    const calib = createCalibStore(mem());
    const prior = defaultProfile();
    const client = { run: async (p: TripModelPayload) => { const r = handleTripModelRequest({ kind: 'trip-model', version: 1, ...p }); return r.ok ? r.runs : null; } };
    createTripController({
      store: Promise.resolve(store), syncDays: async () => 0,
      fillups: { all: () => story.fillups, subscribe: () => () => undefined },
      loads: async () => [story.load],
      search: async (q) => [{ label: q, kind: 'x', lngLat: /AMARILLO/i.test(q) ? story.places.pickup : story.places.delivery }],
      showMap: () => undefined,
      weather: async () => { throw new Error('offline'); },
      // the Days view's own model never finishes here, so the row can only come from the background job
      model: { sampler: async (pts: unknown[]) => new Float32Array(pts.length).fill(300), client: { run: () => new Promise<null>(() => undefined) }, profile: () => prior },
      calib,
      costs: createCostStore(null), measured: createMeasuredStore(null),
      backfill: { delayMs: 0, tried: mem(), client },
    });
    for (let i = 0; i < 200 && !calib.get().rows['f1>f2']; i++) await new Promise((r) => setTimeout(r, 25));
    const r = calib.get().rows['f1>f2'];
    expect(r).toBeDefined();
    expect(r!.basis).toBe(modelBasis(prior));
    expect(r!.measuredGal).toBe(17);
  }, 20_000);
});
