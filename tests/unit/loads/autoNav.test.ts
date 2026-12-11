import { describe, expect, it } from 'vitest';
import { waitForLoadProfile } from '../../../src/loads/autoNav';
import { createStore, defaultState, type AppState } from '../../../src/state/store';

const PROFILE = { fake: true } as unknown as NonNullable<AppState['profile']>;

function setup(state: Partial<AppState>) {
  const store = createStore({ ...defaultState(), routeSource: { kind: 'load', loadId: 'L1' }, ...state });
  let timeout: (() => void) | null = null;
  const p = waitForLoadProfile({ store, loadId: 'L1', sleep: async () => undefined, setTimeout: (fn) => { timeout = fn; } });
  return { store, p, fireTimeout: () => timeout?.() };
}

describe('waitForLoadProfile', () => {
  it('resolves true once the route and its profile are ready', async () => {
    const t = setup({ routeStatus: 'loading', profileStatus: 'idle' });
    await Promise.resolve();
    t.store.set({ routeStatus: 'ready' });
    t.store.set({ profileStatus: 'ready', profile: PROFILE });
    expect(await t.p).toBe(true);
  });
  it('resolves true at once when they are already ready', async () => {
    const t = setup({ routeStatus: 'ready', profileStatus: 'ready', profile: PROFILE });
    expect(await t.p).toBe(true);
  });
  it('resolves false when routing fails', async () => {
    const t = setup({ routeStatus: 'loading' });
    await Promise.resolve();
    t.store.set({ routeStatus: 'error' });
    expect(await t.p).toBe(false);
  });
  it('resolves false when the user picks another route', async () => {
    const t = setup({ routeStatus: 'loading' });
    await Promise.resolve();
    t.store.set({ routeSource: { kind: 'user' } });
    expect(await t.p).toBe(false);
  });
  it('resolves false on timeout', async () => {
    const t = setup({ routeStatus: 'loading' });
    await Promise.resolve();
    t.fireTimeout();
    expect(await t.p).toBe(false);
  });
});
