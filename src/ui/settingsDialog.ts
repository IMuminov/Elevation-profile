import type { Store } from '../state/store';
import { h } from './dom';

export function createSettingsDialog(store: Store): { open(): void; el: HTMLDialogElement } {
  const radio = (name: string, value: string, label: string) => {
    const input = h('input', { type: 'radio', name, value });
    return { input, el: h('label', { class: 'dlg-radio' }, input, ` ${label}`) };
  };
  const u1 = radio('units', 'imperial', 'Imperial (mi, ft)');
  const u2 = radio('units', 'metric', 'Metric (km, m)');
  const p1 = radio('provider', 'osrm', 'Car — OSRM (no key)');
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

  const alerts = h('input', { type: 'checkbox', id: 'alerts-on' });
  const dlg = h(
    'dialog',
    { class: 'settings-dialog', 'aria-labelledby': 'settings-title' },
    h(
      'form',
      { method: 'dialog' },
      h('h2', { id: 'settings-title' }, 'Settings'),
      h('fieldset', null, h('legend', null, 'Units'), u1.el, u2.el),
      h('fieldset', null, h('legend', null, 'Routing'), p1.el, p2.el),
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
        h('small', null, 'Stored only in this browser (localStorage). Needed for truck routing.'),
      ),
      h(
        'label',
        { class: 'dlg-radio', for: 'alerts-on' },
        alerts,
        ' Voice & vibration alerts for steep grades ahead',
      ),
      h(
        'div',
        { class: 'dlg-actions' },
        h('button', { type: 'submit', value: 'cancel', class: 'dlg-btn' }, 'Cancel'),
        h('button', { type: 'submit', value: 'save', class: 'dlg-btn primary' }, 'Save'),
      ),
    ),
  );

  dlg.addEventListener('close', () => {
    if (dlg.returnValue !== 'save') return;
    const units = u2.input.checked ? 'metric' : 'imperial';
    const routingProvider = p2.input.checked ? 'ors-hgv' : 'osrm';
    store.set({ units, routingProvider, orsApiKey: key.value.trim() || null, alertsEnabled: alerts.checked });
  });
  document.body.append(dlg);

  return {
    el: dlg,
    open() {
      const s = store.get();
      u1.input.checked = s.units === 'imperial';
      u2.input.checked = s.units === 'metric';
      p1.input.checked = s.routingProvider === 'osrm';
      p2.input.checked = s.routingProvider === 'ors-hgv';
      key.value = s.orsApiKey ?? '';
      alerts.checked = s.alertsEnabled;
      key.type = 'password';
      show.textContent = 'Show';
      dlg.returnValue = '';
      if (typeof dlg.showModal === 'function') dlg.showModal();
      else dlg.setAttribute('open', '');
    },
  };
}
