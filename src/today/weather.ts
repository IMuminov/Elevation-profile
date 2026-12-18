// Today's weather, wired: the service (where the truck is: the live GPS fix, else the browser's position once in a
// while), the tile, and the Weather screen pushed over Today. Asked on open and every WEATHER.now.refreshMs while open.
import { WEATHER } from '../config';
import type { Store } from '../state/store';
import type { StackScreen } from '../ui/stack';
import type { LngLat } from '../types';
import { browserHere } from '../entry/geo';
import { h } from '../ui/dom';
import { createWeatherNowService, type WeatherNowService } from '../weather/nowService';
import { weatherTile } from './weatherView';
import { reverseCity } from '../geocode/photon';
import { createRouteWeatherService, type RouteWeatherService } from '../weather/routeForecastService';
import { arrivalAt, headingAlong, routeWeatherInput, withRests, type RoutePlanInput } from '../weather/routePlan';
import { routeWeatherSection } from './routeWeatherView';
import { weatherScreen, type StopAhead } from './weatherScreen';
import { createWindCompass } from './windCompass';
import { createStopsLoader, type StopsLoader } from '../stops/load';
import { stopsAlongRoute, type StopOnRoute } from '../stops/truckStops';
import { stopBefore } from '../weather/hazardSummary';
import { arrivalText } from '../weather/routeForecast';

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
 * The route forecast kept fresh while the Weather screen is open: the route on the map and the truck on it, read again
 * on every change of the route or the position and once a minute (the times move with the clock); the forecast is
 * asked only when due. `section` is the hour-by-hour list (with "Leaving" and the rest breaks).
 */
export function alongTheRoute(store: Store, svc: RouteWeatherService, now: () => number): { section: HTMLElement; input(): RoutePlanInput | null; start(): void; stop(): void } {
  let rests = restsOn();
  let leaveAt: number | null = null;
  const input = (): RoutePlanInput | null => routeWeatherInput(store.get(), { now: now(), leaveAt, rests });
  const update = (): void => {
    const s = store.get();
    svc.update(input(), { start: s.slots.start?.label ?? null, end: s.slots.end?.label ?? null });
  };
  const section = routeWeatherSection({
    svc, now, rests,
    setRests(on) { rests = on; try { localStorage.setItem(WEATHER.route.restsKey, on ? 'on' : 'off'); } catch { /* private mode: this visit only */ } update(); },
    setLeaveAt(ts) { leaveAt = ts; update(); },
  });
  let offSvc: (() => void) | null = null, offStore: (() => void) | null = null, timer = 0;
  return {
    section: section.el,
    input,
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

/** Truck stops along the route on the map, worked out once per route after the bundled list has loaded. */
function stopsOnRoute(load: StopsLoader): (p: RoutePlanInput, ready: () => void) => StopOnRoute[] | null {
  let key = '', got: StopOnRoute[] | null = null, asking = false;
  return (p, ready) => {
    if (key === p.routeKey && got) return got;
    if (key !== p.routeKey) { key = p.routeKey; got = null; }
    if (!asking) {
      asking = true;
      const k = key;
      void load().then((all) => { if (k === key) { got = stopsAlongRoute(p.coords, all, WEATHER.route.stopBefore.corridorM); ready(); } }, () => undefined).finally(() => { asking = false; });
    }
    return null;
  };
}

export function mountTodayWeather(o: { store: Store; push(s: StackScreen): void; now(): number; service?: WeatherNowService; along?: RouteWeatherService; showMap?(): void; stops?: StopsLoader }): TodayWeather {
  const position = async (): Promise<LngLat | null> => {
    const p = o.store.get().position;
    if (p) return p.lngLat;
    const b = await browserHere(WEATHER.requestTimeoutMs);
    return b ? [b.lng, b.lat] : null;
  };
  const svc = o.service ?? createWeatherNowService({ position, now: o.now });
  // one per page, so the forecast fetched is kept between visits to the screen
  const alongSvc = o.along ?? createRouteWeatherService({ name: (p) => reverseCity(p), now: o.now });
  const stopsFor = stopsOnRoute(o.stops ?? createStopsLoader());
  const openScreen = (): void => {
    const along = alongTheRoute(o.store, alongSvc, o.now);
    const s = weatherScreen({
      nowSvc: svc, routeSvc: alongSvc, along, compass: createWindCompass(), clock: o.now,
      ...(o.showMap ? { showMap: o.showMap } : {}),
      // the GPS heading while moving, else the route's own bearing where the trip starts
      heading: () => {
        const st = o.store.get(), p = st.position, inp = along.input();
        if (p && p.heading !== null && (st.speedMps ?? p.speed ?? 0) > 3) return p.heading;
        return inp && inp.doneFraction !== null ? headingAlong(inp) : null;
      },
      stopBefore: (alongM, fromM, ready): StopAhead | null => {
        const inp = along.input();
        const list = inp ? stopsFor(inp, ready) : null;
        const pick = inp && list ? stopBefore(list, alongM, fromM) : null;
        if (!inp || !pick) return null;
        const arriveTs = arrivalAt(inp, pick.alongM);
        // the 10-h rest falls due near the stop anyway: say so
        const rows = alongSvc.get().rows;
        const tz = [...rows].reverse().find((r) => r.cp.alongM <= pick.alongM)?.timezone ?? null;
        const driveS = (pick.alongM - fromM) / inp.paceMps;
        const restDue = inp.rests && driveS > WEATHER.route.restAfterS - 1.5 * 3_600 ? inp.startTs + 1000 * withRests(WEATHER.route.restAfterS) : null;
        const restNote = restDue !== null && arriveTs !== null && Math.abs(restDue - arriveTs) <= 1.5 * 3_600_000 ? `your 10-h break is due about ${arrivalText(restDue, o.now(), tz)}` : null;
        return { stop: pick, arriveTs, timezone: tz, restNote };
      },
      openPlaces: () => o.push({ title: 'On the route', backLabel: 'Weather', content: h('div', { class: 'ns-content fp-pushed' }, along.section) }),
    });
    o.push({ title: 'Weather', backLabel: 'Today', actions: [s.here], content: h('div', { class: 'ns-content fp-pushed' }, s.el), onClose: () => s.stop() });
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
