import { describe, expect, it } from 'vitest';
import type { AttentionItem } from '../../../src/today/attention';
import { attentionTarget, failureToast, todayView } from '../../../src/today/state';

const st = (phase: 'idle' | 'updating' | 'updated' | 'error', loggedIn = true, readAt: number | null = null) => ({ phase, loggedIn, readAt });

describe('todayView', () => {
  it('asks for the login when none is saved, whatever else', () => {
    expect(todayView(st('idle', false), 0)).toBe('login');
    expect(todayView(st('error', false), 0)).toBe('login');
    expect(todayView(st('updated', false, 1), 3)).toBe('login');
  });
  it('shows saved loads even while updating or after a failed read', () => {
    expect(todayView(st('updating'), 2)).toBe('ready');
    expect(todayView(st('error', true, 1), 2)).toBe('ready');
  });
  it('a failed first read is an error, not an empty Today', () => {
    expect(todayView(st('error'), 0)).toBe('error');
  });
  it('loading until the bot has answered; then an empty Today', () => {
    expect(todayView(st('idle'), 0)).toBe('loading');
    expect(todayView(st('updating'), 0)).toBe('loading');
    expect(todayView(st('updated', true, 5), 0)).toBe('ready');
    expect(todayView(st('updating', true, 5), 0)).toBe('ready'); // a re-read of an empty list does not flash the skeleton
  });
});

describe('failureToast', () => {
  it('says what is shown', () => {
    expect(failureToast({ text: 'Not updated: down' }, 2)).toBe('Could not update your loads. Showing what is saved.');
    expect(failureToast({ text: 'No connection' }, 0)).toBe('Could not read your loads. No connection');
  });
});

describe('attentionTarget', () => {
  const item = (o: Partial<AttentionItem>): AttentionItem => ({ id: 'x', kind: 'no-rate', title: 't', detail: 'd', ...o });
  it('a load item opens the load; a statement item opens its pay week', () => {
    expect(attentionTarget(item({ loadId: 'L1', weekKey: '2026-12-07' }))).toEqual({ kind: 'load', id: 'L1' });
    expect(attentionTarget(item({ kind: 'fuel-pending', loadId: 'L2' }))).toEqual({ kind: 'load', id: 'L2' });
    expect(attentionTarget(item({ kind: 'statement', weekKey: '2026-11-30' }))).toEqual({ kind: 'week', monday: '2026-11-30' });
    expect(attentionTarget(item({ kind: 'statement' }))).toBeNull();
  });
});
