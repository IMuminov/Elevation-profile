// @vitest-environment jsdom
// The Today page against a fake loads service: logged out, failed reads (with a toast), re-reading while open, deep links.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Load } from '../../../src/loads/api';
import type { LoadsStatus } from '../../../src/loads/service';
import { createStore, defaultState } from '../../../src/state/store';

vi.mock('../../../src/money/fx', async (orig) => {
  const m = await orig<typeof import('../../../src/money/fx')>();
  const fx = { get: () => null, refresh: async () => null, subscribe: () => () => undefined };
  return { ...m, sharedFx: () => fx };
});
const toasts: string[] = [];
vi.mock('../../../src/ui/toast', () => ({ toast: (msg: string) => { toasts.push(msg); return document.createElement('div'); } }));

const { mountTodayPage } = await import('../../../src/today/page');
const { createWorkService } = await import('../../../src/work/service');
const { defaultCosts } = await import('../../../src/money/costs');
const { LOADS } = await import('../../../src/config');

const stop = (when: string, city: string, state: string) => ({ when, address: `${city}, ${state}`, zip: null, city, state });
const NORATE: Load = { id: 'T2', loadNo: 'T2', broker: null, pickup: stop('12-14-2026', 'Dallas', 'TX'), delivery: stop('12-15-2026', 'Atlanta', 'GA'), miles: { deadhead: 0, loaded: 780, total: 780 }, rate: null, weight: null, equipment: null, commodity: null };
const NOW = Date.parse('2026-12-09T15:00:00Z');

function fakeService(init: Partial<LoadsStatus>, loads: Load[] = []) {
  let st: LoadsStatus = { phase: 'idle', text: '', loginNote: '', loggedIn: true, readAt: null, asOf: null, stale: false, ...init };
  let current = loads;
  const subs = new Set<() => void>();
  return {
    current: () => current,
    status: () => st,
    refresh: vi.fn(async () => undefined),
    refreshIfStale: vi.fn(async () => undefined),
    subscribe: (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn); }; },
    emit(next: Partial<LoadsStatus>, l?: Load[]) { st = { ...st, ...next }; if (l) current = l; for (const f of subs) f(); },
  };
}

function mount(svc: ReturnType<typeof fakeService>) {
  const app = document.createElement('div');
  document.body.append(app);
  // the app's one work model over the same loads (Part 12: Today reads it)
  const none = <T,>(v: T) => ({ get: () => v, subscribe: () => () => undefined });
  const work = createWorkService({
    loads: { get: () => svc.current(), subscribe: (fn) => svc.subscribe(fn) }, fillups: none([]), costs: none(defaultCosts()), settlements: none([]),
    estimates: none(new Map()), now: () => NOW,
  });
  const deps = { store: createStore(defaultState()), service: svc, showMoney: vi.fn(), openLoad: vi.fn(), openWeek: vi.fn(), openRoute: vi.fn(), showSettings: vi.fn(), now: () => NOW, work: async () => work };
  const page = mountTodayPage(app, deps);
  return { app, page, deps };
}

/** Lets the work model (asked for asynchronously) arrive. */
const flush = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

beforeEach(() => { vi.useFakeTimers({ now: NOW, toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] }); toasts.length = 0; localStorage.clear(); });
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

