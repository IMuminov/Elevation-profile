// Settings → Cruising speed (on top) and, under Advanced, the two settings the fill-ups replaced (weight, typical MPG)
// and Reset truck settings. Each opens a number sheet.
import { TRIP } from '../config';
import { TRUCKS } from '../truck/config';
import type { NumericKey, SettingsStore } from '../truck/state/truckSettings';
import type { SettingsPanel } from '../truck/ui/settingsPanel';
import { h } from '../ui/dom';
import type { IconName } from '../ui/icons';
import { confirmAction } from '../ui/confirm';
import { row } from '../ui/listRow';
import { openSheet } from '../ui/sheet';
import { localUndo } from '../ui/undo';

const num = (v: number): string => v.toLocaleString('en-US');
const volvoStart = new Date(`${TRIP.link.laterTrucks[0]!.from.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

interface Spec { key: 'weightLb' | 'typicalMpg' | 'cruiseMph'; title: string; subtitle: string; icon: IconName; show(v: number): string }
const SPECS: readonly Spec[] = [
  { key: 'cruiseMph', title: 'Cruising speed', subtitle: 'Your GPS highway speed', icon: 'gauge', show: (v) => `${v} mph` },
  { key: 'typicalMpg', title: 'Typical fuel economy', subtitle: 'Replaced by your fill-ups', icon: 'fuelPump', show: (v) => `${v} mpg` },
  { key: 'weightLb', title: 'Gross vehicle weight', subtitle: 'Only for a route that is not a load', icon: 'layers', show: (v) => `${num(v)} lb` },
];

/** Changes the value text of a list row in place (so a sheet opened from it keeps its opener). */
export function setRowValue(r: HTMLElement, text: string): void {
  const v = r.querySelector('.ns-row-v1');
  if (v) v.textContent = text;
}

/** Which truck is driven now: two radio buttons. */
export function createTruckChoice(settings: SettingsStore): HTMLElement {
  const radios = TRUCKS.map((t) => h('input', { type: 'radio', name: 'truck', value: t.id }));
  const paint = (): void => { for (const r of radios) r.checked = r.value === settings.get().truck; };
  radios.forEach((r, i) => r.addEventListener('change', () => { if (r.checked) settings.set({ truck: TRUCKS[i]!.id }); }));
  settings.subscribe(paint);
  paint();
  const el = h('fieldset', { class: 'ns-group tk-truck-choice' },
    h('legend', { class: 'ns-group-title' }, 'Truck'),
    ...[...TRUCKS].reverse().map((t) => h('label', { class: 'tk-truck-option' }, radios[TRUCKS.indexOf(t)]!, h('span', {}, t.label))),
    h('p', { class: 'ns-note' }, `Your fuel economy is worked out separately for each truck. The Volvo's starts ${volvoStart}.`));
  el.dataset.setting = 'truck';
  return el;
}

export interface TruckRows {
  cruise: HTMLElement;
  /** Typical fuel economy and gross weight: no longer needed (Advanced). */
  obsolete: HTMLElement[];
  /** "Reset truck settings to defaults": a confirm, then Undo. */
  reset: HTMLElement;
  /** Keeps the fields attached while no sheet borrows one. */
  holder: HTMLElement;
}

export function createTruckRows(settings: SettingsStore, panel: SettingsPanel): TruckRows {
  // the fields stay here, attached (so they are kept in step with the settings), until a sheet borrows one
  const holder = h('div', { hidden: true, 'aria-hidden': 'true' });
  const keys: NumericKey[] = ['weightLb', 'typicalMpg', 'cruiseMph'];
  for (const k of keys) holder.append(panel.field(k));

  const rows = SPECS.map((spec) => {
    const r: HTMLElement = row({
      title: spec.title, subtitle: spec.subtitle, icon: spec.icon, value: spec.show(settings.get()[spec.key]),
      ...(spec.key === 'cruiseMph' ? { tint: 'blue' as const } : {}),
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

  const reset: HTMLElement = row({
    title: 'Reset truck settings to defaults', subtitle: 'Cruising speed, weight, fuel economy and the model', icon: 'refresh',
    onClick: () => confirmAction({
      title: 'Reset truck settings?', message: 'Cruising speed, weight, fuel economy and the truck model go back to their defaults. You can undo it for a few seconds.',
      confirmLabel: 'Reset', danger: true, opener: reset,
      onConfirm: () => {
        const before = settings.get();
        panel.reset();
        localUndo('The truck settings are back to their defaults.', 'Truck settings kept', () => settings.set(before));
      },
    }),
  });
  reset.dataset.setting = 'reset';
  return { cruise: rows[0]!, obsolete: [rows[1]!, rows[2]!], reset, holder };
}
