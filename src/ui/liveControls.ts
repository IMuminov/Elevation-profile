import { GPS_STALE_MS, LOOKAHEAD_PRESETS_MI } from '../config';
import type { LiveController } from '../live/controller';
import type { Store } from '../state/store';
import { M_PER_MI } from '../util/units';
import { h } from './dom';
import { icon } from './icons';

const SAFETY_KEY = 'ep:safety-ack';
const METRIC_PRESETS_KM = [10, 25, 50, 100];

function safetyAcked(): boolean {
  try {
    return localStorage.getItem(SAFETY_KEY) === '1';
  } catch {
    return false;
  }
}

export function createLiveControls(store: Store, live: LiveController): HTMLElement {
  const dlg = h(
    'dialog',
    { class: 'settings-dialog', 'aria-labelledby': 'safety-title' },
    h(
      'form',
      { method: 'dialog' },
      h('h2', { id: 'safety-title' }, 'Safety notice'),
      h('p', null, 'Do not operate the app while driving. Always follow road signs and local laws.'),
      h(
        'p',
        null,
        'Elevation data is approximate and this app is an aid, not a navigation system. Have a passenger operate it or stop safely first.',
      ),
      h(
        'div',
        { class: 'dlg-actions' },
        h('button', { type: 'submit', value: 'cancel', class: 'dlg-btn' }, 'Cancel'),
        h('button', { type: 'submit', value: 'ok', class: 'dlg-btn primary' }, 'I understand'),
      ),
    ),
  );
  document.body.append(dlg);
  let pending: (() => void) | null = null;
  dlg.addEventListener('close', () => {
    if (dlg.returnValue === 'ok') {
      try {
        localStorage.setItem(SAFETY_KEY, '1');
      } catch {
        /* ignore */
      }
      pending?.();
    }
    pending = null;
  });
  const withSafety = (fn: () => void) => {
    if (safetyAcked()) return fn();
    pending = fn;
    dlg.returnValue = '';
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else fn();
  };

  // the same action, the same words as the planner's button: both start live GPS through ep:start-nav
  const startBtn = h(
    'button',
    { type: 'button', class: 'pp-btn primary', title: 'Start live navigation along this route', onclick: () => window.dispatchEvent(new Event('ep:start-nav')) },
    icon('play'),
    ' Start driving',
  );
  const simBtn = h(
    'button',
    { type: 'button', class: 'pp-btn', onclick: () => withSafety(() => live.startSim()) },
    icon('truck'),
    ' Simulate',
  );
  // The planner's Start driving / Stop button (src/ui/routePanel.ts). Which view shows is the layout's choice.
  window.addEventListener('ep:start-nav', () => {
    if (store.get().profile === null || store.get().liveMode !== 'off') return;
    withSafety(() => live.startGps());
  });
  window.addEventListener('ep:stop-nav', () => live.stop());
  const stopBtn = h(
    'button',
    { type: 'button', class: 'pp-btn', onclick: () => live.stop() },
    icon('stop'),
    ' Stop',
  );

  const speedSel = h(
    'select',
    { class: 'rp-select', 'aria-label': 'Simulation speed' },
    h('option', { value: '1' }, '1×'),
    h('option', { value: '10' }, '10×'),
    h('option', { value: '60' }, '60×'),
  );
  speedSel.addEventListener('change', () => live.setMultiplier(Number(speedSel.value)));
  const detour = h('input', { type: 'checkbox', id: 'sim-detour' });
  detour.addEventListener('change', () => live.detour(detour.checked));
  const simBox = h(
    'span',
    { class: 'live-sim' },
    speedSel,
    h('label', { for: 'sim-detour', class: 'live-detour' }, detour, ' Detour'),
  );

  const chips = h('div', { class: 'live-chips', role: 'group', 'aria-label': 'Look-ahead distance' });
  const chipsRow = h('div', { class: 'live-ahead-row' }, h('span', { class: 'live-ahead-label', 'aria-hidden': 'true' }, 'Look ahead'), chips);
  const badge = h('span', { class: 'live-badge', 'aria-live': 'off' });

  const render = () => {
    const s = store.get();
    const on = s.liveMode !== 'off';
    const ready = s.profile !== null;
    startBtn.hidden = on;
    simBtn.hidden = on;
    startBtn.disabled = simBtn.disabled = !ready;
    stopBtn.hidden = !on;
    simBox.hidden = s.liveMode !== 'sim';
    const imperial = s.units === 'imperial';
    const presets = imperial
      ? LOOKAHEAD_PRESETS_MI.map((m) => m * M_PER_MI)
      : METRIC_PRESETS_KM.map((k) => k * 1000);
    chips.replaceChildren(
      ...presets.map((m, i) => {
        const label = imperial ? `${LOOKAHEAD_PRESETS_MI[i]} mi` : `${METRIC_PRESETS_KM[i]} km`;
        const active = Math.abs(s.lookaheadMeters - m) < 200;
        return h(
          'button',
          {
            type: 'button',
            class: 'pp-btn chip',
            'aria-pressed': String(active),
            onclick: () => store.set({ lookaheadMeters: m }),
          },
          label,
        );
      }),
    );
    updateBadge();
  };
  function updateBadge() {
    const s = store.get();
    if (s.liveMode !== 'gps' || !s.position) {
      badge.textContent = '';
      badge.hidden = true;
      badge.className = 'live-badge';
      return;
    }
    const stale = s.lastFixAt != null && Date.now() - s.lastFixAt > GPS_STALE_MS;
    badge.textContent = stale ? 'No GPS fix' : '';
    badge.hidden = !stale;
    badge.className = `live-badge${stale ? ' stale' : ''}`;
  }
  setInterval(updateBadge, 1000);
  store.subscribe(['liveMode', 'profile', 'units', 'lookaheadMeters', 'position'], render);
  render();
  return h('div', { class: 'live-controls' }, startBtn, simBtn, stopBtn, simBox, badge, chipsRow);
}
