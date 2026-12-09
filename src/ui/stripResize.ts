import {
  STRIP_SCALE_DEFAULT,
  STRIP_SCALE_KEY,
  STRIP_SCALE_MAX,
  STRIP_SCALE_MIN,
  STRIP_SCALE_STEP,
} from '../config';
import { h } from './dom';

/** Clamps the strip size multiplier (NaN → default). */
export function clampStripScale(v: number): number {
  if (!Number.isFinite(v)) return STRIP_SCALE_DEFAULT;
  return Math.min(STRIP_SCALE_MAX, Math.max(STRIP_SCALE_MIN, v));
}

/** New scale for a drag that started at `startScale`/`startHeight` and moved the handle from startY to y (up = bigger). */
export function scaleFromDrag(startScale: number, startHeight: number, startY: number, y: number): number {
  if (startHeight <= 0) return clampStripScale(startScale);
  return clampStripScale((startScale * (startHeight + (startY - y))) / startHeight);
}

function load(): number {
  try {
    const v = localStorage.getItem(STRIP_SCALE_KEY);
    return v === null ? STRIP_SCALE_DEFAULT : clampStripScale(Number(v));
  } catch {
    return STRIP_SCALE_DEFAULT;
  }
}

function save(v: number): void {
  try {
    localStorage.setItem(STRIP_SCALE_KEY, String(v));
  } catch {
    /* size just isn't remembered */
  }
}

/**
 * Grip on the top edge of the stats strip: drag up/down (or ↑/↓ when focused) to resize it;
 * double-click or Enter resets. The size is published as `--strip-scale` on the strip.
 */
export function mountStripResize(strip: HTMLElement): HTMLElement {
  let scale = load();
  const el = h(
    'div',
    {
      class: 'strip-handle',
      role: 'separator',
      tabindex: '0',
      'aria-orientation': 'horizontal',
      'aria-label': 'Resize statistics bar',
      'aria-valuemin': String(Math.round(STRIP_SCALE_MIN * 100)),
      'aria-valuemax': String(Math.round(STRIP_SCALE_MAX * 100)),
      title: 'Drag to resize · double-click to reset',
    },
    h('span', { class: 'strip-grip', 'aria-hidden': 'true' }),
  );
  const apply = (v: number, persist: boolean) => {
    scale = clampStripScale(v);
    strip.style.setProperty('--strip-scale', String(scale));
    el.setAttribute('aria-valuenow', String(Math.round(scale * 100)));
    if (persist) save(scale);
    window.dispatchEvent(new Event('ep:layout'));
  };
  apply(scale, false);

  el.addEventListener('pointerdown', (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    document.documentElement.classList.add('strip-dragging');
    const startScale = scale;
    const startHeight = strip.getBoundingClientRect().height;
    const startY = e.clientY;
    const move = (ev: PointerEvent) => apply(scaleFromDrag(startScale, startHeight, startY, ev.clientY), false);
    const end = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      document.documentElement.classList.remove('strip-dragging');
      save(scale);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  });
  el.addEventListener('dblclick', () => apply(STRIP_SCALE_DEFAULT, true));
  el.addEventListener('keydown', (e: KeyboardEvent) => {
    const next: Record<string, number> = {
      ArrowUp: scale + STRIP_SCALE_STEP,
      ArrowDown: scale - STRIP_SCALE_STEP,
      Home: STRIP_SCALE_MAX,
      End: STRIP_SCALE_MIN,
      Enter: STRIP_SCALE_DEFAULT,
    };
    const v = next[e.key];
    if (v === undefined) return;
    e.preventDefault();
    apply(v, true);
  });
  return el;
}
