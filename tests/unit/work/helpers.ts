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
