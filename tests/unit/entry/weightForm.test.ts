import { describe, expect, it } from 'vitest';
import { ENTRY } from '../../../src/config';
import { cargoLine, checkWeight, parseLbs } from '../../../src/entry/weightForm';

describe('parseLbs', () => {
  it.each([['78000', 78000], ['78,000', 78000], ['78k', 78000], ['78,000 lbs', 78000], ['78000 lb.', 78000], ['77.5k', 77500]])('%s', (t, n) => expect(parseLbs(t)).toBe(n));
  it.each([['abc'], [''], ['78 000']])('refuses %j', (t) => expect(parseLbs(t)).toBeNull());
});
describe('checkWeight', () => {
  it('accepts a gross above the empty truck, up to the limit', () => {
    expect(checkWeight('78,000', ENTRY.weight)).toEqual({ ok: true, scaleLbs: 78000 });
    expect(checkWeight('150000', ENTRY.weight).ok).toBe(true);
  });
  it('refuses nonsense, over the limit, and not more than the empty truck', () => {
    expect(checkWeight('x', ENTRY.weight).ok).toBe(false);
    expect(checkWeight('150001', ENTRY.weight).ok).toBe(false);
    const t = checkWeight('35000', ENTRY.weight);
    expect(!t.ok && t.error).toMatch(/empty truck and trailer/);
  });
  it('says what the load alone weighs', () => {
    expect(cargoLine('78000', ENTRY.weight)).toBe('Load alone: 43,000 lb (truck and trailer 35,000 lb)');
    expect(cargoLine('1', ENTRY.weight)).toBe('');
  });
});
