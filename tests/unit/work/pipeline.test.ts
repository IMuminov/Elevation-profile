// Part 7: the pipeline (§5.2) with every dependency faked. Which days are read, newest first, a few a run; the copy on
// the device used when it is whole; raw copies kept only for the newest days; saving data; the chip's text; the loads'
// places looked up with a cache and a budget. Everything made up.
import { describe, expect, it, vi } from 'vitest';
import { WORK } from '../../../src/config';
import type { Place } from '../../../src/geocode/photon';
import type { BotDayInfo } from '../../../src/trip/parse';
import type { GeoCache } from '../../../src/trip/loadPlaces';
import { prepareDay } from '../../../src/trip/tripData';
import type { DaySummary, RecordedDay } from '../../../src/trip/types';
import { addDays } from '../../../src/work/clock';
import type { DayFacts } from '../../../src/work/dayFacts';
import { createPipeline, daysToRead, firstTripTs, LOOKING_TEXT, PAUSED_TEXT, rawToDrop, rawToFetch, readingText, type PipelineDeps } from '../../../src/work/pipeline';
import { FIXTURE_FACTS, load } from './helpers';

const bot = (date: string, device = 'P1', points = 100): BotDayInfo => ({ date, device, points, motion: 0, events: 0, vibration: 0, weather: 0, distanceM: 0, firstTs: null, lastTs: null });
const facts = (date: string, rows: number, deviceId = 'P1'): DayFacts => ({ ...FIXTURE_FACTS[0]!, date, rows, deviceId });
const summary = (date: string, deviceId = 'P1', points = 100, source: 'bot' | 'file' = 'bot'): DaySummary =>
  ({ key: `trip:day:${deviceId}:${date}`, date, deviceId, source, points, motion: 0, events: 0, vibration: 0, distanceM: 0, firstTs: null, lastTs: null, savedAt: 0 });
const rawDay = (date: string, device: string): RecordedDay => ({
  date, deviceId: device, source: 'bot', tz: 'America/New_York', motion: [], events: [], vibration: [],
  points: [0, 1, 2].map((i) => ({ ts: Date.parse(`${date}T15:00:0${i}Z`), lng: -80 + i * 1e-4, lat: 40, altM: null, speedMps: 10, bearingDeg: null, hAccM: 5, pressureHpa: null })),
});

describe('which days are read', () => {
  it('in range, the device with most points, only without facts made from as many rows; newest first', () => {
    const list = [bot('2026-11-30', 'P1', 50), bot('2026-11-30', 'P2', 80), bot('2026-12-01'), bot('2026-12-02'), bot('2026-12-03'), bot('2026-11-01')];
    const have = [facts('2026-12-01', 100), facts('2026-12-02', 60)];
    expect(daysToRead(list, have, '2026-11-29', '2026-12-03').map((b) => `${b.date} ${b.device}`))
      .toEqual(['2026-12-03 P1', '2026-12-02 P1', '2026-11-30 P2']);
  });

  it('facts of a day cut on another clock do not count: the day is read again on the one clock', () => {
    const list = [bot('2026-12-01'), bot('2026-12-02')];
    const have = [{ ...facts('2026-12-01', 100), tz: 'America/Denver' }, { ...facts('2026-12-02', 100), tz: 'America/New_York' }];
    expect(daysToRead(list, have, '2026-11-29', '2026-12-03', 'America/New_York').map((b) => b.date)).toEqual(['2026-12-01']);
    expect(daysToRead(list, have, '2026-11-29', '2026-12-03')).toEqual([]); // no clock given (tests, older callers): as before
  });

  it('raw copies from the bot older than the newest days kept, with facts, are dropped; files and days without facts stay', () => {
    const today = '2026-12-20';
    const old = addDays(today, -WORK.pipeline.keepRawDays);
    const raw = [summary(old), summary(addDays(old, -1), 'P1', 100, 'file'), summary(addDays(old, -2)), summary(today)];
    const have = [facts(old, 100), facts(addDays(old, -1), 100), facts(today, 100)];
    expect(rawToDrop(raw, have, today)).toEqual([`trip:day:P1:${old}`]);
  });

  it('recent days with no copy saved here are fetched (their facts may come from another device); older ones are not', () => {
    const today = '2026-12-15';
    const list = [bot('2026-12-15'), bot('2026-12-14'), bot('2026-12-11', 'P1', 50), bot('2026-12-11', 'P2', 80), bot('2026-12-10'), bot('2026-11-20'), bot('2026-12-09', 'P1', 0)];
    const raw = [summary('2026-12-14'), summary('2026-12-15', 'P1', 0)];
    expect(rawToFetch(list, raw, '2026-12-09', today).map((b) => `${b.date} ${b.device}`))
      .toEqual(['2026-12-15 P1', '2026-12-11 P2', '2026-12-10 P1']);
    // nothing before the first trip
    expect(rawToFetch(list, raw, '2026-12-11', today).map((b) => b.date)).toEqual(['2026-12-15', '2026-12-11']);
  });

  it('the first trip\'s start is the earliest first moment of any load, a day early', () => {
    const loads = [load('A', '12-07-2026 07:00', '12-07-2026 12:00'), load('B', '12-01-2026 07:00', '12-02-2026 12:00'), load('U', null, null)];
    expect(firstTripTs(loads)).toBe(Date.parse('2026-12-01T12:00:00Z') - 86_400_000);
    expect(firstTripTs([])).toBeNull();
  });

  it('the chip', () => {
    expect(readingText('2026-12-09', 3, 7)).toBe('Reading Dec 9 from the truck phone · 3 of 7 days');
    expect(readingText('2026-12-09', 1, 1)).toBe('Reading Dec 9 from the truck phone · 1 of 1 day');
  });
});

