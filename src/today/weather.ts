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
import { reverseCity } from '../geocode/photon';
import { createRouteWeatherService, type RouteWeatherService } from '../weather/routeForecastService';
import { routeWeatherInput } from '../weather/routePlan';
import { routeWeatherSection } from './routeWeatherView';

export interface TodayWeather {
  el: HTMLElement;
  open(): void;
  close(): void;
}

const ALONG_TICK_MS = 60_000;

/** Whether the rest breaks are counted (on unless turned off on this device). */
function restsOn(): boolean {
  try { return localStorage.getItem(WEATHER.route.restsKey) !== 'off'; } catch { return true; }
}

/**
 * "Along the route" on the Weather screen: the route on the map and the truck on it, read again on every change of the
 * route or the position and once a minute (the times move with the clock); the forecast is asked only when due.
 */
export function alongTheRoute(store: Store, svc: RouteWeatherService, now: () => number): { el: HTMLElement; start(): void; stop(): void } {
  let rests = restsOn();
  let leaveAt: number | null = null;
  const update = (): void => {
    const s = store.get();
    svc.update(routeWeatherInput(s, { now: now(), leaveAt, rests }), { start: s.slots.start?.label ?? null, end: s.slots.end?.label ?? null });
  };
  const section = routeWeatherSection({
    svc, now, rests,
    setRests(on) { rests = on; try { localStorage.setItem(WEATHER.route.restsKey, on ? 'on' : 'off'); } catch { /* private mode: this visit only */ } update(); },
    setLeaveAt(ts) { leaveAt = ts; update(); },
  });
  let offSvc: (() => void) | null = null, offStore: (() => void) | null = null, timer = 0;
  return {
    el: section.el,
    start() {
      offSvc ??= svc.subscribe(section.draw);
      offStore ??= store.subscribe(['routes', 'activeRouteIndex', 'progress', 'liveMode', 'profile', 'slots'], update);
      window.clearInterval(timer);
      timer = window.setInterval(() => { if (document.visibilityState === 'visible') update(); }, ALONG_TICK_MS);
      update();
    },
    stop() { offSvc?.(); offStore?.(); offSvc = offStore = null; window.clearInterval(timer); timer = 0; },
  };
}

export function mountTodayWeather(o: { store: Store; push(s: StackScreen): void; now(): number; service?: WeatherNowService; along?: RouteWeatherService }): TodayWeather {
  const position = async (): Promise<LngLat | null> => {
    const p = o.store.get().position;
    if (p) return p.lngLat;
    const b = await browserHere(WEATHER.requestTimeoutMs);
    return b ? [b.lng, b.lat] : null;
  };
  const svc = o.service ?? createWeatherNowService({ position, now: o.now });
  // one per page, so the forecast fetched is kept between visits to the screen
  const alongSvc = o.along ?? createRouteWeatherService({ name: (p) => reverseCity(p), now: o.now });
  const openScreen = (): void => {
    const s = weatherScreen(svc, o.now, undefined, alongTheRoute(o.store, alongSvc, o.now));
    o.push({ title: 'Weather', backLabel: 'Today', content: h('div', { class: 'ns-content fp-pushed' }, s.el), onClose: () => s.stop() });
    s.start();
  };
  const tile = weatherTile(svc, openScreen, o.now);
  const el = tile.el;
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
