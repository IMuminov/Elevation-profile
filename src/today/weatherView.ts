// Today's weather: a tile two small tiles wide under "Planned fuel" (now, where the truck is), and the Weather screen
// it opens: a big card with the details and the live wind compass under it.
import { skyOf } from './sky';
import { WEATHER } from '../config';
import type { WeatherNowService, WeatherNowState } from '../weather/nowService';
import { conditionGlyph, detailRows, tileText } from '../weather/now';
import { h } from '../ui/dom';
import { createWindCompass, type WindCompass } from './windCompass';

const ago = (ms: number): string => {
  const min = Math.round(ms / 60_000);
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : `${Math.round(min / 60)} h ago`;
};

/** The tile: a button (it opens the Weather screen); redrawn on every change of the service. */
export function weatherTile(svc: Pick<WeatherNowService, 'get' | 'subscribe'>, open: () => void, now: () => number): { el: HTMLElement; destroy(): void } {
  const glyph = h('span', { class: 'td-wx-glyph', 'aria-hidden': 'true' });
  const temp = h('span', { class: 'td-wx-temp' });
  const cond = h('span', { class: 'td-wx-cond' });
  const wind = h('span', { class: 'td-wx-wind' });
  // rain or snow falls in the card, drawn by CSS (still with reduced motion)
  const fall = h('span', { class: 'td-wx-fall', 'aria-hidden': 'true' });
  const el = h('button', { type: 'button', class: 'td-wx td-sky', 'data-fkey': 'weather', onclick: open },
    fall, glyph, temp, h('span', { class: 'td-wx-text' }, cond, wind), h('span', { class: 'td-wx-chev', 'aria-hidden': 'true' }, '›'));
  const draw = (s: WeatherNowState): void => {
    const w = s.weather;
    if (!w) {
      glyph.textContent = '🌡️'; temp.textContent = '';
      cond.textContent = 'Weather';
      wind.textContent = s.problem ?? 'Loading…';
      el.dataset.sky = 'none';
      return;
    }
    const t = tileText(w);
    const old = now() - s.fetchedAt > WEATHER.now.staleMs ? ` · ${ago(now() - s.fetchedAt)}` : '';
    glyph.textContent = conditionGlyph(w.code, w.isDay);
    el.dataset.sky = skyOf(w.code, w.isDay);
    temp.textContent = t.temp;
    cond.textContent = t.condition + old;
    wind.textContent = t.wind;
  };
  draw(svc.get());
  const off = svc.subscribe(() => draw(svc.get()));
  return { el, destroy: off };
}

/** The Weather screen's content. `start` when shown, `stop` when it closes (the compass listens only meanwhile). */
export function weatherScreen(svc: Pick<WeatherNowService, 'get' | 'subscribe' | 'refresh'>, now: () => number, compass: WindCompass = createWindCompass()): { el: HTMLElement; start(): void; stop(): void } {
  const glyph = h('span', { class: 'wx-glyph', 'aria-hidden': 'true' });
  const temp = h('span', { class: 'wx-temp' });
  const cond = h('p', { class: 'wx-cond' });
  const when = h('p', { class: 'wx-when' });
  const rows = h('dl', { class: 'wx-rows' });
  const card = h('section', { class: 'td-card wx-card', 'aria-label': 'Weather now' },
    h('div', { class: 'wx-top' }, glyph, temp), cond, rows, when);
  const el = h('div', { class: 'wx-screen' }, card, compass.el);
  const draw = (s: WeatherNowState): void => {
    const w = s.weather;
    compass.setWind(w ? w.windFromDeg : null);
    if (!w) {
      glyph.textContent = '🌡️'; temp.textContent = '—';
      cond.textContent = s.problem ?? 'Loading the weather…';
      rows.replaceChildren(); when.textContent = '';
      return;
    }
    glyph.textContent = conditionGlyph(w.code, w.isDay);
    temp.textContent = `${tileText(w).temp}C`;
    cond.textContent = tileText(w).condition;
    rows.replaceChildren(...detailRows(w).flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)]));
    when.textContent = `Where you are now · updated ${ago(now() - s.fetchedAt)} · Open-Meteo${s.problem ? ` · ${s.problem}` : ''}`;
  };
  let off: (() => void) | null = null;
  return {
    el,
    start() {
      off ??= svc.subscribe(() => draw(svc.get()));
      draw(svc.get());
      void svc.refresh();
      compass.start();
    },
    stop() { off?.(); off = null; compass.stop(); },
  };
}
