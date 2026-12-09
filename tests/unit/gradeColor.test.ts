import { describe, expect, it } from 'vitest';
import { gradeColor } from '../../src/ui/gradeColor';

describe('gradeColor', () => {
  it('uphill is green, downhill is red, flat is neutral', () => {
    expect(gradeColor(8, false)).toMatch(/^hsl\(130 80%/);
    expect(gradeColor(-8, false)).toMatch(/^hsl\(0 80%/);
    expect(gradeColor(0, false)).toMatch(/ 0% /);
  });
  it('saturation grows with steepness and saturates', () => {
    expect(gradeColor(2, false)).toBe('hsl(130 20% 32%)');
    expect(gradeColor(20, false)).toBe(gradeColor(8, false));
    expect(gradeColor(NaN, true)).toBe('hsl(130 0% 62%)');
  });
});
