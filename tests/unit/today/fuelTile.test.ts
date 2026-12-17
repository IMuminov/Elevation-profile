// Today's Planned fuel tile: the numbers it shows. Made-up estimates.
import { describe, expect, it } from 'vitest';
import { fuelTileText } from '../../../src/today/fuelTile';

describe('fuelTileText', () => {
  it('gallons, MPG, cost and the cost a mile over all miles', () => {
    expect(fuelTileText({ gallons: 133.84, mpg: 6.53, costUsd: 535.4, loadedMiles: 830, deadheadMiles: 40 })).toEqual({
      gallons: '133.8', mpg: '6.5', cost: '$535', foot: '$0.62 a mile · 870 mi',
    });
  });
  it('no price: no cost, only the miles', () => {
    expect(fuelTileText({ gallons: 200, mpg: 7, costUsd: null, loadedMiles: 1400, deadheadMiles: 0 })).toEqual({
      gallons: '200.0', mpg: '7.0', cost: null, foot: '1,400 mi',
    });
  });
  it('thousands get a comma', () => {
    expect(fuelTileText({ gallons: 300, mpg: 7, costUsd: 1234.4, loadedMiles: 2000, deadheadMiles: 100 }).cost).toBe('$1,234');
  });
});
