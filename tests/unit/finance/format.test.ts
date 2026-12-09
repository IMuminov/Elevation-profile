import { describe, expect, it } from 'vitest';
import { parseCents, periodLabel, query, usd } from '../../../src/finance/format';
import type { Period } from '../../../src/finance/types';

describe('finance format', () => {
  it('formats cents and negatives', () => {
    expect(usd(240000)).toBe('$2,400.00');
    expect(usd(-66642)).toBe('−$666.42');
    expect(usd(null)).toBe('—');
  });
  it('parses typed dollars to integer cents and rejects junk', () => {
    expect(parseCents('$1,234.5')).toBe(123450);
    expect(parseCents('12')).toBe(1200);
    expect(parseCents('0.07')).toBe(7);
    expect(parseCents('1.234')).toBeNull();
    expect(parseCents('abc')).toBeNull();
  });
  it('builds query strings without empty values', () => {
    expect(query({ kind: 'week', anchor: undefined, q: '', limit: 50 })).toBe('?kind=week&limit=50');
    expect(query({})).toBe('');
  });
  it('labels periods', () => {
    const base = { anchor: '2026-12-09', week_id: 'w', status: 'open', today: '2026-12-09', prev_anchor: null, next_anchor: null, timezone: 'America/New_York' } as const;
    expect(periodLabel({ ...base, kind: 'month', start: '2026-12-01', end: '2026-12-31', week_id: null, status: null } as Period)).toBe('December 2026');
    expect(periodLabel({ ...base, kind: 'week', start: '2026-12-06', end: null } as Period)).toMatch(/Dec 6.*now · open/);
    expect(periodLabel({ ...base, kind: 'week', start: '2026-12-06', end: null, week_id: null } as Period)).toBe('No week here');
  });
});
