// Safari on an iPad or iPhone resizes a page for the app switcher's picture when it is left, and can come back with the
// page still enlarged. A page enlarged by the reader's own two fingers stays as they left it; any other zoom found on
// the way back is undone.
import { ZOOM_GUARD } from '../config';

/** Whether the page came back enlarged by itself. */
export const strayZoom = (scale: number, pinched: boolean): boolean => !pinched && scale > ZOOM_GUARD.slack;

export function mountZoomGuard(): void {
  const view = window.visualViewport;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!view || !meta) return;
  const usual = meta.content;
  let pinched = false, fingers = 0;
  document.addEventListener('touchstart', (e) => { fingers = Math.max(fingers, e.touches.length); }, { passive: true, capture: true });
  const lifted = (e: TouchEvent): void => {
    if (e.touches.length) return;
    if (fingers > 1) pinched = view.scale > ZOOM_GUARD.slack;
    fingers = 0;
  };
  document.addEventListener('touchend', lifted, { passive: true, capture: true });
  document.addEventListener('touchcancel', lifted, { passive: true, capture: true });

  const check = (): void => {
    if (document.visibilityState !== 'visible' || fingers > 0 || !strayZoom(view.scale, pinched)) return;
    // a largest zoom of 1 puts the page back to its size; the usual line right after, so two fingers can enlarge it again
    meta.content = `${usual}, maximum-scale=1`;
    window.setTimeout(() => { meta.content = usual; }, ZOOM_GUARD.holdMs);
  };
  // the sizes settle a moment after the return
  const back = (): void => { for (const ms of ZOOM_GUARD.checksMs) window.setTimeout(check, ms); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') back(); });
  window.addEventListener('pageshow', back);
}
