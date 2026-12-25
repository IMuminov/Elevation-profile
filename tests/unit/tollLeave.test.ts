import { describe, expect, it, vi } from 'vitest';
import { leaveSource, leaveTs } from '../../src/tolls/leave';
import { createTollStore } from '../../src/tolls/state';

describe('leave time', () => {
  it('is now when not set or passed, else the time set', () => {
    expect(leaveTs(null, 1000)).toBe(1000);
    expect(leaveTs(400, 1000)).toBe(1000);
    expect(leaveTs(5000, 1000)).toBe(5000);
  });

  it('tells its readers only when the time itself changes', () => {
    const tolls = createTollStore(null);
    const src = leaveSource(tolls);
    const heard = vi.fn();
    const off = src.subscribe(heard);
    tolls.set({ settings: { ...tolls.get().settings, axles: 6 } });
    expect(heard).not.toHaveBeenCalled();
    tolls.set({ settings: { ...tolls.get().settings, departure: 5000 } });
    expect(heard).toHaveBeenCalledTimes(1);
    expect(src.get()).toBe(5000);
    off();
    tolls.set({ settings: { ...tolls.get().settings, departure: null } });
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
