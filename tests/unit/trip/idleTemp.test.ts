import { describe, expect, it } from 'vitest';
import { TRIP } from '../../../src/config';
import { recalledRunMph, rememberRunMph } from '../../../src/fuel/runSpeed';
import { stopSeconds } from '../../../src/trip/modelTotals';
import { idleFactors } from '../../../src/trip/tripModel';
import type { EngineTime } from '../../../src/trip/engineHours';
import type { Stop } from '../../../src/trip/types';
import { idleTempFactor } from '../../../src/truck/physics/idle';

const H = 3_600_000;

describe('idle rate and temperature (model audit M5)', () => {
  it('is 1 in mild weather or with no reading, higher in the cold and the heat, and capped', () => {
    expect(idleTempFactor(null)).toBe(1);
    expect(idleTempFactor(15)).toBe(1);
    expect(idleTempFactor(-5)).toBeCloseTo(1.3, 9); // 0.7 → 0.91 gal/h
    expect(idleTempFactor(35)).toBeCloseTo(1.12, 9);
    expect(idleTempFactor(-60)).toBe(1.6);
  });
  it('weighs stop time hour by hour by the multiplier then', () => {
    const stops = [{ engineSpans: [{ startTs: 0, endTs: 2 * H, state: 'on' }, { startTs: 2 * H, endTs: 3 * H, state: 'unknown' }] }] as unknown as Stop[];
    const plain = stopSeconds(stops, 0, 3 * H);
    expect(plain).toEqual({ onS: 7200, unknownS: 3600 });
    const cold = stopSeconds(stops, 0, 3 * H, (ts) => (ts < H ? 1 : 1.5));
    expect(cold.onS).toBeCloseTo(3600 + 5400, 6);
    expect(cold.unknownS).toBeCloseTo(5400, 6);
  });
  it('reads the trip weather at the middle of each hour and falls back to 1', () => {
    const f = idleFactors({ tickAt: (ts) => ({ fromDeg: 0, speedMps: 0, wet: false, tempC: ts < H ? -5 : null }) });
    expect(f(10)).toBeCloseTo(1.3, 9);
    expect(f(H + 10)).toBe(1);
    expect(idleFactors(null)(0)).toBe(1);
  });
});

describe('remembered running speed (model audit M10)', () => {
  const mem = (): { getItem(k: string): string | null; setItem(k: string, v: string): void } => {
    const m = new Map<string, string>();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
  };
  const t = (runMph: number, src: EngineTime['runMphSource']) => ({ runMph, runMphSource: src }) as EngineTime;
  it('keeps the newest tracked interval\'s speed, never an assumed one, never an older one', () => {
    const s = mem();
    rememberRunMph([{ toTs: 1, engineTime: t(55, 'assumed') }], s);
    expect(recalledRunMph(s)).toBeNull();
    rememberRunMph([{ toTs: 5, engineTime: t(61, 'interval') }, { toTs: 2, engineTime: t(58, 'trip') }], s);
    expect(recalledRunMph(s)).toBe(61);
    rememberRunMph([{ toTs: 3, engineTime: t(50, 'interval') }], s);
    expect(recalledRunMph(s)).toBe(61);
    s.setItem(TRIP.engineHours.runMphKey, 'garbage');
    expect(recalledRunMph(s)).toBeNull();
    expect(recalledRunMph(null)).toBeNull();
  });
});
