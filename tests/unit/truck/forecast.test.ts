import { expect, it, vi } from 'vitest';
import { routeFuel } from '../../../src/fuel/routeFuel';
import { createStore, defaultState } from '../../../src/state/store';
import { createForecast } from '../../../src/truck/ui/forecast';
import { createSettingsStore, profileFromSettings } from '../../../src/truck/state/truckSettings';
import { SimulationClient } from '../../../src/truck/worker/simulationClient';
import type { Profile, Route } from '../../../src/types';

it('refreshes the shared forecast for physical changes and skips simulations on GPS updates and repricing', async () => {
  const points = Array.from({ length: 201 }, (_, i) => ({
    d: i * 50,
    lng: -100 + i / 2000,
    lat: 40,
    eRaw: i,
    e: i,
    grade: 2,
  }));
  const route: Route = {
    coordinates: points.map((p) => [p.lng, p.lat]),
    distance: 10000,
    duration: 380,
    provider: 'gpx',
  };
  const profile: Profile = {
    points,
    step: 50,
    demZoom: 12,
    climbs: [],
    descents: [],
    steepSections: [],
    stats: {
      totalDistance: 10000,
      ascent: 200,
      descent: 0,
      minElev: 0,
      maxElev: 200,
      minElevAt: 0,
      maxElevAt: 10000,
      maxGrade: 2,
      maxGradeAt: 0,
      minGrade: 2,
      minGradeAt: 0,
    },
  };
  const store = createStore({ ...defaultState(), routes: [route], profile, profileStatus: 'ready' });
  const settings = createSettingsStore(null);
  settings.set({ cruiseMph: 70, weightLb: 55000, selectedMph: 70 });
  const client = new SimulationClient(null);
  let scale = 1;
  const getProfile = () => {
    const truck = profileFromSettings(settings.get()).profile;
    return { ...truck, crr: truck.crr * scale };
  };
  const forecast = createForecast({ store, settings, client, getProfile });
  const ready = async () => {
    await vi.waitFor(() => expect(forecast.get().status).toBe('ready'), { timeout: 5000 });
    const f = forecast.get();
    expect(f.reference?.complete).toBe(true);
    return { id: f.forecastId, gallons: f.reference!.sim.totals.fuelGal };
  };
  try {
    const initial = await ready();
    settings.set({ cruiseMph: 65 });
    const slower = await ready();
    settings.set({ weightLb: 70000 });
    const heavier = await ready();
    scale = 1.1;
    forecast.refresh();
    const calibrated = await ready();
    const versions = [initial, slower, heavier, calibrated];
    expect(new Set(versions.map((x) => x.id)).size).toBe(4);
    expect(new Set(versions.map((x) => x.gallons)).size).toBe(4);
    expect(heavier.gallons).toBeGreaterThan(slower.gallons);
    const version = client.currentVersion;
    for (let i = 0; i < 100; i++)
      store.set({
        progress: {
          distanceAlong: i,
          offRoute: false,
          snapped: [-100, 40],
          offsetMeters: 0,
          segmentIndex: 0,
        },
      });
    const price = (pricePerGal: number | null) =>
      routeFuel({
        distanceM: route.distance,
        pricePerGal,
        model: { fuelGal: calibrated.gallons, distanceM: route.distance, speedMph: 65 },
        planning: {
          source: 'assumed',
          mpg: 7,
          intervals: 0,
          miles: 0,
          gallons: 0,
          idleGalPerMile: 0,
          idleIntervals: 0,
        },
      })!;
    expect(price(5).costUsd!).toBeGreaterThan(price(4).costUsd!);
    expect(price(null)).toMatchObject({ costUsd: null, gallons: calibrated.gallons });
    expect(price(5).gallons).toBe(price(4).gallons);
    expect(await ready()).toEqual(calibrated);
    expect(client.currentVersion).toBe(version);
  } finally {
    forecast.dispose();
    client.dispose();
  }
}, 15000);
