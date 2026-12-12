import { describe, expect, it } from 'vitest';
import { causeRows } from '../../../src/trip/causeBars';
import type { Waterfall } from '../../../src/trip/modelTotals';

const wf = (price: number | null): Waterfall => ({
  id: 'w', title: 'Day', fromTs: 0, toTs: 1, idleUnknownGal: 0, distanceM: 1, measured: null, vsMeasured: null, noWeatherShare: 0, calib: null,
  price: price === null ? null : { perGal: price, label: 'x' },
  parts: { baseline: 30, terrain: 3.24, wind: -1.62, idle: 0.71, speed: 0, stopGo: 0.48, total: 32.81 },
});

describe('causeRows (G6)', () => {
  it('leaves the baseline out; each cause is signed, rounded with the table, printed with its sign', () => {
    const r = causeRows(wf(null));
    expect(r.map((x) => x.id)).toEqual(['terrain', 'wind', 'idle', 'speed', 'stopGo']);
    expect(r.map((x) => x.value)).toEqual([3.2, -1.6, 0.7, 0, 0.5]);
    expect(r.map((x) => x.end)).toEqual(['+3.2 gal', '−1.6 gal', '+0.7 gal', '0.0 gal', '+0.5 gal']);
    expect(r[0]!.sub).toBeUndefined();
  });
  it('with a price each row says its dollars', () => {
    const r = causeRows(wf(4));
    expect(r[0]!.sub).toBe('+$12.96');
    expect(r[1]!.sub).toBe('−$6.48');
  });
});
