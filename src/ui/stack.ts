import { MOTION, NATIVE } from '../config';
import { h } from './dom';
import { icon } from './icons';
import { canAnimate, fade, hold, letGo, lift, lower, reducedMotion, shiftOf, slide, type Mover } from './motion';
import { carriesOver } from './motionMath';
import { depthOfState, isEdgeSwipeBack, popsFor, pushState } from './nativeLogic';
import { ownsTouch, trackSideSwipe } from './sideSwipe';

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

/**
 * Push/pop navigation inside a container (the page on a phone, the detail pane on iPad), moving as iOS does: a new
 * screen slides over from the right while the one under it moves a third of the way left and dims; the back button or
 * a swipe to the right takes it off along the same way. Each move can be turned round half way. Every push is a
 * `history.pushState` entry, so the browser/Android Back button closes the top screen. With reduced motion: a dissolve.
 */
export function createStack(base: HTMLElement): Stack {
  const id = `stack${++nextId}`;
  const el = h('div', { class: 'ns-stack' }, base);
  base.classList.add('ns-stack-base');
  interface Layer { node: HTMLElement; title: HTMLElement; sub: HTMLElement | null; screen: StackScreen; returnFocus: HTMLElement | null; dim: HTMLElement; stop(): void; speed: number; held: Mover[] | null }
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

  /** A layer, the screen under it and the shade between them, for the layer standing `x` px from the left. */
  const moversOf = (l: Layer): Mover[] => {
    const w = el.clientWidth || 1;
    const i = layers.indexOf(l);
    const under = i > 0 ? layers[i - 1]!.node : base;
    const left = (x: number): number => 1 - Math.min(1, Math.max(0, x / w)); // 1: all the way over it
    return [
      { el: l.node, at: (x) => ({ transform: `translateX(${Math.max(0, x)}px)` }) },
      { el: under, at: (x) => ({ transform: `translateX(${-MOTION.parallax * w * left(x)}px)` }) },
      { el: l.dim, at: (x) => ({ opacity: left(x) }) },
    ];
  };
  const putDown = (l: Layer): void => { if (l.held) lower(l.held); l.held = null; };
  const move = (l: Layer, movers: Mover[], from: number, to: number, done: () => void): void => {
    l.stop();
    letGo(movers);
    putDown(l);
    l.stop = slide(movers, from, to, l.speed, () => { l.stop = () => undefined; done(); });
    l.speed = 0;
  };

  function dropTop(instant = false): void {
    const l = layers[layers.length - 1];
    if (!l) return;
    const movers = moversOf(l);
    layers.pop();
    covered();
    l.node.dataset.leaving = 'true';
    l.node.setAttribute('inert', '');
    const gone = (): void => { l.stop(); putDown(l); letGo(movers); l.node.remove(); l.dim.remove(); };
    if (instant || !canAnimate(l.node)) {
      // the page itself is leaving (its picture stays a moment, src/nav/shell.ts): keep the screen on it until then
      l.node.dataset.parked = 'true';
      window.setTimeout(gone, el.closest('[hidden]') ? MOTION.pageMs : 0);
    } else if (reducedMotion()) fade(l.node, 0, MOTION.reducedMs, gone);
    else move(l, movers, shiftOf(l.node), el.clientWidth, gone);
    l.screen.onClose?.();
    if (l.returnFocus?.isConnected) l.returnFocus.focus({ preventScroll: true });
  }

  /** `n` screens at once: only the top one is seen leaving, as in iOS; the ones between are simply gone. */
  function drop(n: number, instant = false): void {
    const between = n > 1 ? layers.splice(layers.length - n, n - 1).reverse() : [];
    dropTop(instant);
    for (const l of between) {
      l.stop();
      putDown(l);
      l.node.remove();
      l.dim.remove();
      l.screen.onClose?.();
      if (l.returnFocus?.isConnected) l.returnFocus.focus({ preventScroll: true });
    }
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
    const layer: Layer = { node, title, sub, screen, returnFocus, dim: h('div', { class: 'ns-dim', 'aria-hidden': 'true' }), stop: () => undefined, speed: 0, held: null };
    layers.push(layer);
    el.append(layer.dim, node);
    covered();
    history.pushState(pushState(history.state, id, layers.length), '');
    if (canAnimate(node)) {
      if (reducedMotion()) fade(node, 1, MOTION.reducedMs);
      else move(layer, moversOf(layer), el.clientWidth, 0, () => undefined);
    }
    title.focus({ preventScroll: true });
    backSwipe(layer);
  }

  function pop(): void {
    if (!layers.length) return;
    // went there through history: go back through it, and the popstate handler drops the screen
    if (depthOfState(history.state, id) === layers.length) history.back();
    else dropTop();
  }

  /** The screen goes with a finger moving right: from anywhere on it, or from the left edge where a swipe turns pages. */
  function backSwipe(l: Layer): void {
    let from = 0, x = 0, base0 = 0, edge = false;
    let movers: Mover[] = [];
    trackSideSwipe(l.node, {
      start(target, left) {
        if (layers[layers.length - 1] !== l) return false;
        from = left;
        edge = left < NATIVE.edgeSwipeStartPx;
        return edge || (!ownsTouch(target, l.node) && !target.closest('[data-pager]'));
      },
      begin(dir) {
        if (dir !== -1 || layers[layers.length - 1] !== l) return false;
        base0 = shiftOf(l.node); // caught while it was still coming in
        l.stop();
        movers = reducedMotion() ? [] : moversOf(l);
        putDown(l);
        if (movers.length) { lift(movers); l.held = movers; }
        hold(movers, base0);
        return true;
      },
      move(dx) { x = Math.max(0, base0 + dx); hold(movers, x); },
      end(e) {
        const w = el.clientWidth;
        if (e.v > -NATIVE.swipeBackOffSpeed && (carriesOver(x, e.v, w) || (edge && isEdgeSwipeBack(from, e.dx, e.dy)))) {
          l.speed = e.v;
          pop(); // held where the finger left it until the browser's history answers
        } else if (movers.length) { l.speed = e.v; move(l, movers, x, 0, () => undefined); }
      },
      cancel() { if (movers.length) move(l, movers, x, 0, () => undefined); },
    });
  }

  window.addEventListener('popstate', (e) => {
    const n = popsFor(layers.length, depthOfState(e.state, id));
    if (n > 0) drop(n, e.hasUAVisualTransition === true); // Safari's own back swipe has shown the move already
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
      if (layers.length) drop(layers.length, el.closest('[hidden]') !== null);
    },
  };
}
