import { describe, expect, it } from 'vitest';
import { decodeRouteState, encodeRouteState } from '../../src/util/urlState';

describe('urlState', () => {
  it('round-trips', () => {
    const s = encodeRouteState({
      waypoints: [
        [-74.1724, 40.7357],
        [-87.9065, 43.035],
      ],
      provider: 'ors-hgv',
      units: 'metric',
    });
    expect(s).toBe('r=-74.17240,40.73570;-87.90650,43.03500&p=ors-hgv&u=m');
    expect(decodeRouteState(`?${s}`)).toEqual({
      waypoints: [
        [-74.1724, 40.7357],
        [-87.9065, 43.035],
      ],
      provider: 'ors-hgv',
      units: 'metric',
    });
  });
  it('rejects garbage', () => {
    expect(decodeRouteState('')).toBeNull();
    expect(decodeRouteState('?r=abc')).toBeNull();
    expect(decodeRouteState('?r=1,2')).toBeNull();
    expect(decodeRouteState('?r=1,2;999,2')).toBeNull();
    expect(decodeRouteState('?r=1,2;x,y;3,4')?.waypoints).toEqual([
      [1, 2],
      [3, 4],
    ]);
  });
  it('ignores bad provider/units and caps waypoints at 5', () => {
    const d = decodeRouteState('?r=1,1;2,2;3,3;4,4;5,5;6,6;7,7&p=zzz&u=q');
    expect(d?.waypoints).toHaveLength(5);
    expect(d?.provider).toBeUndefined();
    expect(d?.units).toBeUndefined();
  });
});
