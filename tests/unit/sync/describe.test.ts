import { describe, expect, it } from 'vitest';
import { chipText, describeChange } from '../../../src/sync/describe';
import type { Change } from '../../../src/sync/types';

const ch = (kind: Change['kind'], path: string, body: unknown, state: Change['state'] = 'waiting'): Change => ({ id: 'c', kind, path, body, createdAt: 1, tries: 0, state });

describe('describeChange', () => {
  it('says what each change is', () => {
    expect(describeChange(ch('fuelup.add', '/fuelups', { gallons: 98.5 }))).toBe('Fill-up 98.5 gal');
    expect(describeChange(ch('fuelup.delete', '/fuelups/F1/delete', {}))).toBe('Delete a fill-up');
    expect(describeChange(ch('load.rate', '/loads/L1/rate', { rate: 2500 }))).toBe('Rate $2,500 for a load');
    expect(describeChange(ch('load.text', '/loads', { text: 'x' }))).toBe('A new load');
  });
});
describe('chipText', () => {
  it('is empty with no changes', () => { expect(chipText([])).toBeNull(); });
  it('counts waiting and refused changes', () => {
    expect(chipText([ch('load.rate', '/loads/L1/rate', {})])).toMatchObject({ text: '1 not sent yet', warn: false });
    expect(chipText([ch('load.rate', '/loads/L1/rate', {}, 'refused')])).toMatchObject({ text: '1 could not be saved', warn: true });
  });
});
