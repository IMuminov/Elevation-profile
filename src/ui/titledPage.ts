import { h } from './dom';
import { createLargeTitle } from './largeTitle';
import { refreshApp } from './appRefresh';
import { attachPullToRefresh } from './pullRefresh';
import { createStack, type Stack } from './stack';

export interface TitledPage {
  /** The page element for the shell (`hidden` toggles it). */
  el: HTMLElement;
  /** Where the page's content goes (under the large title). */
  content: HTMLElement;
  stack: Stack;
  open(): void;
  close(): void;
}

/**
 * A page for the new design: a scroller with a large collapsing title, and a stack so screens can be pushed over it.
 * `page` names it for tests and styles (`data-page`).
 */
export function createTitledPage(opts: { page: string; title: string; actions?: HTMLElement[]; noHeading?: boolean }): TitledPage {
  const lt = createLargeTitle(opts.title, opts.actions);
  const content = h('div', { class: 'ns-content' });
  // noHeading: no large title on the page (its name stays the page's label for screen readers)
  if (opts.noHeading) { lt.destroy(); lt.bar.querySelector('.ns-topbar-title')?.replaceChildren(); }
  const scroller = h('div', { class: 'ns-scroll' }, lt.bar, opts.noHeading ? null : lt.heading, content);
  const stack = createStack(scroller);
  attachPullToRefresh(scroller, stack.el, refreshApp); // pull the page down: the loads again, and a newer app if there is one
  const el = h('section', { class: 'ns-page', 'data-page': opts.page, 'data-heading': opts.noHeading ? 'none' : null, 'aria-label': opts.title, hidden: true }, stack.el);
  return {
    el, content, stack,
    open() { el.hidden = false; },
    close() { el.hidden = true; stack.reset(); },
  };
}
