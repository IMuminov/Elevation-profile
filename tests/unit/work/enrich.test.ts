// Part 9: the trip enrichment. Tier `model` weighs the slices of a fill-up interval the track covers by the fuel
// model's gallons, and I2 still holds; a trip without raw days keeps tier `miles`; which trips and gaps need a record;
// a record from a model run; the stored copy read back; the open stretch scaled by the model. Everything made up.
import { describe, expect, it } from 'vitest';
import { WORK } from '../../../src/config';
import { build } from '../../../src/trip/modelTotals';
import type { SegmentModel, TripModelRun } from '../../../src/trip/tripModel';
import { emptyParts } from '../../../src/truck/simulation/drivenTrace';
import { enrichKey, enrichRecord, enrichTodo, modelTier, piecesBetween, recordFor, type EnrichRecord, type EnrichTodo } from '../../../src/work/enrich';
import { createEnrichStore, parseEnrich } from '../../../src/work/enrichStore';
import { allocate, milesTier, type FuelSpan } from '../../../src/work/fuelAlloc';
import type { FuelTimeline } from '../../../src/work/intervals';
import { buildWork, type WorkInput } from '../../../src/work/model';
import { trackOf } from '../../../src/work/trackTrip';
import { FIXTURE, FIXTURE_EDITS, FIXTURE_FACTS, FIXTURE_PLACES } from './helpers';

const H = 3_600_000;
const base = (): WorkInput => ({
  loads: FIXTURE.loads, fillups: FIXTURE.fillups, settlements: FIXTURE.settlements, costs: null, estimates: {}, edits: FIXTURE_EDITS,
  facts: FIXTURE_FACTS, places: FIXTURE_PLACES, enrich: {}, now: FIXTURE.now,
});
const RAW = FIXTURE_FACTS.map((f) => ({ deviceId: f.deviceId, date: f.date }));

/** A made-up record for a todo: 4 gal an hour in every slice (8 an hour on a trip), no stop idle. */
function fakeRecord(t: EnrichTodo, galPerH = t.kind === 'trip' ? 8 : 4): EnrichRecord {
  return {
    v: 1, kind: t.kind, loadId: t.loadId, fp: t.fp, madeAt: 1, fromTs: t.fromTs, toTs: t.toTs, idleGalPerH: 0.8,
    slices: piecesBetween(t.fromTs, t.toTs, t.cuts).map(([a, b]) => ({ fromTs: a, toTs: b, gal: ((b - a) / H) * galPerH, onS: 0 })),
    parts: t.kind === 'trip' ? { ...emptyParts(), baseline: 30, terrain: 6, wind: -2, idle: 4, total: 38 } : null,
    terrain: null, profile: null, weather: null,
  };
}

describe('which trips and gaps need a record', () => {
  const m = buildWork(base());
  const todo = enrichTodo({ model: m, facts: FIXTURE_FACTS, raw: RAW, records: {}, basis: 'b' });

  it('the closed trips and gaps on recorded days, newest first; none without raw copies', () => {
    expect(todo.map((t) => t.key)).toEqual(['trip:L6', 'gap:L6', 'trip:L5', 'gap:L5', 'trip:L4', 'gap:L4', 'trip:L3']);
    // a gap is keyed by the load it leads to; it is cut at the fill-ups and Mondays inside it
    const g = todo.find((t) => t.key === 'gap:L6')!;
    expect(g.cuts).toEqual(m.fillTs.filter((c) => c > g.fromTs && c < g.toTs));
    expect(enrichTodo({ model: m, facts: FIXTURE_FACTS, raw: [], records: {}, basis: 'b' })).toEqual([]);
    // a day without its raw copy leaves out what stands on it
    const l6 = todo.find((t) => t.key === 'trip:L6')!.days[0]!;
    const missing = RAW.filter((d) => d.date !== l6.date);
    expect(enrichTodo({ model: m, facts: FIXTURE_FACTS, raw: missing, records: {}, basis: 'b' }).map((t) => t.key)).not.toContain('trip:L6');
  });

  it('a record with the same fingerprint is not made again; another basis or another day row count makes it stale', () => {
    const records = Object.fromEntries(todo.map((t) => [t.key, fakeRecord(t)]));
    expect(enrichTodo({ model: m, facts: FIXTURE_FACTS, raw: RAW, records, basis: 'b' })).toEqual([]);
    expect(enrichTodo({ model: m, facts: FIXTURE_FACTS, raw: RAW, records, basis: 'c' })).toHaveLength(todo.length);
    const more = FIXTURE_FACTS.map((f, i) => (i === 0 ? { ...f, rows: f.rows + 10 } : f));
    expect(enrichTodo({ model: m, facts: more, raw: RAW, records, basis: 'b' }).length).toBeGreaterThan(0);
  });
});

