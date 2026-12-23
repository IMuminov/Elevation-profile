// The full list of fill-ups, week by week (Weeks → Data → Fill-ups, and Log → All fill-ups): a screen to push.
import { loadAuth } from '../loads/auth';
import { todayKey } from '../loads/weeks';
import { sharedOutbox } from '../sync/shared';
import { h } from '../ui/dom';
import { saveWithUndo } from '../ui/undo';
import { renderFillups } from './fillupsView';
import type { FillupStore } from './fillupStore';

export interface FillupsScreenDeps {
  fillups: FillupStore;
  /** Reads the bot again (new fill-ups reach the store); true when it answered. */
  sync(): Promise<boolean>;
  /** Where the login is: Weeks itself. */
  showLogin(): void;
}

/** Opens the Fill up sheet (its own chunk). */
export const addFillup = (opener: HTMLElement): void => { void import('../entry/fuelSheet').then((m) => m.openFuelSheet({ opener })); };

export function fillupsScreen(d: FillupsScreenDeps): HTMLElement {
  const box = h('div', { class: 'fp-fillups' });
  let week: string | null = null;
  let reached: boolean | null = null;
  const paint = (): void => {
    box.replaceChildren(renderFillups({
      fillups: d.fillups.all(), syncedAt: d.fillups.syncedAt(), botReached: reached, now: new Date(), loggedIn: loadAuth() !== null, openLoads: d.showLogin,
      onAdd: addFillup,
      onDelete: (f) => { void saveWithUndo(sharedOutbox(), { kind: 'fuelup.delete', path: `/fuelups/${encodeURIComponent(f.id)}/delete`, body: {}, message: 'Fill-up deleted', undone: 'Fill-up kept' }); },
      weekKey: week, onWeek: (k) => { week = k === todayKey(Date.now()) ? null : k; paint(); },
    }));
  };
  paint();
  // an entry made in the app (or a deleted one) shows at once; the subscription ends when the screen is gone
  const off = d.fillups.subscribe(() => { if (box.isConnected) paint(); else off(); });
  void d.sync().then((ok) => { reached = ok; paint(); }, () => { reached = false; paint(); });
  return h('div', { class: 'ns-content' }, box);
}
