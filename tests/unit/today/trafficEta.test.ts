import { describe, expect, it } from 'vitest';
import { TRAFFIC_ETA } from '../../../src/config';
import { parseTrafficEta, TrafficEtaError, type TrafficEta } from '../../../src/today/etaApi';
import { createTrafficEtaClock, destinationText, trafficArrival } from '../../../src/today/trafficEta';
import type { LngLat } from '../../../src/types';

const A: LngLat = [-74, 40.7], B: LngLat = [-87.9, 42.9];
const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const eta = (askedAt: number): TrafficEta => ({ travelTimeS: 3600, trafficDelayS: 600, lengthM: 100_000, askedAt });

function rig(answer: (n: number) => Promise<TrafficEta>) {
  let t = 1_000_000;
  const asked: number[] = [];
  const caps: (number | null)[] = [];
  const clock = createTrafficEtaClock({ ask: (_f, _t, _w, maxMph) => { asked.push(t); caps.push(maxMph); return answer(asked.length); }, now: () => t });
  return { clock, asked, caps, at: (ms: number) => { t = ms; }, now: () => t };
}

describe('parseTrafficEta', () => {
  it('reads the bot\'s answer and refuses anything else', () => {
    expect(parseTrafficEta({ eta: { travelTimeS: 120, trafficDelayS: 30, lengthM: 2000 } }, 5)).toEqual({ travelTimeS: 120, trafficDelayS: 30, lengthM: 2000, askedAt: 5 });
    expect(parseTrafficEta({ eta: { travelTimeS: 120 } }, 5)).toEqual({ travelTimeS: 120, trafficDelayS: 0, lengthM: null, askedAt: 5 });
    expect(parseTrafficEta({ eta: { travelTimeS: -1 } }, 5)).toBeNull();
    expect(parseTrafficEta({ error: 'x' }, 5)).toBeNull();
    expect(parseTrafficEta(null, 5)).toBeNull();
  });
  it('the arrival is when it was asked plus the drive', () => {
    expect(trafficArrival(eta(1000))).toBe(1000 + 3_600_000);
  });
});

describe('the traffic ETA clock', () => {
  it('asks at once, then not again for 10 minutes; nothing without both places', async () => {
    const r = rig(async () => eta(r.now()));
    r.clock.update({ loadId: 'L', from: null, to: B, weightKg: 30_000, maxMph: 65 });
    r.clock.update({ loadId: 'L', from: A, to: null, weightKg: 30_000, maxMph: 65 });
    expect(r.asked).toHaveLength(0);
    r.clock.update({ loadId: 'L', from: A, to: B, weightKg: 30_000, maxMph: 65 });
    r.clock.update({ loadId: 'L', from: A, to: B, weightKg: 30_000, maxMph: 65 }); // still asking: not twice
    await settle();
    expect(r.asked).toHaveLength(1);
    expect(r.caps).toEqual([65]); // the truck's cruising speed goes with the ask
    expect(r.clock.current('L')?.travelTimeS).toBe(3600);
    r.at(r.now() + TRAFFIC_ETA.refreshMs - 1);
    r.clock.update({ loadId: 'L', from: A, to: B, weightKg: 30_000, maxMph: 65 });
    expect(r.asked).toHaveLength(1);
    r.at(r.now() + 1);
    r.clock.update({ loadId: 'L', from: A, to: B, weightKg: 30_000, maxMph: 65 });
    await settle();
    expect(r.asked).toHaveLength(2);
  });

  it('an old answer is not shown', async () => {
    const r = rig(async () => eta(r.now()));
    r.clock.update({ loadId: 'L', from: A, to: B, weightKg: 1, maxMph: null });
    await settle();
    r.at(r.now() + TRAFFIC_ETA.staleMs + 1);
    expect(r.clock.current('L')).toBeNull();
    expect(r.clock.current('other')).toBeNull();
  });

  it('a failure is tried again after a short wait; "not set up" stops it for the visit', async () => {
    const r = rig(async (n) => { if (n === 1) throw new TrafficEtaError('other', 'down'); if (n === 2) throw new TrafficEtaError('off', 'no key'); return eta(0); });
    r.clock.update({ loadId: 'L', from: A, to: B, weightKg: 1, maxMph: null });
    await settle();
    r.clock.update({ loadId: 'L', from: A, to: B, weightKg: 1, maxMph: null });
    expect(r.asked).toHaveLength(1);
    r.at(r.now() + TRAFFIC_ETA.retryMs);
    r.clock.update({ loadId: 'L', from: A, to: B, weightKg: 1, maxMph: null });
    await settle();
    expect(r.asked).toHaveLength(2);
    r.at(r.now() + TRAFFIC_ETA.refreshMs * 10);
    r.clock.update({ loadId: 'L', from: A, to: B, weightKg: 1, maxMph: null });
    await settle();
    expect(r.asked).toHaveLength(2);
    expect(r.clock.current('L')).toBeNull();
  });
});

describe('destinationText', () => {
  it('names the end point, and says when it is only a city or ZIP centre', () => {
    expect(destinationText('Oak Creek, WI', 'address')).toBe('to Oak Creek, WI');
    expect(destinationText('Oak Creek, WI', 'map')).toBe('to Oak Creek, WI');
    expect(destinationText('Oak Creek, WI', 'city')).toBe('to Oak Creek, WI (city centre: address not found)');
    expect(destinationText('Oak Creek, WI', 'zip')).toBe('to Oak Creek, WI (ZIP centre: address not found)');
  });
});
