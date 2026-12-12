// Tilt slider, 0° (straight down) to 90° (the horizon): in the immersive view's bottom bar and in the terrain options.
// It moves the camera at once (jumpTo, so a flying drone simply takes the new tilt) and follows the map's tilt.
import type { Map as MlMap } from 'maplibre-gl';
import { MAP_MAX_PITCH } from '../config';
import { h } from '../ui/dom';
import { tiltTo } from './cameraLift';

export function createTiltSlider(map: MlMap, id: string, onTilt?: (pitch: number) => void): { el: HTMLElement; off: () => void } {
  const input = h('input', { type: 'range', id, min: '0', max: String(MAP_MAX_PITCH), step: '1', class: 'tilt-range' }) as HTMLInputElement;
  const out = h('output', { class: 'tp-val', for: id });
  const show = (p: number) => {
    const v = Math.round(p);
    input.value = String(v);
    out.textContent = `${v}°`;
    input.setAttribute('aria-valuetext', v === 0 ? '0°, straight down' : v >= MAP_MAX_PITCH ? `${v}°, level with the horizon` : `${v}°`);
  };
  input.addEventListener('input', () => {
    const p = Number(input.value);
    onTilt?.(p);
    tiltTo(map, p);
    show(p);
  });
  const sync = () => { if (document.activeElement !== input) show(map.getPitch()); };
  map.on('pitch', sync);
  show(map.getPitch());
  const el = h('label', { for: id, class: 'tilt-slider' }, h('span', { class: 'tp-row' }, 'Tilt', out), input);
  return { el, off: () => map.off('pitch', sync) };
}
