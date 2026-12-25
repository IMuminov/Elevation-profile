// Predictions, the idle they add and the report card: made-up loads.
import { describe, expect, it } from 'vitest';
import { arrivalS, estimate, marginFor, rangeFor, setAside, type PastMargin, type Scored } from '../../../src/driver/arrival';
import { thinCruise } from '../../../src/driver/backtest';
import { idlePlan } from '../../../src/driver/fuelPlan';
import { labelLoad } from '../../../src/driver/loadBand';
import { predictLoad, type PredictInput } from '../../../src/driver/predict';
import { plannedRoute, roadStops, usualMovingS } from '../../../src/driver/route';
import { computeDriving } from '../../../src/driver/view';
import { H, LIMITS, load, loadStop, row, speed, T0, trip } from './kit';
import { habits, history, RATE } from './made';

const margins = (band: PastMargin['band'], marginS: number, n = 3): PastMargin[] => Array.from({ length: n }, () => ({ band, marginS, w: 1 }));
const scored = (errorS: Scored['errorS'], n: number, band: Scored['band'] = 'tight'): Scored[] => Array.from({ length: n }, () => ({ band, errorS }));
const paced = () => {
  const h = habits();
  h.pace = [{ miles: 100, loads: 3, usualS: 9000, averageS: 9000, pushingS: 7200, pushingEstimated: false, fastestS: 7000, fastS: 7000 }];
  return h;
};
const route = { facilityM: 0, urbanM: 0, openM: 160_934.4, gradeM: null };

describe('earliest arrival', () => {
  const base = { habits: paced(), rate: RATE, band: 'tight' as const, distanceM: 160_934.4, route, heavy: null, past: [] };
  it('blends equally, then by how close each has been', () => {
    const e = estimate(base);
    expect(e.paceS).toBeCloseTo(7200);
    expect(e.buildUpS).toBeCloseTo((160_934.4 / 20) * 1.1);
    expect(e.earliestS).toBeCloseTo((e.paceS! + e.buildUpS!) / 2);
    const w = estimate({ ...base, past: scored({ pace: 600, buildUp: 1200 }, 3) });
    expect(w.earliestS).toBeCloseTo((4 * w.paceS! + w.buildUpS!) / 5);
  });
  it('leans against past error, never by more than a tenth', () => {
    const plain = estimate(base).earliestS!;
    expect(estimate({ ...base, past: scored({ arrival: 800 }, 5) }).earliestS).toBeCloseTo(plain - 400);
    expect(estimate({ ...base, past: scored({ arrival: 99_999 }, 50) }).earliestS).toBeCloseTo(plain * 0.9);
    expect(estimate({ ...base, band: 'open', past: scored({ arrival: 800 }, 5, 'open') }).leanS).toBe(0);
  });
  it('sets a way aside and brings it back', () => {
    const bad = scored({ plain: 1000, pace: 2000 }, 5);
    expect(setAside(bad, 'pace')).toBe(true);
    expect(estimate({ ...base, past: bad }).method).toBe('buildUp');
    expect(setAside([...bad, ...scored({ plain: 1000, pace: 0 }, 9)], 'pace')).toBe(false);
  });
  it('refuses a build-up longer than any rest-free drive while rests are not learned', () => {
    const h = habits();
    h.rests.longestRestFreeS = 3600;
    expect(roadStops(7200, h, RATE)).toBeNull();
    expect(estimate({ ...base, habits: h }).buildUpS).toBeNull();
    h.rests = { ...h.rests, driveBeforeS: 3600, lengthS: 1000 };
    expect(roadStops(3 * 3600, h, RATE)).toMatchObject({ restCount: 2, restS: 2000 });
  });
  it('times a planned route by context and grade', () => {
    const r = plannedRoute([[-95, 39], [-94, 39]], { d: [0, 43_000, 86_000], e: [0, 0, 0], g: [0, 0, 0] }, { pins: [[-95, 39]] });
    expect(r.facilityM).toBeGreaterThan(15_000);
    expect(r.gradeM!.reduce((a, x) => a + x, 0)).toBeCloseTo(r.openM);
    expect(usualMovingS(r, habits().speed, null)).toBeCloseTo((r.facilityM + r.openM) / 20);
  });
});