describe('tier model in the fuel of the work model', () => {
  const plain = buildWork(base());
  const todo = enrichTodo({ model: plain, facts: FIXTURE_FACTS, raw: RAW, records: {}, basis: 'b' });
  const enrich = Object.fromEntries(todo.map((t) => [t.key, fakeRecord(t)]));
  const m = buildWork({ ...base(), enrich });
  const track = trackOf({ facts: FIXTURE_FACTS, places: FIXTURE_PLACES, fillups: FIXTURE.fillups })!;

  it('I2 with model weights: every closed interval is given out in full, gallons and dollars', () => {
    for (const k of m.intervals) {
      expect(Math.abs(k.slices.reduce((t, s) => t + s.gal, 0) - k.gal)).toBeLessThan(1e-6);
      expect(Math.abs(k.slices.reduce((t, s) => t + s.usd, 0) - k.usd)).toBeLessThan(1e-6);
    }
    const measured = [...m.trips.map((t) => t.fuel), ...m.gaps.flatMap((g) => g.pieces.map((p) => p.fuel))]
      .reduce((t, f) => t + (f.gal ?? 0) * f.measuredShare, 0);
    expect(measured).toBeCloseTo(m.intervals.filter((k) => k.slices.length).reduce((t, k) => t + k.gal, 0), 6);
  });

  it('the interval the track covers is weighed by the model; its slices get gallons in the model\'s proportion', () => {
    const k = m.intervals.find((x) => x.method === 'model')!;
    expect(k).toBeDefined();
    expect(k.id).toBe('F5>F6');
    expect(track.gps(m.fillTs[3]!, m.fillTs[4]!)!.coverage).toBeGreaterThanOrEqual(0.9);
    // trip slices weigh 8 gal/h, gap slices 4 gal/h, plus a little idle the stops' engine spans did not hold
    const l4 = m.trips.find((t) => t.id === 'L4')!;
    const s4 = k.slices.find((s) => s.spanId === 'L4')!;
    const gap = k.slices.find((s) => s.spanId.startsWith('gap:L4@'))!;
    const gapPiece = m.gaps.flatMap((g) => g.pieces).find((p) => `${p.gapId}@${p.startTs}` === gap.spanId)!;
    const w4 = ((l4.endTs! - l4.startTs!) / H) * 8, wg = ((gapPiece.endTs - gapPiece.startTs) / H) * 4;
    expect(Math.abs(s4.gal / gap.gal / (w4 / wg) - 1)).toBeLessThan(0.01);
    expect(l4.fuel.method).toBe('model');
  });

  it('a trip without raw days keeps tier miles; one inside an interval the track does not cover too', () => {
    expect(m.trips.find((t) => t.id === 'L1')!.fuel.method).toBe('miles');
    expect(m.trips.find((t) => t.id === 'L2')!.fuel.method).toBe('miles');
    expect(m.trips.find((t) => t.id === 'L3')!.fuel.method).toBe('miles');
    // without the records, nothing is weighed by the model
    expect(plain.intervals.some((k) => k.method === 'model')).toBe(false);
  });

  it('a slice with no record makes the whole interval fall to miles', () => {
    const less = { ...enrich };
    delete less[enrichKey('trip', 'L5')];
    expect(buildWork({ ...base(), enrich: less }).intervals.some((k) => k.method === 'model')).toBe(false);
  });

  it('the parts per cause are scaled to the trip\'s gallons; terrain and weather come from the record', () => {
    const l4 = m.trips.find((t) => t.id === 'L4')!;
    expect(l4.fuel.parts!.total).toBeCloseTo(l4.fuel.gal!, 6);
    expect(l4.fuel.parts!.terrain / l4.fuel.parts!.total).toBeCloseTo(6 / 38, 6);
    expect(m.trips.find((t) => t.id === 'L1')!.fuel.parts).toBeNull();
  });

  it('a record made for a span that has since moved is not used', () => {
    const r = enrich['trip:L4']!;
    expect(recordFor(enrich, 'trip:L4', r.fromTs, r.toTs)).toBe(r);
    expect(recordFor(enrich, 'trip:L4', r.fromTs + H, r.toTs)).toBeNull();
  });
});

