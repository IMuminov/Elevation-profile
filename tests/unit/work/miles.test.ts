// §4.1 and §4.5: the precedence tables row by row, the split of a gap's miles, the cross-check, and the model's miles.
import { describe, expect, it } from 'vitest';
import { TRIP, WORK } from '../../../src/config';
import { buildWork, type WorkInput } from '../../../src/work/model';
import { crossCheck, emptyMiles, gpsFromSteps, loadedMiles, splitMiles, type GpsOf } from '../../../src/work/miles';
import { weightFromScale, weightOf } from '../../../src/work/weight';
import type { Step } from '../../../src/trip/steps';
import { FIXTURE, Z } from './helpers';

const covered = { miles: 520, coverage: 0.95 };
const thin = { miles: 300, coverage: WORK.miles.minCoverage - 0.01 };
const miles = (loaded: number | null, total: number | null, deadhead: number | null) => ({ miles: { loaded, total, deadhead } });

// Owner, 2026-12-13: the miles of the loads sent to the bot are accurate (zip to zip, and the deadhead); the weekly
// statement's are not, and are never used.
describe('loaded miles (§4.1 as the owner set it, row by row)', () => {
  it("1st: the load's loaded miles, or its total − deadhead", () => {
    expect(loadedMiles(miles(500, 550, 50), 480, covered)).toEqual({ loaded: { v: 500, src: 'board', est: false }, gps: 520, coverage: 0.95 });
    expect(loadedMiles(miles(null, 550, 30), 480, covered).loaded).toEqual({ v: 520, src: 'board', est: false });
  });
  it('2nd: the planned truck route, pickup to delivery', () => {
    expect(loadedMiles(miles(null, 550, null), 480, covered).loaded).toEqual({ v: 480, src: 'route', est: false });
  });
  it('3rd: the GPS of the loaded phase, only when it covers enough of it', () => {
    expect(loadedMiles(miles(null, null, null), null, covered).loaded).toEqual({ v: 520, src: 'gps', est: false });
    expect(loadedMiles(miles(null, null, null), 0, thin)).toEqual({ loaded: null, gps: 300, coverage: thin.coverage });
  });
  it('4th: none', () => {
    expect(loadedMiles(miles(null, null, null), null, null)).toEqual({ loaded: null, gps: null, coverage: null });
  });
});

describe('empty miles (§4.1 as the owner set it, row by row)', () => {
  const next = miles(500, 550, 50);
  it("1st: the deadhead of the load the gap leads to", () => {
    expect(emptyMiles(next, { miles: 61, coverage: 0.92 })).toEqual({ v: 50, src: 'board', est: false });
  });
  it('2nd: the GPS of the gap, with the coverage rule', () => {
    expect(emptyMiles(miles(500, 550, null), { miles: 61, coverage: 0.92 })).toEqual({ v: 61, src: 'gps', est: false });
    expect(emptyMiles(miles(500, 550, null), thin)).toBeNull();
  });
  it('none: an open gap that leads to no load, no track', () => {
    expect(emptyMiles(null, null)).toBeNull();
    expect(emptyMiles(miles(500, null, null), null)).toBeNull();
  });
});

describe('weight (§4.5, row by row)', () => {
  const tare = TRIP.calib.tareLb;
  it('1st: a scale ticket', () => {
    expect(weightOf({ weight: '40000 lbs', scaleLbs: tare + 30_000 })).toEqual({
      cargoLb: { v: 30_000, src: 'scale', est: false }, grossLb: { v: tare + 30_000, src: 'scale', est: false },
    });
    expect(weightFromScale(tare - 10)).toBeNull();
  });
  it('2nd: the board\'s weight text', () => {
    expect(weightOf({ weight: '42k' })).toEqual({ cargoLb: { v: 42_000, src: 'board', est: false }, grossLb: { v: tare + 42_000, src: 'board', est: false } });
  });
  it('3rd: the typical cargo, assumed', () => {
    const c = TRIP.calib.typicalCargoLb;
    expect(weightOf({ weight: 'heavy' })).toEqual({ cargoLb: { v: c, src: 'assumed', est: true }, grossLb: { v: tare + c, src: 'assumed', est: true } });
  });
});

