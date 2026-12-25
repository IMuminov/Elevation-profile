// Settings → Fuel model: is the truck model calibrated from the fill-ups? Opens the calibration screen.
import { viewFor } from '../trip/calibLink';
import { type CalibStore, truckRows } from '../trip/calibStore';
import type { TruckProfile } from '../truck/physics/profile';
import { h } from '../ui/dom';
import { row } from '../ui/listRow';
import type { Stack } from '../ui/stack';
import { calibrationScreen } from './calibScreen';
import { fuelModelState, type FuelModelState } from './summary';
import { setRowValue } from './truckGroup';

export interface RecorderGroupDeps {
  calib: CalibStore;
  prior(): TruckProfile;
  stack: Stack;
}

export function createFuelModelRow(d: RecorderGroupDeps): { el: HTMLElement; state(): { state: FuelModelState; good: number }; refresh(): void } {
  const el: HTMLElement = row({
    title: 'Fuel model', subtitle: 'Checking…', icon: 'fuelPump', tint: 'ink', value: '',
    onClick: () => d.stack.push({ title: 'Model calibration', backLabel: 'Settings', content: h('div', { class: 'ns-content fp-pushed' }, calibrationScreen(d.calib, d.prior)) }),
  });
  el.dataset.setting = 'fuelModel';
  const state = (): { state: FuelModelState; good: number } => {
    const v = viewFor(d.calib, d.prior());
    return { state: fuelModelState(v.active, v.enabled), good: truckRows(d.calib.get(), d.prior().truck).filter((r) => r.usable).length };
  };
  const paint = (): void => {
    const s = state();
    setRowValue(el, s.state);
    el.querySelector('.ns-row-value')?.setAttribute('data-tone', s.state === 'Calibrated' ? 'ok' : 'muted');
    const sub = el.querySelector('.ns-row-sub');
    if (sub) sub.textContent = `${s.good} good fill-up interval${s.good === 1 ? '' : 's'} saved`;
  };
  d.calib.subscribe(paint);
  paint();
  return { el, state, refresh: paint };
}
