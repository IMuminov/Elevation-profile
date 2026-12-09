import { describe, expect, it } from 'vitest';
import { defaultProfile } from '../../../src/truck/physics/profile';
import { evaluateFuel } from '../../../src/truck/physics/fuelModel';
import { initialLiveState, updateLive, type LiveFilterState, type LiveResult, type LiveSample } from '../../../src/truck/live/livePrediction';
import { newTrip, parseTrip, reduceTrip, summarizeTrip, type TripEvent, type TripState } from '../../../src/truck/live/tripTracker';
import { BoundedCache, createTruckStore, type KeyValueStorage } from '../../../src/truck/state/truckStore';
import { fuelGradeAt } from '../../../src/truck/live/liveController';
import { buildTruckTerrain } from '../../../src/truck/terrain';

const profile = defaultProfile();
const T0 = 1_700_000_000_000;

function sample(tSec: number, over: Partial<LiveSample> = {}): LiveSample {
  return {
    timestampMs: T0 + tSec * 1000,
    nowMs: T0 + tSec * 1000 + 200,
    speedMps: 31,
    distanceAlongM: tSec * 31,
    accuracyM: 5,
    gradeFraction: 0,
    ...over,
  };
}

function run(samples: LiveSample[]): { state: LiveFilterState; results: LiveResult[] } {
  let state = initialLiveState();
  const results: LiveResult[] = [];
  for (const s of samples) {
    const r = updateLive(state, s, profile);
    state = r.state;
    results.push(r.result);
  }
  return { state, results };
}

const noBadNumbers = (o: object): void => {
  for (const v of Object.values(o)) if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true);
};

const ev = (tSec: number, gph: number | null, speed = 30, dist: number | null = null): TripEvent => ({
  type: 'sample',
  tsMs: T0 + tSec * 1000,
  fuelGalPerH: gph,
  speedMps: speed,
  distanceAlongM: dist,
});
const fold = (events: TripEvent[], start: TripState = newTrip('t1', T0)): TripState => events.reduce(reduceTrip, start);

