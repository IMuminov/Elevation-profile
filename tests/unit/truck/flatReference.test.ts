import { describe, expect, it } from 'vitest';
import { createSettingsStore, profileFromSettings, referenceFrom } from '../../../src/truck/state/truckSettings';
import { evaluateFuel } from '../../../src/truck/physics/fuelModel';
import { mphToMps } from '../../../src/truck/physics/units';
import { TRUCK_UI } from '../../../src/truck/config';

describe('fixed flat reference', () => {
  it('migrates once and holds road coefficients across weight and speed updates', () => {
    const mem = new Map<string, string>([[TRUCK_UI.settingsKey, JSON.stringify({ truck: 'freightliner', weightLb: 55_000, cruiseMph: 70, typicalMpg: 8, flatReference: true })]]);
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); } };
    const store = createSettingsStore(storage);
    expect(store.get().flatMeasurement?.source).toBe('migrated');
    const base = profileFromSettings(store.get()).profile;
    const mpg = (mph: number) => evaluateFuel(profileFromSettings(store.get()).profile, { speedMps: mphToMps(mph), gradeFraction: 0 }).mpg!;
    expect(mpg(70)).toBeCloseTo(8, 1);
    expect(mpg(72)).toBeLessThan(mpg(70));
    store.set({ weightLb: 35_000, cruiseMph: 65 });
    const light = mpg(70);
    store.set({ weightLb: 80_000 });
    expect(light).toBeGreaterThan(8);
    expect(mpg(70)).toBeLessThan(8);
    const newProfile = profileFromSettings(createSettingsStore(storage).get()).profile;
    expect(newProfile.crr).toBe(base.crr);
    expect(newProfile.cdA).toBe(base.cdA);
    expect(store.get().flatMeasurement?.weightLb).toBe(55_000);
    store.set({ weightLb: 55_000, cruiseMph: 70, typicalMpg: 9 });
    store.set({ flatMeasurement: referenceFrom(store.get(), 'confirmed') });
    expect(profileFromSettings(store.get()).profile.cdA).not.toBe(base.cdA);
  });
  it('does not invent a reference when migrating invalid fields', () => {
    const store = createSettingsStore({ getItem: () => '{"truck":"freightliner","flatReference":true,"weightLb":0}', setItem: () => undefined });
    expect(store.get().flatMeasurement).toBeNull();
    expect(profileFromSettings(store.get()).note).toContain('confirm');
  });
  it('is not applied to the Volvo', () => {
    const s = createSettingsStore(null);
    s.set({ flatReference: true });
    expect(profileFromSettings(s.get()).profile.calibration.isFlatReference).toBe(false);
    expect(profileFromSettings(s.get()).note).toContain('Freightliner');
  });
  it('handles known engine-off stops and unknown coasting without negative fuel', () => {
    const p = profileFromSettings(createSettingsStore(null).get()).profile;
    expect(evaluateFuel(p, { speedMps: 0, gradeFraction: 0, engineRunning: false }).fuelGalPerH).toBe(0);
    const coast = { speedMps: mphToMps(70), gradeFraction: -0.08 };
    expect(evaluateFuel(p, coast).fuelGalPerH).toBe(p.idleFuelGalPerH);
    expect(evaluateFuel(p, { ...coast, drivetrainEngaged: true }).fuelGalPerH).toBe(0);
  });
});
