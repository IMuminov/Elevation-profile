import { describe, expect, it } from 'vitest';
import { TRUCK } from '../../../src/truck/config';

const inRange = (v: number, lo: number, hi: number) => Number.isFinite(v) && v >= lo && v <= hi;

describe('TRUCK config', () => {
  it('priors are finite and physically plausible', () => {
    const p = TRUCK.priors;
    expect(inRange(p.crr, 0.003, 0.01)).toBe(true);
    expect(inRange(p.cdA, 3, 8)).toBe(true);
    expect(inRange(p.airDensity, 0.9, 1.3)).toBe(true);
    expect(inRange(p.drivetrainEfficiency, 0.85, 1)).toBe(true);
    expect(inRange(p.engineThermalEfficiency, 0.3, 0.5)).toBe(true);
    expect(inRange(p.dieselLhvMJPerGal, 125, 145)).toBe(true);
    expect(inRange(p.auxLoadW, 0, 15000)).toBe(true);
    expect(inRange(p.idleFuelGalPerH, 0.3, 1.5)).toBe(true);
    expect(inRange(p.tireRevPerMile, 450, 600)).toBe(true);
  });

  it('masses are sane and ordered', () => {
    expect(TRUCK.vehicle.referenceMassKg).toBeGreaterThan(20000);
    expect(TRUCK.vehicle.planningMaxMassKg).toBeGreaterThan(TRUCK.vehicle.referenceMassKg);
    expect(TRUCK.vehicle.planningMaxMassKg).toBeCloseTo(36287, -1);
  });

  it('RPM fits agree with retained observations; the 75 indicated mph outlier is flagged', () => {
    for (const o of TRUCK.rpmObservations) {
      const k = o.gear === 12 ? TRUCK.rpmPerMph.gear12 : TRUCK.rpmPerMph.gear11;
      const err = Math.abs(k * o.groundMph - o.rpm) / o.rpm;
      if (o.excluded) expect(err).toBeGreaterThan(0.05);
      else expect(err).toBeLessThan(0.05);
    }
  });

  it('effective ratios follow from RPM/mph and tire revs per mile', () => {
    const wheelPerMph = TRUCK.priors.tireRevPerMile / 60;
    expect(TRUCK.rpmPerMph.gear12 / wheelPerMph).toBeCloseTo(TRUCK.effectiveRatio.gear12, 1);
    expect(TRUCK.rpmPerMph.gear11 / wheelPerMph).toBeCloseTo(TRUCK.effectiveRatio.gear11, 1);
  });

  it('corrects the dash trip distance and MPG without changing the implied gallons', () => {
    expect(TRUCK.groundMilesPerDashMile).toBeCloseTo(33 / 34.5, 8);
    expect(TRUCK.observedTrip.miles).toBeCloseTo(4191.77, 2);
    expect(TRUCK.observedTrip.mpg).toBe(7.75);
    expect(TRUCK.observedTrip.estimatedFuelGal).toBeCloseTo(4382.3 / 8.1, 8);
  });

  it('flat fixture is self-consistent', () => {
    expect(TRUCK.flatFixture.mph / TRUCK.flatFixture.mpg).toBeCloseTo(TRUCK.flatFixture.galPerH, 2);
  });
});