describe('live prediction', () => {
  it('steady speed on flat: finite positive fuel, zero acceleration, matches evaluateFuel', () => {
    const { results } = run([0, 1, 2, 3, 4, 5].map((t) => sample(t)));
    const last = results[5]!;
    expect(last.accepted).toBe(true);
    expect(last.quality).toBe('good');
    expect(Math.abs(last.accelMps2!)).toBeLessThan(1e-9);
    const direct = evaluateFuel(profile, { speedMps: 31, gradeFraction: 0, accelMps2: 0 });
    expect(last.fuelGalPerH).toBeCloseTo(direct.fuelGalPerH!, 6);
    for (const r of results) noBadNumbers(r);
  });

  it('acceleration comes from filtered speed over real (irregular) elapsed time', () => {
    const times = [0, 1, 2.5, 3, 5, 5.5];
    const { results } = run(times.map((t, i) => sample(t, { speedMps: 20 + i * 2, distanceAlongM: t * 22 })));
    for (const r of results) {
      expect(Math.abs(r.accelMps2!)).toBeLessThanOrEqual(3);
      noBadNumbers(r);
    }
    expect(results[5]!.accelMps2!).toBeGreaterThan(0);
    // Same speed series, 10x slower clock: smaller acceleration.
    const slow = run([0, 10, 20].map((t, i) => sample(t, { speedMps: 20 + i * 2, distanceAlongM: t * 22 })));
    expect(slow.results[2]!.accelMps2!).toBeLessThan(results[5]!.accelMps2!);
  });

  it('rejects duplicate, out-of-order, stale and inaccurate fixes without changing state', () => {
    const base = run([sample(0), sample(1)]);
    for (const [s, reason] of [
      [sample(1), 'duplicate'],
      [sample(0.5), 'outOfOrder'],
      [sample(2, { nowMs: T0 + 2000 + 60_000 }), 'stale'],
      [sample(2, { accuracyM: 500 }), 'inaccurate'],
      [sample(2, { speedMps: null }), 'noSpeed'],
      [sample(2, { speedMps: -3 }), 'badSpeed'],
      [sample(2, { speedMps: Number.NaN }), 'badSpeed'],
      [sample(2, { offRoute: true }), 'offRoute'],
      [sample(2, { distanceAlongM: 0 }), 'backward'],
    ] as const) {
      const r = updateLive(base.state, s, profile);
      expect(r.result.accepted).toBe(false);
      expect(r.result.reason).toBe(reason);
      expect(r.result.fuelGalPerH).toBeNull();
      expect(r.state).toBe(base.state);
    }
  });

  it('map-matching jump restarts history instead of producing a huge acceleration', () => {
    const { results } = run([sample(0), sample(1), sample(2, { distanceAlongM: 5000 }), sample(3, { distanceAlongM: 5031 })]);
    expect(results[2]!.accepted).toBe(true);
    expect(results[2]!.restarted).toBe(true);
    expect(results[2]!.quality).toBe('low');
    expect(results[2]!.accelMps2).toBe(0);
    expect(results[3]!.quality).toBe('good');
  });

  it('a GPS gap longer than maxGap restarts the filter', () => {
    const { results } = run([sample(0, { speedMps: 10 }), sample(1, { speedMps: 10 }), sample(60, { speedMps: 30, distanceAlongM: 60 * 20 })]);
    expect(results[2]!.restarted).toBe(true);
    expect(results[2]!.accelMps2).toBe(0);
  });

  it('missing grade gives no estimate (never treated as flat)', () => {
    const { results } = run([sample(0), sample(1, { gradeFraction: null }), sample(2, { gradeFraction: Number.NaN })]);
    expect(results[1]!.fuelGalPerH).toBeNull();
    expect(results[1]!.quality).toBe('unavailable');
    expect(results[2]!.fuelGalPerH).toBeNull();
  });

  it('idle: stopped gives idle fuel, no MPG', () => {
    const { results } = run([sample(0, { speedMps: 0, distanceAlongM: 0 }), sample(1, { speedMps: 0, distanceAlongM: 0 })]);
    expect(results[1]!.state).toBe('idle');
    expect(results[1]!.fuelGalPerH).toBeCloseTo(profile.idleFuelGalPerH, 9);
    expect(results[1]!.mpg).toBeNull();
  });

  it('coasting downhill burns idle fuel (cutoff only when engaged is known)', () => {
    const { results } = run([0, 1, 2, 3].map((t) => sample(t, { gradeFraction: -0.04 })));
    const r = results[3]!;
    expect(['coasting', 'brakingRequired']).toContain(r.state);
    expect(r.fuelGalPerH).toBeGreaterThanOrEqual(0);
    noBadNumbers(r);
  });

  it('steep uphill uses more fuel than flat', () => {
    const flat = run([0, 1, 2].map((t) => sample(t))).results[2]!;
    const up = run([0, 1, 2].map((t) => sample(t, { gradeFraction: 0.04 }))).results[2]!;
    expect(up.fuelGalPerH!).toBeGreaterThan(flat.fuelGalPerH!);
  });
});