describe('Today page', () => {
  it('logged out: asks to log in on Money and does not read the bot', () => {
    const svc = fakeService({ loggedIn: false });
    const { app, page, deps } = mount(svc);
    page.open();
    expect(app.textContent).toContain('Log in on the Weeks page');
    expect(app.textContent).not.toContain('Nothing needs attention');
    expect(svc.refreshIfStale).not.toHaveBeenCalled();
    [...app.querySelectorAll('button')].find((b) => b.textContent === 'Log in on Weeks')!.click();
    expect(deps.showMoney).toHaveBeenCalled();
  });

  it('a failed first read shows an error with Try again and a toast, once per visit', () => {
    const svc = fakeService({ phase: 'updating' });
    const { app, page } = mount(svc);
    page.open();
    expect(app.querySelector('.ns-skeleton')).not.toBeNull();
    svc.emit({ phase: 'error', text: 'No connection' });
    expect(app.querySelector('.td-error')?.textContent).toContain('No connection');
    expect(toasts).toEqual(['Could not read your loads. No connection']);
    svc.emit({ phase: 'updating' });
    svc.emit({ phase: 'error', text: 'No connection' });
    expect(toasts).toHaveLength(1);
    [...app.querySelectorAll('button')].find((b) => b.textContent === 'Try again')!.click();
    expect(svc.refresh).toHaveBeenCalled();
  });

  it('re-reads the bot on open, on the poll and on coming back; stops when closed', () => {
    const svc = fakeService({ phase: 'updated', readAt: NOW }, [NORATE]);
    const { page } = mount(svc);
    page.open();
    expect(svc.refreshIfStale).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(LOADS.pollMs);
    expect(svc.refreshIfStale).toHaveBeenCalledTimes(2);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(svc.refreshIfStale).toHaveBeenCalledTimes(3);
    page.close();
    vi.advanceTimersByTime(LOADS.pollMs * 3);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(svc.refreshIfStale).toHaveBeenCalledTimes(3);
  });

  it('a poll that changes nothing keeps the page (and the focus) as it was', async () => {
    const svc = fakeService({ phase: 'updated', readAt: NOW }, [NORATE]);
    const { app, page } = mount(svc);
    page.open();
    await flush();
    const btn = app.querySelector<HTMLButtonElement>('[data-fkey="open-route"]')!;
    btn.focus();
    svc.emit({ phase: 'updating' });
    svc.emit({ phase: 'updated' }, [{ ...NORATE }]);
    vi.advanceTimersByTime(60_000);
    expect(app.querySelector('[data-fkey="open-route"]')).toBe(btn);
    expect(document.activeElement).toBe(btn);
  });

  it('attention rows open the load; the card opens the load and its route', async () => {
    const svc = fakeService({ phase: 'updated', readAt: NOW }, [NORATE]);
    const { app, page, deps } = mount(svc);
    page.open();
    await flush();
    app.querySelector<HTMLButtonElement>('[data-fkey="att:rate:T2"]')!.click();
    expect(deps.openLoad).toHaveBeenCalledWith('T2');
    app.querySelector<HTMLButtonElement>('[data-fkey="open-route"]')!.click();
    expect(deps.openRoute).toHaveBeenCalledWith(NORATE);
  });

  it('saved loads and a failed re-read: the loads stay, a note and a toast say so', async () => {
    const svc = fakeService({ phase: 'updated', readAt: NOW }, [NORATE]);
    const { app, page } = mount(svc);
    page.open();
    await flush();
    svc.emit({ phase: 'error', text: 'Not updated: down' });
    expect(app.querySelector('.td-stale')?.textContent).toBe('Not updated: down');
    expect(app.textContent).toContain('Dallas');
    expect(toasts).toEqual(['Could not update your loads. Showing what is saved.']);
  });
  it('the money counters start when the truck leaves the shipper: none while waiting there (owner, 2026-12-14)', async () => {
    // NOW is 09:00 in Dallas: the pickup window 08:00–12:00 is under way, the truck is at the shipper
    const waiting: Load = { ...NORATE, id: 'W1', loadNo: 'W1', rate: 3000, pickup: stop('12-09-2026 08:00-12:00', 'Dallas', 'TX'), delivery: stop('12-10-2026 17:00', 'Atlanta', 'GA') };
    const { app, page } = mount(fakeService({ phase: 'updated', readAt: NOW }, [waiting]));
    page.open();
    await flush();
    expect(app.textContent).toContain('At shipper');
    expect(app.querySelector('.td-counters')).toBeNull();
    app.remove();
    // left the shipper at 06:00: loaded, the counters run
    const loaded: Load = { ...waiting, id: 'W2', loadNo: 'W2', pickup: stop('12-09-2026 06:00', 'Dallas', 'TX') };
    const b = mount(fakeService({ phase: 'updated', readAt: NOW }, [loaded]));
    b.page.open();
    await flush();
    expect(b.app.textContent).toContain('Loaded');
    expect(b.app.querySelector('.td-counters')).not.toBeNull();
    b.app.remove();
  });
});
