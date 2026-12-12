// The immersive view's camera bars: the tilt slider along the top (shown or hidden by the tilt button, remembered on
// the device), and at the bottom the drone panel (opened by the drone button): Orbit · Helix · Behind · Side · Front,
// and how long one circle takes. `store.drone` is the mode flying; tapping it again lands it.
import type { Map as MlMap } from 'maplibre-gl';
import { DRONE } from '../config';
import type { Store } from '../state/store';
import { h } from '../ui/dom';
import type { DroneController } from './droneController';
import { DRONE_MODES, type DroneMode, needsLive } from './droneMath';
import { createTiltSlider } from './tiltSlider';

export const DRONE_LABELS: Record<DroneMode, string> = { orbit: 'Orbit', helix: 'Helix', behind: 'Behind', side: 'Side', front: 'Front' };
const DRONE_HELP: Record<DroneMode, string> = {
  orbit: 'Circle around you (or the middle of the map)',
  helix: 'Circle while climbing and dropping through low angles',
  behind: 'Follow from behind, looking the way you drive',
  side: 'Fly beside you, looking across the road',
  front: 'Fly ahead, looking back at you',
};

export interface ImmersiveBar {
  /** the drone panel, at the bottom; only on screen while open */
  el: HTMLElement;
  /** the tilt slider, at the top */
  tiltEl: HTMLElement;
  setPanel(open: boolean): void;
  panelOpen(): boolean;
  setTilt(show: boolean): void;
  tiltShown(): boolean;
  off(): void;
}

const TILT_KEY = 'ep:imm:tilt';
function savedTiltShown(): boolean {
  try { return localStorage.getItem(TILT_KEY) !== '0'; } catch { return true; }
}

export function createImmersiveBar(map: MlMap, store: Store, drone: DroneController, set3d: (on: boolean) => void): ImmersiveBar {
  const tilt = createTiltSlider(map, 'imm-tilt', (p) => { if (p > 0) set3d(true); });

  const modes = DRONE_MODES.map((m) =>
    h('button', { type: 'button', class: 'imm-mode', 'data-drone': m, 'aria-pressed': 'false', title: DRONE_HELP[m], onclick: () => {
      store.set({ drone: store.get().drone === m ? null : m });
    } }, DRONE_LABELS[m]),
  );
  const speed = h('input', {
    type: 'range', id: 'imm-speed', min: String(DRONE.turnSecondsMin), max: String(DRONE.turnSecondsMax), step: '5',
    value: String(drone.turnSeconds()), class: 'tilt-range',
  }) as HTMLInputElement;
  const speedOut = h('output', { class: 'tp-val', for: 'imm-speed' });
  const showSpeed = () => { speedOut.textContent = `${Math.round(drone.turnSeconds())} s`; };
  // left = faster: the slider is the time for one circle
  speed.addEventListener('input', () => { drone.setTurnSeconds(Number(speed.value)); showSpeed(); });
  showSpeed();
  const hint = h('p', { class: 'imm-hint' }, 'Behind, Side and Front follow you during live navigation (Live → Start or Simulate).');
  const panel = h(
    'div',
    { class: 'imm-drone', id: 'imm-drone', hidden: true },
    h('div', { class: 'imm-modes', role: 'group', 'aria-label': 'Drone camera' }, ...modes),
    h('label', { for: 'imm-speed', class: 'tilt-slider' }, h('span', { class: 'tp-row' }, 'One circle takes', speedOut), speed),
    hint,
  );
  const el = h('div', { class: 'imm-bar', role: 'region', 'aria-label': 'Drone camera', hidden: true }, panel);
  const tiltEl = h('div', { class: 'imm-tiltbar', id: 'imm-tiltbar', role: 'region', 'aria-label': 'Tilt', hidden: !savedTiltShown() }, tilt.el);

  const sync = () => {
    const s = store.get();
    const live = s.liveMode !== 'off';
    for (const b of modes) {
      const m = b.dataset.drone as DroneMode;
      b.setAttribute('aria-pressed', String(s.drone === m));
      (b as HTMLButtonElement).disabled = needsLive(m) && !live;
    }
    hint.hidden = live;
  };
  const unsub = store.subscribe(['drone', 'liveMode'], sync);
  sync();

  return {
    el,
    tiltEl,
    setPanel: (open) => { panel.hidden = !open; el.hidden = !open; },
    panelOpen: () => !panel.hidden,
    setTilt: (show) => {
      tiltEl.hidden = !show;
      try { localStorage.setItem(TILT_KEY, show ? '1' : '0'); } catch { /* private mode: not remembered */ }
    },
    tiltShown: () => !tiltEl.hidden,
    off: () => { unsub(); tilt.off(); },
  };
}
