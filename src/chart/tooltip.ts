// One shared tooltip for the small charts. A mouse shows it on hover; the keyboard on focus; a touch or a pen on a tap,
// and then it stays (a finger has no hover) until a tap elsewhere, a tap on another mark, or Escape.
// Visual only (aria-hidden): every mark's number is also in its accessible name or printed beside it.
import { h } from '../ui/dom';

export interface ChartTooltip {
  el: HTMLElement;
  /** Shows `text` above `target` (an element inside the tooltip's container). */
  show(text: string, target: Element): void;
  /** Shows `text` above `target` and keeps it there until a tap elsewhere or Escape (the touch way). */
  pin(text: string, target: Element): void;
  hide(): void;
  /** Wires hover, tap and focus on `target` to show `text` (a function, so it can be worked out late). */
  bind(target: HTMLElement | SVGElement, text: string | (() => string)): void;
  /**
   * One hit layer for marks that may sit closer than a tap target: the pointer anywhere on `layer` picks the mark nearest
   * across (`marks[i].x`, % of the layer's width) and shows its text (hover with a mouse, pinned on a tap). The marks
   * themselves stay focusable for the keyboard (bind their focus with `bindFocus`).
   */
  nearest(layer: HTMLElement, marks: readonly { el: HTMLElement; x: number }[], text: (i: number) => string): void;
  /** Focus and blur only (for marks whose pointer input goes through `nearest`). */
  bindFocus(target: HTMLElement | SVGElement, text: string | (() => string)): void;
}

/** The index of the value in `xs` nearest to `x`; the first of a tie; -1 for none. Pure. */
export function nearestIndex(xs: readonly number[], x: number): number {
  let best = -1, d = Infinity;
  xs.forEach((v, i) => { const e = Math.abs(v - x); if (e < d) { d = e; best = i; } });
  return best;
}

/** A finger or a pen: no hover, so a tap shows and keeps the tooltip. */
const isTouch = (e: PointerEvent): boolean => e.pointerType === 'touch' || e.pointerType === 'pen';

/** A tooltip positioned inside `host` (which gets `position: relative`). */
export function chartTooltip(host: HTMLElement): ChartTooltip {
  const el = h('div', { class: 'viz-tip', 'aria-hidden': 'true', hidden: true });
  host.classList.add('viz-host');
  host.append(el);
  let pinned: Element | null = null;
  let shownFor: Element | null = null;
  const doc = host.ownerDocument;

  const show = (text: string, target: Element): void => {
    shownFor = target;
    el.textContent = text;
    el.hidden = false;
    const hb = host.getBoundingClientRect();
    const tb = target.getBoundingClientRect();
    const w = el.offsetWidth;
    // centred over the mark, kept inside the host
    const left = Math.min(Math.max(0, tb.left - hb.left + tb.width / 2 - w / 2), Math.max(0, hb.width - w));
    el.style.left = `${left}px`;
    el.style.top = `${Math.max(0, tb.top - hb.top - el.offsetHeight - 6)}px`;
    for (const x of host.querySelectorAll('[data-hot]')) x.removeAttribute('data-hot');
    if (target !== host) target.setAttribute('data-hot', 'true');
  };
  // a tap anywhere outside the pinned mark (or Escape) lets go of it; listened to only while something is pinned
  const onDocDown = (e: PointerEvent): void => {
    if (pinned && !(e.target instanceof Node && pinned.contains(e.target))) hide();
  };
  const onDocKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') hide(); };
  const unpin = (): void => {
    if (!pinned) return;
    pinned = null;
    doc.removeEventListener('pointerdown', onDocDown, true);
    doc.removeEventListener('keydown', onDocKey, true);
  };
  function hide(): void {
    unpin();
    shownFor = null;
    el.hidden = true;
    for (const x of host.querySelectorAll('[data-hot]')) x.removeAttribute('data-hot');
  }
  /** Hover and blur end: they do not take down a tooltip a tap pinned. */
  const soften = (): void => { if (!pinned) hide(); };
  const pin = (text: string, target: Element): void => {
    if (!pinned) {
      doc.addEventListener('pointerdown', onDocDown, true);
      doc.addEventListener('keydown', onDocKey, true);
    }
    pinned = target;
    show(text, target);
  };
  host.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });

  const bindFocus = (target: HTMLElement | SVGElement, text: string | (() => string)): void => {
    const t = (): string => (typeof text === 'function' ? text() : text);
    target.addEventListener('focus', () => { if (pinned !== target) unpin(); show(t(), target); });
    target.addEventListener('blur', () => { if (pinned !== target && shownFor === target) soften(); });
  };

  return {
    el, show, pin, hide, bindFocus,
    bind(target, text) {
      const t = (): string => (typeof text === 'function' ? text() : text);
      target.addEventListener('pointerenter', (e) => { if (!isTouch(e as PointerEvent) && !pinned) show(t(), target); });
      target.addEventListener('pointerleave', (e) => { if (!isTouch(e as PointerEvent)) soften(); });
      target.addEventListener('pointerdown', (e) => { if (isTouch(e as PointerEvent)) pin(t(), target); });
      bindFocus(target, text);
    },
    nearest(layer, marks, text) {
      const xs = marks.map((m) => m.x);
      const at = (e: PointerEvent): number => {
        const r = layer.getBoundingClientRect();
        return nearestIndex(xs, r.width > 0 ? ((e.clientX - r.left) / r.width) * 100 : 0);
      };
      layer.addEventListener('pointermove', (e) => {
        if (isTouch(e) || pinned) return;
        const i = at(e);
        if (i >= 0 && shownFor !== marks[i]!.el) show(text(i), marks[i]!.el);
      });
      layer.addEventListener('pointerleave', (e) => { if (!isTouch(e)) soften(); });
      layer.addEventListener('pointerdown', (e) => {
        if (!isTouch(e)) return;
        const i = at(e);
        if (i >= 0) pin(text(i), marks[i]!.el);
      });
    },
  };
}
