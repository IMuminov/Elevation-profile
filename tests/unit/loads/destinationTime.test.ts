import { expect, it } from 'vitest';
import { destinationTime } from '../../../src/loads/time';

it('writes a moment on the destination state\'s clock, and says so when the state is unknown', () => {
  const at = Date.UTC(2026, 0, 1, 18);
  expect(destinationTime(at, { when: null, address: '100 Example St, Newark, NJ 07101', zip: '07101' })).toContain('EST');
  expect(destinationTime(at, null)).toContain('(device time)');
});
