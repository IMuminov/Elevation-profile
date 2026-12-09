import { ALERT_DISTANCE_M, LIVE_EXTRAPOLATE_MAX_MS, LIVE_TICK_MS } from '../config';
import type { RouteProgress } from '../types';
import type { Store } from '../state/store';
import type { GeoFix } from '../types';
import { haversine } from '../util/geo';
import { startGps } from './geolocation';
import { computeLookahead } from './lookahead';
import { startSimulator, type SimOptions, type Simulator } from './simulator';
import { advanceProgress, createTrackerState, updateTracker, type TrackerState } from './tracker';
import { acquireWakeLock } from './wakeLock';

export interface LiveController {
  startGps(): void;
  startSim(opts?: SimOptions): void;
  stop(): void;
  setMultiplier(n: number): void;
  detour(on: boolean): void;
  /** Simulation only: jump along the route. */
  seek(d: number): void;
}

export function startLiveController(store: Store): LiveController {
  let tracker: TrackerState = createTrackerState();
  let stopSource: (() => void) | null = null;
  let sim: Simulator | null = null;
  let releaseWake: (() => void) | null = null;
  let fixes: GeoFix[] = [];
  let speed: number | null = null;
  const alerted = new Set<number>();
  let multiplier = 1;
  let detouring = false;

  const speedFrom = (fix: GeoFix): number | null => {
    // Simulation time can be accelerated independently of vehicle speed.
    if (store.get().liveMode === 'sim' && fix.speed != null) return (speed = fix.speed);
    const last = fixes[fixes.length - 1];
    if (last && fix.timestamp <= last.timestamp) return speed;
    if (last && fix.timestamp - last.timestamp > 15000) { fixes = []; speed = null; }
    if (fix.accuracy > 50) return speed;
    fixes.push(fix);
    while (fixes.length > 2 && fix.timestamp - fixes[1]!.timestamp >= 6000) fixes.shift();
    const first = fixes[0]!;
    const dt = (fix.timestamp - first.timestamp) / 1000;
    if (dt < 2) return speed;
    // Use a midpoint to reduce underestimation on curved roads without summing every noisy fix.
    const mid = fixes[Math.floor(fixes.length / 2)]!;
    const distance = haversine(first.lngLat, mid.lngLat) + haversine(mid.lngLat, fix.lngLat);
    const inst = distance < Math.max(5, (first.accuracy + fix.accuracy) * 0.5) ? 0 : distance / dt;
    if (inst > 55) { fixes.pop(); return speed; }
    const step = last ? (fix.timestamp - last.timestamp) / 1000 : dt;
    const alpha = 1 - Math.exp(-step / 2.5);
    speed = speed == null ? inst : speed + alpha * (inst - speed);
    if (inst === 0 && speed < 0.5) speed = 0;
    return speed;
  };

  const maybeAlert = () => {
    const s = store.get();
    const la = s.lookahead;
    if (!s.alertsEnabled || !la || !la.nextSteep || la.insideSteep) return;
    const limit = s.units === 'metric' ? 3000 : ALERT_DISTANCE_M;
    if ((la.distanceToNextSteep ?? Infinity) > limit || alerted.has(la.nextSteep.startD)) return;
    alerted.add(la.nextSteep.startD);
    const dir = la.nextSteep.avgGrade < 0 ? 'downgrade' : 'upgrade';
    try {
      navigator.vibrate?.([200, 100, 200]);
    } catch {
      /* unsupported */
    }
    try {
      if ('speechSynthesis' in window) {
        const where = s.units === 'metric' ? '3 kilometers' : '2 miles';
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(`Steep ${dir} in ${where}`));
      }
    } catch {
      /* unsupported */
    }
  };

  const recompute = () => {
    const s = store.get();
    if (!s.profile || !s.position || s.liveMode === 'off') return;
    const r = updateTracker(s.profile, s.position, tracker);
    tracker = r.state;
    const lookahead = computeLookahead(s.profile, r.progress.distanceAlong, s.lookaheadMeters);
    base = { progress: r.progress, at: Date.now() };
    store.set({ progress: r.progress, lookahead, speedMps: speed });
    maybeAlert();
  };

  // Between GPS fixes (~1 Hz, often slower) keep every live number moving: project the last snapped fix forward.
  let base: { progress: RouteProgress; at: number } | null = null;
  const tick = () => {
    const s = store.get();
    if (!base || !s.profile || s.liveMode !== 'gps') return;
    const elapsed = Math.min(Date.now() - base.at, LIVE_EXTRAPOLATE_MAX_MS) / 1000;
    const progress = advanceProgress(s.profile, base.progress, speed, elapsed);
    if (progress === s.progress) return;
    store.set({
      progress,
      lookahead: computeLookahead(s.profile, progress.distanceAlong, s.lookaheadMeters),
    });
    maybeAlert();
  };
  window.setInterval(tick, LIVE_TICK_MS); // no-ops unless GPS is live

  store.subscribe(['position'], (s) => {
    if (!s.position) return;
    speedFrom(s.position);
    recompute();
  });
  store.subscribe(['profile'], () => {
    tracker = createTrackerState();
    base = null;
    alerted.clear();
    if (!store.get().profile && store.get().liveMode !== 'off') stop();
    else recompute();
  });
  store.subscribe(['lookaheadMeters'], () => {
    const s = store.get();
    if (s.profile && s.progress) {
      store.set({ lookahead: computeLookahead(s.profile, s.progress.distanceAlong, s.lookaheadMeters) });
    }
  });

  function begin(mode: 'gps' | 'sim') {
    stop();
    tracker = createTrackerState();
    fixes = [];
    speed = null;
    base = null;
    alerted.clear();
    store.set({ liveMode: mode, followMode: true, position: null, progress: null, lookahead: null });
    releaseWake = acquireWakeLock();
  }

  function stop() {
    stopSource?.();
    stopSource = null;
    sim?.stop();
    sim = null;
    releaseWake?.();
    releaseWake = null;
    if (store.get().liveMode !== 'off' || store.get().position) {
      store.set({
        liveMode: 'off',
        followMode: false,
        position: null,
        progress: null,
        lookahead: null,
        speedMps: null,
        lastFixAt: null,
      });
    }
  }

  return {
    startGps() {
      if (!store.get().profile) return;
      begin('gps');
      stopSource = startGps(store);
    },
    startSim(opts = {}) {
      const profile = store.get().profile;
      if (!profile) return;
      begin('sim');
      sim = startSimulator(store, profile, {
        multiplier,
        intervalMs: LIVE_TICK_MS,
        ...opts,
        onEnd: () => {
          opts.onEnd?.();
          stop();
        },
      });
      sim.detour(detouring);
    },
    stop,
    setMultiplier(n) {
      multiplier = n;
      sim?.setMultiplier(n);
    },
    detour(on) {
      detouring = on;
      sim?.detour(on);
    },
    seek(d) {
      if (!sim) return;
      tracker = createTrackerState();
      fixes = [];
      sim.seek(d);
    },
  };
}
