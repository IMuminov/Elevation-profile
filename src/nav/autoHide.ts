// The menu shrinks to half its size when the screen is left alone (owner, 2026-12-25). It stays small while the screen is
// being scrolled or dragged, grows when that stops or when a finger or the mouse comes to it, and shrinks again a little
// later. This is the timing only; the DOM is in src/nav/menuSize.ts.

export type MenuState = 'small' | 'full';

export interface AutoHide {
  state(): MenuState;
  /** A finger or a mouse button went down: a full menu does not shrink under it. */
  press(): void;
  /** Every finger is up again. */
  release(): void;
  /** The screen is being scrolled or dragged (a moving finger, the wheel). */
  move(): void;
  /** The page is still gliding after the finger lifted. */
  glide(): void;
  /** A finger, the mouse or the keyboard comes to the menu: full size at once. */
  grow(): void;
}

export interface AutoHideOptions {
  /** How long it stays when the app opens, and after it is touched. */
  idleMs: number;
  /** How long it stays full after a scroll. */
  afterScrollMs: number;
  /** This long with no movement means the scroll has stopped. */
  stopMs: number;
  onChange(state: MenuState): void;
  /** True while the menu must not shrink (the keyboard or the mouse is on it). */
  keepOpen?(): boolean;
}

export function createAutoHide(o: AutoHideOptions): AutoHide {
  let state: MenuState = 'full';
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
      else set('small');
    }, ms);
  };
  const awaitStop = (): void => {
    clearTimeout(stopped);
    if (held) return;
    stopped = setTimeout(() => {
      moving = false;
      set('full');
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
      else if (state === 'full') rest(o.idleMs);
    },
    move() {
      moving = true;
      clearTimeout(idle);
      set('small');
      awaitStop();
    },
    glide() {
      if (moving) awaitStop();
    },
    grow() {
      moving = false;
      clearTimeout(stopped);
      set('full');
      if (!held) rest(o.idleMs);
    },
  };
}
