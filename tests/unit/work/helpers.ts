// Builders for the work model tests. Everything is made up.
import type { Load, Stop as LoadStop } from '../../../src/loads/api';
import type { Stop } from '../../../src/trip/types';
import fixture from '../../fixtures/work/loads.json';
import statement from '../../fixtures/work/statement.json';
import fills from '../../fixtures/work/fillups.json';
import type { Fillup } from '../../../src/fuel/fillups';
import { parseSettlements } from '../../../src/money/settlement';

export const Z = (iso: string): number => Date.parse(iso);

const place = (when: string | null, state: string): LoadStop => ({ when, address: `1 Example St, Springfield, ${state}`, zip: null, street: '1 Example St', city: 'Springfield', state });

/** A load with board appointments in New Jersey (Eastern time). */
export function load(id: string, pickup: string | null, delivery: string | null, extra: Partial<Load> = {}): Load {
  return {
    id, loadNo: `TEST-${id}`, broker: 'Example Broker',
    pickup: pickup === null ? null : place(pickup, 'NJ'), delivery: delivery === null ? null : place(delivery, 'NJ'),
    miles: { deadhead: 10, loaded: 100, total: 110 }, rate: 500, weight: null, equipment: null, commodity: null, ...extra,
  };
}

/** A GPS stop of the Trip Logger. */
export function stop(kind: Stop['kind'], start: string, end: string, loadId?: string): Stop {
  const startTs = Z(start), endTs = Z(end);
  return {
    startTs, endTs, lng: -74, lat: 40.7, kind, engine: 'on', engineSource: 'heuristic', engineSpans: [],
    onS: (endTs - startTs) / 1000, offS: 0, unknownS: 0, ...(loadId ? { loadId } : {}),
  };
}

export const FIXTURE = {
  now: Z(fixture.now),
  loads: fixture.loads as unknown as Load[],
  stops: fixture.stops as unknown as Stop[],
  settlements: parseSettlements(statement.settlements),
  fillups: fills.fillups as unknown as Fillup[],
};

// ---- Part 7: six made-up days of the Trip Logger as day facts, and the loads' places ----
import factsFixture from '../../fixtures/work/facts.json';
import { buildFacts, type Timeline } from './factsKit';
import { parseFacts, type DayFacts } from '../../../src/work/dayFacts';
import type { LoadPlaces } from '../../../src/trip/link';
import type { TripEdit } from '../../../src/work/types';
import { stopInstant } from '../../../src/loads/time';

/** The fixture's facts, stored and read back as the app reads them. */
export const FIXTURE_FACTS: DayFacts[] = buildFacts(factsFixture.timeline as unknown as Timeline)
  .map((f) => parseFacts(JSON.parse(JSON.stringify(f)))!);

/** The places of loads L3–L6 (made up). */
export const FIXTURE_PLACES: LoadPlaces[] = Object.entries(factsFixture.places as unknown as Record<string, { pickup: [number, number] | null; delivery: [number, number] | null }>).map(([id, p]) => {
  const l = FIXTURE.loads.find((x) => x.id === id)!;
  const place = (s: Load['pickup'], at: [number, number] | null) => ({ at, fromTs: stopInstant(s, 'start'), toTs: stopInstant(s, 'end'), label: `${id} place`, tz: null });
  return { loadId: id, loadNo: l.loadNo, pickup: place(l.pickup, p.pickup), delivery: place(l.delivery, p.delivery) };
});

/** The times the owner gave for L3–L6 (typed on the trip): the hours the made-up recording shows at each shipper and
 *  receiver. A trip's times never come from the recording itself (owner, 2026-12-16), so the tests that weigh the
 *  recording against the trips give these. */
export const FIXTURE_EDITS: Record<string, TripEdit> = {
  L3: { v: 1, deliveryTs: Z('2026-11-16T14:00:00Z'), deliveryEndTs: Z('2026-11-16T16:30:00Z') },
  L4: { v: 1, pickupTs: Z('2026-11-17T11:00:00Z'), pickupEndTs: Z('2026-11-17T13:30:00Z'), deliveryTs: Z('2026-11-18T07:50:00Z'), deliveryEndTs: Z('2026-11-18T10:00:00Z') },
  L5: { v: 1, pickupTs: Z('2026-11-18T10:30:00Z'), pickupEndTs: Z('2026-11-18T12:30:00Z'), deliveryTs: Z('2026-11-19T07:00:00Z'), deliveryEndTs: Z('2026-11-19T09:00:00Z') },
  L6: { v: 1, pickupTs: Z('2026-11-21T15:00:00Z'), pickupEndTs: Z('2026-11-21T17:00:00Z') },
};
