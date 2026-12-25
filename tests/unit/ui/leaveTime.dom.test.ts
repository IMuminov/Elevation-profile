// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createStore, defaultState } from '../../../src/state/store';
import { createTollStore } from '../../../src/tolls/state';
import { createLeaveTime, toLocalInput } from '../../../src/ui/leaveTime';

const NOW = new Date(2026, 11, 20, 12, 0).getTime();
function setup() {
  const store = createStore(defaultState());
  const tolls = createTollStore(null);
  const el = createLeaveTime(store, tolls, () => NOW);
  const input = el.querySelector('input')!;
  const pick = (ts: number) => { input.value = toLocalInput(ts); input.dispatchEvent(new Event('change')); };
  return { store, tolls, el, input, pick, note: () => el.querySelector('.rc-note')!.textContent };
}

describe('Leave on the route card', () => {
  it('sets the leave time, and Now puts it back', () => {
    const t = setup();
    expect(t.note()).toContain('Leaving now');
    t.pick(NOW + 6 * 3_600_000);
    expect(t.tolls.get().settings.departure).toBe(NOW + 6 * 3_600_000);
    expect(t.note()).toContain('worked out for this time');
    t.el.querySelector('button')!.click();
    expect(t.tolls.get().settings.departure).toBeNull();
    expect(t.input.value).toBe('');
  });

  it('says when the time has passed', () => {
    const t = setup();
    t.pick(NOW - 3_600_000);
    expect(t.note()).toContain('has passed');
  });

  it('driving hides it and leaves now', () => {
    const t = setup();
    t.pick(NOW + 3_600_000);
    t.store.set({ liveMode: 'gps' });
    expect(t.el.hidden).toBe(true);
    expect(t.tolls.get().settings.departure).toBeNull();
    t.store.set({ liveMode: 'off' });
    expect(t.el.hidden).toBe(false);
  });
});
