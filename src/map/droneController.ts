// Flies the immersive view's drone camera (`store.drone`): one camera move per frame. Orbit and Helix circle the
// driver (or the map's centre without live GPS); Behind / Side / Front keep station with the driver. The camera eases
// toward each new GPS fix and heading, so 1 Hz fixes look smooth. Zoom stays the driver's (pinch, + and −) except in
// Helix, which rises and drops; the tilt is the tilt slider's except in Helix. Dragging or turning the map stops it,
// as does leaving the immersive view or (for the following modes) live navigation ending.
import type { Map as MlMap } from 'maplibre-gl';
import { DRONE } from '../config';
import { liftedCamera } from './cameraLift';
import type { Store } from '../state/store';
import type { LngLat } from '../types';
import {
  advanceBearing,
  easeAngle,
  easeFactor,
  easeLngLat,
  followBearing,
  helixPitch,
  helixZoomOffset,
  needsLive,
  travelHeading,
  travelPoint,
} from './droneMath';

const TURN_KEY = 'ep:drone:turnS';

export interface DroneController {
  /** Seconds for one full circle (Orbit, Helix); kept on this device. */
  turnSeconds(): number;
  setTurnSeconds(s: number): void;
}

export function mountDrone(map: MlMap, store: Store): DroneController {
  let turnS: number = DRONE.turnSecondsDefault;
  try {
    const saved = Number(localStorage.getItem(TURN_KEY));
    if (saved >= DRONE.turnSecondsMin && saved <= DRONE.turnSecondsMax) turnS = saved;
  } catch {
    /* storage unavailable */
  }

  let frame = 0;
  let last = 0;
  let t = 0; // seconds flown in this mode
  let bearingNow = 0;
  let heading: number | null = null;
  let center: LngLat | null = null;
  let baseZoom = 0;
  let liftUntil = 0; // Orbit / Helix from a flat map: tilt up during the first seconds

  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
  };

  const tick = (now: number) => {
    frame = 0;
    const s = store.get();
    const mode = s.drone;
    if (!mode) return;
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0; // a background tab does not jump the camera
    last = now;
    t += dt;

    const at = s.liveMode !== 'off' ? travelPoint(s) : null;
    if (at) center = center ? easeLngLat(center, at, easeFactor(dt, DRONE.followTauS)) : at;
    if (!center) {
      const c = map.getCenter();
      center = [c.lng, c.lat];
    }

    let pitch = map.getPitch();
    let zoom = map.getZoom();
    if (t < liftUntil) pitch += (DRONE.liftPitch - pitch) * easeFactor(dt, 0.5);
    if (mode === 'orbit' || mode === 'helix') {
      bearingNow = advanceBearing(bearingNow, dt, turnS);
      if (mode === 'helix') {
        pitch = helixPitch(t, turnS, DRONE.helixPitch);
        zoom = baseZoom + helixZoomOffset(t, turnS, DRONE.helixZoomSwing);
      }
    } else {
      const h = travelHeading(s);
      if (h != null) heading = heading == null ? h : easeAngle(heading, h, easeFactor(dt, DRONE.headingTauS));
      if (heading != null) bearingNow = easeAngle(bearingNow, followBearing(mode, heading), easeFactor(dt, DRONE.headingTauS));
    }
    map.jumpTo({ center, bearing: bearingNow, zoom });
    map.jumpTo(liftedCamera(map, pitch)); // high tilts keep the camera in the air (cameraLift.ts)
    frame = requestAnimationFrame(tick);
  };

  const start = () => {
    stop();
    const s = store.get();
    const mode = s.drone;
    if (!mode) return;
    if (!s.immersive || (needsLive(mode) && s.liveMode === 'off')) {
      store.set({ drone: null });
      return;
    }
    last = 0;
    t = 0;
    bearingNow = map.getBearing();
    baseZoom = map.getZoom();
    heading = null;
    liftUntil = mode !== 'helix' && map.getPitch() < DRONE.liftPitch - 25 ? 2 : 0;
    const at = s.liveMode !== 'off' ? travelPoint(s) : null;
    const c = map.getCenter();
    center = at ?? [c.lng, c.lat];
    // the live follow camera hands over (src/map/liveLayer.ts skips while a drone flies)
    if (s.followMode) store.set({ followMode: false });
    frame = requestAnimationFrame(tick);
  };

  store.subscribe(['drone'], start);
  store.subscribe(['immersive', 'liveMode'], (s) => {
    if (s.drone && (!s.immersive || (needsLive(s.drone) && s.liveMode === 'off'))) store.set({ drone: null });
  });
  // the driver takes the sticks: dragging or turning the map by hand lands the drone
  const takeOver = (e: { originalEvent?: unknown }) => {
    if (e.originalEvent && store.get().drone) store.set({ drone: null });
  };
  map.on('dragstart', takeOver);
  map.on('rotatestart', takeOver);
  // "Follow my position" lands it too
  store.subscribe(['followMode'], (s) => { if (s.followMode && s.drone) store.set({ drone: null }); });

  return {
    turnSeconds: () => turnS,
    setTurnSeconds: (v) => {
      turnS = Math.min(DRONE.turnSecondsMax, Math.max(DRONE.turnSecondsMin, v));
      try { localStorage.setItem(TURN_KEY, String(turnS)); } catch { /* storage unavailable */ }
    },
  };
}
