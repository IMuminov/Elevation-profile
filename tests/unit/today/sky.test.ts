import { describe, expect, it } from 'vitest';
import { skyOf } from '../../../src/today/sky';

describe('skyOf', () => {
  it('reads the WMO codes', () => {
    expect(skyOf(0, true)).toBe('clear');
    expect(skyOf(1, false)).toBe('night');
    expect(skyOf(3, true)).toBe('cloudy');
    expect(skyOf(45, true)).toBe('fog');
    expect(skyOf(61, true)).toBe('rain');
    expect(skyOf(81, false)).toBe('rain');
    expect(skyOf(73, true)).toBe('snow');
    expect(skyOf(86, true)).toBe('snow');
    expect(skyOf(95, true)).toBe('storm');
    expect(skyOf(null, true)).toBe('cloudy');
  });
});
