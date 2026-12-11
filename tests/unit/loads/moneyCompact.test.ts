import { describe, expect, it } from 'vitest';
import { moneyCompact } from '../../../src/loads/format';

describe('moneyCompact', () => {
  it('rounds to whole dollars', () => {
    expect(moneyCompact(1234.56)).toBe('$1,235');
    expect(moneyCompact(842.4)).toBe('$842');
  });
  it('shortens round hundreds', () => {
    expect(moneyCompact(10500)).toBe('$10.5K');
    expect(moneyCompact(20000)).toBe('$20K');
    expect(moneyCompact(1000)).toBe('$1K');
    expect(moneyCompact(900)).toBe('$900');
  });
  it('handles negatives', () => {
    expect(moneyCompact(-150)).toBe('-$150');
  });
});
