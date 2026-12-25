// The route's weather for the fuel forecast (wiring): the route forecast's own places and call (shared with Today →
// Weather), looked at once a minute and on every route change, turned into spans (src/weather/routeAir.ts) and the
// road's headings. Subscribers hear only when the spans change (a new forecast, a place passed, a new route), so the
// truck model runs again then and not on every GPS fix.
import { WEATHER } from '../config';
import type { Store } from '../state/store';
import type { LeaveSource } from '../tolls/leave';
import type { Profile } from '../types';
import type { TruckProfile } from '../truck/physics/profile';
import { airHere, type AirHere, type SimWeather } from '../truck/simulation/weatherAir';
import { createWeatherMemory, routeHeadings, spansKey } from '../weather/routeAir';
import type { RouteWeatherService } from '../weather/routeForecastService';
import { routeWeatherInput } from '../weather/routePlan';
import { restsOn, sharedRouteWeather } from '../weather/sharedRouteWeather';

export interface RouteWeatherFeed {
  /** The current route's weather; null with no route or nothing known yet (still air). */
  get(): SimWeather | null;
  /** Changes when `get()` does. */
  key(): string;
  subscribe(fn: () => void): () => void;
  /** The air and road at a place on the route now (the live estimator); null with no weather there. */
  airAt(alongM: number, elevationM: number, profile: TruckProfile, seaLevelTempC: number): AirHere | null;
  dispose(): void;
}

export interface RouteWeatherFeedDeps {
  store: Store;
  /** When the planned trip starts (absent: now). */
  leave?: LeaveSource;
  svc?: RouteWeatherService;
  now?: () => number;
  setInterval?: (fn: () => void, ms: number) => number;
  clearInterval?: (id: number) => void;
  visible?: () => boolean;
}

export function createRouteWeatherFeed(deps: RouteWeatherFeedDeps): RouteWeatherFeed {
  const { store } = deps;
  const svc = deps.svc ?? sharedRouteWeather();
  const now = deps.now ?? Date.now;
  const visible = deps.visible ?? (() => typeof document === 'undefined' || document.visibilityState === 'visible');
  const memory = createWeatherMemory();
  const subs = new Set<() => void>();
  let weather: SimWeather | null = null;
  let key = '';
  let headings: { profile: Profile; deg: Float64Array } | null = null;

  const tick = (): void => {
    const s = store.get();
    const leaveAt = deps.leave?.get() ?? null;
    const input = routeWeatherInput(s, { now: now(), leaveAt, rests: restsOn() });
    let next: SimWeather | null = null;
    if (input && s.profile) {
      svc.ensure(input);
      const rows = svc.hoursFor(input);
      const totalM = rows[rows.length - 1]?.cp.alongM ?? 0;
      // another leave time is another trip: nothing is kept from the hours of the one before
      const spans = memory.update(`${input.routeKey}|${leaveAt ?? 'now'}`, rows, totalM);
      if (headings?.profile !== s.profile) headings = { profile: s.profile, deg: routeHeadings(s.profile.points) };
      if (spans.length) next = { spans, headingDeg: headings.deg, headingStepM: WEATHER.route.headingStepM };
    }
    const k = next ? `${input?.routeKey ?? ''}#${spansKey(next.spans)}` : '';
    weather = next;
    if (k === key) return;
    key = k;
    for (const fn of [...subs]) fn();
  };

  const offSvc = svc.subscribe(tick);
  const offStore = store.subscribe(['routes', 'activeRouteIndex', 'profile', 'liveMode'], tick);
  const offLeave = deps.leave?.subscribe(tick);
  const timer = (deps.setInterval ?? ((fn, ms) => window.setInterval(fn, ms)))(() => { if (visible()) tick(); }, WEATHER.route.fuelTickMs);
  tick();

  return {
    get: () => weather,
    key: () => key,
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
    airAt(alongM, elevationM, profile, seaLevelTempC) {
      const a = airHere(profile, weather, alongM, elevationM, seaLevelTempC);
      return a.noWeather ? null : a;
    },
    dispose() {
      offSvc(); offStore(); offLeave?.();
      (deps.clearInterval ?? ((id) => window.clearInterval(id)))(timer);
      subs.clear();
    },
  };
}
