import { COMPACT_QUERY } from '../config';

/**
 * The single "phone" decision shared by layout, navigation, Loads and the chart. Derived from the viewport (media
 * query, not user-agent); mirrored on <html data-compact> so CSS and JS agree.
 */
const mq = (): MediaQueryList | null => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(COMPACT_QUERY) : null);

export function isCompact(): boolean {
  return mq()?.matches ?? false;
}

/** Subscribes to changes (rotation, split view, window resize). Returns an unsubscribe function. */
export function onCompactChange(cb: (compact: boolean) => void): () => void {
  const m = mq();
  if (!m) return () => undefined;
  const fn = () => cb(m.matches);
  m.addEventListener('change', fn);
  return () => m.removeEventListener('change', fn);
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
