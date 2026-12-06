import { ALERT_DISTANCE_M, SPEED_EMA_ALPHA } from '../config';
import type { Store } from '../state/store';
import type { GeoFix } from '../types';
import { haversine } from '../util/geo';
import { startGps } from './geolocation';
import { computeLookahead } from './lookahead';
import { startSimulator, type SimOptions, type Simulator } from './simulator';
import { createTrackerState, updateTracker, type TrackerState } from './tracker';
import { acquireWakeLock } from './wakeLock';

export interface LiveController {
  startGps(): void;
  startSim(opts?: SimOptions): void;
  stop(): void;
  setMultiplier(n: number): void;
  detour(on: boolean): void;
}

export function startLiveController(store: Store): LiveController {
  let tracker: TrackerState = createTrackerState();
  let stopSource: (() => void) | null = null;
  let sim: Simulator | null = null;
  let releaseWake: (() => void) | null = null;
  let prev: { fix: GeoFix; at: number } | null = null;
  let speed: number | null = null;
  const alerted = new Set<number>();
  let multiplier = 1;
  let detouring = false;

  const speedFrom = (fix: GeoFix): number | null => {
    let inst: number | null = null;
    if (fix.speed != null && fix.speed >= 0) inst = fix.speed;
    else if (prev) {
      const dt = (fix.timestamp - prev.fix.timestamp) / 1000;
      if (dt > 0.2) inst = haversine(prev.fix.lngLat, fix.lngLat) / dt;
    }
    prev = { fix, at: fix.timestamp };
    if (inst == null) return speed;
    speed = speed == null ? inst : speed + SPEED_EMA_ALPHA * (inst - speed);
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
    store.set({ progress: r.progress, lookahead, speedMps: speed });
    maybeAlert();
  };

  store.subscribe(['position'], (s) => {
    if (!s.position) return;
    speedFrom(s.position);
    recompute();
  });
  store.subscribe(['profile'], () => {
    tracker = createTrackerState();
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
    prev = null;
    speed = null;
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
  };
}
