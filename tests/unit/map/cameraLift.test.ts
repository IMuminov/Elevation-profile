import { describe, expect, it } from 'vitest';
import { liftFor } from '../../../src/map/cameraLift';

describe('liftFor (high tilts keep the camera in the air)', () => {
  it('does nothing up to the tilt where the camera would come lower than the share of its distance', () => {
    expect(liftFor(0, 10_000, 0.3)).toBe(0);
    expect(liftFor(45, 10_000, 0.3)).toBe(0);
    expect(liftFor(72, 10_000, 0.3)).toBe(0); // cos 72° ≈ 0.309
  });
  it('raises the looked-at point so the camera stays at the share of its distance', () => {
    expect(liftFor(90, 10_000, 0.3)).toBeCloseTo(3000);
    const p = 80;
    const lift = liftFor(p, 10_000, 0.3);
    expect(lift + Math.cos((p * Math.PI) / 180) * 10_000).toBeCloseTo(3000);
  });
  it('scales with the distance (zoom)', () => {
    expect(liftFor(90, 2000, 0.3)).toBeCloseTo(600);
  });
});