describe('the model tier on its own', () => {
  const rec: EnrichRecord = {
    v: 1, kind: 'trip', loadId: 'A', fp: 'x', madeAt: 0, fromTs: 0, toTs: 10 * H, idleGalPerH: 1,
    slices: [{ fromTs: 0, toTs: 4 * H, gal: 20, onS: 1800 }, { fromTs: 4 * H, toTs: 10 * H, gal: 40, onS: 0 }],
    parts: null, terrain: null, profile: null, weather: null,
  };
  const tier = modelTier(new Map([['A', rec]]), () => ({ miles: 100, coverage: 1 }));
  it('a slice is the record\'s slices inside it, plus its idle beyond the stop idle the model counted', () => {
    expect(tier.weigh({ spanId: 'A', startTs: 0, endTs: 4 * H, miles: 1, idleS: 3600 })).toBeCloseTo(20 + 0.5, 9);
    expect(tier.weigh({ spanId: 'A', startTs: 0, endTs: 10 * H, miles: 1, idleS: 0 })).toBeCloseTo(60, 9);
    // a slice the record's slices do not tile, or another span: cannot be weighed
    expect(tier.weigh({ spanId: 'A', startTs: 0, endTs: 5 * H, miles: 1, idleS: 0 })).toBeNull();
    expect(tier.weigh({ spanId: 'B', startTs: 0, endTs: 4 * H, miles: 1, idleS: 0 })).toBeNull();
  });
  it('only for an interval the track covers', () => {
    expect(tier.accepts!({ fromTs: 0, toTs: H })).toBe(true);
    expect(modelTier(new Map(), () => ({ miles: 1, coverage: 0.5 })).accepts!({ fromTs: 0, toTs: H })).toBe(false);
    expect(modelTier(new Map(), null).accepts!({ fromTs: 0, toTs: H })).toBe(false);
  });
  it('the open stretch: the model\'s gallons × the scale of the newest model-tier interval', () => {
    // closed interval [0, 10 h): 120 gal measured against 60 modelled → scale 2; then A2 runs in the open stretch
    const rec2: EnrichRecord = { ...rec, loadId: 'A2', fromTs: 10 * H, toTs: 12 * H, slices: [{ fromTs: 10 * H, toTs: 12 * H, gal: 7, onS: 0 }] };
    const timeline = {
      closed: [{ id: 'f1>f2', fromTs: 0, toTs: 10 * H, gal: 120, usd: 480, fillupIds: ['f2'], src: { milesOdometer: null, engineMinutes: null } }],
      before: null, open: { fromTs: 10 * H, toTs: null, pricePerGal: 4, kind: 'pending' },
    } as unknown as FuelTimeline;
    const spans: FuelSpan[] = [
      { id: 'A', startTs: 0, endTs: 10 * H, miles: 600, milesFromTs: 0, milesToTs: 10 * H },
      { id: 'A2', startTs: 10 * H, endTs: 12 * H, miles: 100, milesFromTs: 10 * H, milesToTs: 12 * H },
    ];
    const plan = { mpg: 6, idleGalPerH: 1, runMph: 55 };
    const t = modelTier(new Map([['A', rec], ['A2', rec2]]), () => ({ miles: 1, coverage: 1 }));
    const r = allocate(timeline, spans, plan, [t, milesTier(plan)], null, null);
    expect(r.intervals[0]!.scale).toBeCloseTo(2, 9);
    expect(r.spans.get('A2')!.fuel.pendingGal).toBeCloseTo(14, 9);
    expect(r.spans.get('A2')!.fuel.pendingUsd).toBeCloseTo(56, 9);
    // without the model: miles ÷ planning MPG
    expect(allocate(timeline, spans, plan, [milesTier(plan)], null, null).spans.get('A2')!.fuel.pendingGal).toBeCloseTo(100 / 6, 9);
  });
});