function fakes(over: Partial<PipelineDeps> = {}) {
  const stored: DayFacts[] = [];
  const raw: DaySummary[] = [];
  const saved: string[] = [];
  const removed: string[] = [];
  const read: string[] = [];
  const deps: PipelineDeps = {
    botDays: () => Promise.resolve(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'].map((d) => bot(d))),
    botDay: (date, device) => { read.push(date); return Promise.resolve(rawDay(date, device)); },
    facts: { all: async () => stored, put: async (f) => { const i = stored.findIndex((x) => x.date === f.date && x.deviceId === f.deviceId); if (i >= 0) stored.splice(i, 1); stored.push(f); } },
    raw: {
      list: async () => raw, get: async (d, date) => (raw.some((r) => r.deviceId === d && r.date === date) ? rawDay(date, d) : null),
      // like the real store: a saved day is listed afterwards
      save: async (days) => { for (const d of days) { saved.push(d.date); if (!raw.some((r) => r.deviceId === d.deviceId && r.date === d.date)) raw.push(summary(d.date, d.deviceId, d.points.length)); } }, remove: async (k) => { removed.push(k); },
    },
    prepare: prepareDay,
    loads: () => [load('A', '12-02-2026 07:00', '12-03-2026 12:00')],
    search: () => Promise.resolve([]),
    geo: new Map(),
    today: () => '2026-12-05',
    dateOf: (ts) => new Date(ts).toISOString().slice(0, 10),
    now: () => 0,
    ...over,
  };
  return { deps, stored, raw, saved, removed, read };
}
const settle = async (): Promise<void> => { for (let i = 0; i < 50; i++) await new Promise((r) => setTimeout(r, 0)); };

describe('a run', () => {
  it('reads the days from the first trip\'s start, newest first, a few a run, and the next run follows', async () => {
    const f = fakes();
    const p = createPipeline(f.deps);
    const texts: string[] = [];
    p.subscribe(() => { const s = p.status(); if (s.state === 'reading') texts.push(s.text); });
    expect(await p.run()).toBe(WORK.pipeline.daysPerRun);
    await settle();
    // the first trip starts Dec 2 (a day early: Dec 1); Dec 1–5 are five days
    expect(f.read).toEqual(['2026-12-05', '2026-12-04', '2026-12-03', '2026-12-02', '2026-12-01']);
    expect(f.stored.map((x) => x.date).sort()).toEqual(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
    expect(f.stored[0]!.rows).toBe(100); // the bot's count, though the merged day holds 3 points: not read again
    expect(texts[0]).toBe('Reading Dec 5 from the truck phone · 1 of 5 days');
    expect(texts[texts.length - 1]).toBe('Reading Dec 1 from the truck phone · 5 of 5 days');
    expect(p.status().state).toBe('done');
  });

  it('a whole copy on the device is used instead of the bot\'s; nothing is read twice', async () => {
    const f = fakes({ botDays: () => Promise.resolve([bot('2026-12-04', 'P1', 3), bot('2026-12-05', 'P1', 3)]) });
    f.raw.push(summary('2026-12-05', 'P1', 3));
    const p = createPipeline(f.deps);
    await p.run();
    await settle();
    expect(f.read).toEqual(['2026-12-04']);
    expect(f.stored.map((x) => x.date).sort()).toEqual(['2026-12-04', '2026-12-05']);
    // again: facts made from as many rows as the bot has
    await p.run(true);
    await settle();
    expect(f.read).toEqual(['2026-12-04']);
  });

  it('Part 10: the bot\'s facts are used before a raw day is read, when made from as many rows; a failing list reads raw days', async () => {
    const remoteList = [
      { device: 'P1', date: '2026-12-05', rows: 100, madeAt: 1 },
      { device: 'P1', date: '2026-12-04', rows: 40, madeAt: 1 }, // fewer rows than the bot now has: the raw day is read
    ];
    const got: string[] = [];
    const f = fakes({
      botDays: () => Promise.resolve([bot('2026-12-04'), bot('2026-12-05')]),
      remote: { list: async () => remoteList, get: async (device, date) => { got.push(date); return facts(date, 100, device); } },
    });
    await createPipeline(f.deps).run();
    await settle();
    expect(got).toEqual(['2026-12-05']);
    // the day that came as facts is still saved here (so Recorded days lists the same days on every device)
    expect(f.read).toEqual(['2026-12-05', '2026-12-04']);
    expect(f.saved).toEqual(['2026-12-05', '2026-12-04']);
    expect(f.stored.map((x) => x.date).sort()).toEqual(['2026-12-04', '2026-12-05']);
    const g = fakes({ botDays: () => Promise.resolve([bot('2026-12-05')]), remote: { list: () => Promise.reject(new Error('404')), get: async () => null } });
    await createPipeline(g.deps).run();
    await settle();
    expect(g.read).toEqual(['2026-12-05']);
  });

  it('raw copies are kept only for the newest days', async () => {
    const f = fakes({ today: () => '2026-12-30', botDays: () => Promise.resolve([bot('2026-12-01'), bot('2026-12-29')]), loads: () => [load('A', '12-02-2026 07:00', '12-03-2026 12:00')] });
    const p = createPipeline(f.deps);
    await p.run();
    await settle();
    expect(f.read.sort()).toEqual(['2026-12-01', '2026-12-29']);
    expect(f.saved).toEqual(['2026-12-29']);
  });

  it('a run before the loads were read does not hold back the run after them', async () => {
    let loads: ReturnType<typeof load>[] = [];
    const f = fakes({ loads: () => loads });
    const p = createPipeline(f.deps);
    expect(await p.run()).toBe(0);
    loads = [load('A', '12-02-2026 07:00', '12-03-2026 12:00')];
    expect(await p.run()).toBe(WORK.pipeline.daysPerRun);
  });

  it('not logged in, or no load: nothing is read', async () => {
    const a = fakes({ botDays: () => null });
    await createPipeline(a.deps).run();
    const b = fakes({ loads: () => [] });
    await createPipeline(b.deps).run();
    expect([...a.read, ...b.read]).toEqual([]);
  });

  it('saving data: paused with "Read now", which reads', async () => {
    const f = fakes({ saveData: () => true });
    const p = createPipeline(f.deps);
    expect(await p.run()).toBe(0);
    expect(p.status()).toMatchObject({ state: 'paused', text: PAUSED_TEXT });
    expect(f.read).toEqual([]);
    await p.run(true);
    await settle();
    expect(f.read.length).toBe(5);
  });

  it('at most once per interval unless forced; a failed day is read again next time', async () => {
    let t = 0;
    let fail = true;
    const f = fakes({ now: () => t, botDays: () => Promise.resolve([bot('2026-12-05')]), botDay: (d, dev) => (fail ? Promise.reject(new Error('offline')) : Promise.resolve(rawDay(d, dev))) });
    const p = createPipeline(f.deps);
    expect(await p.run()).toBe(0);
    fail = false;
    t += 1000;
    expect(await p.run()).toBe(0); // too soon
    t += WORK.pipeline.minIntervalMs;
    expect(await p.run()).toBe(1);
  });
});

describe('the loads\' places', () => {
  it('looked up for the loads near the recorded days, through the cache, a few new lookups a run', async () => {
    const search = vi.fn((q: string): Promise<Place[]> => Promise.resolve([{ label: q, lngLat: [-80, 40] } as unknown as Place]));
    const geo: GeoCache = new Map();
    const saveGeo = vi.fn();
    const f = fakes({ search, geo, saveGeo });
    const p = createPipeline(f.deps);
    await p.run();
    await settle();
    expect(p.places().map((x) => x.loadId)).toEqual(['A']);
    expect(p.places()[0]!.pickup.at).toEqual([-80, 40]);
    expect(search.mock.calls.length).toBeLessThanOrEqual(WORK.pipeline.geocodePerRun);
    expect(saveGeo).toHaveBeenCalled();
    const calls = search.mock.calls.length;
    await p.run(true);
    await settle();
    expect(search.mock.calls.length).toBe(calls); // from the cache
  });

  // Part 13: on the owner's data the model had no place for any load when the audit was copied
  it('from the kept lookups at the start of a pass, before any day is read and with no network', async () => {
    const search = vi.fn((): Promise<Place[]> => Promise.resolve([]));
    const geo: GeoCache = new Map([['1 Example St, Springfield, NJ', [-74.3, 40.7]]]);
    // the bot never answers; a load on the fixture's first recorded day
    const f = fakes({ search, geo, botDays: () => new Promise(() => undefined), loads: () => [load('A', '11-16-2026 09:00', '11-17-2026 12:00')] });
    await f.deps.facts.put(FIXTURE_FACTS[0]!);
    const p = createPipeline(f.deps);
    const changed = vi.fn();
    p.subscribe(changed);
    void p.run();
    await settle();
    expect(p.places()[0]!.pickup).toMatchObject({ at: [-74.3, 40.7], precision: 'street' });
    expect(changed).toHaveBeenCalled(); // the work model is rebuilt with them
    expect(search).not.toHaveBeenCalled();
  });

  it('many addresses: rounds of lookups a pause apart, in one pass, with the chip saying so', async () => {
    const towns = Array.from({ length: 10 }, (_, i) => `Town${i}`);
    const loads = towns.map((t, i) => {
      const l = load(`L${i}`, '12-02-2026 07:00', '12-03-2026 12:00');
      return { ...l, pickup: { ...l.pickup!, city: t }, delivery: { ...l.delivery!, city: `${t}b` } };
    });
    const search = vi.fn((q: string): Promise<Place[]> => Promise.resolve([{ label: q, lngLat: [-80, 40] } as unknown as Place]));
    const wait = vi.fn(() => Promise.resolve());
    const f = fakes({ search, loads: () => loads, wait });
    const p = createPipeline(f.deps);
    const texts: string[] = [];
    p.subscribe(() => texts.push(p.status().text));
    while (await p.run(true)) { /* read every day */ }
    await settle();
    expect(p.places().filter((x) => x.pickup.at && x.delivery.at)).toHaveLength(loads.length); // every load of the recorded days, not the day view's eight
    expect(wait).toHaveBeenCalledWith(WORK.pipeline.geocodePauseMs);
    expect(texts).toContain(LOOKING_TEXT);
  });
});

