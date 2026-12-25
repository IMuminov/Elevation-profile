// Made-up fill-ups and rows: two trucks, the Volvo from Dec 19, 2026, 1 PM.
import { describe, expect, it } from 'vitest';
import { planningFuel } from '../../../src/fuel/measuredMpg';
import type { Fillup } from '../../../src/fuel/fillups';
import type { CalibRow } from '../../../src/trip/calibrate';
import { truckRows } from '../../../src/trip/calibStore';
import { modelBasis } from '../../../src/trip/tripModel';
import { defaultProfile } from '../../../src/truck/physics/profile';
import { defaultSettings, parseSettings, profileFromSettings } from '../../../src/truck/state/truckSettings';
import { truckAtWall, truckFillups } from '../../../src/truck/trucks';

const fill = (id: string, when: string, gallons: number, odometer: number | null): Fillup => ({
  id, when, whenIsNow: false, addedAt: when, gallons, odometer, engineMinutes: null,
  location: { lat: null, lng: null }, pricePerGal: null, totalUsd: null,
}) as unknown as Fillup;
// Freightliner: 6 mpg on the dash; Volvo: 9 mpg
const fills = [
  fill('a', '2026-12-01T08:00', 100, null), fill('b', '2026-12-03T08:00', 100, 600),
  fill('c', '2026-12-20T08:00', 100, null), fill('d', '2026-12-22T08:00', 100, 900),
];

describe('two trucks', () => {
  it('knows which truck was driven when', () => {
    expect(truckAtWall('2026-12-19T12:59')).toBe('freightliner');
    expect(truckAtWall('2026-12-19T13:00')).toBe('volvo');
    expect(truckFillups(fills, 'volvo').map((f) => f.id)).toEqual(['c', 'd']);
  });
  it('measures each truck on its own fill-ups, never across the change', () => {
    const volvo = planningFuel(fills, undefined, null, undefined, 'volvo');
    const old = planningFuel(fills, undefined, null, undefined, 'freightliner');
    expect(volvo.intervals).toBe(1);
    expect(old.intervals).toBe(1);
    expect(volvo.mpg).toBeGreaterThan(old.mpg);
    expect(planningFuel(fills).intervals).toBe(2);
  });
  it('keeps calibration rows apart', () => {
    const row = (key: string, from: string, to: string) => ({ key, fromTs: Date.parse(from), toTs: Date.parse(to) }) as CalibRow;
    const rows = { x: row('x', '2026-12-01T12:00Z', '2026-12-03T12:00Z'), m: row('m', '2026-12-18T12:00Z', '2026-12-21T12:00Z'), y: row('y', '2026-12-20T12:00Z', '2026-12-22T12:00Z') };
    const saved = { rows, enabled: false, chosen: false };
    expect(truckRows(saved, 'volvo').map((r) => r.key)).toEqual(['y']);
    expect(truckRows(saved, 'freightliner').map((r) => r.key)).toEqual(['x']);
  });
  it('defaults to the Volvo, and keeps the Freightliner\'s saved calibration valid', () => {
    expect(defaultSettings().truck).toBe('volvo');
    expect(parseSettings({ truck: 'bicycle' }).truck).toBe('volvo');
    const old = profileFromSettings({ ...defaultSettings(), truck: 'freightliner' }).profile;
    expect(modelBasis(old)).toBe(modelBasis({ ...defaultProfile(), massKg: old.massKg }));
    expect(modelBasis(profileFromSettings(defaultSettings()).profile)).not.toBe(modelBasis(old));
  });
});