describe('trip tracker', () => {
  it('integrates fuel RATE with the trapezoid rule over irregular timestamps', () => {
    // rate ramps 10 -> 20 gal/h over 1.5 s then holds 20 for 3.5 s
    const t = fold([ev(0, 10), ev(1.5, 20), ev(5, 20)]);
    const expected = ((0.5 * (10 + 20) * 1.5) + 20 * 3.5) / 3600;
    expect(t.fuelGal).toBeCloseTo(expected, 12);
    expect(t.coveredS).toBeCloseTo(5, 9);
  });

  it('trip MPG = total distance / total fuel (not an average of MPG)', () => {
    // 100 s at 30 m/s with 4 gal/h, then 100 s at 30 m/s with 12 gal/h
    const events: TripEvent[] = [];
    for (let s = 0; s <= 100; s += 1) events.push(ev(s, 4, 30, s * 30));
    for (let s = 101; s <= 200; s += 1) events.push(ev(s, 12, 30, s * 30));
    const sum = summarizeTrip(fold(events));
    const miles = (200 * 30) / 1609.344;
    // fuel is about 100*4/3600 + 100*12/3600 (plus one trapezoid step between the two rates)
    expect(sum.tripMpg).toBeCloseTo(miles / sum.fuelGal, 9);
    expect(sum.tripMpg!).toBeLessThan(0.5 * (30 * 3600 / 1609.344 / 4 + 30 * 3600 / 1609.344 / 12));
    expect(sum.coverage).toBe(1);
    expect(sum.partial).toBe(false);
  });

  it('a duplicate or replayed timestamp is never double-counted', () => {
    const once = fold([ev(0, 10, 30, 0), ev(1, 10, 30, 30), ev(2, 10, 30, 60)]);
    const twice = fold([ev(0, 10, 30, 0), ev(1, 10, 30, 30), ev(1, 10, 30, 30), ev(2, 10, 30, 60), ev(2, 10, 30, 60), ev(0, 10, 30, 0)]);
    expect(twice).toEqual(once);
  });

  it('GPS gap: no invented fuel, coverage reduced, integration resumes after', () => {
    const t = fold([ev(0, 10, 30, 0), ev(1, 10, 30, 30), ev(61, 10, 30, 1830), ev(62, 10, 30, 1860)]);
    const perSec = 10 / 3600;
    expect(t.fuelGal).toBeCloseTo(2 * perSec, 12); // 0->1 and 61->62 only
    expect(t.gapS).toBeCloseTo(60, 9);
    const sum = summarizeTrip(t);
    expect(sum.coverage!).toBeCloseTo(2 / 62, 9);
    expect(sum.partial).toBe(true);
    expect(t.distanceM).toBeCloseTo(60, 6);
  });

  it('rejected (null) fixes are bridged when short and counted as gap when long', () => {
    const short = fold([ev(0, 10), ev(1, null), ev(2, 10)]);
    expect(short.coveredS).toBeCloseTo(2, 9);
    expect(short.gapS).toBe(0);
    const long = fold([ev(0, 10), ev(1, null), ev(30, 10)]);
    expect(long.gapS).toBeCloseTo(30, 9);
    expect(long.fuelGal).toBe(0);
  });

  it('background / resume: suspended time is a gap, no fuel, totals preserved', () => {
    const before = fold([ev(0, 10, 30, 0), ev(1, 10, 30, 30)]);
    // suspension shorter than maxGap still must not be integrated
    const t = fold(
      [{ type: 'suspend', tsMs: T0 + 1500 }, { type: 'resume', tsMs: T0 + 4000 }, ev(5, 10, 30, 150), ev(6, 10, 30, 180)],
      before,
    );
    expect(t.fuelGal).toBeCloseTo((10 * 2) / 3600, 12);
    expect(t.gapS).toBeCloseTo(4, 9);
    expect(t.tripId).toBe(before.tripId);
  });

  it('reroute keeps accumulated totals and does not use the old distance baseline', () => {
    const a = fold([ev(0, 10, 30, 1000), ev(1, 10, 30, 1030)]);
    const b = fold([{ type: 'reroute', tsMs: T0 + 1100, routeKey: 'r2' }, ev(2, 10, 30, 5), ev(3, 10, 30, 35)], a);
    expect(b.reroutes).toBe(1);
    expect(b.fuelGal).toBeCloseTo((10 * 3) / 3600, 12);
    expect(b.distanceM).toBeCloseTo(90, 6); // 30 + 30 (speed-based across reroute) + 30
    expect(b.distanceM).toBeLessThan(200);
    expect(b.tripId).toBe(a.tripId);
  });

  it('implausible along-route jump falls back to speed-based distance', () => {
    const t = fold([ev(0, 10, 30, 0), ev(1, 10, 30, 99_000)]);
    expect(t.distanceM).toBeCloseTo(30, 6);
  });

  it('reset starts a new trip id with zero totals', () => {
    const a = fold([ev(0, 10, 30, 0), ev(1, 10, 30, 30)]);
    const b = reduceTrip(a, { type: 'reset', tsMs: T0 + 9000, tripId: 'trip-2' });
    expect(b.tripId).toBe('trip-2');
    expect(b.fuelGal).toBe(0);
    expect(b.distanceM).toBe(0);
    expect(summarizeTrip(b).tripMpg).toBeNull();
    expect(summarizeTrip(b).coverage).toBeNull();
  });

  it('idle trip accrues idle fuel with no distance and no NaN MPG', () => {
    const t = fold([0, 1, 2, 3, 4, 5].map((s) => ev(s, 0.7, 0, 100)));
    const sum = summarizeTrip(t);
    expect(sum.fuelGal).toBeCloseTo((0.7 * 5) / 3600, 12);
    expect(sum.distanceMiles).toBe(0);
    expect(sum.tripMpg).toBeNull();
  });

  it('rejects NaN / Infinity / negative inputs without corrupting totals', () => {
    const t = fold([ev(0, 10), ev(1, Number.NaN), ev(2, Number.POSITIVE_INFINITY), ev(3, -5), ev(4, 10, Number.NaN), ev(5, 10)]);
    for (const v of Object.values(t)) if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true);
    const sum = summarizeTrip(t);
    for (const v of Object.values(sum)) if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true);
  });

  it('persisted trip survives JSON round-trip; reopening counts the closed time as a gap', () => {
    const a = fold([ev(0, 10, 30, 0), ev(1, 10, 30, 30)]);
    const restored = parseTrip(JSON.parse(JSON.stringify(a)))!;
    expect(restored.tripId).toBe(a.tripId);
    expect(restored.fuelGal).toBe(a.fuelGal);
    const b = fold([ev(3601, 10, 30, 0), ev(3602, 10, 30, 30)], restored);
    expect(b.gapS).toBeCloseTo(3600, 9);
    expect(b.fuelGal).toBeCloseTo((10 * 2) / 3600, 12);
    expect(parseTrip({ tripId: '' })).toBeNull();
    expect(parseTrip({ ...a, fuelGal: -1 })).toBeNull();
    expect(parseTrip(null)).toBeNull();
  });
});

