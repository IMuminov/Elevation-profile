import { describe, expect, it } from 'vitest';
import { nextTilt, tiltLabel } from '../../../src/map/tilt';

const STOPS = [0, 45, 70];

describe('nextTilt', () => {
  it('steps up through the stops and wraps to flat', () => {
    expect(nextTilt(0, STOPS)).toBe(45);
    expect(nextTilt(45, STOPS)).toBe(70);
    expect(nextTilt(70, STOPS)).toBe(0);
  });
  it('treats a pitch close to a stop as that stop', () => {
    expect(nextTilt(44, STOPS)).toBe(70);
    expect(nextTilt(68.5, STOPS)).toBe(0);
    expect(nextTilt(1.5, STOPS)).toBe(45);
  });
  it('goes to the next stop from a pitch between stops', () => {
    expect(nextTilt(60, STOPS)).toBe(70);
    expect(nextTilt(20, STOPS)).toBe(45);
    expect(nextTilt(85, STOPS)).toBe(0);
  });
  it('accepts stops in any order and keeps the pitch without stops', () => {
    expect(nextTilt(0, [70, 0, 45])).toBe(45);
    expect(nextTilt(33, [])).toBe(33);
  });
});

describe('tiltLabel', () => {
  it('says flat near zero, degrees otherwise', () => {
    expect(tiltLabel(0)).toBe('flat');
    expect(tiltLabel(2)).toBe('flat');
    expect(tiltLabel(44.6)).toBe('45°');
  });
});
