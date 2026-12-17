// Today's three quick actions as pills (design "Calm with a terrain line", owner 2026-12-17): Add a load, Fill up and,
// when the app has the route's fuel cards, Fuel now. The sheets load on the first tap.
import { h } from '../ui/dom';
import { icon, type IconName } from '../ui/icons';

const pill = (label: string, name: IconName, fkey: string, onclick: (e: MouseEvent) => void): HTMLElement =>
  h('button', { type: 'button', class: 'td-pill', 'data-fkey': fkey, onclick }, icon(name, 18), h('span', null, label));

export function pillsView(o: { fuelNow: (() => void) | null }): HTMLElement {
  const add = pill('Add a load', 'download', 'add-load', () => { void import('../entry/loadSheet').then((m) => m.openLoadSheet({ opener: add })); });
  const fill = pill('Fill up', 'fuelPump', 'fill-up', () => { void import('../entry/fuelSheet').then((m) => m.openFuelSheet({})); });
  return h('div', { class: 'td-pills', role: 'group', 'aria-label': 'Add' },
    add, fill, o.fuelNow ? pill('Fuel now', 'route', 'fuel-now', o.fuelNow) : null);
}
