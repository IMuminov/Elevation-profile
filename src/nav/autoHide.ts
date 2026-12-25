// The menu folds into one ☰ button when the screen is left alone (owner, 2026-12-25). It stays folded while the screen
// is being scrolled or dragged, comes back when that stops, and folds again a little later. This is the timing only;
// the DOM is in src/nav/menuFold.ts.

export type MenuState = 'closed' | 'open';

export interface AutoHide {
  state(): MenuState;
  /** A finger or a mouse button went down: an open menu does not fold under it. */
  press(): void;
  /** Every finger is up again. */
  release(): void;
  /** The screen is being scrolled or dragged (a moving finger, the wheel). */
  move(): void;
  /** The page is still gliding after the finger lifted. */
  glide(): void;
  /** The ☰ button. */
  open(): void;
}

export interface AutoHideOptions {
  /** How long it stays when the app opens, after a tap and after ☰. */
  idleMs: number;
  /** How long it stays after coming back from a scroll. */
  afterScrollMs: number;
  /** This long with no movement means the scroll has stopped. */
  stopMs: number;
  onChange(state: MenuState): void;
  /** True while the menu must not fold (keyboard focus is on it). */
  keepOpen?(): boolean;
}

export function createAutoHide(o: AutoHideOptions): AutoHide {
  let state: MenuState = 'open';
  let held = false;
  let moving = false;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let stopped: ReturnType<typeof setTimeout> | undefined;
  const set = (next: MenuState): void => {
    if (next === state) return;
    state = next;
    o.onChange(next);
  };
  const rest = (ms: number): void => {
    clearTimeout(idle);
    idle = setTimeout(() => {
      if (o.keepOpen?.()) rest(ms);
      else set('closed');
    }, ms);
  };
  const awaitStop = (): void => {
    clearTimeout(stopped);
    if (held) return;
    stopped = setTimeout(() => {
      moving = false;
      set('open');
      rest(o.afterScrollMs);
    }, o.stopMs);
  };
  rest(o.idleMs);
  return {
    state: () => state,
    press() {
      held = true;
      clearTimeout(idle);
      clearTimeout(stopped);
    },
    release() {
      held = false;
      if (moving) awaitStop();
      else if (state === 'open') rest(o.idleMs);
    },
    move() {
      moving = true;
      clearTimeout(idle);
      set('closed');
      awaitStop();
    },
    glide() {
      if (moving) awaitStop();
    },
    open() {
      held = false;
      moving = false;
      clearTimeout(stopped);
      set('open');
      rest(o.idleMs);
    },
  };
}
