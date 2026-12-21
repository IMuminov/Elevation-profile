import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  mergeShortStays, nextStateLine, parseStateShapes, routeStateCrossings, stateAt, type StateShape,
} from '../../src/live/stateLines';

// made-up test states: two unit squares side by side, A west of B, and C north of B
const sq = (code: string, x: number, y: number): StateShape => ({
  code, bbox: [x, y, x + 1, y + 1], rings: [Float64Array.from([x, y, x + 1, y, x + 1, y + 1, x, y + 1])],
});
const shapes = [sq('AA', 0, 0), sq('BB', 1, 0), sq('CC', 1, 1)];
/** a straight route along y = 0.5 from x = 0.1 to 1.9, a point every 0.01° (≈ 1 km here: d is just x · 100 km) */
const east = Array.from({ length: 181 }, (_, i) => ({ d: i * 1000, lng: 0.1 + i * 0.01, lat: 0.5 }));

describe('state lines on the route', () => {
  it('finds the state at a point', () => {
    expect(stateAt(shapes, 0.5, 0.5)).toBe('AA');
    expect(stateAt(shapes, 1.5, 1.5, 'AA')).toBe('CC');
    expect(stateAt(shapes, 5, 5)).toBeNull();
  });
  it('finds a crossing between two samples to within a point', () => {
    const cs = routeStateCrossings(shapes, east, 25_000, 500);
    expect(cs).toHaveLength(1);
    expect(cs[0]!.from).toBe('AA');
    expect(cs[0]!.to).toBe('BB');
    expect(Math.abs(cs[0]!.d - 90_000)).toBeLessThanOrEqual(1000);
  });
  it('drops a short wobble over a line, and joins A→B→C when B is crossed in a moment', () => {
    expect(mergeShortStays([{ d: 1000, from: 'AA', to: 'BB' }, { d: 1200, from: 'BB', to: 'AA' }], 500)).toEqual([]);
    expect(mergeShortStays([{ d: 1000, from: 'AA', to: 'BB' }, { d: 1200, from: 'BB', to: 'CC' }], 500))
      .toEqual([{ d: 1000, from: 'AA', to: 'CC' }]);
    const keep = [{ d: 1000, from: 'AA', to: 'BB' }, { d: 9000, from: 'BB', to: 'CC' }];
    expect(mergeShortStays(keep, 500)).toEqual(keep);
  });
  it('the next state ahead: none past the last line, and a stretch outside the states is skipped', () => {
    const cs = [
      { d: 10_000, from: 'AA', to: 'BB' },
      { d: 50_000, from: 'BB', to: null },
      { d: 80_000, from: null, to: 'CC' },
    ];
    expect(nextStateLine(cs, 0)).toEqual({ d: 10_000, to: 'BB' });
    expect(nextStateLine(cs, 20_000)).toEqual({ d: 80_000, to: 'CC' });
    expect(nextStateLine(cs, 90_000)).toBeNull();
    // out and back into the same state is not a new state
    expect(nextStateLine([{ d: 5, from: 'AA', to: null }, { d: 9, from: null, to: 'AA' }], 0)).toBeNull();
  });
  it('reads the bundled outlines (48 states and DC) and places real cities', () => {
    const shapesUS = parseStateShapes(JSON.parse(readFileSync('public/states/borders.json', 'utf8')));
    expect(shapesUS).not.toBeNull();
    expect(shapesUS!.length).toBe(49);
    expect(stateAt(shapesUS!, -118.2437, 34.0522)).toBe('CA'); // Los Angeles
    expect(stateAt(shapesUS!, -112.074, 33.4484)).toBe('AZ'); // Phoenix
    expect(stateAt(shapesUS!, -87.9065, 43.035)).toBe('WI'); // Milwaukee
    expect(stateAt(shapesUS!, -74.006, 40.7128)).toBe('NY'); // New York
    expect(stateAt(shapesUS!, -30, 40)).toBeNull(); // the Atlantic
  });
  it('rejects a file in another shape', () => {
    expect(parseStateShapes(null)).toBeNull();
    expect(parseStateShapes({ scale: 1000, states: [{ code: 'AA', bbox: [0, 0], rings: [] }] })).toBeNull();
  });
});

import { nextStateText } from '../../src/live/stateLines';
describe('next state text', () => {
  it('whole miles or km, an arrow and the code', () => {
    expect(nextStateText(150 * 1609.344, 'AZ', 'imperial')).toBe('150 mi → AZ');
    expect(nextStateText(241_000, 'AZ', 'metric')).toBe('241 km → AZ');
    expect(nextStateText(300, 'NV', 'imperial')).toBe('<1 mi → NV');
  });
});
