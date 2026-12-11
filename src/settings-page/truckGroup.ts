// Settings → Truck: one row per ordinary setting (a number sheet), Advanced truck model (a pushed screen) and Reset.
import type { NumericKey, SettingsStore } from '../truck/state/truckSettings';
import type { SettingsPanel } from '../truck/ui/settingsPanel';
import { h } from '../ui/dom';
import type { IconName } from '../ui/icons';
import { row, rowGroup } from '../ui/listRow';
import { openSheet } from '../ui/sheet';
import type { Stack } from '../ui/stack';
import { toast } from '../ui/toast';

const num = (v: number): string => v.toLocaleString('en-US');

interface Spec { key: 'weightLb' | 'typicalMpg' | 'cruiseMph'; title: string; subtitle: string; icon: IconName; show(v: number): string }
const SPECS: readonly Spec[] = [
  { key: 'weightLb', title: 'Gross vehicle weight', subtitle: 'Truck, trailer and load', icon: 'layers', show: (v) => `${num(v)} lb` },
  { key: 'typicalMpg', title: 'Typical fuel economy', subtitle: 'Trip MPG including stops and idle', icon: 'fuelPump', show: (v) => `${v} mpg` },
  { key: 'cruiseMph', title: 'Normal cruising speed', subtitle: 'GPS highway speed', icon: 'gauge', show: (v) => `${v} mph` },
];

/** Changes the value text of a list row in place (so a sheet opened from it keeps its opener). */
export function setRowValue(r: HTMLElement, text: string): void {
  const v = r.querySelector('.ns-row-v1');
  if (v) v.textContent = text;
}

export function createTruckGroup(settings: SettingsStore, panel: SettingsPanel, stack: Stack): { el: HTMLElement; holder: HTMLElement } {
  // the fields stay here, attached (so they are kept in step with the settings), until a sheet borrows one
  const holder = h('div', { hidden: true, 'aria-hidden': 'true' });
  const keys: NumericKey[] = ['weightLb', 'typicalMpg', 'cruiseMph'];
  for (const k of keys) holder.append(panel.field(k));

  const rows = SPECS.map((spec) => {
    const r = row({
      title: spec.title, subtitle: spec.subtitle, icon: spec.icon, value: spec.show(settings.get()[spec.key]),
      onClick: () => openNumberSheet(spec, r),
    });
    r.dataset.setting = spec.key;
    return r;
  });
  const paint = (): void => { SPECS.forEach((spec, i) => setRowValue(rows[i]!, spec.show(settings.get()[spec.key]))); };
  settings.subscribe(paint);

  function openNumberSheet(spec: Spec, opener: HTMLElement): void {
    const field = panel.field(spec.key);
    const input = field.querySelector('input');
    const done = h('button', { type: 'button', class: 'ns-btn ns-btn-primary' }, 'Done');
    const sheet = openSheet({
      title: spec.title, opener,
      content: h('div', { class: 'ns-number' }, field, h('div', { class: 'ns-form-actions' }, done)),
      onClose: () => holder.append(field),
    });
    const finish = (): void => {
      input?.blur(); // commits a typed value (the field validates on change)
      if (input?.getAttribute('aria-invalid') !== 'true') sheet.close();
    };
    done.addEventListener('click', finish);
    input?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(); } });
    input?.focus();
    input?.select();
  }

  const advanced = row({
    title: 'Advanced truck model', subtitle: 'Speed range, flat-road reference, model parameters', icon: 'truck',
    onClick: () => stack.push({ title: 'Advanced truck model', backLabel: 'Settings', content: h('div', { class: 'ns-content tk-advanced-screen' }, panel.advanced) }),
  });
  const reset = row({
    title: 'Reset to defaults', icon: 'refresh',
    onClick: () => { panel.reset(); toast('The truck settings are back to their defaults.', { type: 'info' }); },
  });
  const el = rowGroup([...rows, advanced, reset], {
    heading: 'Truck',
    note: 'Kept on this device. A load keeps the fuel estimate it was saved with; changing these affects only loads calculated from now on.',
  });
  return { el, holder };
}
