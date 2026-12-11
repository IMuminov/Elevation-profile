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

describe('dollars', () => {
  it('writes whole dollars in full, with a real minus', async () => {
    const { dollars } = await import('../../../src/loads/format');
    expect(dollars(3400)).toBe('$3,400');
    expect(dollars(1486.6)).toBe('$1,487');
    expect(dollars(-212.4)).toBe('−$212');
    expect(dollars(0)).toBe('$0');
  });
});
