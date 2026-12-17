// Today's weather, wired: the service (where the truck is: the live GPS fix, else the browser's position once in a
// while), the tile, and the Weather screen pushed over Today. Asked on open and every WEATHER.now.refreshMs while open.
import { WEATHER } from '../config';
import type { Store } from '../state/store';
import type { StackScreen } from '../ui/stack';
import type { LngLat } from '../types';
import { browserHere } from '../entry/geo';
import { h } from '../ui/dom';
import { createWeatherNowService, type WeatherNowService } from '../weather/nowService';
import { weatherScreen, weatherTile } from './weatherView';

export interface TodayWeather {
  el: HTMLElement;
  open(): void;
  close(): void;
}

export function mountTodayWeather(o: { store: Store; push(s: StackScreen): void; now(): number; service?: WeatherNowService }): TodayWeather {
  const position = async (): Promise<LngLat | null> => {
    const p = o.store.get().position;
    if (p) return p.lngLat;
    const b = await browserHere(WEATHER.requestTimeoutMs);
    return b ? [b.lng, b.lat] : null;
  };
  const svc = o.service ?? createWeatherNowService({ position, now: o.now });
  const openScreen = (): void => {
    const s = weatherScreen(svc, o.now);
    o.push({ title: 'Weather', backLabel: 'Today', content: h('div', { class: 'ns-content fp-pushed' }, s.el), onClose: () => s.stop() });
    s.start();
  };
  const tile = weatherTile(svc, openScreen, o.now);
  const el = h('div', { class: 'ns-tiles td-wx-row' }, tile.el);
  let timer = 0;
  // a fresh GPS fix far from the last ask: the service decides whether it is due (no call otherwise)
  o.store.subscribe(['position'], () => { if (timer && o.store.get().position) void svc.refresh(); });
  return {
    el,
    open() {
      void svc.refresh();
      window.clearInterval(timer);
      timer = window.setInterval(() => { if (document.visibilityState === 'visible') void svc.refresh(); }, WEATHER.now.refreshMs);
    },
    close() { window.clearInterval(timer); timer = 0; },
  };
}
