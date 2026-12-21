// The Weather screen adapts to the drive (owner's ask, 2026-12-18): what matters most on the way gets the big card at
// the top with its own picture (black ice, storms, snow, wind, fog, heavy rain; else bitter cold, heat, or a clear sky).
// The other hazards shrink to three small tiles, then a truck stop before the worst, the road line (here, where the
// weather turns, the end), and one tap away the hour-by-hour list, the details here and the phone compass. Colours are
// the theme's only: the Calm scheme by day and Warm graphite at night.
import { rememberPlace } from '../finance-page/keepPlace';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { detailRows } from '../weather/now';
import type { WeatherNow } from '../weather/now';
import type { WeatherNowService, WeatherNowState } from '../weather/nowService';
import { arrivalText, hazardsOf, milesText, skyText, tempText, type ForecastHour } from '../weather/routeForecast';
import type { RouteWeatherRow, RouteWeatherService } from '../weather/routeForecastService';
import { iceRisk } from '../weather/blackIce';
import { placeName } from '../weather/hazardSummary';
import { chipOf, pickHero, restTiles, roadStops, topHazard } from '../weather/heroPick';
import { clockText, heroModel } from '../weather/heroText';
import type { StopOnRoute } from '../stops/truckStops';
import { formatTempShort } from '../util/units';
import type { WindCompass } from './windCompass';
import { heroSlot } from './weatherHero';

export interface StopAhead { stop: StopOnRoute; arriveTs: number | null; timezone: string | null; restNote: string | null }

export interface WeatherScreenDeps {
  nowSvc: Pick<WeatherNowService, 'get' | 'subscribe' | 'refresh'>;
  routeSvc: Pick<RouteWeatherService, 'get' | 'subscribe'>;
  /** Keeps the route forecast fresh while the screen is open. */
  along: { start(): void; stop(): void };
  /** The truck's heading (degrees), else null (north up). */
  heading(): number | null;
  /** A truck stop before the given place on the route (m along it), when one is known; `ready` redraws once stops load. */
  stopBefore(alongM: number, fromM: number, ready: () => void): StopAhead | null;
  /** The hour-by-hour list. */
  openPlaces(): void;
  showMap?(): void;
  compass: WindCompass;
  clock(): number;
}

