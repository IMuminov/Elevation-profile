import { describe, expect, it } from 'vitest';
import { isLongTrip, straightLineM } from '../../src/routing/longTrip';

const NEWARK: [number, number] = [-74.1724, 40.7357];
const MILWAUKEE: [number, number] = [-87.9065, 43.035];
const LA: [number, number] = [-118.2437, 34.0522];
const DALLAS: [number, number] = [-96.797, 32.7767];

describe('long trips', () => {
  it('adds up the legs', () => {
    expect(straightLineM([NEWARK])).toBe(0);
    expect(straightLineM([NEWARK, MILWAUKEE, NEWARK])).toBeGreaterThan(1_900_000);
  });
  it('a trip near or over the public truck router\'s 1,500 km road limit is long; a short one is not', () => {
    const pittsburgh: [number, number] = [-79.9959, 40.4406];
    expect(isLongTrip([NEWARK, pittsburgh])).toBe(false); // ~500 km
    expect(isLongTrip([NEWARK, MILWAUKEE])).toBe(true); // ~1,400 km by road: close enough to try ORS first
    expect(isLongTrip([NEWARK, LA])).toBe(true);
    expect(isLongTrip([LA, DALLAS])).toBe(true);
  });
});
