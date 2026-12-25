// @vitest-environment jsdom
// The row on Settings (Android app only), the typed numbers, and logging out. Made-up figures.
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => { delete window.ElevationNative; localStorage.clear(); document.body.replaceChildren(); vi.resetModules(); });

const app = (): void => { window.ElevationNative = { postMessage: () => {}, onmessage: null }; };
const stack = { push: vi.fn(), pop: vi.fn() } as never;

describe('the Driving habits row', () => {
  it('is nowhere in a browser', async () => {
    const { createHabitsRow } = await import('../../../src/driver-page/row');
    expect(createHabitsRow(stack, {} as never)).toBeNull();
  });
  it('is there inside the Android app', async () => {
    app();
    const { createHabitsRow } = await import('../../../src/driver-page/row');
    expect(createHabitsRow(stack, {} as never)!.textContent).toBe('Driving habits');
  });
});

describe('the tightness numbers', () => {
  it('start empty with no examples, refuse a wrong set and keep a good one', async () => {
    const { openScaleScreen } = await import('../../../src/driver-page/inputScreens');
    const push = vi.fn(), pop = vi.fn(), changed = vi.fn();
    openScaleScreen({ push, pop } as never, changed);
    const screen = (push.mock.calls[0]![0] as { content: HTMLElement }).content;
    document.body.append(screen);
    const inputs = [...screen.querySelectorAll('input')];
    expect(inputs.map((i) => [i.value, i.placeholder])).toEqual(Array(5).fill(['', '']));
    const submit = (values: string[]): void => { inputs.forEach((i, k) => { i.value = values[k]!; }); screen.querySelector('form')!.requestSubmit(); };
    submit(['21', '23', '22', '31', '47']);
    expect(screen.querySelector('[role="alert"]')!.textContent).toBe('Each number must be bigger than the one before it.');
    submit(['21', '23', '', '31', '47']);
    expect(screen.querySelector('[role="alert"]')!.textContent).toContain('all five');
    expect(changed).not.toHaveBeenCalled();
    submit(['21', '23,5', '27', '31', '47']);
    expect(JSON.parse(localStorage.getItem('ep:driver-bands')!)).toEqual({ floor: 21, veryTight: 23.5, tight: 27, relaxed: 31, open: 47 });
    expect(pop).toHaveBeenCalledOnce();
  });
});

describe('logging out', () => {
  it('erases the habit numbers, choices and kept readings', async () => {
    for (const k of ['ep:driver-bands', 'ep:driver-prefs', 'ep:launches:v1']) localStorage.setItem(k, '{}');
    vi.doMock('../../../src/sync/shared', () => ({ sharedOutbox: () => ({ load: async () => {}, changes: () => [], clear: async () => {} }), loadsCopy: { clear: async () => {} } }));
    const { logOut } = await import('../../../src/sync/logout');
    expect(await logOut()).toBe(true);
    expect(['ep:driver-bands', 'ep:driver-prefs', 'ep:launches:v1'].map((k) => localStorage.getItem(k))).toEqual([null, null, null]);
  });
});
