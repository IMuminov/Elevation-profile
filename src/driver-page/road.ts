// "Your days as a road": the recorded days, scrolled as a road with the driver's view inside (src/log-page/driving/).
import { onHabitErase } from '../driver/erase';
import { createStopsLoader } from '../stops/load';
import { sharedMileage } from '../loads/mileage';
import { createDrivingPage, type DrivingPage } from '../log-page/driving/page';
import { createHabitSource } from '../log-page/driving/source';
import { sharedTripStore } from '../trip/tripStore';
import { h } from '../ui/dom';
import type { Stack } from '../ui/stack';
import type { HabitsAppDeps } from './source';

let kept: DrivingPage | null = null;
let generation = 0;
// logging out: what was read is dropped, and a read still running may not write it again
onHabitErase(() => { generation++; kept?.close(); kept = null; });

function create(deps: HabitsAppDeps): DrivingPage {
  const mine = generation;
  const source = async () => {
    const [pipe, loads, raw] = await Promise.all([deps.pipeline(), deps.loads(), sharedTripStore()]);
    const mileage = sharedMileage();
    return createHabitSource({
      facts: () => pipe.facts.current(), loads: () => loads.current(), places: () => pipe.pipeline.places(), offTruck: () => mileage.get().offTruck,
      truckStops: createStopsLoader(), raw,
      storage: { getItem: (k) => localStorage.getItem(k), setItem: (k, v) => { if (mine === generation) localStorage.setItem(k, v); } },
      subscribe: (fn) => { pipe.facts.subscribe(fn); pipe.pipeline.subscribe(fn); mileage.subscribe(fn); },
    });
  };
  return createDrivingPage({ source, empty: () => h('section', { class: 'ns-empty' }, h('p', null, 'No driving days yet. They come from the Trip Logger on your phone, a few minutes after the app is opened.')) });
}

export function openRoad(stack: Stack, deps: HabitsAppDeps): void {
  const page = (kept ??= create(deps));
  stack.push({ title: 'Your days as a road', backLabel: 'Habits', look: 'habit-road', content: page.el, onClose: () => page.close() });
  page.open();
}
