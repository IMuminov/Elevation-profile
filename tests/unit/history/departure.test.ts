import { expect, it } from 'vitest';
import { forecastCandidate } from '../../../src/history/departure';
import { lockDeparture, memoryDepartureDb } from '../../../src/history/departureStore';
import type { RouteSimulation } from '../../../src/truck/simulation/types';

const sim: RouteSimulation = {
  status: 'complete', distance: Float64Array.of(0, 804_672), timeS: Float64Array.of(0, 28_800),
  fuelGal: Float64Array.of(0, 65), speedMps: Float64Array.of(31, 31),
  totals: { distanceM: 804_672, movingTimeS: 28_800, fuelGal: 65, mpg: 500 / 65, avgSpeedMps: 28, maxOverLimitMps: 0 },
  powerLimitedSpans: [], brakingSpans: [], serviceBrakeSpans: [], targetSpeedMps: 31, initialSpeedMps: 31, etaLabel: '',
  coverage: { terrainUsableFraction: 1, unavailableM: 0, lowQualityM: 0, reducedFidelity: false, speedLimitKnownFraction: 0, hypotheticalTarget: true },
  qualityCounts: { reliable: 2, estimated: 0, low: 0, unavailable: 0 },
};
const input = {
  id: 'original', tripId: 'a', scope: 'user-1', modelSignature: 'm1', routeSignature: 'r1',
  now: 100, pricePerGal: 3.9, sim, simulationMode: false,
};
it('locks only a real predeparture candidate and never overwrites it on price, reroute or time correction', async () => {
  const db = memoryDepartureDb();
  const first = forecastCandidate(input)!;
  expect(forecastCandidate({ ...input, simulationMode: true })).toBeNull();
  await db.putCandidate(first);
  expect(await lockDeparture(db, 'user-1', 'a', { ts: 120, src: 'board' })).toBeNull();
  expect(await lockDeparture(db, 'user-2', 'a', { ts: 120, src: 'gps' })).toBeNull();
  expect(await lockDeparture(db, 'user-1', 'a', { ts: 120, src: 'gps' })).toMatchObject({ id: 'original', departedAt: 120, pricePerGal: 3.9 });
  await db.putCandidate(forecastCandidate({ ...input, id: 'reroute', now: 200, pricePerGal: 4.5 })!);
  const locked = await lockDeparture(db, 'user-1', 'a', { ts: 250, src: 'override' });
  expect(locked?.id).toBe('original');
  expect(locked?.departedAt).toBe(120);
  expect(locked?.curve.fuelGal[1]).toBe(65);
  first.curve.fuelGal[1] = 999;
  expect((await db.original('user-1', 'a'))?.curve.fuelGal[1]).toBe(65);
  await db.putCandidate(forecastCandidate({ ...input, tripId: 'late', now: 300 })!);
  expect(await lockDeparture(db, 'user-1', 'late', { ts: 250, src: 'gps' })).toBeNull();
});
