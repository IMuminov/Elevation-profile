// Today's Planned fuel tile: the texts it shows (built like the weather tile). Made-up estimates.
import { describe, expect, it } from 'vitest';
import { fuelTileText } from '../../../src/today/fuelTile';

describe('fuelTileText', () => {
  it('the cost big; gallons and MPG; the cost a mile over all miles', () => {
    expect(fuelTileText({ gallons: 133.84, mpg: 6.53, costUsd: 535.4, loadedMiles: 830, deadheadMiles: 40 })).toEqual({
      big: '$535', main: '133.8 gal · 6.5 mpg', sub: 'Planned fuel · $0.62 a mile',
    });
  });
  it('no price: the gallons big, the miles in place of the cost a mile', () => {
    expect(fuelTileText({ gallons: 200, mpg: 7, costUsd: null, loadedMiles: 1400, deadheadMiles: 0 })).toEqual({
      big: '200.0 gal', main: '7.0 mpg', sub: 'Planned fuel · 1,400 mi',
    });
  });
  it('thousands get a comma', () => {
    expect(fuelTileText({ gallons: 300, mpg: 7, costUsd: 1234.4, loadedMiles: 2000, deadheadMiles: 100 }).big).toBe('$1,234');
  });
});

describe('burnText', () => {
  it('the plan\'s gallons times the share driven; nothing before the load is followed', async () => {
    const { burnText } = await import('../../../src/today/fuelTile');
    expect(burnText({ gallons: 83.3 }, 0.653)).toBe('54.4 gal burned');
    expect(burnText({ gallons: 83.3 }, 1.4)).toBe('83.3 gal burned');
    expect(burnText({ gallons: 83.3 }, null)).toBeNull();
  });
});
