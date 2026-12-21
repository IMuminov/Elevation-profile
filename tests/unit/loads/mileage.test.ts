import { describe, expect, it } from 'vitest';
import type { Load } from '../../../src/loads/api';
import { MILEAGE } from '../../../src/config';
import {
  addOffTruck, addSwap, currentReadings, removeOffTruck, removeSwap,
  addReading, createMileageStore, mileageHistory, parseLog, parseMilesText, removeReading, seedLog, splitReading, type MileageLog,
} from '../../../src/loads/mileage';
import type { KeyValueStorage } from '../../../src/truck/state/truckStore';

const NJ = '100 TEST RD JERSEY CITY, NJ 07097';
const WI = '500 E SAMPLE AVE OAK CREEK, WI 53154';
const mk = (id: string, pickup: string | null, delivery: string | null, loaded: number | null, deadhead: number | null = null, total: number | null = null): Load => ({
  id, loadNo: id, broker: null, rate: 1000, weight: null, equipment: null, commodity: null,
  pickup: pickup === null ? null : { when: pickup, address: NJ, zip: null },
  delivery: delivery === null ? null : { when: delivery, address: WI, zip: null },
  miles: { deadhead, loaded, total },
});
const LOG: MileageLog = { start: { date: '2026-12-03', place: 'Allentown, PA' }, readings: [{ id: 'a', date: '2026-12-11', miles: 6246.9 }], swaps: [], offTruck: [] };

describe('seed', () => {
  it('starts at the Allentown pickup with the 12/11 reading', () => {
    const s = seedLog();
    expect(s.start).toEqual({ date: '2026-12-03', place: 'Allentown, PA' });
    expect(s.readings).toEqual([{ id: 'seed-2026-12-11', date: '2026-12-11', miles: 6246.9 }]);
  });
});

describe('splitReading', () => {
  const loads = [
    mk('before', '12-01-2026', '12-02-2026', 900, 50), // picked up before the rental: not counted
    mk('a', '12-04-2026 08:00', '12-05-2026', 800, 40),
    mk('b', '12/06/26', '12/08/26 @ 21:00', 1200, null),
    mk('c', '12-09-2026', '12-10-2026', null, 30, 650), // no loaded figure: the total is used
    mk('live', '12-11-2026', '12-12-2026', 700, 20), // delivered after the reading: in progress
    mk('later', '12-12-2026', '12-13-2026', 500), // picked up after the reading: ignored
    mk('undated', null, null, 400),
  ];
  const s = splitReading(LOG, LOG.readings[0]!, loads);
  it('counts loads picked up on/after the start and delivered by the reading', () => {
    expect(s.counted.map((c) => c.load.id)).toEqual(['a', 'b', 'c']);
    expect(s.loaded).toBe(2650);
    expect(s.other).toBeCloseTo(6246.9 - 2650, 6);
  });
  it('sums the deadhead the load board listed and lists loads still in progress', () => {
    expect(s.listedDeadhead).toBe(70);
    expect(s.inProgress.map((l) => l.id)).toEqual(['live']);
    expect(s.noMiles).toBe(0);
  });
  it('a load with no delivery date counts on its pickup date; one with no miles is flagged', () => {
    const t = splitReading(LOG, LOG.readings[0]!, [mk('x', '12-05-2026', null, null)]);
    expect(t.counted).toHaveLength(1);
    expect(t.noMiles).toBe(1);
    expect(t.listedDeadhead).toBeNull();
  });
});

describe('readings', () => {
  it('adds in date order, replaces the same date, refuses going backwards or before the start', () => {
    const one = addReading(LOG, { id: 'b', date: '2026-12-08', miles: 4000 });
    expect(one.ok && one.log.readings.map((r) => r.id)).toEqual(['b', 'a']);
    expect(addReading(LOG, { id: 'c', date: '2026-12-12', miles: 6000 }).ok).toBe(false);
    expect(addReading(LOG, { id: 'c', date: '2026-12-08', miles: 7000 }).ok).toBe(false);
    expect(addReading(LOG, { id: 'c', date: '2026-12-01', miles: 10 }).ok).toBe(false);
    const same = addReading(LOG, { id: 'd', date: '2026-12-11', miles: 6300 });
    expect(same.ok && same.log.readings).toEqual([{ id: 'd', date: '2026-12-11', miles: 6300 }]);
    expect(removeReading(LOG, 'a').readings).toEqual([]);
  });
  it('history is newest first with the change since the reading before', () => {
    const r = addReading(LOG, { id: 'b', date: '2026-12-06', miles: 2000 });
    if (!r.ok) throw new Error(r.error);
    const hist = mileageHistory(r.log, [mk('a', '12-04-2026', '12-05-2026', 800), mk('b', '12-07-2026', '12-09-2026', 1000)]);
    expect(hist.map((x) => x.reading.id)).toEqual(['a', 'b']);
    expect(hist[1]!.sincePrev).toBeNull();
    expect(hist[0]!.sincePrev?.loaded).toBe(1000);
    expect(hist[0]!.sincePrev?.driven).toBeCloseTo(4246.9, 6);
  });
  it('reads typed miles', () => {
    expect(parseMilesText('6,246.9')).toEqual({ ok: true, value: 6246.9 });
    expect(parseMilesText('6246.9 mi')).toEqual({ ok: true, value: 6246.9 });
    expect(parseMilesText('abc').ok).toBe(false);
    expect(parseMilesText('-5').ok).toBe(false);
    expect(parseMilesText(String(MILEAGE.maxMiles + 1)).ok).toBe(false);
  });
});

