// Full screen for the phone's Elevation view of the Map. Two layers: (1) in-app: the page bar is hidden (`<html data-fs>`, nav.css) so
// the graph takes the whole screen, which works everywhere, iPhone Safari included; (2) where the browser allows it,
// the native Fullscreen API hides its own bars too. Leaving the page (or a rotation into a tablet layout) ends it.
import { h } from './dom';
import { icon } from './icons';

const root = document.documentElement;
type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

export const nativeOn = (): boolean => !!((document as FsDoc).fullscreenElement ?? (document as FsDoc).webkitFullscreenElement);

/** Ask the browser to hide its own bars too, where it allows (never throws; iPhone Safari ignores it). */
export function enterNativeFullscreen(): void {
  try {
    const el = root as FsEl;
    void Promise.resolve(el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : el.webkitRequestFullscreen?.()).catch(() => undefined);
  } catch {
    /* the in-app view still applies */
  }
}

export function exitNativeFullscreen(): void {
  if (!nativeOn()) return;
  try {
    const d = document as FsDoc;
    void Promise.resolve(d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen?.()).catch(() => undefined);
  } catch {
    /* nothing to undo */
  }
}

export function isFullscreen(): boolean {
  return 'fs' in root.dataset;
}

// whether the graph's full screen asked the browser for its own (not already on from the app's button, appFullscreen.ts):
// only then does leaving the graph's full screen leave the browser's too
let graphOwnsNative = false;

export function setFullscreen(on: boolean): void {
  if (on === isFullscreen()) return;
  if (on) root.dataset.fs = '';
  else delete root.dataset.fs;
  if (on) { graphOwnsNative = !nativeOn(); if (graphOwnsNative) enterNativeFullscreen(); }
  else { if (graphOwnsNative) exitNativeFullscreen(); graphOwnsNative = false; }
  window.dispatchEvent(new Event('ep:fullscreen'));
  window.dispatchEvent(new Event('resize'));
}

/** The corner button; one instance. Its icon and name follow the state. */
export function createFullscreenButton(): HTMLButtonElement {
  const btn = h('button', { type: 'button', class: 'pp-btn pp-icon pp-full' }) as HTMLButtonElement;
  const sync = () => {
    const on = isFullscreen();
    const label = on ? 'Exit full screen' : 'Full screen';
    btn.replaceChildren(icon(on ? 'shrink' : 'expand', 20));
    btn.setAttribute('aria-label', label);
    btn.setAttribute('aria-pressed', String(on));
    btn.title = label;
  };
  btn.addEventListener('click', () => setFullscreen(!isFullscreen()));
  window.addEventListener('ep:fullscreen', sync);
  // the browser's own exit (swipe, Esc) ends ours too
  document.addEventListener('fullscreenchange', () => { if (!nativeOn() && isFullscreen()) setFullscreen(false); });
  document.addEventListener('webkitfullscreenchange', () => { if (!nativeOn() && isFullscreen()) setFullscreen(false); });
  // only the Map's Elevation view has it (src/ui/layout.ts ends it when the graph closes)
  window.addEventListener('ep:tab', (e) => { if ((e as CustomEvent<unknown>).detail !== 'map') setFullscreen(false); });
  sync();
  return btn;
}
