import { describe, expect, it } from 'vitest';
import { bytesToBase64 } from '../../../src/native/saveFile';

describe('bytesToBase64', () => {
  it('matches Buffer for small and large data', () => {
    for (const n of [0, 1, 2, 3, 100, 0x6000, 0x6001, 200_000]) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 7) % 256);
      expect(bytesToBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
    }
  });
});
