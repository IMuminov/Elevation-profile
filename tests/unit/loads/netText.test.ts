import { describe, expect, it } from 'vitest';
import { netText } from '../../../src/loads/loadView';

describe('netText', () => {
  it('writes the net under the gross, never colour-only', () => {
    expect(netText(1487.4)).toBe('net $1,487');
    expect(netText(-212.2)).toBe('net −$212');
    expect(netText(null)).toBe('net —');
  });
});
