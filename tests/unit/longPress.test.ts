// @vitest-environment jsdom
import type * as maplibregl from 'maplibre-gl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LONG_PRESS_MS } from '../../src/config';
import { onMapLongPress } from '../../src/map/longPress';

type Handler = (e: unknown) => void;
function fakeMap() {
  const handlers = new Map<string, Handler[]>();
  const map = {
    on: (ev: string, fn: Handler) => handlers.set(ev, [...(handlers.get(ev) ?? []), fn]),
    getCanvasContainer: () => document.createElement('div'),
  } as unknown as maplibregl.Map;
  const emit = (ev: string, timeStamp: number, x = 10, y = 10) =>
    (handlers.get(ev) ?? []).forEach((fn) => fn({ point: { x, y }, originalEvent: { button: 0, timeStamp } }));
  return { map, emit };
}

afterEach(() => vi.useRealTimers());

describe('onMapLongPress', () => {
  it('fires after the hold time', () => {
    vi.useFakeTimers();
    const { map, emit } = fakeMap();
    const cb = vi.fn();
    onMapLongPress(map, cb);
    emit('mousedown', 0);
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb.mock.calls[0]![1]).toBe(false); // recognised while held
    emit('mouseup', LONG_PRESS_MS + 100);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it('a short tap does nothing', () => {
    vi.useFakeTimers();
    const { map, emit } = fakeMap();
    const cb = vi.fn();
    onMapLongPress(map, cb);
    emit('mousedown', 0);
    emit('mouseup', 200);
    vi.advanceTimersByTime(5000);
    expect(cb).not.toHaveBeenCalled();
  });

  it('a busy page that handles the release before the overdue timer still opens on a long hold', () => {
    vi.useFakeTimers();
    const { map, emit } = fakeMap();
    const cb = vi.fn();
    onMapLongPress(map, cb);
    emit('mousedown', 0);
    // the timer has not run yet (main thread busy), but the press lasted a full second
    emit('mouseup', 1000);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb.mock.calls[0]![1]).toBe(true); // recognised on release
    vi.advanceTimersByTime(5000);
    expect(cb).toHaveBeenCalledTimes(1); // and only once
  });

  it('moving cancels the hold', () => {
    vi.useFakeTimers();
    const { map, emit } = fakeMap();
    const cb = vi.fn();
    onMapLongPress(map, cb);
    emit('mousedown', 0);
    emit('mousemove', 100, 60, 60);
    emit('mouseup', 1000);
    vi.advanceTimersByTime(5000);
    expect(cb).not.toHaveBeenCalled();
  });
});
