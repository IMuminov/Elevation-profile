import { SPLIT_DEFAULT, SPLIT_KEY, SPLIT_MAX, SPLIT_MIN, SPLIT_STEP } from '../config';
import { h } from './dom';

/** Clamps a chart fraction into the allowed range (NaN → default). */
export function clampSplit(f: number): number {
  if (!Number.isFinite(f)) return SPLIT_DEFAULT;
  return Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, f));
}

/** Chart fraction for a divider dragged to clientX, given the left and right edges of the map + chart area. */
export function splitFromPointer(x: number, left: number, right: number): number {
  const w = right - left;
  return w > 0 ? clampSplit((right - x) / w) : SPLIT_DEFAULT;
}

function load(): number {
  try {
    const v = localStorage.getItem(SPLIT_KEY);
    return v === null ? SPLIT_DEFAULT : clampSplit(Number(v));
  } catch {
    return SPLIT_DEFAULT;
  }
}

function save(f: number): void {
  try {
    localStorage.setItem(SPLIT_KEY, String(f));
  } catch {
    /* storage full or blocked: the size just isn't remembered */
  }
}

/**
 * Draggable divider between the map (left) and the docked elevation chart (right), like side-by-side windows.
 * Drag it, or focus it and use ←/→ (Home/End for the limits); double-click or Enter resets to an even split.
 * The chart's share is published as `--chart-frac` on #app; CSS sizes both panes from it.
 */
export function mountSplitter(
  app: HTMLElement,
  bounds: () => { left: number; right: number },
  onChange: () => void,
): HTMLElement {
  let frac = load();
  const el = h(
    'div',
    {
      class: 'split-handle',
      role: 'separator',
      tabindex: '0',
      'aria-orientation': 'vertical',
      'aria-label': 'Resize map and elevation profile',
      'aria-valuemin': String(Math.round((1 - SPLIT_MAX) * 100)),
      'aria-valuemax': String(Math.round((1 - SPLIT_MIN) * 100)),
      title: 'Drag to resize · double-click to reset',
    },
    h('span', { class: 'split-grip', 'aria-hidden': 'true' }),
  );

  const apply = (f: number, persist: boolean) => {
    frac = clampSplit(f);
    app.style.setProperty('--chart-frac', String(frac));
    // the separator's value is the map's share, the pane it sits after
    el.setAttribute('aria-valuenow', String(Math.round((1 - frac) * 100)));
    if (persist) save(frac);
    onChange();
  };
  apply(frac, false);

  el.addEventListener('pointerdown', (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    app.classList.add('split-dragging');
    const { left, right } = bounds();
    const move = (ev: PointerEvent) => apply(splitFromPointer(ev.clientX, left, right), false);
    const end = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      app.classList.remove('split-dragging');
      save(frac);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  });
  el.addEventListener('dblclick', () => apply(SPLIT_DEFAULT, true));
  el.addEventListener('keydown', (e: KeyboardEvent) => {
    const next: Record<string, number> = {
      ArrowLeft: frac + SPLIT_STEP, // divider moves left → chart grows
      ArrowRight: frac - SPLIT_STEP,
      Home: SPLIT_MAX,
      End: SPLIT_MIN,
      Enter: SPLIT_DEFAULT,
    };
    const f = next[e.key];
    if (f === undefined) return;
    e.preventDefault();
    apply(f, true);
  });
  return el;
}
