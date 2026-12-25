// The "Driving habits" row on Settings: only inside the Android app. Everything behind it is loaded on the first tap.
import { isNative } from '../native/bridge';
import { row } from '../ui/listRow';
import type { Stack } from '../ui/stack';
import { toast } from '../ui/toast';
import type { HabitsAppDeps } from './source';

/** Null in a browser. */
export function createHabitsRow(stack: Stack, deps: HabitsAppDeps | undefined): HTMLElement | null {
  if (!deps || !isNative()) return null;
  let opening = false;
  const r = row({
    title: 'Driving habits', icon: 'road', tint: 'blue',
    onClick: () => {
      if (opening) return;
      opening = true;
      void import('./hub').then((m) => m.openHabits(stack, deps), () => toast('Driving habits could not load. Try again.', { type: 'error' }))
        .finally(() => { opening = false; });
    },
  });
  r.dataset.setting = 'habits';
  return r;
}
