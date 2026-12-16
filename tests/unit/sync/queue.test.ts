import { describe, expect, it } from 'vitest';
import { backoffMs, compact, discard, enqueue, next, outcomeOf, reopen, settle } from '../../../src/sync/queue';
import type { Change } from '../../../src/sync/types';

const ch = (id: string, over: Partial<Change> = {}): Change => ({ id, kind: 'load.rate', path: '/loads/L1/rate', body: { rate: 1 }, createdAt: Number(id.replace(/\D/g, '')) || 1, tries: 0, state: 'waiting', ...over });

describe('queue', () => {
  it('sends the oldest waiting change first; refused ones do not block', () => {
    const q = [ch('a1', { state: 'refused' }), ch('a2'), ch('a3')];
    expect(next(q)?.id).toBe('a2');
    expect(next([])).toBeNull();
    expect(next([ch('a1', { state: 'refused' })])).toBeNull();
  });
  it('maps http results to outcomes', () => {
    expect(outcomeOf(null, '').kind).toBe('retry');
    expect(outcomeOf(500, '').kind).toBe('retry');
    expect(outcomeOf(429, '').kind).toBe('retry');
    expect(outcomeOf(408, '').kind).toBe('retry');
    expect(outcomeOf(401, '').kind).toBe('login');
    expect(outcomeOf(200, '').kind).toBe('sent');
    expect(outcomeOf(400, 'Bad rate')).toEqual({ kind: 'refused', message: 'Bad rate' });
    expect(outcomeOf(404, '')).toMatchObject({ kind: 'refused' });
  });
  it('settles: sent removes, retry counts, refused keeps the message', () => {
    const q = [ch('a1'), ch('a2')];
    expect(settle(q, 'a1', { kind: 'sent' }).map((c) => c.id)).toEqual(['a2']);
    expect(settle(q, 'a1', { kind: 'retry' })[0]).toMatchObject({ tries: 1, state: 'waiting' });
    expect(settle(q, 'a1', { kind: 'refused', message: 'No' })[0]).toMatchObject({ state: 'refused', message: 'No', tries: 1 });
  });
  it('discards and reopens', () => {
    const q = [ch('a1', { state: 'refused', message: 'x' }), ch('a2')];
    expect(discard(q, 'a1').map((c) => c.id)).toEqual(['a2']);
    expect(reopen(q, 'a1')[0]).toMatchObject({ state: 'waiting', message: undefined });
    expect(reopen(q, 'a2')[1]).toBe(q[1]);
  });
  it('enqueue appends', () => {
    expect(enqueue([ch('a1')], ch('a2')).map((c) => c.id)).toEqual(['a1', 'a2']);
  });
  it('a delete of a waiting fill-up removes both', () => {
    const add = ch('a1', { kind: 'fuelup.add', path: '/fuelups', body: { id: 'F1' } });
    const del = ch('a2', { kind: 'fuelup.delete', path: '/fuelups/F1/delete', body: {} });
    const other = ch('a3');
    expect(compact([add, del, other]).map((c) => c.id)).toEqual(['a3']);
    expect(compact([del, other]).map((c) => c.id)).toEqual(['a2', 'a3']);
  });
  it('keeps both when the add was tried (it may have reached the bot) or is being sent', () => {
    const add = ch('a1', { kind: 'fuelup.add', path: '/fuelups', body: { id: 'F1' } });
    const del = ch('a2', { kind: 'fuelup.delete', path: '/fuelups/F1/delete', body: {} });
    expect(compact([{ ...add, tries: 1 }, del]).map((c) => c.id)).toEqual(['a1', 'a2']);
    expect(compact([add, del], 'a1').map((c) => c.id)).toEqual(['a1', 'a2']);
    expect(compact([add, del], 'other').map((c) => c.id)).toEqual([]);
  });
  it('backs off 0, 5, 15, 60 s and stays at 60 s', () => {
    expect([0, 1, 2, 3, 4, 9].map(backoffMs)).toEqual([0, 5000, 15000, 60000, 60000, 60000]);
  });
});
