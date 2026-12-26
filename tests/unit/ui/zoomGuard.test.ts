import { describe, expect, it } from 'vitest';
import { strayZoom } from '../../../src/ui/zoomGuard';

describe('strayZoom', () => {
  it('is an enlarged page nobody enlarged', () => {
    expect(strayZoom(1.6, false)).toBe(true);
    expect(strayZoom(1, false)).toBe(false);
    expect(strayZoom(1.01, false)).toBe(false);
  });
  it('is never the reader\'s own zoom', () => expect(strayZoom(1.6, true)).toBe(false));
});
