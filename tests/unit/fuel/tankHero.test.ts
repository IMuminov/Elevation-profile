import { describe, expect, it } from 'vitest';
import { gaugeWord, needleAt, tankHero } from '../../../src/fuel/tankHero';
import type { TankLevel } from '../../../src/fuel/tankLevel';

const TANK = { fullGal: 230, belowEGal: 55, maxFillGal: 300, readings: 0 };
const tank = (leftGal: number, mpg = 7): TankLevel => ({
  tank: TANK, fullAt: 0, partialGal: 0, milesSince: 300, recordedTo: null, mpg, mpgSource: 'last',
  burnedGal: TANK.fullGal - leftGal, leftGal, rangeMi: leftGal * mpg, toEMi: Math.max(0, leftGal - TANK.belowEGal) * mpg,
});

describe('needleAt / gaugeWord', () => {
  it('reads E at the gallons below E and F at a full tank', () => {
    expect(needleAt(TANK.belowEGal, TANK)).toBe(0);
    expect(needleAt(TANK.fullGal, TANK)).toBe(1);
    expect(needleAt(0, TANK)).toBe(0);
  });
  it('names the nearest mark', () => {
    expect(gaugeWord(0.27, 100, 55)).toBe('about ¼ tank');
    expect(gaugeWord(0.05, TANK.belowEGal + 5, 55)).toBe('the gauge near E');
    expect(gaugeWord(0, 20, 55)).toBe('below E on the gauge');
  });
});

describe('tankHero', () => {
  it('without a full fill-up says how to start', () => {
    const t = tankHero(null, 50, 'Oak Creek');
    expect(t.big).toBe('—');
    expect(t.pill).toBeNull();
    expect(t.nowAt).toBeNull();
  });
  it('without driving recorded says the tank is not known', () => {
    const t = tankHero({ ...tank(142), leftGal: null, toEMi: null, milesSince: null, rangeMi: null, burnedGal: null }, 50, '');
    expect(t.lead).toBe('Not known yet');
  });
  it('enough fuel: arrives with the rest, no stop', () => {
    const t = tankHero(tank(142), 75, 'Oak Creek');
    expect(t.big).toBe('142');
    expect(t.pill).toEqual({ text: `${Math.round((142 - TANK.belowEGal) * 7)} mi to E`, tone: 'ok' });
    expect(t.lead).toBe('Arrive in Oak Creek with ≈ 67 gal');
    expect(t.rest).toContain('No stop needed');
    expect(t.endAt!).toBeLessThan(t.nowAt!);
    expect(t.tone).toBe('ok');
    expect(t.basis).toContain('tank ≈ 230 gal, a guess until');
  });
  it('reaches E on the way: warns', () => {
    const t = tankHero(tank(TANK.belowEGal + 25), 40, 'Oak Creek');
    expect(t.tone).toBe('warn');
    expect(t.pill?.tone).toBe('ok');
    expect(t.rest).toContain('Fill up on the way');
  });
  it('short: says by how much', () => {
    const t = tankHero(tank(60), 72, '');
    expect(t.lead).toBe('12 gal short of the end of the route');
    expect(t.tone).toBe('bad');
    expect(t.endAt).toBe(0);
  });
  it('low range turns the pill amber, at E red', () => {
    expect(tankHero(tank(60), null, '').pill?.tone).toBe('warn');
    expect(tankHero(tank(40), null, '').pill).toEqual({ text: 'At E', tone: 'bad' });
  });
  it('without a route: the range until empty', () => {
    const t = tankHero(tank(100), null, '');
    expect(t.endAt).toBeNull();
    expect(t.lead).toBe('≈ 700 mi');
  });
});
