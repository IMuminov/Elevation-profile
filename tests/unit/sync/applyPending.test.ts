import { describe, expect, it } from 'vitest';
import type { Load, LoadsData } from '../../../src/loads/api';
import { applyPending, deletedFillupIds, targetId } from '../../../src/sync/applyPending';
import type { Change } from '../../../src/sync/types';

const load = (id: string): Load => ({ id, loadNo: id, broker: 'Made-up Freight', pickup: null, delivery: null, miles: { deadhead: null, loaded: 100, total: 100 }, rate: null, weight: null, equipment: null, commodity: null });
const data = (): LoadsData => ({ loads: [load('L1'), load('L2')], fuelups: [] } as unknown as LoadsData);
const ch = (kind: Change['kind'], path: string, body: unknown, over: Partial<Change> = {}): Change => ({ id: 'c1', kind, path, body, createdAt: Date.parse('2026-12-14T12:00:00Z'), tries: 0, state: 'waiting', ...over });
const NOW = new Date('2026-12-14T13:00:00Z');

describe('applyPending', () => {
  it('finds the id in a path', () => {
    expect(targetId('/loads/L1/rate')).toBe('L1');
    expect(targetId('/fuelups/F9/delete')).toBe('F9');
    expect(targetId('/fuelups')).toBeNull();
  });
  it('returns the same data when nothing waits', () => {
    const d = data();
    expect(applyPending(d, [], NOW)).toBe(d);
    expect(applyPending(d, [ch('load.rate', '/loads/L1/rate', { rate: 5 }, { state: 'refused' })], NOW)).toBe(d);
  });
  it('shows a new rate as pending', () => {
    const out = applyPending(data(), [ch('load.rate', '/loads/L1/rate', { rate: 2500 })], NOW);
    expect(out.loads[0]).toMatchObject({ rate: 2500, pending: true });
    expect(out.loads[1]?.pending).toBeUndefined();
  });
  it('removes a load deleted in the app', () => {
    const out = applyPending(data(), [ch('load.delete', '/loads/L1/delete', {})], NOW);
    expect(out.loads.map((l) => l.id)).toEqual(['L2']);
  });
  it('adds a pending fill-up and a placeholder for a typed load', () => {
    const out = applyPending(data(), [
      ch('fuelup.add', '/fuelups', { id: 'F1', gallons: 100, pricePerGal: 3.5, place: { label: 'Made-up stop' } }),
      ch('load.text', '/loads', { text: 'made-up load text' }, { id: 'c2' }),
    ], NOW);
    const fu = out.fuelups as Array<Record<string, unknown>>;
    expect(fu).toHaveLength(1);
    expect(fu[0]).toMatchObject({ id: 'F1', totalUsd: 350, pending: true });
    expect(out.loads[0]).toMatchObject({ id: 'pending-c2', pending: true });
  });
  it('lists the fill-ups being deleted', () => {
    expect([...deletedFillupIds([ch('fuelup.delete', '/fuelups/F2/delete', {})])]).toEqual(['F2']);
  });
});
