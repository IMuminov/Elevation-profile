// Keeps a fitted route on screen while the part of the map you can see changes (src/map/routeLayer.ts). Pure.
//
// On a phone the bottom sheet opens just after a route arrives, and the layout moves the map's padding
// (`map.setPadding`, src/ui/layout.ts). In MapLibre setPadding is a jumpTo, and a jumpTo cancels any camera animation
// in progress: the route's fit was cut off at its first frame and the map stayed where it was (the whole continent, or
// the last place looked at). The rule here: while the camera still shows the route's fit, every change of the visible
// box (the map's size or its padding) fits the route again. The fit ends when the user moves the map, and when other
// code moves the camera (a jump from the chart, the recorded track, live follow), so their view is never undone.
import type { Padding } from './travel';

/** The visible box: the map's size and the padding the planner card and the bottom sheet take from it. */
export interface Box {
  width: number;
  height: number;
  padding: Padding;
}

export interface FitKeeper {
  /** The route is being fitted to `box` (the app's own camera move: its movestart reports `ours`). */
  fitted(box: Box): void;
  /** A camera move begins: `user` = a gesture or a map button; `ours` = the route's fit itself. */
  moveStart(user: boolean, ours: boolean): void;
  /** The map's size changed (MapLibre's `resize` event). True: fit the route again. */
  resized(box: Box): boolean;
  /** A camera move ended. True: fit the route again (the visible box changed while the fit was on screen). */
  moveEnd(box: Box): boolean;
  /** The camera still shows the route's fit: nobody has moved it since. */
  readonly active: boolean;
}

const boxKey = ({ width, height, padding: p }: Box): string =>
  `${Math.round(width)}x${Math.round(height)}|${p.top ?? 0},${p.right ?? 0},${p.bottom ?? 0},${p.left ?? 0}`;

export function createFitKeeper(): FitKeeper {
  let active = false;
  let last = '';
  // A move by something else has started. Whether it took the camera is decided at its end: a padding jump or a
  // resize also starts a move (with no gesture), but those change the box; a real camera move does not.
  let other = false;
  const boxChanged = (box: Box): boolean => {
    const k = boxKey(box);
    if (k === last) return false;
    last = k;
    return true;
  };
  return {
    get active() {
      return active;
    },
    fitted(box) {
      active = true;
      last = boxKey(box);
      other = false;
    },
    moveStart(user, ours) {
      if (user) {
        active = false;
        other = false;
      } else if (!ours) {
        other = true;
      }
    },
    resized(box) {
      other = false;
      return boxChanged(box) && active;
    },
    moveEnd(box) {
      if (boxChanged(box)) {
        other = false;
        return active;
      }
      if (other) active = false;
      other = false;
      return false;
    },
  };
}
