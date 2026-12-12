import { describe, expect, it } from 'vitest';
import { nextTurn, turnRoad, turnWords } from '../../src/live/nextTurn';
import { parseTrip, type TripManeuver } from '../../src/routing/trip';
import { roadOf, turnsOf } from '../../src/routing/turns';
import { encodePolyline6 } from './polyline6';
import type { LngLat, Route, RouteTurn } from '../../src/types';
import { turnView } from '../../src/ui/nextTurnSign';
import { displaySpeed, formatTurnDistance } from '../../src/util/units';

const MPH = 0.44704; // m/s

// real maneuvers from Valhalla (Newark → I 80 West), trimmed
const MANEUVERS: TripManeuver[] = [
  { type: 1, begin_shape_index: 0, end_shape_index: 8, street_names: ['Market Street', 'CR 510'] },
  { type: 10, begin_shape_index: 8, end_shape_index: 96, street_names: ['Washington Street'] },
  { type: 17, begin_shape_index: 105, end_shape_index: 446, street_names: ['I 280 West'], sign: { exit_branch_elements: [{ text: 'I 280 West' }, { text: 'GSP West' }] } },
  { type: 20, begin_shape_index: 446, end_shape_index: 452, sign: { exit_number_elements: [{ text: '6B' }], exit_toward_elements: [{ text: 'Laurel Avenue North' }] } },
  { type: 8, begin_shape_index: 452, end_shape_index: 454, street_names: ['Laurel Avenue'] },
  { type: 24, begin_shape_index: 617, end_shape_index: 977, street_names: ['I 80 West', 'Christopher Columbus Highway'], sign: { exit_branch_elements: [{ text: 'I 80 West' }] } },
  { type: 26, begin_shape_index: 990, end_shape_index: 995, street_names: ['Main Street'], roundabout_exit_count: 2 },
  { type: 4, begin_shape_index: 1000, end_shape_index: 1000 },
];
const d = Array.from({ length: 1001 }, (_, i) => i * 10); // 10 m between points

describe('turnsOf', () => {
  const turns = turnsOf(MANEUVERS, d, 1000);
  it('keeps the turns, skips the start and "continue", in route meters', () => {
    expect(turns.map((t) => t.kind)).toEqual(['right', 'ramp-straight', 'exit-right', 'keep-left', 'roundabout', 'arrive']);
    expect(turns[0]!.atM).toBe(1080);
    expect(turns.at(-1)!.atM).toBe(11_000);
  });
  it('names the road as the sign does: exit branch, else toward, else the street; exit number apart', () => {
    expect(turns[1]).toMatchObject({ road: 'I 280 West' });
    expect(turns[2]).toEqual({ atM: 5460, kind: 'exit-right', road: 'Laurel Avenue North', exit: '6B' });
    expect(turns[3]!.road).toBe('I 80 West');
    expect(turns[4]).toMatchObject({ road: 'Main Street', roundaboutExit: 2 });
    expect(roadOf({ type: 10, begin_shape_index: 0, end_shape_index: 1 })).toBeUndefined();
  });
  it('drops arrivals at stops the router added itself', () => {
    expect(turnsOf(MANEUVERS, d, 0, false).some((t) => t.kind === 'arrive')).toBe(false);
  });
  it('parseTrip puts them on the route; none when the router gave no maneuvers', () => {
    const line: LngLat[] = [[0, 0], [0.001, 0], [0.002, 0]];
    const leg = { shape: encodePolyline6(line), summary: { length: 0.222, time: 20 } };
    const r = parseTrip({ legs: [{ ...leg, maneuvers: [{ type: 15, begin_shape_index: 1, end_shape_index: 2, street_names: ['Elm'] }] }] });
    expect(r.turns).toHaveLength(1);
    expect(r.turns![0]!.atM).toBeCloseTo(111.2, 0);
    expect(parseTrip({ legs: [leg] }).turns).toBeUndefined();
  });
});

describe('nextTurn / words', () => {
  const turns: RouteTurn[] = [{ atM: 100, kind: 'left', road: 'Elm' }, { atM: 900, kind: 'exit-right', exit: '34A', road: 'NJ 15 South' }];
  it('the first turn not yet passed, and how far', () => {
    expect(nextTurn(turns, 0)).toEqual({ turn: turns[0], distanceM: 100 });
    expect(nextTurn(turns, 110, 15)).toEqual({ turn: turns[0], distanceM: 0 }); // just past: still shown
    expect(nextTurn(turns, 120, 15)!.turn).toBe(turns[1]);
    expect(nextTurn(turns, 1000)).toBeNull();
  });
  it('says what to do and where', () => {
    expect(turnWords(turns[0]!)).toBe('Turn left');
    expect(turnRoad(turns[1]!)).toBe('Exit 34A · NJ 15 South');
    expect(turnWords({ atM: 0, kind: 'roundabout', roundaboutExit: 2 })).toBe('Roundabout, 2nd exit');
    expect(turnWords({ atM: 0, kind: 'uturn-left' })).toBe('U-turn');
    expect(turnRoad({ atM: 0, kind: 'arrive' })).toBe('');
  });
});

describe('units', () => {
  it('turn distances as a navigation app says them', () => {
    expect([100, 160, 170, 482, 5000, 20_000].map((m) => formatTurnDistance(m, 'imperial'))).toEqual(['350 ft', '500 ft', '0.1 mi', '0.3 mi', '3.1 mi', '12 mi']);
    expect([420, 2500, 15_000].map((m) => formatTurnDistance(m, 'metric'))).toEqual(['400 m', '2.5 km', '15 km']);
  });
  it('speed', () => {
    expect(displaySpeed(62.4 * MPH, 'imperial')).toBe(62);
    expect(displaySpeed(100 / 3.6, 'metric')).toBe(100);
    expect(displaySpeed(null, 'imperial')).toBeNull();
  });
});

describe('turnView', () => {
  const route = { coordinates: [], distance: 0, duration: 0, provider: 'valhalla', turns: [{ atM: 1000, kind: 'right', road: 'Washington Street' }] } as Route;
  const base = {
    liveMode: 'gps' as const, units: 'imperial' as const, speedMps: 60 * MPH, routes: [route], activeRouteIndex: 0,
    progress: { distanceAlong: 500, offsetMeters: 0, segmentIndex: 0, offRoute: false, snapped: [0, 0] as LngLat },
  };
  it('the next turn with distance, words, road and the current speed', () => {
    expect(turnView(base)).toEqual({ kind: 'turn', turn: 'right', distance: '0.3 mi', words: 'Turn right', road: 'Washington Street', unit: 'mph', speed: 60 });
  });
  it('hidden only when not driving; otherwise a reason', () => {
    expect(turnView({ ...base, liveMode: 'off' })).toBeNull();
    const why = (s: Parameters<typeof turnView>[0]): unknown => { const v = turnView(s); return v?.kind === 'none' ? v.why : v; };
    expect(why({ ...base, progress: null })).toBe('no GPS');
    expect(why({ ...base, progress: { ...base.progress, offRoute: true } })).toBe('off route');
    expect(why({ ...base, routes: [{ ...route, turns: undefined }] })).toBe('no turns');
    expect(why({ ...base, progress: { ...base.progress, distanceAlong: 5000 } })).toBe('arrived');
    expect(turnView({ ...base, progress: null })).toMatchObject({ speed: 60, unit: 'mph' });
  });
});
