// The weather-now service: asks when due, not more; failures and a missing position become plain words. No network.
import { describe, expect, it, vi } from 'vitest';
import { WEATHER } from '../../../src/config';
import type { LngLat } from '../../../src/types';
import { createWeatherNowService } from '../../../src/weather/nowService';

const answer = { latitude: 41, longitude: -95, current: { time: '2026-12-17T15:00', temperature_2m: 5, wind_speed_10m: 3, wind_direction_10m: 90, is_day: 1 } };

function setup(pos: LngLat | null = [-95, 41]) {
  let t = 1_000_000;
  let here = pos;
  const fetchJ = vi.fn(async () => answer as unknown);
  const svc = createWeatherNowService({ position: async () => here, fetchJ: fetchJ as never, now: () => t });
  return { svc, fetchJ, tick: (ms: number) => { t += ms; }, move: (p: LngLat | null) => { here = p; } };
}

describe('createWeatherNowService', () => {
  it('fetches once, then only after the refresh time', async () => {
    const s = setup();
    await s.svc.refresh();
    expect(s.svc.get().weather?.tempC).toBe(5);
    expect(s.svc.get().fetchedAt).toBe(1_000_000);
    await s.svc.refresh();
    expect(s.fetchJ).toHaveBeenCalledTimes(1);
    s.tick(WEATHER.now.refreshMs);
    await s.svc.refresh();
    expect(s.fetchJ).toHaveBeenCalledTimes(2);
  });
  it('asks again at once after a long move', async () => {
    const s = setup();
    await s.svc.refresh();
    s.move([-94, 41]); // about 84 km east
    await s.svc.refresh();
    expect(s.fetchJ).toHaveBeenCalledTimes(2);
  });
  it('one call at a time', async () => {
    const s = setup();
    await Promise.all([s.svc.refresh(), s.svc.refresh(true)]);
    expect(s.fetchJ).toHaveBeenCalledTimes(1);
  });
  it('no position: says so, no call', async () => {
    const s = setup(null);
    await s.svc.refresh();
    expect(s.fetchJ).not.toHaveBeenCalled();
    expect(s.svc.get().problem).toContain('Location is off');
  });
  it('a failed call keeps the last weather and says it could not load', async () => {
    const s = setup();
    await s.svc.refresh();
    s.fetchJ.mockRejectedValueOnce(new Error('offline'));
    const seen = vi.fn();
    s.svc.subscribe(seen);
    await s.svc.refresh(true);
    expect(s.svc.get().weather?.tempC).toBe(5);
    expect(s.svc.get().problem).toBe('The weather could not load.');
    expect(s.svc.get().loading).toBe(false);
    expect(seen).toHaveBeenCalled();
  });
  it('offline: a fix every second does not mean a request every second', async () => {
    const s = setup();
    s.fetchJ.mockRejectedValue(new Error('offline'));
    for (let i = 0; i < 20; i++) { await s.svc.refresh(); s.tick(1000); }
    expect(s.fetchJ).toHaveBeenCalledTimes(1);
    s.tick(WEATHER.now.retryMs);
    await s.svc.refresh();
    expect(s.fetchJ).toHaveBeenCalledTimes(2);
  });
});
