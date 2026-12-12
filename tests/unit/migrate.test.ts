import { describe, expect, it } from 'vitest';
import { migrateExaggeration } from '../../src/state/migrate';

describe('migrateExaggeration (1–10× in 0.5× steps, default 1.5×)', () => {
  it('resets values from builds without a schema (old 1–3× slider)', () => {
    expect(migrateExaggeration(1.5, undefined, undefined)).toBe(1.5);
    expect(migrateExaggeration(2, undefined, true)).toBe(1.5);
  });
  it('resets the untouched 1× default of the 1–100× build', () => {
    expect(migrateExaggeration(1, 2, true)).toBe(1.5);
  });
  it('resets the old 50× default but keeps a chosen 50× (clamped)', () => {
    expect(migrateExaggeration(50, 2, undefined)).toBe(1.5);
    expect(migrateExaggeration(50, 2, true)).toBe(10);
  });
  it('keeps valid custom values from the 1–100× build and clamps values above 10×', () => {
    expect(migrateExaggeration(7, 2, true)).toBe(7);
    expect(migrateExaggeration(7.3, 2, true)).toBe(7.5);
    expect(migrateExaggeration(25, 2, true)).toBe(10);
    expect(migrateExaggeration(100, 2, true)).toBe(10);
  });
  it('moves the untouched 3× default of the 3× build to 1.5×, keeps its other values', () => {
    expect(migrateExaggeration(3, 3, true)).toBe(1.5);
    expect(migrateExaggeration(1, 3, true)).toBe(1);
    expect(migrateExaggeration(5, 3, true)).toBe(5);
    expect(migrateExaggeration(2.5, 3, true)).toBe(2.5);
  });
  it('keeps current-schema values, a deliberate 3× included, rounded to the 0.5× step', () => {
    expect(migrateExaggeration(3, 4, true)).toBe(3);
    expect(migrateExaggeration(1, 4, true)).toBe(1);
    expect(migrateExaggeration(1.5, 4, true)).toBe(1.5);
    expect(migrateExaggeration(4.4, 4, true)).toBe(4.5);
    expect(migrateExaggeration(4.2, 4, true)).toBe(4);
    expect(migrateExaggeration(0, 4, true)).toBe(1);
  });
  it('falls back to the default for garbage', () => {
    expect(migrateExaggeration('9', 4, true)).toBe(1.5);
    expect(migrateExaggeration(Number.NaN, 4, true)).toBe(1.5);
  });
});
