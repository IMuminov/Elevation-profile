import { truckSpec } from '../trucks';
import { h } from '../../ui/dom';
import { DRIVETRAIN, TRUCK } from '../config';
import type { TruckProfile } from '../physics/profile';
import { kgToLb, wattsToHp } from '../physics/units';
import {
  profileFromSettings, referenceFrom, validateField, type NumericKey, type SettingsStore, type TruckSettings,
} from '../state/truckSettings';

export interface SettingsPanel {
  /** The label, input, hint and message of one setting (moved into a sheet by the Settings page). */
  field(key: NumericKey): HTMLElement;
  /** The Advanced truck model block: the flat-road switch, the slider range, the model parameters. */
  advanced: HTMLElement;
  /** Puts every truck setting back to its default. */
  reset(): void;
  /** What a setting is called, with its unit. */
  def(key: NumericKey): { label: string; unit: string };
  open(focusId?: string): void;
  sync(): void;
}

interface FieldDef {
  key: NumericKey;
  id: string;
  label: string;
  unit: string;
  hint: string;
  placeholder?: string;
}

const ORDINARY: FieldDef[] = [
  { key: 'weightLb', id: 'tk-f-weight', label: 'Gross vehicle weight', unit: 'lb', hint: 'Truck, trailer and load.' },
  { key: 'typicalMpg', id: 'tk-f-mpg', label: 'Typical fuel economy', unit: 'MPG', hint: 'Use actual trip MPG, including stops and idle fuel. Forecasts use the fuel model.' },
  { key: 'cruiseMph', id: 'tk-f-cruise', label: 'Normal cruising speed', unit: 'mph', hint: 'Use GPS or corrected highway cruising speed. Other speeds are compared with this one.' },
];
const ADVANCED_NUMBERS: FieldDef[] = [
  { key: 'minSpeedMph', id: 'tk-f-min', label: 'Slowest speed on the slider', unit: 'mph', hint: '' },
  { key: 'maxSpeedMph', id: 'tk-f-max', label: 'Fastest speed on the slider', unit: 'mph', hint: '' },
  { key: 'hourlyTimeValue', id: 'tk-f-time', label: 'Value of an hour of driving (optional)', unit: '$/h', hint: 'Used only by the balanced comparison.', placeholder: 'Optional' },
];

const show = (v: number | null): string => (v === null ? '' : String(v));