describe('a record from a model run', () => {
  const seg = (startTs: number, endTs: number, total: number): SegmentModel => ({
    startTs, endTs, mode: 'cruise', distanceM: 1000, movingS: (endTs - startTs) / 1000, noWeather: true,
    parts: { ...emptyParts(), baseline: total * 0.8, terrain: total * 0.2, total }, work: {} as SegmentModel['work'], massKind: 'loaded', gradeTotalM: 0, gradeMissingM: 0,
  });
  const run: TripModelRun = { segments: [seg(0, H, 5), seg(2 * H, 3 * H, 7), seg(5 * H, 6 * H, 3)], gradeGapShare: 0, idleGalPerH: 0.8, capMph: 65, basis: 'b' };
  const stop = { startTs: H, endTs: 2 * H, lng: 0, lat: 0, kind: 'rest' as const, engine: 'on' as const, engineSource: 'heuristic' as const, engineSpans: [{ startTs: H, endTs: 2 * H, state: 'on' as const }], onS: 3600, offS: 0, unknownS: 0 };
  const todo: EnrichTodo = { kind: 'trip', loadId: 'T', key: 'trip:T', fromTs: 0, toTs: 6 * H, loaded: [0, 6 * H], grossLb: 60_000, cuts: [4 * H], days: [], fp: 'f' };
  const r = enrichRecord({ todo, run, stops: [stop], segments: [], wx: null, now: 9 });

  it('slices cut at the fill-ups; their gallons add up to the model\'s over the trip, stop idle included', () => {
    expect(r.slices.map((s) => [s.fromTs, s.toTs])).toEqual([[0, 4 * H], [4 * H, 6 * H]]);
    expect(r.slices[0]!.gal).toBeCloseTo(5 + 7 + 0.8, 9);
    expect(r.slices[0]!.onS).toBe(3600);
    expect(r.slices[1]!.gal).toBeCloseTo(3, 9);
    expect(r.slices.reduce((t, s) => t + s.gal, 0)).toBeCloseTo(build('t', '', 0, 6 * H, run, [stop]).parts.total, 9);
    expect(r.parts!.total).toBeCloseTo(15.8, 9);
    expect(r).toMatchObject({ v: 1, kind: 'trip', loadId: 'T', fp: 'f', madeAt: 9, terrain: null, weather: null });
  });

  it('stored and read back the same (an unknown elevation stays unknown); a bad record is dropped', () => {
    const withProfile = { ...r, profile: { d: [0, 100], e: [10, NaN], g: [NaN, 1] } };
    const back = parseEnrich(JSON.parse(JSON.stringify(withProfile)))!;
    expect(back.slices).toEqual(r.slices);
    expect(back.parts).toEqual(r.parts);
    expect(back.profile!.e[1]).toBeNaN();
    expect(parseEnrich({ ...r, v: 2 })).toBeNull();
    expect(parseEnrich({ ...r, slices: [{ fromTs: 0, toTs: 1, gal: -1, onS: 0 }] })).toBeNull();
    expect(parseEnrich({ ...r, terrain: { src: 'gps', climbM: 1 } })).toBeNull();
  });

  it('the store keeps records between visits and the newest ones only', () => {
    const mem = new Map<string, string>();
    const kv = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); } };
    const s = createEnrichStore(kv, 'k');
    let calls = 0;
    s.subscribe(() => { calls++; });
    for (let i = 0; i < WORK.enrich.maxRecords + 3; i++) s.put(`trip:${i}`, { ...r, loadId: String(i), madeAt: i });
    expect(calls).toBe(WORK.enrich.maxRecords + 3);
    const again = createEnrichStore(kv, 'k').all();
    expect(Object.keys(again)).toHaveLength(WORK.enrich.maxRecords);
    expect(again['trip:0']).toBeUndefined();
    expect(again[`trip:${WORK.enrich.maxRecords + 2}`]!.slices).toEqual(r.slices);
  });
});
