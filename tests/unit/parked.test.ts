import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PARKED_SCREEN } from '../../src/config';
import { afterFix, isParked, type Standing } from '../../src/live/parked';
import type { LngLat } from '../../src/types';
import { createStore, defaultState } from '../../src/state/store';
import { EAST, makeProfile } from './liveHelpers';

const wake = vi.hoisted(() => ({ on: 0 }));
vi.mock('../../src/live/wakeLock', () => ({ acquireWakeLock: () => { wake.on++; return () => { wake.on--; }; } }));
const { startLiveController } = await import('../../src/live/controller');

const at = (m: number): LngLat => [-100 + EAST(m), 40];
const fix = (m: number, accuracy = 5) => ({ lngLat: at(m), accuracy });

describe('parked', () => {
  it('GPS wander is not a move; a real one starts the clock again', () => {
    let s: Standing = afterFix({ at: null, since: 0 }, fix(0), 1000);
    s = afterFix(s, fix(30), 5000);
    s = afterFix(s, fix(200, 400), 6000); // a poor fix far off
    expect(s.since).toBe(1000);
    expect(isParked(s, 1000 + PARKED_SCREEN.afterMs - 1)).toBe(false);
    expect(isParked(s, 1000 + PARKED_SCREEN.afterMs)).toBe(true);
    s = afterFix(s, fix(100), 9000);
    expect(s.since).toBe(9000);
  });
  it('no fix yet is not parked', () => expect(isParked({ at: null, since: 0 }, 1e12)).toBe(false));
});

describe('the screen while driving', () => {
  beforeEach(() => { vi.useFakeTimers(); wake.on = 0; });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  it('stays on, may go dark after a long stop, stays on again when moving, and is let go on Stop', async () => {
    let send: (p: unknown) => void = () => undefined;
    vi.stubGlobal('navigator', { geolocation: { watchPosition: (ok: typeof send) => { send = ok; return 1; }, clearWatch: () => undefined } });
    vi.stubGlobal('window', globalThis);
    const store = createStore(defaultState());
    store.set({ profile: await makeProfile([at(0), at(5000)], () => 100) });
    const live = startLiveController(store);
    const go = (m: number) => send({ timestamp: Date.now(), coords: { longitude: at(m)[0], latitude: 40, accuracy: 5, heading: null, speed: null } });
    live.startGps();
    expect(wake.on).toBe(1);
    go(100);
    vi.advanceTimersByTime(PARKED_SCREEN.afterMs - 1000);
    expect(wake.on).toBe(1);
    vi.advanceTimersByTime(2000);
    expect(wake.on).toBe(0);
    go(110);
    expect(wake.on).toBe(0);
    expect(store.get().liveMode).toBe('gps'); // the drive itself goes on
    go(300);
    expect(wake.on).toBe(1);
    live.stop();
    expect(wake.on).toBe(0);
    vi.advanceTimersByTime(5000);
    expect(wake.on).toBe(0);
  });
});
