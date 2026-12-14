import { describe, expect, it } from 'vitest';
import type { PlanningFuel } from '../../../src/fuel/measuredMpg';
import { routeFuel, routeFuelNote, routeFuelText } from '../../../src/fuel/routeFuel';
import { M_PER_MI } from '../../../src/util/units';

// made-up figures
const measured: PlanningFuel = { mpg: 6.5, source: 'measured', intervals: 4, miles: 2000, gallons: 307.7, idleGalPerMile: 0.01, idleIntervals: 2 };
const assumed: PlanningFuel = { mpg: 7.75, source: 'assumed', intervals: 0, miles: 0, gallons: 0, idleGalPerMile: 0, idleIntervals: 0 };
const D = 650 * M_PER_MI;

describe('the Map route fuel estimate', () => {
  it('uses the truck model and adds the idle per mile', () => {
    const f = routeFuel({ distanceM: D, model: { fuelGal: 90, distanceM: D, speedMph: 65 }, planning: measured, pricePerGal: 4 })!;
    expect(f.source).toBe('model');
    expect(f.gallons).toBeCloseTo(90 + 650 * 0.01, 6);
    expect(f.costUsd).toBeCloseTo(96.5 * 4, 6);
    expect(f.speedMph).toBe(65);
    expect(f.mpg).toBeCloseTo(650 / 96.5, 6);
  });

  it('scales the model to the route length when the profile is a little shorter', () => {
    const f = routeFuel({ distanceM: D, model: { fuelGal: 90, distanceM: D * 0.9, speedMph: 65 }, planning: assumed, pricePerGal: null })!;
    expect(f.gallons).toBeCloseTo(100, 6);
    expect(f.costUsd).toBeNull();
  });

  it('falls back to the measured MPG while the model is not ready', () => {
    const f = routeFuel({ distanceM: D, model: null, planning: measured, pricePerGal: 4 })!;
    expect(f.source).toBe('measured');
    expect(f.gallons).toBeCloseTo(100, 6);
    expect(f.costUsd).toBeCloseTo(400, 6);
    expect(f.intervals).toBe(4);
    expect(routeFuelText(f)).toBe('Fuel: 100 gal · $400');
    expect(routeFuelNote(f, true, true)).toBe('6.5 mpg from your last 4 fill-ups · truck model calculating…');
  });

  it('a model with no fuel counts as not ready', () => {
    const f = routeFuel({ distanceM: D, model: { fuelGal: 0, distanceM: D, speedMph: 65 }, planning: assumed, pricePerGal: 4 })!;
    expect(f.source).toBe('assumed');
    expect(f.gallons).toBeCloseTo(650 / 7.75, 6);
    expect(routeFuelNote(f, false, false)).toBe('7.8 mpg assumed (no trip miles logged yet) · no fill-up price yet');
  });

  it('says nothing for an empty route', () => {
    expect(routeFuel({ distanceM: 0, model: null, planning: measured, pricePerGal: 4 })).toBeNull();
  });

  it('texts: no price, thousands, the model note', () => {
    const f = routeFuel({ distanceM: D * 10, model: { fuelGal: 1200, distanceM: D * 10, speedMph: 62 }, planning: assumed, pricePerGal: 4.1 })!;
    expect(routeFuelText(f)).toBe('Fuel: 1,200 gal · $4,920');
    expect(routeFuelText({ ...f, costUsd: null })).toBe('Fuel: 1,200 gal');
    expect(routeFuelNote(f, true, false)).toBe('Truck model at 62 mph, idle included (5.4 mpg)');
  });
});
