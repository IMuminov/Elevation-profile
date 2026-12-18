// Today's weather: a tile two small tiles wide under "Planned fuel" (now, where the truck is), and the Weather screen
// it opens (src/today/weatherScreen.ts).
import { dropsOf, SKY_ICON, skyOf, type Sky } from './sky';
import { icon } from '../ui/icons';
import { WEATHER } from '../config';
import type { WeatherNowService, WeatherNowState } from '../weather/nowService';
import { tileText } from '../weather/now';
import { h, svg } from '../ui/dom';
import { fitText } from '../ui/fitText';

const ago = (ms: number): string => {
  const min = Math.round(ms / 60_000);
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : `${Math.round(min / 60)} h ago`;
};

/** The tile: a button (it opens the Weather screen); redrawn on every change of the service. */
export function weatherTile(svc: Pick<WeatherNowService, 'get' | 'subscribe'>, open: () => void, now: () => number): { el: HTMLElement; destroy(): void } {
  // the card is the sky it reports (design "Calm with a terrain line", owner 2026-12-17): tinted like it, snow or rain
  // falling in it, a sun in a clear one; "Weather here", the temperature big with a line icon, the sky, the wind, the gusts
  const glyph = svg('path', {});
  const fall = svg('g', { class: 'td-wx-drops' });
  const sun = svg('circle', { class: 'td-wx-sun', cx: 136, cy: 104, r: 18 });
  const temp = h('span', { class: 'td-wx-temp' });
  const cond = h('span', { class: 'td-wx-cond' });
  const wind = h('span', { class: 'td-wx-wind' });
  const bigRow = h('span', { class: 'td-wx-big' }, temp,
    svg('svg', { class: 'td-wx-glyph', viewBox: '0 0 24 24', width: 30, height: 30, 'aria-hidden': 'true' }, glyph));
  fitText(temp, 46, 24, bigRow);
  const el = h('button', { type: 'button', class: 'td-wx td-sky', 'data-fkey': 'weather', onclick: open },
    svg('svg', { class: 'td-wx-fall', viewBox: '0 0 171 150', preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true' }, fall, sun),
    h('span', { class: 'td-wx-head' }, h('span', null, 'Weather here'), icon('chevronRight', 12)),
    bigRow,
    cond, wind);
  let sky: Sky | 'none' | null = null;
  const setSky = (v: Sky | 'none'): void => {
    if (v === sky) return;
    sky = v;
    el.dataset.sky = v;
    glyph.setAttribute('d', v === 'none' ? '' : SKY_ICON[v]);
    fall.replaceChildren(...(v === 'none' ? [] : dropsOf(v)).map((d) => svg('line', { x1: d.x1, y1: d.y1, x2: d.x2, y2: d.y2, 'stroke-width': d.w })));
  };
  // "Wind NW 14 mph, gusts 27": the gusts on a line of their own
  const setWind = (text: string): void => {
    const i = text.indexOf(', ');
    if (i < 0) { wind.replaceChildren(text); return; }
    wind.replaceChildren(text.slice(0, i), h('span', { class: 'td-wx-comma' }, ','), h('span', { class: 'td-wx-gust' }, text.slice(i + 2)));
  };
  const draw = (s: WeatherNowState): void => {
    const w = s.weather;
    if (!w) {
      temp.textContent = '';
      cond.textContent = 'Weather';
      wind.textContent = s.problem ?? 'Loading…';
      setSky('none');
      return;
    }
    const t = tileText(w);
    const old = now() - s.fetchedAt > WEATHER.now.staleMs ? ` · ${ago(now() - s.fetchedAt)}` : '';
    setSky(skyOf(w.code, w.isDay));
    temp.textContent = t.temp;
    cond.textContent = t.condition + old;
    setWind(t.wind);
  };
  draw(svc.get());
  const off = svc.subscribe(() => draw(svc.get()));
  return { el, destroy: off };
}
