// The place name on the phone's dashboard chart: the short "City, ST" of the live position, in the free space between the
// first two distance labels. It stays put (the labels sit at the start, middle and end of the range) and changes only
// when a new place appears. Shown only while driving and only in the dashboard chart.
import { CITY_LABEL } from '../config';
import type { ProfileChart } from '../chart/profileChart';
import { reverseCity } from '../geocode/photon';
import { createCityTracker, fitPlace } from '../live/cityName';
import type { Store } from '../state/store';
import { h } from './dom';

/** Narrower than this and a place name is just noise. */
const MIN_WIDTH_PX = 56;

export interface CityLabel {
  /** Re-place the label (the chart was drawn or resized). */
  place(): void;
}

export function createCityLabel(
  store: Store, host: HTMLElement, chart: ProfileChart,
  lookup: (at: [number, number]) => Promise<string | null> = (at) => reverseCity(at),
): CityLabel {
  const el = h('div', { class: 'pp-city', hidden: true, 'data-city': '' });
  host.append(el);
  let name = '';
  let shown = '';
  const ctx = document.createElement('canvas').getContext('2d');
  const measure = (font: string) => (text: string): number => {
    if (!ctx) return text.length * 10;
    ctx.font = font;
    return ctx.measureText(text).width;
  };

  const place = (): void => {
    const gap = chart.axisGap();
    const driving = store.get().liveMode !== 'off';
    if (!gap || !driving || !name || gap.right - gap.left < MIN_WIDTH_PX) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    el.style.left = `${Math.round(gap.left)}px`;
    const width = Math.floor(gap.right - gap.left);
    el.style.width = `${width}px`;
    el.style.top = `${Math.round(gap.top)}px`;
    el.style.fontSize = `${gap.fontPx}px`;
    // a name that does not fit loses letters from the city, never the state
    const text = fitPlace(name, width, measure(`700 ${gap.fontPx}px system-ui, sans-serif`));
    if (text !== shown) { shown = text; el.textContent = text; }
  };

  const tracker = createCityTracker({
    lookup,
    onChange: (n) => { name = n; el.title = n; place(); },
    minMoveM: CITY_LABEL.minMoveM, minGapMs: CITY_LABEL.minGapMs, now: () => Date.now(),
  });
  store.subscribe(['position'], (s) => {
    if (s.liveMode !== 'off' && s.position) tracker.update(s.position.lngLat);
  });
  store.subscribe(['liveMode'], (s) => {
    if (s.liveMode === 'off') {
      tracker.reset();
      name = '';
      shown = '';
      el.textContent = '';
      place();
    }
  });
  return { place };
}
