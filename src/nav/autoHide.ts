// The menu folds into one ☰ button when the screen is left alone, and comes back at the first touch (owner,
// 2026-12-25). This is the timing only; the DOM is in src/nav/shell.ts.
//
// closed: the ☰ button, the page has the menu's room. peek: the menu is back, drawn over the page, while the finger
// that woke it is still down — it takes no taps and moves nothing, so that tap lands where it was aimed. open: the
// menu takes taps and the page leaves room for it.

export type MenuState = 'closed' | 'peek' | 'open';

export interface AutoHide {
  state(): MenuState;
  /** A finger or a mouse button went down: the menu shows and stays while it is held. */
  press(): void;
  /** Every finger is up again. */
  release(): void;
  /** Activity with nothing held: a mouse move, the wheel, a key. */
  nudge(): void;
  /** The ☰ button: open at once. */
  open(): void;
}

export interface AutoHideOptions {
  idleMs: number;
  settleMs: number;
  onChange(state: MenuState): void;
  /** True while the menu must not fold (keyboard focus is on it). */
  keepOpen?(): boolean;
}

export function createAutoHide(o: AutoHideOptions): AutoHide {
  let state: MenuState = 'open';
  let held = false;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let settle: ReturnType<typeof setTimeout> | undefined;
  const set = (next: MenuState): void => {
    if (next === state) return;
    state = next;
    o.onChange(next);
  };
  const stop = (): void => {
    clearTimeout(idle);
    clearTimeout(settle);
  };
  const rest = (): void => {
    clearTimeout(idle);
    idle = setTimeout(() => {
      if (o.keepOpen?.()) rest();
      else set('closed');
    }, o.idleMs);
  };
  const wake = (): void => {
    if (state === 'closed') set('peek');
    if (state !== 'peek') return;
    clearTimeout(settle);
    if (!held) settle = setTimeout(() => set('open'), o.settleMs);
  };
  rest();
  return {
    state: () => state,
    press() {
      held = true;
      stop();
      wake();
    },
    release() {
      held = false;
      wake();
      rest();
    },
    nudge() {
      wake();
      if (!held) rest();
    },
    open() {
      held = false;
      stop();
      set('open');
      rest();
    },
  };
}
