import { describe, expect, it } from 'vitest';
import { mainRoads, roadName } from '../../src/routing/mainRoads';

describe('roadName', () => {
  it('prefers the numbered name and drops the direction', () => {
    expect(roadName(['Ohio Turnpike', 'I 80 East'])).toBe('I-80');
    expect(roadName(['US 30 West'])).toBe('US-30');
    expect(roadName(['PA 283'])).toBe('PA-283');
    expect(roadName(['Main Street'])).toBe('Main Street');
    expect(roadName([])).toBeNull();
  });
});

describe('mainRoads', () => {
  const pieces = [
    { names: ['Wacker Drive'], length: 1 },
    { names: ['I 90 East'], length: 150 },
    { names: ['I 80 East', 'Ohio Turnpike'], length: 400 },
    { names: [], length: 2 },
    { names: ['I 76 East'], length: 300 },
    { names: ['I 80 East'], length: 60 },
    { names: ['I 78 East'], length: 90 },
  ];
  it('keeps the long roads, in the order they are driven', () => {
    expect(mainRoads(pieces, 3, 0.08)).toEqual(['I-90', 'I-80', 'I-76']);
    expect(mainRoads(pieces, 2, 0.08)).toEqual(['I-80', 'I-76']);
  });
  it('drops roads under the share and handles an empty route', () => {
    expect(mainRoads(pieces, 5, 0.2)).toEqual(['I-80', 'I-76']);
    expect(mainRoads([])).toEqual([]);
  });
});
