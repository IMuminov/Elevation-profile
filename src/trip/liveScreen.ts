// A screen that redraws from the trip controller while it is open (the model and the weather arrive after the screen
// was opened). The redraw keeps the keyboard focus on the same control.
import { h } from '../ui/dom';
import type { Stack } from '../ui/stack';
import type { TripController, TripState } from './tripController';

export type Nav = Pick<Stack, 'push'>;

const FOCUSABLE = 'button, a[href], input, select, textarea, summary';

/** Replaces the children of `box`, giving focus back to the control at the same position when it had it. */
export function repaint(box: HTMLElement, nodes: readonly Node[]): void {
  const had = document.activeElement instanceof HTMLElement && box.contains(document.activeElement) ? document.activeElement : null;
  const index = had ? [...box.querySelectorAll(FOCUSABLE)].indexOf(had) : -1;
  box.replaceChildren(...nodes);
  if (index >= 0) (box.querySelectorAll<HTMLElement>(FOCUSABLE)[index])?.focus({ preventScroll: true });
}

/** A container that draws `render(state)` now and again on every change of the controller, until `dispose()`. */
export function liveBox(ctl: TripController, render: (s: TripState) => Node[], cls = 'fp-live'): { el: HTMLElement; dispose(): void } {
  const el = h('div', { class: cls });
  const paint = (): void => repaint(el, render(ctl.get()));
  const dispose = ctl.subscribe(paint);
  paint();
  return { el, dispose };
}

/** Pushes a live screen on `nav`; it stops listening when it is closed. */
export function pushLive(nav: Nav, ctl: TripController, o: { title: string; backLabel: string; render: (s: TripState) => Node[]; actions?: HTMLElement[] }): void {
  const box = liveBox(ctl, o.render, 'ns-content fp-pushed fp-live');
  nav.push({ title: o.title, backLabel: o.backLabel, content: box.el, actions: o.actions, onClose: box.dispose });
}
