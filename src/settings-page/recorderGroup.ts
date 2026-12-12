// Settings → Fuel model: the calibration of the truck model from fill-up intervals. (The recorded days, Import files
// and Check the bot moved to Trips → Recorded in design review Part 8.)
import type { CalibStore } from '../trip/calibStore';
import type { TruckProfile } from '../truck/physics/profile';
import { h } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import type { Stack } from '../ui/stack';
import { calibrationScreen } from './calibScreen';

export interface RecorderGroupDeps {
  calib: CalibStore;
  prior(): TruckProfile;
  stack: Stack;
}

export function createRecorderGroup(d: RecorderGroupDeps): { el: HTMLElement; refresh(): void } {
  const calibRow = row({
    title: 'Model calibration', subtitle: '', icon: 'gauge',
    onClick: () => d.stack.push({ title: 'Model calibration', backLabel: 'Settings', content: h('div', { class: 'ns-content fp-pushed' }, calibrationScreen(d.calib, d.prior)) }),
  });
  const paint = (): void => {
    const good = Object.values(d.calib.get().rows).filter((r) => r.usable).length;
    const sub = calibRow.querySelector('.ns-row-sub');
    if (sub) sub.textContent = `${good} usable fill-up interval${good === 1 ? '' : 's'} saved`;
  };
  d.calib.subscribe(paint);
  paint();
  const el = rowGroup([calibRow], { heading: 'Fuel model', note: 'Learned from the recorded days between fill-ups (Trips → Recorded).' });
  return { el, refresh: paint };
}