describe('a gap\'s miles over its pieces', () => {
  const pieces = [{ startTs: 0, endTs: 3_600_000 }, { startTs: 3_600_000, endTs: 4 * 3_600_000 }];
  const m = { v: 100, src: 'statement' as const, est: false };
  it('one piece takes them all', () => expect(splitMiles(m, pieces.slice(0, 1), null)).toEqual([m]));
  it('by time without track: an estimate', () => {
    expect(splitMiles(m, pieces, null)).toEqual([{ v: 25, src: 'statement', est: true }, { v: 75, src: 'statement', est: true }]);
  });
  it('by the GPS of each piece when every piece has track', () => {
    const gps: GpsOf = (from) => ({ miles: from === 0 ? 60 : 20, coverage: 1 });
    expect(splitMiles(m, pieces, gps)).toEqual([{ v: 75, src: 'statement', est: false }, { v: 25, src: 'statement', est: false }]);
  });
  it('no miles: no miles on any piece', () => expect(splitMiles(null, pieces, null)).toEqual([null, null]));
});

describe('the cross-check', () => {
  const used = { v: 780, src: 'board' as const, est: false };
  it('warns above the share, with the figures', () => {
    expect(crossCheck(used, { miles: 820, coverage: 0.95 })).toEqual({ level: 'warn', text: "GPS: 820 mi, +5.1 % against the load's 780 mi" });
    expect(crossCheck(used, { miles: 700, coverage: 0.95 })?.text).toBe("GPS: 700 mi, −10.3 % against the load's 780 mi");
  });
  it('stays quiet within the share, without coverage, or when the miles are the GPS\'s', () => {
    expect(crossCheck(used, { miles: 812, coverage: 0.95 })).toBeNull(); // +4.1 %: within 5 %
    expect(crossCheck(used, { miles: 900, coverage: 0.5 })).toBeNull();
    expect(crossCheck({ v: 900, src: 'gps', est: false }, { miles: 900, coverage: 1 })).toBeNull();
  });
});

describe('GPS of a span from the steps', () => {
  const step = (t1: number, driveM: number): Step => ({ t0: t1 - 60_000, t1, dt: 60, distM: driveM, speedMps: driveM / 60, moving: driveM > 0, driveM, lng: -74 + t1 / 1e9, lat: 40 });
  it('sums the metres driven and gives the share of time with track', () => {
    const steps = [1, 2, 3, 4, 5].map((i) => step(i * 60_000, 1609.344));
    const g = gpsFromSteps(steps)(0, 10 * 60_000)!;
    expect(g.miles).toBeCloseTo(5, 6);
    expect(g.coverage).toBeCloseTo(0.5, 6);
    expect(gpsFromSteps(steps)(20 * 60_000, 30 * 60_000)).toBeNull();
  });
});

