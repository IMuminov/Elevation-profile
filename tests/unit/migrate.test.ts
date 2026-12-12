import { describe, expect, it } from 'vitest';
import { migrateExaggeration } from '../../src/state/migrate';

describe('migrateExaggeration (1–10×, default 3×)', () => {
  it('resets values from builds without a schema (old 1–3× slider)', () => {
    expect(migrateExaggeration(1.5, undefined, undefined)).toBe(3);
    expect(migrateExaggeration(2, undefined, true)).toBe(3);
  });
  it('resets the untouched 1× default of the 1–100× build', () => {
    expect(migrateExaggeration(1, 2, true)).toBe(3);
  });
  it('resets the old 50× default but keeps a chosen 50× (clamped)', () => {
    expect(migrateExaggeration(50, 2, undefined)).toBe(3);
    expect(migrateExaggeration(50, 2, true)).toBe(10);
  });
  it('keeps valid custom values and clamps values above 10×', () => {
    expect(migrateExaggeration(7, 2, true)).toBe(7);
    expect(migrateExaggeration(7.3, 2, true)).toBe(7.5);
    expect(migrateExaggeration(25, 2, true)).toBe(10);
    expect(migrateExaggeration(100, 2, true)).toBe(10);
  });
  it('keeps current-schema values, including a deliberate 1×', () => {
    expect(migrateExaggeration(1, 3, true)).toBe(1);
    expect(migrateExaggeration(4.4, 3, true)).toBe(4.5); // the slider's 0.5× step
    expect(migrateExaggeration(1.5, 3, true)).toBe(1.5);
    expect(migrateExaggeration(4.2, 3, true)).toBe(4);
    expect(migrateExaggeration(0, 3, true)).toBe(1);
  });
  it('falls back to the default for garbage', () => {
    expect(migrateExaggeration('9', 3, true)).toBe(3);
    expect(migrateExaggeration(Number.NaN, 3, true)).toBe(3);
  });
});
