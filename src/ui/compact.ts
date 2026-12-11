import { COMPACT_QUERY, PHONE_SCREEN_MAX_PX } from '../config';

/**
 * The single "phone" decision shared by layout, navigation, Loads and the chart. Derived from the viewport (media
 * query) and the screen's size, never the user-agent; mirrored on <html data-compact> so CSS and JS agree.
 */
const mq = (): MediaQueryList | null => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(COMPACT_QUERY) : null);

/** Pure: a touch screen whose shorter side is phone-sized is a phone in either orientation. */
export function isPhoneScreen(screenW: number, screenH: number, touchPoints: number): boolean {
  const short = Math.min(screenW, screenH);
  return touchPoints > 0 && short > 0 && short <= PHONE_SCREEN_MAX_PX;
}

const phoneScreen = (): boolean =>
  typeof window !== 'undefined' && !!window.screen && isPhoneScreen(window.screen.width, window.screen.height, navigator.maxTouchPoints ?? 0);

export function isCompact(): boolean {
  return phoneScreen() || (mq()?.matches ?? false);
}

/** Subscribes to changes (rotation, split view, window resize). Returns an unsubscribe function. */
export function onCompactChange(cb: (compact: boolean) => void): () => void {
  const m = mq();
  let last = isCompact();
  const fn = () => {
    const now = isCompact();
    if (now === last) return;
    last = now;
    cb(now);
  };
  m?.addEventListener('change', fn);
  window.addEventListener('resize', fn);
  return () => {
    m?.removeEventListener('change', fn);
    window.removeEventListener('resize', fn);
  };
}

/** Keeps `data-compact` on <html> in step with the media query. Call once at startup. */
export function mountCompactFlag(): void {
  const set = (c: boolean) => {
    if (c) document.documentElement.dataset.compact = '';
    else delete document.documentElement.dataset.compact;
  };
  set(isCompact());
  onCompactChange(set);
}
