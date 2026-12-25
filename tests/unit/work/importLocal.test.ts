// Days imported from a file reach the day facts. All days are made up.
import { expect, it } from 'vitest';
import { memoryDayDb, TripStore } from '../../../src/trip/tripStore';
import { FactsStore, memoryFactsDb } from '../../../src/work/factsStore';
import { indexLocalDays } from '../../../src/work/importLocal';

it('indexes 90 completed file days once and yields between batches', async () => {
  const trips = new TripStore(memoryDayDb()),
    facts = new FactsStore(memoryFactsDb());
  for (let i = 0; i < 90; i++) {
    const t = Date.UTC(2026, 0, 1 + i);
    const points = Array.from({ length: 601 }, (_, s) => ({
      ts: t + s * 1000,
      lat: 40,
      lng: -100 + s * 0.0002,
      altM: 100,
      speedMps: 17,
      bearingDeg: 90,
      hAccM: 5,
      pressureHpa: null,
    }));
    await trips.save([
      {
        date: new Date(t).toISOString().slice(0, 10),
        deviceId: 'file',
        source: 'file',
        tz: null,
        points,
        motion: [],
        events: [],
        vibration: [],
      },
    ]);
  }
  let ticks = 0;
  const timer = setInterval(() => ticks++, 1);
  const start = performance.now();
  try {
    expect(await indexLocalDays(trips, facts, '2026-04-01')).toBe(90);
    const end = performance.now();
    expect(await indexLocalDays(trips, facts, '2026-04-01')).toBe(0);
    const repeat = performance.now() - end;
    expect(facts.current()).toHaveLength(90);
    expect(ticks).toBeGreaterThan(0);
    // eslint-disable-next-line no-console -- report reproducible performance measurements
    console.info(
      'Synthetic imports',
      JSON.stringify({
        coldMs: end - start,
        repeatMs: repeat,
        bytes: JSON.stringify(facts.current()).length,
        ticks,
      }),
    );
  } finally {
    clearInterval(timer);
  }
}, 30000);

it('indexes only changed complete file days and honors cancellation', async () => {
  const trips = new TripStore(memoryDayDb());
  const facts = new FactsStore(memoryFactsDb());
  const day = {
    deviceId: 'file',
    date: '2026-12-01',
    source: 'file' as const,
    tz: null,
    points: [],
    motion: [],
    events: [],
    vibration: [],
  };
  await trips.save([day, { ...day, date: '2026-12-02' }, { ...day, deviceId: 'other', source: 'bot' }]);
  expect(await indexLocalDays(trips, facts, '2026-12-02', AbortSignal.abort())).toBe(0);
  expect(await indexLocalDays(trips, facts, '2026-12-02')).toBe(1);
  expect(await indexLocalDays(trips, facts, '2026-12-02')).toBe(0);
  expect(facts.current()).toHaveLength(1);
});
