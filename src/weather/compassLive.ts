// The phone's compass, live: listens to the orientation sensor and calls back with a smoothed heading on each animation
// frame. iPhone/iPad ask permission first (only from a tap: `needsPermission()` then `requestPermission()`).
import { WEATHER } from '../config';
import { headingOf, smoothAngle, type Heading, type OrientationReading } from './compass';

export interface LiveCompass {
  /** iOS 13+: a tap must ask before any reading comes. */
  needsPermission(): boolean;
  requestPermission(): Promise<boolean>;
  start(): void;
  stop(): void;
}

interface OrientationCtor { requestPermission?: () => Promise<'granted' | 'denied'> }
type OrientationLike = Event & { alpha?: number | null; beta?: number | null; gamma?: number | null; absolute?: boolean; webkitCompassHeading?: number; webkitCompassAccuracy?: number };

const screenDeg = (): number => {
  const a = typeof screen !== 'undefined' ? screen.orientation?.angle : undefined;
  return typeof a === 'number' ? a : 0;
};

export function createLiveCompass(on: { heading(h: Heading): void; none(): void }): LiveCompass {
  const ctor = (typeof DeviceOrientationEvent !== 'undefined' ? DeviceOrientationEvent : undefined) as unknown as OrientationCtor | undefined;
  let shown: number | null = null;
  let latest: Heading | null = null;
  let frame = 0;
  let noneTimer = 0;
  let running = false;
  let sawAbsolute = false;

  const read = (e: Event, absolute: boolean): void => {
    const o = e as OrientationLike;
    if (absolute) sawAbsolute = true;
    else if (sawAbsolute && typeof o.webkitCompassHeading !== 'number') return; // the absolute event already covers it
    const r: OrientationReading = {
      alpha: o.alpha ?? null, beta: o.beta ?? null, gamma: o.gamma ?? null,
      absolute: absolute || o.absolute === true,
      webkitCompassHeading: o.webkitCompassHeading ?? null, webkitCompassAccuracy: o.webkitCompassAccuracy ?? null,
    };
    const h = headingOf(r, screenDeg());
    if (!h) return;
    latest = h;
    clearTimeout(noneTimer);
    if (!frame) frame = requestAnimationFrame(draw);
  };
  const draw = (): void => {
    frame = 0;
    if (!latest) return;
    shown = smoothAngle(shown, latest.deg, WEATHER.compass.smoothing);
    on.heading({ deg: shown, accuracyDeg: latest.accuracyDeg });
    // keep easing toward the last reading until it is reached
    if (Math.abs(((latest.deg - shown + 540) % 360) - 180) > 0.5) frame = requestAnimationFrame(draw);
  };
  const onAbs = (e: Event): void => read(e, true);
  const onRel = (e: Event): void => read(e, false);

  return {
    needsPermission: () => typeof ctor?.requestPermission === 'function',
    async requestPermission() {
      try { return (await ctor?.requestPermission?.()) === 'granted'; } catch { return false; }
    },
    start() {
      if (running) return;
      running = true;
      if (typeof window === 'undefined' || !ctor) { on.none(); return; }
      window.addEventListener('deviceorientationabsolute', onAbs);
      window.addEventListener('deviceorientation', onRel);
      noneTimer = window.setTimeout(() => { if (!latest) on.none(); }, WEATHER.compass.noSensorMs);
    },
    stop() {
      running = false;
      if (typeof window === 'undefined') return;
      window.removeEventListener('deviceorientationabsolute', onAbs);
      window.removeEventListener('deviceorientation', onRel);
      cancelAnimationFrame(frame);
      frame = 0;
      clearTimeout(noneTimer);
    },
  };
}