describe('store', () => {
  const mem = (): KeyValueStorage & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } };
  };
  it('starts from the seed, saves and reads back, drops bad readings', () => {
    const s = mem();
    const a = createMileageStore(s);
    expect(a.get()).toEqual(seedLog());
    a.set({ ...LOG, readings: [...LOG.readings, { id: 'x', date: 'nope', miles: 5 }] });
    expect(createMileageStore(s).get()).toEqual(LOG);
    s.data.set(MILEAGE.storageKey, '{bad');
    expect(createMileageStore(s).get()).toEqual(seedLog());
    expect(parseLog({ start: { date: '2026-12-03' }, readings: [{ id: 'z', date: '2026-12-04', miles: -1 }] }).readings).toEqual([]);
  });
});

describe('the dash correction', () => {
  const loads = [mk('a', '12-20-2026', '12-20-2026', 100)];
  const reading = { id: 'n', date: '2026-12-20', miles: 210.2 };
  it('a reading of the truck picked up Dec 19 counts in milepost miles; the typed one is kept', () => {
    const s = splitReading({ ...LOG, start: { date: '2026-12-19', place: 'X' } }, reading, loads);
    expect(s.driven).toBeCloseTo(212, 6);
    expect(s.other).toBeCloseTo(112, 6);
    expect(s.reading.miles).toBe(210.2);
  });
  it('a log of the truck before is as typed', () => {
    expect(splitReading(LOG, reading, loads).driven).toBe(210.2);
  });
});

describe('truck changes and times not in the truck', () => {
  const T = Date.parse('2026-12-19T18:00:00Z');
  it('a truck change starts the log again there; the readings before stay as the old truck\'s', () => {
    const r = addSwap(LOG, { id: 's1', ts: T, place: ' Las Vegas, NV ' }, '2026-12-19');
    if (!r.ok) throw new Error(r.error);
    expect(r.log.start).toEqual({ date: '2026-12-19', place: 'Las Vegas, NV', ts: T });
    expect(r.log.readings).toHaveLength(1);
    expect(currentReadings(r.log)).toEqual([]);
    // a reading of the new truck is not compared with the old truck's
    const a = addReading(r.log, { id: 'n', date: '2026-12-20', miles: 280 });
    expect(a.ok).toBe(true);
    if (a.ok) expect(currentReadings(a.log).map((x) => x.miles)).toEqual([280]);
    expect(removeSwap(r.log, 's1').swaps).toEqual([]);
  });
  it('an older truck change does not move the start', () => {
    const one = addSwap(LOG, { id: 's2', ts: T, place: 'B' }, '2026-12-19');
    if (!one.ok) throw new Error(one.error);
    const two = addSwap(one.log, { id: 's1', ts: T - 5 * 86_400_000, place: 'A' }, '2026-12-14');
    if (!two.ok) throw new Error(two.error);
    expect(two.log.start.place).toBe('B');
    expect(two.log.swaps.map((x) => x.id)).toEqual(['s1', 's2']);
  });
  it('a time not in the truck: in order, no overlap, the end after the start', () => {
    const o = { id: 'o1', fromTs: T - 10 * 3_600_000, toTs: T, note: 'Rental car to the new truck' };
    const r = addOffTruck(LOG, o, T);
    if (!r.ok) throw new Error(r.error);
    expect(r.log.offTruck).toEqual([o]);
    expect(addOffTruck(r.log, { ...o, id: 'o2', fromTs: T - 3_600_000, toTs: T + 3_600_000 }, T + 7_200_000)).toEqual({ ok: false, error: 'It overlaps another time not in the truck.' });
    expect(addOffTruck(r.log, { ...o, id: 'o3', toTs: o.fromTs }, T).ok).toBe(false);
    expect(removeOffTruck(r.log, 'o1').offTruck).toEqual([]);
  });
  it('reads both back from storage, dropping bad ones; a log without them reads as before', () => {
    const raw = { ...LOG, start: { ...LOG.start, ts: T }, swaps: [{ id: 's', ts: T, place: 'Las Vegas, NV' }, { id: 'x', ts: 'no' }], offTruck: [{ id: 'o', fromTs: 2, toTs: 1 }] };
    const p = parseLog(raw);
    expect(p.start.ts).toBe(T);
    expect(p.swaps).toEqual([{ id: 's', ts: T, place: 'Las Vegas, NV' }]);
    expect(p.offTruck).toEqual([]);
    expect(parseLog({ start: LOG.start, readings: LOG.readings })).toEqual(LOG);
  });
});
