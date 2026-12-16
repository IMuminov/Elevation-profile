import { describe, expect, it } from 'vitest';
import { laneOverlap } from '../../src/tolls/lane';
import { matchTolls } from '../../src/tolls/match';
import type { LngLat, TollRun } from '../../src/types';
import type { Facility, TollOptions } from '../../src/tolls/types';

// QA-3: lane-only tolls (kind 'lane'): a roadway the router flags because of a lane a truck may not use is "No charge".
const line: LngLat[] = Array.from({ length: 11 }, (_, i) => [-76.278 - i * 0.0008, 36.7582] as LngLat); // ≈ 715 m westward
const lane: Facility = {
  id: 'lanes',
  name: 'Test express lanes',
  operator: 'DOT',
  states: ['VA'],
  fhwaIds: [],
  kind: 'lane',
  status: 'trucks-prohibited',
  roads: [],
  lanes: [{ id: 'way/1', name: 'test express lane', line, rule: 'No trucks in the lane.', url: 'https://example.org' }],
  notes: [],
  sources: [],
  verified: '2026-12-16',
  versions: [],
};
const options: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse('2026-12-16T10:00:00-05:00') };
/** a route along `pts`, all of it one flagged stretch */
const run = (pts: LngLat[]) => {
  const runs: TollRun[] = [{ from: 0, to: pts.length - 1, names: ['I 64 East'] }];
  return matchTolls({ coords: pts, runs, facilities: [lane], options, duration: 600 });
};
const extend = (pts: LngLat[], km: number, dir: 1 | -1): LngLat[] => {
  const last = pts[dir === 1 ? pts.length - 1 : 0]!;
  const more = Array.from({ length: Math.round(km * 10) }, (_, i) => [last[0] - dir * (i + 1) * 0.00112, last[1]] as LngLat);
  return dir === 1 ? [...pts, ...more] : [...more.reverse(), ...pts];
};

describe('lane-only tolls (QA-3)', () => {
  it('measures the length driven along the lane roadway in its direction only', () => {
    expect(laneOverlap(line, 0, line.length - 1, lane.lanes![0]!)).toBeGreaterThan(700);
    const back = [...line].reverse();
    expect(laneOverlap(back, 0, back.length - 1, lane.lanes![0]!)).toBe(0);
  });

  it('a flagged stretch along the roadway (plus the rest of the maneuver) is "No charge" and the route stays complete', () => {
    const m = run(extend(extend(line, 0.7, 1), 0.7, -1)); // the router flags the whole ≈ 2.1 km maneuver
    expect(m.charges.map((c) => [c.kind, c.facility?.id])).toEqual([['no-charge', 'lanes']]);
    expect(m.charges[0]!.note).toMatch(/No trucks in the lane/);
    expect([m.known, m.complete]).toEqual([0, true]);
  });

  it('the opposite direction, or a flagged stretch far longer than the roadway, stays unidentified (never $0)', () => {
    const east = [...line].reverse(); // ends at the east end; carry on east for 1 km
    const opposite = [...east, ...Array.from({ length: 10 }, (_, i) => [-76.278 + (i + 1) * 0.00112, 36.7582] as LngLat)];
    expect(run(opposite).charges.map((c) => c.kind)).toEqual(['unidentified']);
    expect(run(extend(line, 6, 1)).charges.map((c) => c.kind)).toEqual(['unidentified']);
  });
});
