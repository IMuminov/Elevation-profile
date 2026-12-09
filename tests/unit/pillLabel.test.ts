import { describe, expect, it } from 'vitest';
import { pickPillText, pillCandidates } from '../../src/ui/pillLabel';

const parts = {
  start: 'Christopher Columbus Highway, Altoona, Pennsylvania',
  end: 'Postal Bulk Mail Facility, Denver, Colorado',
  facts: ' · 1,742 mi · 26 h',
  distance: '1,742 mi',
};

describe('pill label', () => {
  it('degrades from detailed to city to state to icon-only', () => {
    const c = pillCandidates(parts);
    expect(c[0]).toContain('26 h');
    expect(c).toContain('Altoona → Denver');
    expect(c).toContain('Pennsylvania → Colorado');
    expect(c[c.length - 1]).toBe('');
  });
  it('picks the longest that fits', () => {
    const c = pillCandidates(parts);
    expect(pickPillText(c, (t) => t.length <= 30)).toBe('Altoona → Denver');
    expect(pickPillText(c, (t) => t.length <= 25 && t.includes('Pennsylvania'))).toBe('Pennsylvania → Colorado');
    expect(pickPillText(c, (t) => t.length <= 5)).toBe('');
  });
  it('handles an unplanned route', () => {
    expect(pillCandidates({ facts: '', distance: '' })).toEqual(['Plan a route', '']);
  });
});
