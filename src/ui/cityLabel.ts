// The place name on the phone's dashboard chart: the short "City, ST" of the live position, in the free space between the
// first two distance labels. It stays put (the labels sit at the start, middle and end of the range) and changes only
// when a new place appears. To its right, the miles to the next state line ("150 mi → AZ"). Shown only while driving
// and only in the dashboard chart.
import { CITY_LABEL, STATE_LINES } from '../config';
import type { ProfileChart } from '../chart/profileChart';
import { reverseCity } from '../geocode/photon';
import { createCityTracker, fitPlace } from '../live/cityName';
import { nextStateLine, nextStateText, routeStateCrossings, type StateCrossing } from '../live/stateLines';
import { createStateShapesLoader, type StateShapesLoader } from '../live/stateLinesLoad';
import type { Store } from '../state/store';
import { h } from './dom';

/** Narrower than this and a place name is just noise. */
const MIN_WIDTH_PX = 56;
/** Room between the city name and the next state. */
const PART_GAP_PX = 12;

export interface CityLabel {
  /** Re-place the label (the chart was drawn or resized). */
  place(): void;
}

export function createCityLabel(
  store: Store, host: HTMLElement, chart: ProfileChart,
  lookup: (at: [number, number]) => Promise<string | null> = (at) => reverseCity(at),
  loadShapes: StateShapesLoader = createStateShapesLoader(),
): CityLabel {
  const nameEl = h('span', { class: 'pp-city-name' });
  const nextEl = h('span', { class: 'pp-city-next', hidden: true, 'data-next-state': '' });
  const el = h('div', { class: 'pp-city', hidden: true, 'data-city': '' }, nameEl, nextEl);
  host.append(el);
  let name = '';
  let shown = '';
  let shownNext = '';
  /** the state lines of the current route (null until worked out) */
  let crossings: StateCrossing[] | null = null;
  let crossingsFor: unknown = null;
  const ctx = document.createElement('canvas').getContext('2d');
  const measure = (font: string) => (text: string): number => {
    if (!ctx) return text.length * 10;
    ctx.font = font;
    return ctx.measureText(text).width;
  };

  /** "150 mi → AZ" for the truck's place on the route, or '' (no route, no line ahead, outlines not loaded). */
  const nextText = (): string => {
    const s = store.get();
    const d = s.progress?.distanceAlong;
    if (!crossings || d == null) return '';
    const next = nextStateLine(crossings, d);
    return next ? nextStateText(next.d - d, next.to, s.units) : '';
  };

  const place = (): void => {
    const gap = chart.axisGap();
    const driving = store.get().liveMode !== 'off';
    const next = driving ? nextText() : '';
    if (!gap || !driving || (!name && !next) || gap.right - gap.left < MIN_WIDTH_PX) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    el.style.left = `${Math.round(gap.left)}px`;
    const width = Math.floor(gap.right - gap.left);
    el.style.width = `${width}px`;
    el.style.top = `${Math.round(gap.top)}px`;
    el.style.fontSize = `${gap.fontPx}px`;
    const w = measure(`700 ${gap.fontPx}px system-ui, sans-serif`);
    // the next state keeps its room; the name gets the rest (and goes when too little is left)
    const nextW = next ? w(next) : 0;
    const showNext = !!next && nextW <= width;
    const nameRoom = width - (showNext ? nextW + PART_GAP_PX : 0);
    // a name that does not fit loses letters from the city, never the state
    const text = name && nameRoom >= MIN_WIDTH_PX ? fitPlace(name, nameRoom, w) : '';
    if (text !== shown) { shown = text; nameEl.textContent = text; }
    nameEl.hidden = !text;
    nextEl.hidden = !showNext;
    const nt = showNext ? next : '';
    if (nt !== shownNext) { shownNext = nt; nextEl.textContent = nt; }
    if (!text && !showNext) el.hidden = true;
  };

  /** Works out the route's state lines once per route, while driving. */
  const ensureCrossings = (): void => {
    const s = store.get();
    const profile = s.profile;
    if (s.liveMode === 'off' || !profile || crossingsFor === profile) return;
    crossingsFor = profile;
    crossings = null;
    loadShapes().then((shapes) => {
      if (crossingsFor !== profile) return;
      crossings = routeStateCrossings(shapes, profile.points, STATE_LINES.strideM, STATE_LINES.minStayM);
      place();
    }, (e: unknown) => {
      if (crossingsFor === profile) crossingsFor = null; // try again on the next update
      console.warn('State lines unavailable', e);
    });
  };

  const tracker = createCityTracker({
    lookup,
    onChange: (n) => { name = n; el.title = n; place(); },
    minMoveM: CITY_LABEL.minMoveM, minGapMs: CITY_LABEL.minGapMs, now: () => Date.now(),
  });
  store.subscribe(['position'], (s) => {
    if (s.liveMode !== 'off' && s.position) tracker.update(s.position.lngLat);
  });
  store.subscribe(['profile', 'liveMode'], () => ensureCrossings());
  store.subscribe(['progress', 'units'], () => place());
  store.subscribe(['liveMode'], (s) => {
    if (s.liveMode === 'off') {
      tracker.reset();
      name = '';
      shown = '';
      shownNext = '';
      nameEl.textContent = '';
      nextEl.textContent = '';
      place();
    }
  });
  return { place };
}
