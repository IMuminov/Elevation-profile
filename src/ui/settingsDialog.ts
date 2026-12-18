import { LOOKAHEAD_PRESETS_MI } from '../config';
import { tileCache } from '../elevation/tileCache';
import { SETTINGS_KEY, defaultState, type AppState, type Store, type Vehicle } from '../state/store';
import { M_PER_FT, M_PER_MI, type Units } from '../util/units';
import { h } from './dom';
import { toast } from './toast';

const LB_T = 0.00045359237; // pounds → tonnes
const LIMITS = { height: [0.5, 6], weight: [0.5, 100], length: [1, 40], width: [0.5, 5] } as const;
type VKey = keyof typeof LIMITS;

const toDisp = (key: VKey, v: number, u: Units): number =>
  u === 'metric' ? v : key === 'weight' ? v / LB_T : v / M_PER_FT;
const fromDisp = (key: VKey, v: number, u: Units): number =>
  u === 'metric' ? v : key === 'weight' ? v * LB_T : v * M_PER_FT;

export function createSettingsDialog(store: Store): { open(): void; el: HTMLDialogElement } {
  const radio = (name: string, value: string, label: string) => {
    const input = h('input', { type: 'radio', name, value });
    return { input, el: h('label', { class: 'dlg-radio' }, input, ` ${label}`) };
  };
  const u1 = radio('units', 'imperial', 'Imperial (mi, ft)');
  const u2 = radio('units', 'metric', 'Metric (km, m)');
  const p1 = radio('provider', 'valhalla', 'Truck — Valhalla (no key)');
  const p2 = radio('provider', 'ors-hgv', 'Truck — OpenRouteService');
  const key = h('input', {
    type: 'password',
    id: 'ors-key',
    autocomplete: 'off',
    placeholder: 'Paste your API key',
  });
  const show = h('button', { type: 'button', class: 'dlg-small' }, 'Show');
  show.addEventListener('click', () => {
    const hidden = key.type === 'password';
    key.type = hidden ? 'text' : 'password';
    show.textContent = hidden ? 'Hide' : 'Show';
  });

  const numField = (id: string, label: string) => {
    const input = h('input', { type: 'number', id, step: 'any', min: '0', inputmode: 'decimal' });
    const unit = h('span', { class: 'dlg-unit' });
    return {
      input,
      unit,
      el: h('label', { class: 'dlg-num', for: id }, label, h('span', null, input, unit)),
    };
  };
  const vf: Record<VKey, ReturnType<typeof numField>> = {
    height: numField('veh-height', 'Height'),
    weight: numField('veh-weight', 'Gross weight'),
    length: numField('veh-length', 'Overall length'),
    width: numField('veh-width', 'Width'),
  };

  const smoothing = h(
    'select',
    { id: 'smoothing', class: 'rp-select' },
    h('option', { value: 'low' }, 'Low (more detail)'),
    h('option', { value: 'medium' }, 'Medium'),
    h('option', { value: 'high' }, 'High (smoother)'),
  );
  const lookahead = h('select', { id: 'lookahead', class: 'rp-select' });
  const alerts = h('input', { type: 'checkbox', id: 'alerts-on' });
  const on3d = h('input', { type: 'checkbox', id: 'set-3d' });
  const err = h('p', { class: 'dlg-error', role: 'alert', hidden: true });

  const clearCache = h('button', { type: 'button', class: 'dlg-btn' }, 'Clear tile cache');
  clearCache.addEventListener('click', () => {
    tileCache.clear();
    toast('Elevation tile cache cleared', { type: 'success' });
  });
  const reset = h('button', { type: 'button', class: 'dlg-btn' }, 'Reset all settings');
  reset.addEventListener('click', () => {
    // this is a modal dialog (a sheet would open behind it): the first tap arms the button, the second resets
    if (reset.dataset.armed !== 'yes') {
      reset.dataset.armed = 'yes';
      reset.textContent = 'Tap again to reset everything';
      setTimeout(() => { reset.dataset.armed = ''; reset.textContent = 'Reset all settings'; }, 5_000);
      return;
    }
    reset.dataset.armed = '';
    reset.textContent = 'Reset all settings';
    resetAll();
  });
  function resetAll(): void {
    try {
      localStorage.removeItem(SETTINGS_KEY);
    } catch {
      /* ignore */
    }
    const d = defaultState();
    store.set({
      units: d.units,
      routingProvider: d.routingProvider,
      orsApiKey: d.orsApiKey,
      terrain: d.terrain,
      lookaheadMeters: d.lookaheadMeters,
      alertsEnabled: d.alertsEnabled,
      smoothing: d.smoothing,
      vehicle: d.vehicle,
    });
    populate();
    toast('Settings reset', { type: 'success' });
  }

  const fs = (legend: string, ...kids: (Node | null)[]) =>
    h('fieldset', null, h('legend', null, legend), ...kids);
  const form = h(
    'form',
    { method: 'dialog' },
    h('h2', { id: 'settings-title' }, 'Settings'),
    fs('Units', u1.el, u2.el),
    fs(
      'Routing',
      p1.el,
      p2.el,
      h(
        'div',
        { class: 'dlg-field' },
        h('label', { for: 'ors-key' }, 'OpenRouteService API key'),
        h('div', { class: 'dlg-keyrow' }, key, show),
        h(
          'a',
          { href: 'https://openrouteservice.org/dev/#/signup', target: '_blank', rel: 'noopener noreferrer' },
          'Get a free key',
        ),
        h('small', null, 'Stored only in this browser (localStorage). Optional for OpenRouteService.'),
      ),
    ),
    fs(
      '53-foot dry van · loaded combination',
      vf.height.el,
      vf.weight.el,
      vf.length.el,
      vf.width.el,
    ),
    fs(
      'Elevation & live',
      h('label', { class: 'dlg-num', for: 'smoothing' }, 'Profile smoothing', smoothing),
      h('label', { class: 'dlg-num', for: 'lookahead' }, 'Default look-ahead', lookahead),
      h(
        'label',
        { class: 'dlg-radio', for: 'alerts-on' },
        alerts,
        ' Voice & vibration alerts for steep grades ahead',
      ),
    ),
    fs(
      'Terrain',
      h('label', { class: 'dlg-radio', for: 'set-3d' }, on3d, ' 3D terrain'),
    ),
    fs('Data', h('div', { class: 'dlg-actions-left' }, clearCache, reset)),
    err,
    h(
      'div',
      { class: 'dlg-actions' },
      h('button', { type: 'submit', value: 'cancel', class: 'dlg-btn', formnovalidate: true }, 'Cancel'),
      h('button', { type: 'submit', value: 'save', class: 'dlg-btn primary' }, 'Save'),
    ),
  );
  const dlg = h('dialog', { class: 'settings-dialog', 'aria-labelledby': 'settings-title' }, form);

  const currentUnits = (): Units => (u2.input.checked ? 'metric' : 'imperial');

  function renderUnits() {
    const u = currentUnits();
    const m = u === 'metric';
    vf.height.unit.textContent = m ? ' m' : ' ft';
    vf.weight.unit.textContent = m ? ' t' : ' lb';
    vf.length.unit.textContent = m ? ' m' : ' ft';
    vf.width.unit.textContent = m ? ' m' : ' ft';
    const cur = store.get().lookaheadMeters;
    const presets = m
      ? [10, 25, 50, 100].map((k) => k * 1000)
      : LOOKAHEAD_PRESETS_MI.map((mi) => mi * M_PER_MI);
    lookahead.replaceChildren(
      ...presets.map((meters, i) =>
        h(
          'option',
          { value: String(meters) },
          m ? `${[10, 25, 50, 100][i]} km` : `${LOOKAHEAD_PRESETS_MI[i]} mi`,
        ),
      ),
    );
    const nearest = presets.reduce((a, b) => (Math.abs(b - cur) < Math.abs(a - cur) ? b : a));
    lookahead.value = String(nearest);
  }
  u1.input.addEventListener('change', () => {
    convertVehicleFields(currentUnits() === 'metric' ? 'imperial' : 'metric');
    renderUnits();
  });
  u2.input.addEventListener('change', () => {
    convertVehicleFields(currentUnits() === 'metric' ? 'imperial' : 'metric');
    renderUnits();
  });
  // when the units radio flips, re-express typed values in the new units
  function convertVehicleFields(from: Units) {
    const to = currentUnits();
    if (from === to) return;
    for (const k of Object.keys(vf) as VKey[]) {
      const raw = vf[k].input.value.trim();
      if (raw === '') continue;
      const si = fromDisp(k, Number(raw), from);
      vf[k].input.value = String(Math.round(toDisp(k, si, to) * 100) / 100);
    }
  }

  function populate() {
    const s = store.get();
    u1.input.checked = s.units === 'imperial';
    u2.input.checked = s.units === 'metric';
    p1.input.checked = s.routingProvider === 'valhalla';
    p2.input.checked = s.routingProvider === 'ors-hgv';
    key.value = s.orsApiKey ?? '';
    key.type = 'password';
    show.textContent = 'Show';
    alerts.checked = s.alertsEnabled;
    smoothing.value = s.smoothing;
    on3d.checked = s.terrain.enabled3d;
    for (const k of Object.keys(vf) as VKey[]) {
      const v = s.vehicle[k];
      vf[k].input.value = v == null ? '' : String(Math.round(toDisp(k, v, s.units) * 100) / 100);
    }
    err.hidden = true;
    renderUnits();
  }

  function readVehicle(): Vehicle | string {
    const u = currentUnits();
    const out: Vehicle = { height: null, weight: null, length: null, width: null };
    for (const k of Object.keys(vf) as VKey[]) {
      const raw = vf[k].input.value.trim();
      if (raw === '') return 'Enter the loaded height, width, overall length, and gross weight.';
      const si = fromDisp(k, Number(raw), u);
      const [lo, hi] = LIMITS[k];
      if (!Number.isFinite(si) || si < lo || si > hi) {
        const [dl, dh] = [toDisp(k, lo, u), toDisp(k, hi, u)].map((x) => Math.round(x * 10) / 10);
        return `${k[0]!.toUpperCase()}${k.slice(1)} must be between ${dl} and ${dh} ${vf[k].unit.textContent?.trim()}.`;
      }
      out[k] = si;
    }
    return out;
  }

  form.addEventListener('submit', (e) => {
    const submitter = (e as SubmitEvent).submitter as HTMLButtonElement | null;
    if (submitter?.value !== 'save') return;
    const vehicle = readVehicle();
    if (typeof vehicle === 'string') {
      e.preventDefault();
      err.textContent = vehicle;
      err.hidden = false;
      return;
    }
    const s = store.get();
    const patch: Partial<AppState> = {
      units: currentUnits(),
      routingProvider: p2.input.checked ? 'ors-hgv' : 'valhalla',
      orsApiKey: key.value.trim() || null,
      alertsEnabled: alerts.checked,
      smoothing: smoothing.value as AppState['smoothing'],
      vehicle,
      lookaheadMeters: Number(lookahead.value),
      terrain: { ...s.terrain, enabled3d: on3d.checked },
    };
    store.set(patch);
  });
  document.body.append(dlg);

  return {
    el: dlg,
    open() {
      populate();
      dlg.returnValue = '';
      if (typeof dlg.showModal === 'function') dlg.showModal();
      else dlg.setAttribute('open', '');
    },
  };
}