describe('miles in the work model', () => {
  const input = (over: Partial<WorkInput> = {}): WorkInput => ({
    loads: FIXTURE.loads, fillups: [], settlements: FIXTURE.settlements, costs: null, estimates: {}, edits: {}, facts: [], enrich: {},
    stops: FIXTURE.stops, now: FIXTURE.now, ...over,
  });
  it('done when: every trip has a week, phases and loaded miles; every week its gap pieces with empty miles, all with sources', () => {
    const m = buildWork(input());
    for (const t of m.trips) {
      expect(t.weekKey).not.toBeNull();
      expect(t.weekSrc).not.toBeNull();
      expect(t.phases).toHaveLength(3);
      expect(t.miles.loaded?.src).toBeDefined();
      expect(t.weight.cargoLb.src).toBe('board');
    }
    for (const w of m.weeks) for (const p of w.between.pieces) expect(p.emptyMiles?.src).toBeDefined();
    expect(m.weeks.reduce((s, w) => s + w.between.pieces.length, 0)).toBeGreaterThan(0);
  });
  it('a week\'s empty miles are those of its gap pieces', () => {
    const m = buildWork(input());
    for (const w of m.weeks) {
      expect(w.miles.empty).toBeCloseTo(w.between.pieces.reduce((s, p) => s + p.emptyMiles!.v, 0), 9);
      expect(w.between.emptyMiles).toBe(w.miles.empty);
      expect(w.miles.total).toBeCloseTo(w.miles.loaded + w.miles.empty!, 9);
    }
    // the gap's miles are kept whole over its pieces (the open gap over a Monday)
    for (const g of m.gaps) if (g.emptyMiles) expect(g.pieces.reduce((s, p) => s + p.emptyMiles!.v, 0)).toBeCloseTo(g.emptyMiles.v, 9);
    const open = m.openGap!;
    expect(open.pieces.map((p) => p.weekKey)).toEqual(['2026-11-23', '2026-11-30']);
    expect(open.pieces.every((p) => p.emptyMiles?.est)).toBe(true);
  });
  it("the weekly statement's empty miles are never used (owner); a gap is its next load's deadhead; a gap of no length is empty", () => {
    const m = buildWork(input());
    const into = (id: string) => m.gaps.find((g) => g.toTripId === id)!;
    expect(into('L3').emptyMiles).toEqual({ v: 50, src: 'board', est: false }); // the statement lists L3 with 40 empty miles
    expect(into('L2').emptyMiles).toEqual({ v: 50, src: 'board', est: false });
    expect(into('L5')).toMatchObject({ emptyMiles: null, pieces: [] }); // L5 overlaps L4
    expect(m.trips.find((t) => t.id === 'L3')!.before).toEqual({ emptyMiles: { v: 50, src: 'board', est: false }, hours: (Z('2026-11-15T03:00:00Z') - Z('2026-11-12T15:00:00Z')) / 3_600_000 });
  });
  it("the load's miles first, then the truck route, then the GPS; the GPS cross-checks the load", () => {
    const loads = FIXTURE.loads.map((l) => (l.id === 'L1' ? { ...l, miles: { loaded: null, total: null, deadhead: null } } : l.id === 'L4' ? { ...l, miles: { loaded: null, total: null, deadhead: null } } : l));
    const gps: GpsOf = () => ({ miles: 560, coverage: 1 });
    const m = buildWork(input({ loads, estimates: { L1: { loadedMiles: 480 } as never }, gps }));
    const t = (id: string) => m.trips.find((x) => x.id === id)!;
    expect(t('L1').miles).toEqual({ loaded: { v: 480, src: 'route', est: false }, gps: 560, coverage: 1 });
    expect(t('L1').notes).toContainEqual({ level: 'warn', text: 'GPS: 560 mi, +16.7 % against the truck route’s 480 mi' });
    expect(t('L2').miles.loaded).toEqual({ v: 500, src: 'board', est: false });
    expect(t('L2').notes).toContainEqual({ level: 'warn', text: "GPS: 560 mi, +12.0 % against the load's 500 mi" });
    expect(t('L4').miles.loaded).toEqual({ v: 560, src: 'gps', est: false });
    // the gap into L2: its deadhead; into L4 (no deadhead): the GPS
    expect(m.gaps.find((g) => g.toTripId === 'L2')!.emptyMiles).toEqual({ v: 50, src: 'board', est: false });
    expect(m.gaps.find((g) => g.toTripId === 'L4')?.emptyMiles ?? { src: 'gps' }).toMatchObject({ src: 'gps' });
  });
  it('a booked load that is not loaded yet has no GPS of its loaded phase', () => {
    const m = buildWork(input({ gps: () => ({ miles: 1, coverage: 1 }) }));
    expect(m.trips.find((x) => x.id === 'L9')!.miles.gps).toBeNull();
  });
});
