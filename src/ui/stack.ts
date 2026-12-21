import { NATIVE } from '../config';
import { h } from './dom';
import { icon } from './icons';
import { depthOfState, isEdgeSwipeBack, popsFor, pushState } from './nativeLogic';

export interface StackScreen {
  title: string;
  /** A second, smaller line under the title (the Trip screen: "Dec 8 – 9 · 870 mi · Closed"). */
  subtitle?: string;
  /** Sets `data-look` on the screen, for a screen that styles its own bar (the Trip screen: `trip`). */
  look?: string;
  /** Text next to the back chevron: the title of the screen below (default "Back"). */
  backLabel?: string;
  content: Node;
  /** Buttons for the right side of the bar (a map button, a "+"). */
  actions?: HTMLElement[];
  onClose?(): void;
}

export interface Stack {
  /** Place this in the page (the page itself is the base layer). */
  el: HTMLElement;
  push(screen: StackScreen): void;
  /** The back button: goes through browser history when this screen was pushed with it. */
  pop(): void;
  depth(): number;
  /** Renames the top screen (a trip turned to the next one by a swipe); `subtitle` replaces its second line. */
  retitle(title: string, subtitle?: string): void;
  /** Drops every pushed screen at once (page left, tab switched). */
  reset(): void;
}

let nextId = 0;
const reduced = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Push/pop navigation inside a container (the page on a phone, the detail pane on iPad). New screens slide in from the
 * right (250 ms), the back button or an edge swipe slides them out, and every push is a `history.pushState` entry so the
 * browser/Android Back button closes the top screen. No animation under `prefers-reduced-motion`.
 */
export function createStack(base: HTMLElement): Stack {
  const id = `stack${++nextId}`;
  const el = h('div', { class: 'ns-stack' }, base);
  base.classList.add('ns-stack-base');
  interface Layer { node: HTMLElement; title: HTMLElement; sub: HTMLElement | null; screen: StackScreen; returnFocus: HTMLElement | null }
  const layers: Layer[] = [];

  const covered = (): void => {
    const all: HTMLElement[] = [base, ...layers.map((l) => l.node)];
    all.forEach((n, i) => {
      const under = i < all.length - 1;
      n.toggleAttribute('inert', under);
      if (under) n.setAttribute('aria-hidden', 'true');
      else n.removeAttribute('aria-hidden');
    });
  };

  function dropTop(): void {
    const l = layers.pop();
    if (!l) return;
    covered();
    l.node.dataset.leaving = 'true';
    l.node.setAttribute('inert', '');
    window.setTimeout(() => l.node.remove(), reduced() ? 0 : NATIVE.pushMs + 30);
    l.screen.onClose?.();
    if (l.returnFocus?.isConnected) l.returnFocus.focus({ preventScroll: true });
  }

  function push(screen: StackScreen): void {
    const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const back = h('button', { type: 'button', class: 'ns-back', onclick: () => pop() }, icon('chevronLeft', 20), h('span', {}, screen.backLabel ?? 'Back'));
    const title = h('h2', { class: 'ns-layer-title', tabindex: '-1' }, screen.title);
    const sub = screen.subtitle === undefined ? null : h('p', { class: 'ns-layer-sub' }, screen.subtitle);
    const head = sub ? h('div', { class: 'ns-layer-head' }, title, sub) : title;
    const bar = h('header', { class: 'ns-layer-bar' }, back, head, h('div', { class: 'ns-layer-actions' }, ...(screen.actions ?? [])));
    const node = h('section', { class: 'ns-layer', role: 'group', 'aria-label': screen.title }, bar, h('div', { class: 'ns-layer-body', tabindex: '0' }, screen.content));
    if (screen.look) node.dataset.look = screen.look;
    node.dataset.entering = 'true';
    layers.push({ node, title, sub, screen, returnFocus });
    el.append(node);
    covered();
    history.pushState(pushState(history.state, id, layers.length), '');
    void node.offsetHeight;
    delete node.dataset.entering;
    title.focus({ preventScroll: true });
    edgeSwipe(node);
  }

  function pop(): void {
    if (!layers.length) return;
    // went there through history: go back through it, and the popstate handler drops the screen
    if (depthOfState(history.state, id) === layers.length) history.back();
    else dropTop();
  }

  function edgeSwipe(node: HTMLElement): void {
    let startX = -1, startY = 0, dx = 0, dy = 0, active = false;
    node.addEventListener('pointerdown', (e) => {
      const x = e.clientX - node.getBoundingClientRect().left;
      if (x >= NATIVE.edgeSwipeStartPx || layers[layers.length - 1]?.node !== node) return;
      active = true;
      startX = x; startY = e.clientY; dx = dy = 0;
      node.setPointerCapture(e.pointerId);
      node.style.transition = 'none';
    });
    node.addEventListener('pointermove', (e) => {
      if (!active) return;
      dx = e.clientX - node.getBoundingClientRect().left - startX;
      dy = e.clientY - startY;
      node.style.transform = `translateX(${Math.max(0, dx)}px)`;
    });
    const end = (): void => {
      if (!active) return;
      active = false;
      node.style.transition = '';
      node.style.transform = '';
      if (isEdgeSwipeBack(startX, dx, dy)) pop();
    };
    node.addEventListener('pointerup', end);
    node.addEventListener('pointercancel', end);
  }

  window.addEventListener('popstate', (e) => {
    for (let n = popsFor(layers.length, depthOfState(e.state, id)); n > 0; n--) dropTop();
  });

  return {
    el,
    push,
    pop,
    depth: () => layers.length,
    retitle(text, subtitle) {
      const l = layers[layers.length - 1];
      if (!l) return;
      l.title.textContent = text;
      if (l.sub && subtitle !== undefined) l.sub.textContent = subtitle;
      l.node.setAttribute('aria-label', text);
    },
    reset() {
      while (layers.length) dropTop();
    },
  };
}
