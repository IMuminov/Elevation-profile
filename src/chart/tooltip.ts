// One shared tooltip for the small charts: shows on pointer hover and on keyboard focus, hides on leave / blur / Escape.
// Visual only (aria-hidden): every mark's number is also in its accessible name or printed beside it.
import { h } from '../ui/dom';

export interface ChartTooltip {
  el: HTMLElement;
  /** Shows `text` above `target` (an element inside the tooltip's container). */
  show(text: string, target: Element): void;
  hide(): void;
  /** Wires hover and focus on `target` to show `text` (a function, so it can be worked out late). */
  bind(target: HTMLElement | SVGElement, text: string | (() => string)): void;
}

/** A tooltip positioned inside `host` (which gets `position: relative`). */
export function chartTooltip(host: HTMLElement): ChartTooltip {
  const el = h('div', { class: 'viz-tip', 'aria-hidden': 'true', hidden: true });
  host.classList.add('viz-host');
  host.append(el);
  const show = (text: string, target: Element): void => {
    el.textContent = text;
    el.hidden = false;
    const hb = host.getBoundingClientRect();
    const tb = target.getBoundingClientRect();
    const w = el.offsetWidth;
    // centred over the mark, kept inside the host
    const left = Math.min(Math.max(0, tb.left - hb.left + tb.width / 2 - w / 2), Math.max(0, hb.width - w));
    el.style.left = `${left}px`;
    el.style.top = `${Math.max(0, tb.top - hb.top - el.offsetHeight - 6)}px`;
  };
  const hide = (): void => { el.hidden = true; };
  host.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  return {
    el, show, hide,
    bind(target, text) {
      const t = (): string => (typeof text === 'function' ? text() : text);
      target.addEventListener('pointerenter', () => show(t(), target));
      target.addEventListener('pointerleave', hide);
      target.addEventListener('focus', () => show(t(), target));
      target.addEventListener('blur', hide);
    },
  };
}
