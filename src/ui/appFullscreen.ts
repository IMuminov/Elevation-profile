// The whole app full screen: one button beside Settings on every page (owner, 2026-12-18). It asks the browser to hide
// its own bars (the Fullscreen API on the page); the app's own page bar stays, so every page can still be reached.
// iPhone Safari has no such API for a page: there the button says how to get it (Add to Home Screen), and an app
// already opened from the Home Screen, where nothing more can be hidden, shows no button; nor does the Android app
// (owner, 2026-12-18: not needed there; it has no browser bars).
import { isNative } from '../native/bridge';
import { h } from './dom';
import { enterNativeFullscreen, exitNativeFullscreen, nativeOn } from './fullscreen';
import { icon } from './icons';
import { toast } from './toast';

type FsDoc = Document & { webkitFullscreenEnabled?: boolean };

export const APP_FS_WORDS = {
  enter: 'Full screen',
  exit: 'Exit full screen',
  noApi: 'Safari on iPhone can’t hide its bars for a page. Share → Add to Home Screen opens the app full screen.',
} as const;

/** True where the browser can put the page full screen. */
export function appFullscreenSupported(doc: Document = document): boolean {
  const d = doc as FsDoc;
  return !!(d.fullscreenEnabled ?? d.webkitFullscreenEnabled);
}

/** True when the app runs from the Home Screen (no browser bars to hide). */
function standalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches);
}

/** Whether the button is shown: wherever full screen works, or there is a hint to give. */
export function showAppFullscreen(supported: boolean, isStandalone: boolean, inAndroidApp = false): boolean {
  return !inAndroidApp && (supported || !isStandalone);
}

const buttons = new Set<HTMLButtonElement>();
let listening = false;

function syncAll(): void {
  const on = nativeOn();
  for (const btn of buttons) {
    const label = on ? APP_FS_WORDS.exit : APP_FS_WORDS.enter;
    const glyph = icon(on ? 'shrink' : 'expand', btn.dataset.size === 'disc' ? 16 : 20);
    const target = btn.querySelector('.td-gear-disc') ?? btn;
    target.replaceChildren(glyph);
    btn.setAttribute('aria-label', label);
    btn.setAttribute('aria-pressed', String(on));
    btn.title = label;
  }
}

function toggle(): void {
  if (!appFullscreenSupported()) { toast(APP_FS_WORDS.noApi, { timeoutMs: 7000 }); return; }
  if (nativeOn()) exitNativeFullscreen();
  else enterNativeFullscreen();
}

/**
 * The full-screen button for a page's top row. `disc`: Today's and Weeks' round grey style (next to `.td-gear`);
 * `icon`: the Map planner's and the Settings bar's plain icon button (`cls` gives the class to match its neighbours).
 */
export function createAppFullscreenButton(style: { kind: 'disc' } | { kind: 'icon'; cls: string }): HTMLButtonElement {
  const btn = h('button', { type: 'button', class: style.kind === 'disc' ? 'td-gear app-fs' : `${style.cls} app-fs`, onclick: toggle }) as HTMLButtonElement;
  if (style.kind === 'disc') { btn.dataset.size = 'disc'; btn.append(h('span', { class: 'td-gear-disc' })); }
  btn.hidden = !showAppFullscreen(appFullscreenSupported(), standalone(), isNative());
  buttons.add(btn);
  if (!listening) {
    listening = true;
    document.addEventListener('fullscreenchange', syncAll);
    document.addEventListener('webkitfullscreenchange', syncAll);
  }
  syncAll();
  return btn;
}