describe('truck store', () => {
  const memory = (): KeyValueStorage & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
  };

  it('persists profile and trip with a stable trip id; reset issues a new id', () => {
    const storage = memory();
    const a = createTruckStore({ storage, now: () => T0 });
    a.set({ tracking: true });
    a.dispatchTrip(ev(0, 10, 30, 0));
    a.dispatchTrip(ev(1, 10, 30, 30));
    const id = a.get().trip.tripId;
    const b = createTruckStore({ storage, now: () => T0 + 5000 });
    expect(b.get().trip.tripId).toBe(id);
    expect(b.get().trip.fuelGal).toBeCloseTo(a.get().trip.fuelGal, 12);
    expect(b.get().tracking).toBe(true);
    expect(b.get().pageActive).toBe(false);
    b.resetTrip(T0 + 9000);
    expect(b.get().trip.tripId).not.toBe(id);
    expect(b.get().trip.fuelGal).toBe(0);
  });

  it('corrupt storage falls back to defaults; invalid profile is rejected', () => {
    const storage = memory();
    storage.setItem('ep:truck:v1', '{not json');
    expect(createTruckStore({ storage }).get().trip.fuelGal).toBe(0);
    storage.setItem('ep:truck:v1', JSON.stringify({ profile: { massKg: -5 }, trip: 3 }));
    expect(createTruckStore({ storage }).get().profile.massKg).toBe(defaultProfile().massKg);
  });

  it('cache is bounded and LRU', () => {
    const c = new BoundedCache<number>(2);
    c.set('a', 1);
    c.set('b', 2);
    c.get('a');
    c.set('c', 3);
    expect(c.size).toBe(2);
    expect(c.get('b')).toBeUndefined();
    expect(c.get('a')).toBe(1);
  });
});

describe('fuelGradeAt', () => {
  it('reads the T02 terrain grade and returns null when unavailable', () => {
    const d = Array.from({ length: 81 }, (_, i) => i * 25);
    const e = d.map((x) => 100 + x * 0.05);
    const terrain = buildTruckTerrain({ d, e });
    expect(fuelGradeAt(terrain, 1000)!).toBeCloseTo(0.05, 2);
    expect(fuelGradeAt(terrain, -5)).toBeNull();
    expect(fuelGradeAt(terrain, Number.NaN)).toBeNull();
    const gap = buildTruckTerrain({ d: [0, 25, 50, 3000, 3025, 3050], e: [1, 1, 1, 1, 1, 1] });
    expect(fuelGradeAt(gap, 1500)).toBeNull();
  });
});
