// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LoadsError, type Load, type LoadsData } from '../../../src/loads/api';
import { loadAuth, saveAuth } from '../../../src/loads/auth';
import { createLoadsService } from '../../../src/loads/service';

const load = (id: string): Load => ({ id, rate: 1000 } as unknown as Load);
const data = (...ids: string[]): LoadsData => ({ loads: ids.map(load) });
const NOW = new Date('2026-12-12T15:04:00');

beforeEach(() => { localStorage.clear(); });

describe('createLoadsService', () => {
  it('asks nothing while logged out, and has no loads', async () => {
    const fetch = vi.fn(async () => data('a'));
    const svc = createLoadsService({ fetch, now: () => NOW });
    expect(await svc.ready()).toEqual([]);
    expect(await svc.sync()).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(svc.status().phase).toBe('idle');
  });

  it('reads the bot once for callers that ask together, and hands the loads to the fuel job', async () => {
    saveAuth({ kind: 'tg', value: 'x' });
    const fetch = vi.fn(async () => data('a', 'b'));
    const fuel = { hydrate: vi.fn(), setLoads: vi.fn() };
    const svc = createLoadsService({ fetch, fuel, now: () => NOW });
    const seen: string[] = [];
    svc.subscribe(() => seen.push(svc.status().phase));
    const [a, ok] = await Promise.all([svc.ready(), svc.sync()]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(a.map((l) => l.id)).toEqual(['a', 'b']);
    expect(ok).toBe(true);
    expect(seen).toEqual(['updating', 'updated']);
    expect(svc.status().text).toMatch(/^Updated 3:04/);
    expect(fuel.setLoads).toHaveBeenCalledTimes(1);
    // the loads are there now: ready() does not ask again, sync() does
    await svc.ready();
    expect(fetch).toHaveBeenCalledTimes(1);
    await svc.sync();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('keeps the saved loads when a later read fails, and says so', async () => {
    saveAuth({ kind: 'tg', value: 'x' });
    const fetch = vi.fn<() => Promise<LoadsData>>().mockResolvedValueOnce(data('a')).mockRejectedValueOnce(new Error('The bot is not reachable.'));
    const svc = createLoadsService({ fetch, now: () => NOW });
    await svc.ready();
    expect(await svc.sync()).toBe(false);
    expect(svc.current().map((l) => l.id)).toEqual(['a']);
    expect(svc.status()).toMatchObject({ phase: 'error', text: 'Not updated: The bot is not reachable.' });
  });

  it('reports the error itself when there is nothing saved', async () => {
    saveAuth({ kind: 'tg', value: 'x' });
    const svc = createLoadsService({ fetch: async () => { throw new Error('No connection'); }, now: () => NOW });
    expect(await svc.ready()).toEqual([]);
    expect(svc.status()).toMatchObject({ phase: 'error', text: 'No connection' });
  });

  it('drops a login the bot refuses and keeps the reason for the login screen', async () => {
    saveAuth({ kind: 'tg', value: 'x' });
    const fetch = vi.fn<() => Promise<LoadsData>>().mockResolvedValueOnce(data('a')).mockRejectedValueOnce(new LoadsError('login', 'Log in with Telegram again.'));
    const svc = createLoadsService({ fetch, now: () => NOW });
    await svc.ready();
    await svc.refresh();
    expect(loadAuth()).toBeNull();
    expect(svc.current()).toEqual([]);
    expect(svc.status()).toMatchObject({ phase: 'idle', loginNote: 'Log in with Telegram again.' });
  });
});