describe('arrival by tightness', () => {
  it('drives through when tight, waits to the usual margin when not', () => {
    expect(arrivalS(1000, 'veryTight', 9000, margins('veryTight', 500)).arrivalS).toBe(1000);
    expect(arrivalS(1000, 'open', 9000, margins('open', 500)).arrivalS).toBe(8500);
    expect(arrivalS(1000, 'open', 9000, []).arrivalS).toBeNull();
    expect(marginFor('normal', margins('open', 7))).toMatchObject({ from: 'open' });
    expect(marginFor('open', margins('relaxed', 7))).toMatchObject({ from: 'relaxed' });
  });
  it('gives a range from five loads on', () => {
    expect(rangeFor('tight', scored({ arrival: 60 }, 4))).toBeNull();
    expect(rangeFor('tight', scored({ arrival: 60 }, 5))).toEqual([-60, -60]);
  });
});

describe('a load ahead', () => {
  const now = Date.parse('2026-03-02T00:00:00Z');
  const ahead = (delivery: string, past: PastMargin[] = []): PredictInput => {
    const t = trip({ load: load({ pickup: loadStop('03/02/2026 08:00'), delivery: loadStop(delivery), miles: { deadhead: null, loaded: 100, total: null } }) });
    return {
      trip: t, label: labelLoad({ trip: t, usualServiceS: 3600, drivenM: null, now }, LIMITS), habits: paced(), rate: RATE, past: [], margins: past,
      route, drivenM: null, weather: 'mild', idleGalPerH: 1, now, units: 'imperial',
    };
  };
  it('drives through a very tight load', () => {
    const p = predictLoad(ahead('03/02/2026 10:10'));
    expect(p.label!.band).toBe('veryTight');
    expect(p.shipper.leaveTs).toBe(Date.parse('2026-03-02T15:00:00Z'));
    expect(p.arrivalTs).toBe(p.earliestTs);
    expect(p.text).toContain('driving through, quick stops only');
  });
  it('lands an open load at the target less the margin, and the waiting idles', () => {
    const i = ahead('03/04/2026 08:00', margins('open', 3600));
    i.habits.idle.cells = { truckStop: { mild: { measuredS: 10_000, onS: 5000 } } };
    const p = predictLoad(i);
    expect(p.label!.band).toBe('open');
    expect(p.arrivalTs).toBe(Date.parse('2026-03-04T13:00:00Z'));
    const wait = (p.arrivalTs! - p.earliestTs!) / 1000;
    const stop = p.idle!.places.find((x) => x.place === 'truckStop')!;
    expect(stop.stoppedS).toBeCloseTo(wait + p.road!.stops!.truckS);
    expect(p.idle!.gallons).toBeCloseTo((p.idle!.idleS / 3600) * 1);
    expect(p.freeAtTs).toBe(Date.parse('2026-03-04T14:30:00Z'));
  });
  it('shows both times with no margin learned', () => {
    const p = predictLoad(ahead('03/04/2026 08:00'));
    expect(p.arrivalTs).toBeNull();
    expect(p.text).toMatch(/^Earliest .*The window opens /);
  });
  it('lists stopped hours whose share is not learned', () => {
    expect(idlePlan({ receiver: 3600, quick: 100 }, habits().idle, 'cold', 2)).toMatchObject({ complete: false, idleS: 100, stoppedS: 3700 });
  });
});

describe('the report card', () => {
  it('never lets a load see later data', async () => {
    const run = (over: Parameters<typeof history>[1]) => computeDriving({ ...history(8, over), cruiseSettingMps: 60 * 0.44704, yieldFn: async () => {} });
    const a = await run(null), b = await run({ index: 6, mph: 30 });
    expect(a.reportCard.predictions).toHaveLength(8);
    const first = (v: typeof a) => v.reportCard.predictions.slice(0, 7).map((p) => p.predictedArrivalTs);
    expect(first(a)).toEqual(first(b));
    expect(a.reportCard.predictions[0]!.predictedArrivalTs).toBeNull();
    expect(a.reportCard.overall.plain.loads).toBe(8);
    expect(a.reportCard.overall.plain.offByS).toBeCloseTo(0, -2);
    expect(b.reportCard.predictions[7]!.predictedArrivalTs).not.toBeNull();
  });
  it('keeps the cruising figure when it sums the minutes', () => {
    const r = row('a', { speed: speed({ cruise: [{ v: 26.01, movingS: 60 }, { v: 25.99, movingS: 60 }] }), legStartTs: T0, endTs: T0 + H });
    expect(thinCruise([r])[0]!.speed.cruise).toEqual([{ v: 26, movingS: 120 }]);
  });
});
