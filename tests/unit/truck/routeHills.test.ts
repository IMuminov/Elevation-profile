// The hills of a simulated route, a mid-route mass change and the tracked trip after a reroute.
import { expect, it } from 'vitest';
import { defaultProfile } from '../../../src/truck/physics/profile';
import { defaultDrivetrain } from '../../../src/truck/physics/transmissionModel';
import { flatKey, simulateRoute, updatedForecast } from '../../../src/truck/simulation';
import { buildTruckTerrain } from '../../../src/truck/terrain';
import { handleScenarioRequest } from '../../../src/truck/worker/handler';

const d = Array.from({ length: 401 }, (_, i) => i * 25);
const terrain = buildTruckTerrain({ d, e: d.map((x) => x * 0.05) }, { stepM: 25 });
const profile = defaultProfile(),
  dt = defaultDrivetrain();
const base = { targetSpeedMps: 28, massKg: 18000 };
it('reproduces a mid-route mass change and separates flat cache entries', () => {
  const heavy = simulateRoute(terrain, profile, dt, { ...base, massKg: 34000 });
  const light = simulateRoute(terrain, profile, dt, base);
  const schedule = { ...base, massSchedule: [{ startM: 5000, massKg: 34000 }] };
  const mixed = simulateRoute(terrain, profile, dt, schedule);
  expect(mixed.totals.fuelGal).toBeGreaterThan(light.totals.fuelGal);
  expect(mixed.totals.fuelGal).toBeLessThan(heavy.totals.fuelGal);
  expect(flatKey(terrain, profile, schedule)).not.toBe(flatKey(terrain, profile, base));
  expect(
    simulateRoute(terrain, profile, dt, { ...base, massSchedule: [{ startM: 0, massKg: -1 }] }).status,
  ).toBe('invalid');
});
it('runs a matched flat hill and retains elapsed consumption across a reroute', () => {
  const res = handleScenarioRequest({
    kind: 'scenarios',
    version: 1,
    profile,
    terrain,
    base: {},
    drivetrain: dt,
    speedsMph: [65],
  });
  if (!res.ok) throw Error(res.error);
  const sim = res.sims[0]!,
    hill = sim.hills![0]!;
  expect(hill.flatFuelGal).toBeLessThan(hill.fuelGal);
  const tracked = { fuelGal: 10, distanceM: 101000, routeBaseM: 100000, coveredS: 3600, gapS: 0 };
  const updated = updatedForecast(sim, tracked, 1000, 0.0001)!;
  expect(updated.updatedTotalFuelGal).toBeCloseTo(10 + sim.totals.fuelGal - sim.fuelGal[40]! + 0.9);
  expect(updatedForecast(sim, { ...tracked, routeBaseM: 0 }, 1000)?.updatedTotalFuelGal).toBeNull();
});
