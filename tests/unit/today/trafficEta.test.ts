import { describe, expect, it } from 'vitest';
import { TRAFFIC_ETA } from '../../../src/config';
import { parseTrafficEta, TrafficEtaError, type TrafficEta } from '../../../src/today/etaApi';
import { createTrafficEtaClock, trafficArrival } from '../../../src/today/trafficEta';
import type { LngLat } from '../../../src/types';

const A: LngLat = [-74, 40.7], B: LngLat = [-87.9, 42.9];
const settle = async (): Promise<void> => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const eta = (askedAt: number): TrafficEta => ({ travelTimeS: 3600, trafficDelayS: 600, lengthM: 100_000, askedAt });

function rig(answer: (n: number) => Promise<TrafficEta>) {
  let t = 1_000_000;
  const asked: number[] = [];
  const clock = createTrafficEtaClock({ ask: () => { asked.push(t); return answer(asked.length); }, now: () => t });
  return { clock, asked, at: (ms: number) => { t = ms; }, now: () => t };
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
    r.clock.update({ loadId: 'L', from: null, to: B, weightKg: 30_000 });
    r.clock.update({ loadId: 'L', from: A, to: null, weightKg: 30_000 });
    expect(r.asked).toHaveLength(0);
    r.clock.update({ loadId: 'L', from: A, to: B, weightKg: 30_000 });
    r.clock.update({ loadId: 'L', from: A, to: B, weightKg: 30_000 }); // still asking: not twice
    await settle();
    expect(r.asked).toHaveLength(1);
    expect(r.clock.current('L')?.travelTimeS).toBe(3600);
    r.at(r.now() + TRAFFIC_ETA.refreshMs - 1);
    r.clock.update({ loadId: 'L', from: A, to: B, weightKg: 30_000 });
    expect(r.asked).toHaveLength(1);
    r.at(r.now() + 1);
    r.clock.update({ loadId: 'L', from: A, to: B, weightKg: 30_000 });
    await settle();
    expect(r.asked).toHaveLength(2);
  });

  it('an old answer is not shown', async () => {
    const r = rig(async () => eta(r.now()));
    r.clock.update({ loadId: 'L', from: A, to: B, weightKg: 1 });
    await settle();
    r.at(r.now() + TRAFFIC_ETA.staleMs + 1);
    expect(r.clock.current('L')).toBeNull();
    expect(r.clock.current('other')).toBeNull();
  });

  it('a failure is tried again after a short wait; "not set up" stops it for the visit', async () => {
    const r = rig(async (n) => { if (n === 1) throw new TrafficEtaError('other', 'down'); if (n === 2) throw new TrafficEtaError('off', 'no key'); return eta(0); });
    r.clock.update({ loadId: 'L', from: A, to: B, weightKg: 1 });
    await settle();
    r.clock.update({ loadId: 'L', from: A, to: B, weightKg: 1 });
    expect(r.asked).toHaveLength(1);
    r.at(r.now() + TRAFFIC_ETA.retryMs);
    r.clock.update({ loadId: 'L', from: A, to: B, weightKg: 1 });
    await settle();
    expect(r.asked).toHaveLength(2);
    r.at(r.now() + TRAFFIC_ETA.refreshMs * 10);
    r.clock.update({ loadId: 'L', from: A, to: B, weightKg: 1 });
    await settle();
    expect(r.asked).toHaveLength(2);
    expect(r.clock.current('L')).toBeNull();
  });
});
