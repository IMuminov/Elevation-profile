import { NATIVE } from '../config';
import { h } from './dom';

export interface LargeTitle {
  /** The thin sticky bar (collapsed title + actions). */
  bar: HTMLElement;
  /** The 32 px title under it. */
  heading: HTMLHeadingElement;
  destroy(): void;
}

/**
 * A large title (32 px) that collapses into a centred 17 px title in a thin sticky bar once the user scrolls past it.
 * An IntersectionObserver on the `<h1>` does the work: no scroll handlers. `actions` sit on the right of the bar (gear, +).
 */
export function createLargeTitle(title: string, actions: HTMLElement[] = []): LargeTitle {
  const small = h('span', { class: 'ns-topbar-title', 'aria-hidden': 'true' }, title);
  const bar = h('div', { class: 'ns-topbar' }, h('span', { class: 'ns-topbar-side' }), small, h('div', { class: 'ns-topbar-actions' }, ...actions));
  const heading = h('h1', { class: 'ns-large-title', tabindex: '-1' }, title);
  let io: IntersectionObserver | null = null;
  if (typeof IntersectionObserver !== 'undefined') {
    io = new IntersectionObserver((entries) => {
      const e = entries[entries.length - 1];
      if (e) bar.dataset.collapsed = String(!e.isIntersecting);
    }, { rootMargin: `-${NATIVE.barHeightPx}px 0px 0px 0px`, threshold: 0 });
    io.observe(heading);
  }
  return { bar, heading, destroy: () => io?.disconnect() };
}