const ago = (ms: number): string => { const m = Math.round(ms / 60_000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };

/** Where the truck is now, as a one-place route (no route on the map). */
export function hereRows(w: WeatherNow): RouteWeatherRow[] {
  const hour: ForecastHour = {
    ts: w.at, tempC: w.tempC, precipPct: null, precipMm: w.precipMm, code: w.code, windMps: w.windMps, windFromDeg: w.windFromDeg,
    gustMps: w.gustMps, visibilityM: w.visibilityM, isDay: w.isDay, dewC: null, surfaceC: null, cloudPct: w.cloudPct,
  };
  const ice = iceRisk([hour], hour);
  return [{ cp: { kind: 'here', alongM: 0, lngLat: w.lngLat, aheadM: 0, arriveTs: w.at }, place: null, hour, timezone: null, hazards: hazardsOf(hour, ice.level === 2), ice }];
}

const TILE_ICON = { snow: 'snow', wind: 'wind', ice: 'road', rain: 'rain' } as const;
const SERIOUS = new Set(['ice', 'storm', 'snow', 'wind']);

export function weatherScreen(d: WeatherScreenDeps): { el: HTMLElement; here: HTMLElement; start(): void; stop(): void } {
  const here = h('span', { class: 'wx2-here' });
  const heroHost = h('div', { class: 'wxh-host' });
  const setHero = heroSlot(heroHost);
  const tiles = h('section', { class: 'wxh-tiles', 'aria-label': 'Everything else on the way' });
  // a truck stop before a serious hazard
  const sWhere = h('span', { class: 'wx2-stop-where' }), sWhy = h('span', { class: 'wx2-stop-why' });
  const sMap = h('button', { type: 'button', class: 'wx2-stop-map', onclick: () => d.showMap?.() }, 'Map');
  sMap.hidden = !d.showMap;
  const stopEl = h('section', { class: 'wx2-stop', 'aria-label': 'A place to stop before it' },
    h('span', { class: 'wx2-ic' }, icon('fuelPump', 26)),
    h('div', { class: 'wx2-stop-text' }, h('span', { class: 'wx2-stop-tag' }, 'Stop before it'), sWhere, sWhy), sMap);
  // the road line
  const roadList = h('ol', { class: 'wxr' });
  const allText = h('span', null, 'All places');
  const allBtn = h('button', { type: 'button', class: 'wxr-all', onclick: () => d.openPlaces() }, allText, icon('chevronRight', 16));
  const road = h('section', { class: 'wxr-card', 'aria-label': 'The road ahead' }, h('div', { class: 'wxr-head' }, h('h2', null, 'The road ahead'), allBtn), roadList);
  // the rest, folded: the details here, and the compass that turns with the phone
  const rows = h('dl', { class: 'wx-rows' }), when = h('p', { class: 'wx-when' });
  const more = h('details', { class: 'wx2-more' }, h('summary', null, 'More about the weather here'), rows, when);
  const compassBox = h('details', { class: 'wx2-more' }, h('summary', null, 'Wind compass (turns with your phone)'), d.compass.el);
  let open = false;
  compassBox.addEventListener('toggle', () => { if (compassBox.open && open) d.compass.start(); else d.compass.stop(); });
  const el = h('div', { class: 'wx-screen wx2 wxh-screen' }, heroHost, tiles, stopEl, road, more, compassBox);

  let lastStops: ReturnType<typeof roadStops> = [];
  const draw = (): void => {
    const restore = rememberPlace(el); // a redraw must not move the reader
    const t = d.clock();
    const n: WeatherNowState = d.nowSvc.get();
    const w = n.weather;
    const r = d.routeSvc.get();
    const hasRoute = r.status !== 'no-route';
    const list = r.status === 'ready' ? r.rows : !hasRoute && w ? hereRows(w) : [];
    here.textContent = w ? `${formatTempShort(w.tempC)} here` : '';
    d.compass.setWind(w ? w.windFromDeg : null);

    // the big card
    const hero = pickHero(list);
    const night = w ? !w.isDay : list[0]?.hour ? !list[0].hour.isDay : false;
    const m = heroModel(hero, list, { now: t, night, hereC: w?.tempC ?? null, hereCode: w?.code ?? null, heading: d.heading(), hasRoute, loading: r.status === 'loading' });
    if (r.status === 'error' && !list.length) m.sub = r.problem ?? 'The forecast for the route did not load.';
    setHero(m);

    // the small tiles
    const tl = restTiles(hero.kind, list, (x) => clockText(x.cp.arriveTs, x.timezone));
    tiles.hidden = !tl.length;
    tiles.replaceChildren(...tl.map((x) => h('div', { class: 'wxh-tile', dataset: { level: String(x.level) } },
      h('span', { class: 'wxh-tile-label' }, icon(TILE_ICON[x.key], 16), x.label),
      h('span', { class: 'wxh-tile-v' }, icon(x.level ? 'alert' : 'check', 16), x.text))));

    // a truck stop before a serious hazard on the way
    const top = hero.worst;
    const s = top && SERIOUS.has(hero.kind) && top.row.cp.kind !== 'here' ? d.stopBefore(top.row.cp.alongM, list[0]?.cp.alongM ?? 0, draw) : null;
    stopEl.hidden = !s;
    if (s && top) {
      const at = s.arriveTs !== null ? ` · ${arrivalText(s.arriveTs, t, s.timezone)}` : '';
      sWhere.textContent = `${s.stop.stop.name}, ${s.stop.stop.city}${s.stop.stop.state ? `, ${s.stop.stop.state}` : ''}${at}`;
      sWhy.textContent = `${milesText(top.row.cp.alongM - s.stop.alongM)} before ${placeName(top.row)}${s.restNote ? ` · ${s.restNote}` : ''}`;
    }

    // the road line
    // a reload keeps the line already shown (it would shrink the page and throw the reader to the top)
    const stops = r.status === 'ready' ? (lastStops = roadStops(r.rows)) : r.status === 'loading' ? lastStops : (lastStops = []);
    road.hidden = !stops.length;
    allText.textContent = r.status === 'ready' ? `All ${r.rows.length} places` : 'All places';
    roadList.replaceChildren(...stops.map((x) => {
      const chip = chipOf(x);
      return h('li', { dataset: { h: topHazard(x) ?? 'none' } },
        h('div', { class: 'wxr-text' },
          h('span', { class: 'wxr-place' }, h('b', null, x.cp.kind === 'here' ? 'Now' : clockText(x.cp.arriveTs, x.timezone)), ` ${x.cp.kind === 'here' ? 'You are here' : placeName(x)}`),
          h('span', { class: 'wxr-sky' }, x.hour ? `${tempText(x.hour)} · ${skyText(x.hour).split(' · ')[0]!.toLowerCase()}` : 'beyond the forecast')),
        chip ? h('span', { class: 'wxr-chip', dataset: { h: chip.hazard } }, chip.text) : null);
    }));

    rows.replaceChildren(...(w ? detailRows(w).flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)]) : []));
    when.textContent = w ? `Where you are now · updated ${ago(t - n.fetchedAt)} · Open-Meteo${n.problem ? ` · ${n.problem}` : ''}` : n.problem ?? '';
    restore();
  };

  const offs: Array<() => void> = [];
  return {
    el, here,
    start() {
      open = true;
      if (!offs.length) offs.push(d.nowSvc.subscribe(draw), d.routeSvc.subscribe(draw));
      d.along.start();
      draw();
      void d.nowSvc.refresh();
      if (compassBox.open) d.compass.start();
    },
    stop() { open = false; for (const f of offs.splice(0)) f(); d.along.stop(); d.compass.stop(); },
  };
}
