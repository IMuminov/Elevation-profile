// Part 13: what the audit on the owner's data found, fixed. A shipper with no time anywhere: the loaded driving is
// in the trip (assumed), not between loads. The week's GPS and dash miles are worked out; the carrier's truck miles are
// the statement's only. A load's address is found in its own state. Why each stop was or was not matched. All made up.
import { describe, expect, it } from 'vitest';
import type { Fillup } from '../../../src/fuel/fillups';
import { parseSettlements } from '../../../src/money/settlement';
import { buildLoadPlaces } from '../../../src/trip/loadPlaces';
import { auditStops } from '../../../src/work/auditStops';
import { buildWork, type WorkInput } from '../../../src/work/model';
import type { GapPiece, Trip } from '../../../src/work/types';
import { weekDashMiles, weekGpsMiles } from '../../../src/work/weekMiles';
import { FIXTURE, FIXTURE_FACTS, FIXTURE_PLACES, load, Z } from './helpers';

const H = 3_600_000;
const input = (over: Partial<WorkInput> = {}): WorkInput => ({
  loads: FIXTURE.loads, fillups: FIXTURE.fillups, settlements: FIXTURE.settlements, costs: null, estimates: {}, edits: {}, facts: [], enrich: {},
  stops: FIXTURE.stops, now: FIXTURE.now, ...over,
});

describe('a shipper with no time anywhere', () => {
  // no pickup on the load, no Picked up tap, no recorded stop; the receiver at 09:00 Eastern; 100 loaded miles
  const A = load('A', '12-07-2026 08:00', '12-07-2026 18:00');
  const P = load('P', null, '12-09-2026 09:00');
  const m = buildWork(input({ loads: [A, P], fillups: [], settlements: [], stops: [], now: Z('2026-12-12T12:00:00Z') }));
  const p = m.trips.find((t) => t.id === 'P')!;

  it('left the shipper = arrived at the receiver − the loaded miles at the running speed (55 mph), assumed', () => {
    const arrive = Z('2026-12-09T14:00:00Z');
    expect(p.delivery.arrive).toEqual({ ts: arrive, src: 'board' });
    expect(p.pickup.depart).toEqual({ ts: arrive - (100 / 55) * H, src: 'assumed' });
    expect(p.pickup.arrive).toEqual(p.pickup.depart);
    expect(p.phases[1]!.endTs! - p.phases[1]!.startTs).toBeCloseTo((100 / 55) * H, 0);
    expect(p.notes.map((n) => n.text).join()).toMatch(/Left the shipper: no time anywhere/);
  });
  it('the gap before it ends when the loaded driving begins', () => {
    expect(m.gaps.find((g) => g.toTripId === 'P')!.endTs).toBe(p.startTs);
  });
  it('a load with a pickup time is not touched', () => {
    expect(m.trips.find((t) => t.id === 'A')!.pickup.depart!.src).toBe('board');
  });
});