export function createSettingsPanel(settings: SettingsStore, getProfile: () => TruckProfile): SettingsPanel {
  const inputs = new Map<NumericKey, HTMLInputElement>();

  const field = (d: FieldDef): HTMLElement => {
    const input = h('input', {
      id: d.id, type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: d.placeholder ?? '',
      'aria-describedby': `${d.id}-msg`, class: 'tk-input',
    });
    const msg = h('span', { id: `${d.id}-msg`, class: 'tk-field-msg', role: 'alert' });
    inputs.set(d.key, input);
    input.addEventListener('change', () => {
      const r = validateField(d.key, input.value);
      if (!r.ok) {
        msg.textContent = r.error;
        input.setAttribute('aria-invalid', 'true');
        return;
      }
      msg.textContent = '';
      input.removeAttribute('aria-invalid');
      commit(d.key, r.value);
    });
    return h(
      'div', { class: 'tk-field' },
      h('label', { for: d.id }, d.label),
      h('div', { class: 'tk-input-row' }, input, h('span', { class: 'tk-input-unit' }, d.unit)),
      d.hint ? h('span', { class: 'tk-field-hint' }, d.hint) : null,
      msg,
    );
  };

  const commit = (key: NumericKey, value: number | null): void => {
    const s = settings.get();
    const patch: Partial<TruckSettings> = { [key]: value } as Partial<TruckSettings>;
    if (key === 'cruiseMph' && value !== null) {
      patch.selectedMph = value;
      if (value < s.minSpeedMph) patch.minSpeedMph = Math.max(30, Math.floor(value));
      if (value > s.maxSpeedMph) patch.maxSpeedMph = Math.min(90, Math.ceil(value));
    }
    if (key === 'minSpeedMph' && value !== null && value >= s.maxSpeedMph) return flag(key, 'Slowest speed must be below the fastest speed.');
    if (key === 'maxSpeedMph' && value !== null && value <= s.minSpeedMph) return flag(key, 'Fastest speed must be above the slowest speed.');
    settings.set(patch);
  };
  const flag = (key: NumericKey, text: string): void => {
    const input = inputs.get(key);
    const msg = input?.closest('.tk-field')?.querySelector('.tk-field-msg');
    if (msg) msg.textContent = text;
    input?.setAttribute('aria-invalid', 'true');
  };

  const flat = h('input', { id: 'tk-f-flat', type: 'checkbox' });
  flat.addEventListener('change', () => settings.set({ flatReference: flat.checked }));
  const flatNote = h('span', { class: 'tk-field-hint' });
  const capture = h('button', { type: 'button', class: 'tk-input' }, 'Confirm current weight, speed and MPG as reference');
  capture.addEventListener('click', () => settings.set({ flatReference: true, flatMeasurement: referenceFrom(settings.get(), 'confirmed') }));
  const params = h('dl', { class: 'tk-dl tk-params' });
  const reset = (): void => {
    settings.reset();
    for (const i of inputs.values()) { i.removeAttribute('aria-invalid'); i.closest('.tk-field')?.querySelector('.tk-field-msg')?.replaceChildren(); }
  };

  const fields = new Map<NumericKey, HTMLElement>(ORDINARY.map((d) => [d.key, field(d)]));
  const advanced = h(
    'div', { class: 'tk-advanced' },
    h('div', { class: 'tk-field' },
      h('label', { class: 'tk-check', for: 'tk-f-flat' }, flat, ' Treat typical MPG at normal cruising speed as a flat-road reference'),
      h('span', { class: 'tk-field-hint' }, 'Off by default: the historical average came from mixed terrain, so it is used as evidence only. Turn this on only if the figure is a steady, level-road measurement.'),
      flatNote, capture),
    ADVANCED_NUMBERS.map(field),
    h('h3', { class: 'tk-h3' }, 'Model parameters'),
    h('p', { class: 'tk-hint' }, 'Starting estimates from published figures and your reported truck, not measurements. They are fixed here; the sources and uncertainty are listed in docs/truck/ASSUMPTIONS.md.'),
    params,
  );

  function sync(): void {
    const s = settings.get();
    const vals: Record<NumericKey, number | null> = {
      weightLb: s.weightLb, typicalMpg: s.typicalMpg, cruiseMph: s.cruiseMph,
      hourlyTimeValue: s.hourlyTimeValue, minSpeedMph: s.minSpeedMph, maxSpeedMph: s.maxSpeedMph,
    };
    for (const [k, input] of inputs) if (document.activeElement !== input) input.value = show(vals[k]);
    flat.checked = s.flatReference;
    flatNote.textContent = profileFromSettings(s).note ?? (s.flatMeasurement
      ? `Saved reference: ${s.flatMeasurement.mpg} MPG at ${s.flatMeasurement.speedMph} mph, ${s.flatMeasurement.weightLb.toLocaleString('en-US')} lb (${s.flatMeasurement.source}). Changing trip settings does not change this measurement.`
      : 'No saved measurement.');
    const p = getProfile();
    const row = (k: string, v: string): Node[] => [h('dt', null, k), h('dd', null, v)];
    params.replaceChildren(
      ...row('Historical trip benchmark', `${TRUCK.observedTrip.mpg.toFixed(2)} MPG over ${Math.round(TRUCK.observedTrip.miles).toLocaleString('en-US')} corrected miles`),
      ...row('Estimated fuel for that trip', `About ${Math.round(TRUCK.observedTrip.estimatedFuelGal)} gal, inferred from dash MPG`),
      ...row('Rated power', `${Math.round(wattsToHp(p.ratedPowerW))} hp`),
      ...row('Peak torque', `${truckSpec(settings.get().truck).maxTorqueLbFt.toLocaleString('en-US')} lb-ft`),
      ...row('Weight used', `${Math.round(kgToLb(p.massKg)).toLocaleString('en-US')} lb`),
      ...row('Aerodynamic drag area', `${p.cdA.toFixed(2)} m²`),
      ...row('Rolling resistance', p.crr.toFixed(4)),
      ...row('Drivetrain efficiency', `${Math.round(p.drivetrainEfficiency * 100)}%`),
      ...row('Air density', `${p.airDensity.toFixed(3)} kg/m³`),
      ...row('Auxiliary load', `${Math.round(p.auxPowerW / 100) / 10} kW`),
      ...row('Idle fuel use', `${p.idleFuelGalPerH.toFixed(2)} gal/h`),
      ...row('Tire', `${TRUCK.vehicle.tireSize}, ${TRUCK.priors.tireRevPerMile} rev/mile`),
      ...row('Engine speed window', `${DRIVETRAIN.minRpm}–${DRIVETRAIN.maxRpm} rpm`),
      ...row('Shift behaviour', `${DRIVETRAIN.shiftDelayS} s torque gap, ${DRIVETRAIN.minDwellS} s minimum between upshifts`),
    );
  }
  sync();
  settings.subscribe(sync);

  const defOf = (key: NumericKey): { label: string; unit: string } => {
    const d = [...ORDINARY, ...ADVANCED_NUMBERS].find((x) => x.key === key);
    return { label: d?.label ?? key, unit: d?.unit ?? '' };
  };
  return {
    field: (key) => fields.get(key) ?? h('div'),
    advanced,
    reset,
    def: defOf,
    sync,
    open(focusId) {
      if (focusId) document.getElementById(focusId)?.focus();
    },
  };
}
