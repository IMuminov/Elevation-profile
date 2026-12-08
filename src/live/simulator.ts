import { SIM_SPEED_MPS } from '../config';
import type { Store } from '../state/store';
import type { GeoFix, LngLat, Profile } from '../types';
import { toast } from '../ui/toast';
import { EARTH_R, bearing } from '../util/geo';
import { pointAtDistance } from '../util/polyline';

export interface SimOptions {
  speedMps?: number;
  multiplier?: number;
  startD?: number;
  jitterM?: number;
  detourM?: number;
  random?: () => number;
  intervalMs?: number;
  onEnd?: () => void;
}

export interface Simulator {
  stop(): void;
  setMultiplier(n: number): void;
  detour(on: boolean): void;
  distance(): number;
  /** Jump to a distance along the route (testing / review screenshots). */
  seek(d: number): void;
}

const offsetMeters = (p: LngLat, eastM: number, northM: number): LngLat => [
  p[0] + (eastM / (EARTH_R * Math.cos((p[1] * Math.PI) / 180))) * (180 / Math.PI),
  p[1] + (northM / EARTH_R) * (180 / Math.PI),
];

export function startSimulator(store: Store, profile: Profile, opts: SimOptions = {}): Simulator {
  const {
    speedMps = SIM_SPEED_MPS,
    startD = 0,
    jitterM = 5,
    detourM = 400,
    random = Math.random,
    intervalMs = 1000,
  } = opts;
  let multiplier = opts.multiplier ?? 1;
  let detouring = false;
  let d = startD;
  const pts = profile.points.map((p) => [p.lng, p.lat] as LngLat);
  const ds = Float64Array.from(profile.points, (p) => p.d);
  const total = profile.stats.totalDistance;

  const tick = () => {
    d = Math.min(total, d + speedMps * multiplier * (intervalMs / 1000));
    const here = pointAtDistance(ds, pts, d);
    const ahead = pointAtDistance(ds, pts, Math.min(total, d + 50));
    const heading =
      d >= total ? bearing(pointAtDistance(ds, pts, Math.max(0, d - 50)), here) : bearing(here, ahead);
    let p = here;
    if (detouring) {
      const rad = ((heading + 90) * Math.PI) / 180;
      p = offsetMeters(p, Math.sin(rad) * detourM, Math.cos(rad) * detourM);
    }
    if (jitterM > 0) p = offsetMeters(p, (random() * 2 - 1) * jitterM, (random() * 2 - 1) * jitterM);
    const fix: GeoFix = { lngLat: p, accuracy: 8, heading, speed: speedMps, timestamp: Date.now() };
    store.set({ position: fix, lastFixAt: Date.now() });
    if (d >= total) {
      stop();
      toast('Arrived (simulation)', { type: 'success' });
      opts.onEnd?.();
    }
  };
  const timer = setInterval(tick, intervalMs);
  function stop() {
    clearInterval(timer);
  }
  return {
    stop,
    setMultiplier: (n) => {
      multiplier = n;
    },
    detour: (on) => {
      detouring = on;
    },
    distance: () => d,
    seek: (to) => {
      d = Math.max(0, Math.min(total, to));
    },
  };
}