describe('the week\'s miles cross-check', () => {
  const fill = (id: string, when: string, odometer: number | null): Fillup => ({ ...FIXTURE.fillups[0]!, id, when, whenIsNow: false, odometer, tz: 'America/New_York' });

  it('dash: Σ of the week\'s fill-up trip miles as ground miles (33 / 34.5); null when one has no reading or none is in the week', () => {
    const two = [fill('a', '2026-12-08T10:00', 345), fill('b', '2026-12-10T10:00', 690)];
    expect(weekDashMiles('2026-12-07', two)).toBeCloseTo(990, 9);
    expect(weekDashMiles('2026-12-07', [...two, fill('c', '2026-12-11T10:00', null)])).toBeNull();
    expect(weekDashMiles('2026-11-30', two)).toBeNull();
  });

  it('GPS: Σ over the trips\' loaded phases and the gap pieces, only when every one is closed and covered', () => {
    const trip = (gps: number | null, coverage: number | null, status: Trip['status'] = 'closed') => ({ status, miles: { loaded: null, gps, coverage } }) as unknown as Trip;
    const piece = (a: number, b: number) => ({ startTs: a, endTs: b }) as GapPiece;
    const gpsOf = (a: number, b: number) => ({ miles: (b - a) / H * 50, coverage: 1 });
    expect(weekGpsMiles([trip(400, 1), trip(300, 0.95)], [piece(0, 2 * H)], gpsOf)).toBeCloseTo(800, 9);
    expect(weekGpsMiles([trip(400, 1), trip(300, 0.5)], [], gpsOf)).toBeNull();
    expect(weekGpsMiles([trip(400, 1, 'loaded')], [], gpsOf)).toBeNull();
    expect(weekGpsMiles([trip(400, 1)], [piece(0, H)], () => null)).toBeNull();
    expect(weekGpsMiles([trip(400, 1)], [], null)).toBeNull();
  });

  it('carrier truck miles: a settled week\'s statement only, never the loads\' own miles again', () => {
    const rate = parseSettlements([{
      id: 'ST-RATE', statementDate: '2026-10-06', periodStart: '2026-09-28', periodEnd: '2026-10-04', checkDate: '2026-10-08', tariffPercent: 88,
      earningsUsd: 0, deductionsUsd: 10, netPayUsd: -10, loads: [],
      deductions: [{ type: 'Truck Mileage', description: 'Made-up', kind: 'mileage', usd: 10, ratePerMi: 0.1 }], fuel: [], tolls: [],
    }])[0]!;
    const m = buildWork(input({ settlements: [...FIXTURE.settlements, rate] }));
    for (const w of m.weeks.filter((x) => x.status !== 'settled')) expect(w.miles.carrier).toBeNull();
    expect(m.weeks.find((w) => w.key === '2026-09-28')!.miles.carrier).toBeCloseTo(100, 9);
  });

  it('on the fixture\'s recorded days the week\'s GPS miles are there when every span is covered, else null', () => {
    const m = buildWork(input({ stops: undefined, facts: FIXTURE_FACTS, places: FIXTURE_PLACES }));
    for (const w of m.weeks) {
      const all = w.trips.every((t) => t.status === 'closed' && (t.miles.coverage ?? 0) >= 0.9);
      if (!all) expect(w.miles.gps).toBeNull();
      else if (w.miles.gps !== null) expect(w.miles.gps).toBeGreaterThanOrEqual(w.trips.reduce((s, t) => s + t.miles.gps!, 0) - 1e-9);
    }
  });
});

describe('a load\'s address is found in its own state', () => {
  const L = load('S', '12-07-2026 08:00', '12-08-2026 08:00'); // 1 Example St, Springfield, NJ
  const wrong = { label: '1 Example St, Springfield, Ohio', kind: 'x', lngLat: [-83.8, 39.9] as [number, number] };
  const right = { label: '1 Example St, Springfield, New Jersey', kind: 'x', lngLat: [-74.3, 40.7] as [number, number] };

  it('a street of the same name in another state is passed over; the street query is the precision', async () => {
    const { places } = await buildLoadPlaces([L], async () => [wrong, right]);
    expect(places[0]!.pickup).toMatchObject({ at: right.lngLat, precision: 'street' });
  });
  it('only other states for the street: the city centre, and it says so', async () => {
    const city = { label: 'Springfield, New Jersey', kind: 'x', lngLat: [-74.32, 40.7] as [number, number] };
    const { places } = await buildLoadPlaces([L], async (q) => (/Example/.test(q) ? [wrong] : [city]));
    expect(places[0]!.pickup).toMatchObject({ at: city.lngLat, precision: 'city' });
  });
});

describe('the audit: why a stop was or was not matched', () => {
  const m = buildWork(input({ stops: undefined, facts: FIXTURE_FACTS, places: FIXTURE_PLACES }));
  const rows = auditStops(m, FIXTURE_PLACES, (t) => t.id);

  it('a matched stop: found, a stop 0 km away, inside the window; a load the pipeline did not look up: no place', () => {
    const l4 = rows.find((r) => r.label === 'L4')!;
    expect(l4.pickup).toMatchObject({ matched: true, found: 'street', nearKind: 'pickup' });
    expect(l4.pickup.nearKm!).toBeLessThan(0.1);
    expect(l4.pickup.nearH).toBe(0);
    expect(rows.find((r) => r.label === 'L1')!.pickup).toMatchObject({ matched: false, found: 'no place', around: 0 });
    expect(rows.map((r) => r.label)).toEqual(m.trips.filter((t) => t.status !== 'booked').map((t) => t.id));
  });
});
