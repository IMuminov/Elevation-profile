import { describe, expect, it } from 'vitest';
import { corridorCells, directionalOverlap } from '../../../src/history/derive';
import { selectBehavior } from '../../../src/history/behavior';
import { pairedMetrics, validateInterval, type ForecastSlice } from '../../../src/history/validation';
import type { HistoryTrip } from '../../../src/history/types';
import type { FillupInterval } from '../../../src/trip/intervals';

const cutoffTs = Date.UTC(2026, 11, 15);
const lanes = corridorCells([
  [-100, 40],
  [-99.99, 40],
  [-99.98, 40],
]);
const trip = (id: string, endTs: number): HistoryTrip => ({
  id,
  endTs,
  startTs: endTs - 3600_000,
  vehicleId: 'truck1',
  trailerId: 'dry',
  sourceRevision: '1',
  trackRef: id,
  distanceM: 100_000,
  massKg: 25_000,
  massSource: 'recorded',
  time: { movingS: 3600, stoppedS: 0, idleS: 0, offS: 0, unknownS: 0, unrecordedS: 0 },
  terrain: null,
  recordedGal: null,
  lanes,
  segments: [
    {
      tripId: id,
      startTs: endTs - 3600_000,
      endTs,
      mode: 'cruise',
      distanceM: 100_000,
      movingS: 3600,
      meanMps: 100_000 / 3600,
      accelerationJPerKg: null,
    },
  ],
});

describe('shadow history', () => {
  it('requires independent prior trips and comparable directional overlap', () => {
    const prior = [
      trip('a', cutoffTs - 100_000),
      trip('b', cutoffTs - 200_000),
      trip('c', cutoffTs - 300_000),
    ];
    const context = { cutoffTs, lanes, massKg: 25_000, vehicleId: 'truck1', trailerId: 'dry' };
    expect(selectBehavior([...prior, trip('future', cutoffTs + 1)], context)).toMatchObject({
      source: 'lane',
      tripCount: 3,
    });
    expect(selectBehavior([prior[0]!, prior[0]!, prior[0]!], context).source).toBe('default');
    const reverse = corridorCells([
      [-99.98, 40],
      [-99.99, 40],
      [-100, 40],
    ]);
    const parallel = corridorCells([
      [-100, 40.0015],
      [-99.99, 40.0015],
      [-99.98, 40.0015],
    ]);
    expect(directionalOverlap(lanes, reverse)).toBe(0);
    expect(directionalOverlap(lanes, parallel)).toBe(0);
    expect(selectBehavior(prior, { ...context, lanes: parallel }).source).toBe('general');
    expect(selectBehavior(prior, { ...context, lanes: reverse }).source).toBe('general');
    expect(selectBehavior(prior, { ...context, vehicleId: 'truck2' }).source).toBe('default');
  });
});

const interval: FillupInterval = {
  fromFillupId: 'A',
  toFillupId: 'C',
  fromTs: 0,
  toTs: 30,
  gallonsMeasured: 100,
  milesOdometer: 700,
  milesGps: 700,
  coverage: 1,
  mpg: 7,
  mpgSource: 'odometer',
  engineMinutes: null,
  partialIds: ['B'],
  flags: [],
  usable: true,
  gallonsModelled: null,
};
const slice = (fromTs: number, toTs: number, gal: number): ForecastSlice => ({
  fromTs,
  toTs,
  knownAtTs: -1,
  genericGal: gal,
  personalizedGal: gal,
  aligned: true,
});
describe('prospective paired scoring', () => {
  it('counts the entire pump interval and withholds scores for missing or overlapping gaps', () => {
    const slices = [slice(0, 10, 42), slice(10, 20, 8), slice(20, 30, 54)];
    const score = validateInterval(interval, slices);
    expect(score.genericGal).toBe(104);
    expect(pairedMetrics([score])).toMatchObject({
      count: 1,
      generic: { wape: 4, bias: 4, within5: 1 },
      promoted: false,
    });
    expect(validateInterval(interval, [slices[0]!, slices[2]!]).genericGal).toBeNull();
    expect(validateInterval(interval, [...slices, slices[0]!]).genericGal).toBeNull();
    expect(
      validateInterval(interval, [{ ...slices[0]!, knownAtTs: 1 }, ...slices.slice(1)]).genericGal,
    ).toBeNull();
  });
});
