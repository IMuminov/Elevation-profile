// The Weather screen (owner's pick, 2026-12-18: "Blend 2"): the driving hazards first. The worst hazard on the way at
// the top, a truck stop before it, then one card each for rain and snow, black ice and wind (against the truck), and
// the hour-by-hour list, the details here and the phone compass one tap away. Colours are the theme's only, so it is
// the Calm scheme by day and Warm graphite at night.
import { h, svg } from '../ui/dom';
import { icon } from '../ui/icons';
import { detailRows, tileText, compassPoint, conditionText } from '../weather/now';
import type { WeatherNowService, WeatherNowState } from '../weather/nowService';
import { HAZARD_TEXT, arrivalText, hazardsOf, inText, milesText } from '../weather/routeForecast';
import type { RouteWeatherService } from '../weather/routeForecastService';
import { ICE_WORD } from '../weather/blackIce';
import { iceScale, placeName, precipBars, precipWorst, windAhead, windSide, worstAhead } from '../weather/hazardSummary';
import type { StopOnRoute } from '../stops/truckStops';
import { displaySpeed } from '../util/units';
import type { WindCompass } from './windCompass';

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

const mph = (mps: number): number => displaySpeed(mps, 'imperial') ?? 0;
const ago = (ms: number): string => { const m = Math.round(ms / 60_000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };

function card(label: string, iconName: Parameters<typeof icon>[0], title: string, ...body: Node[]): { el: HTMLElement; now: HTMLElement } {
  const now = h('span', { class: 'wx2-now' });
  const el = h('section', { class: 'wx2-card', 'aria-label': label },
    h('div', { class: 'wx2-head' }, h('span', { class: 'wx2-ic' }, icon(iconName, 20)), h('h2', null, title), now), ...body);
  return { el, now };
}

/** The wind dial: the truck in the middle pointing up (ahead), the wind's arrow coming in from its side. */
function windDial(): { el: SVGSVGElement; set(relDeg: number | null, label: string): void } {
  const arrow = svg('g', { class: 'wx2-dial-arrow' }, svg('path', { d: 'M48 8v24', 'stroke-width': 5, 'stroke-linecap': 'round' }), svg('path', { d: 'M48 40l-7-10h14z' }));
  const top = svg('text', { x: 48, y: 20, 'text-anchor': 'middle', class: 'wx2-dial-top' }, 'AHEAD');
  const el = svg('svg', { class: 'wx2-dial', viewBox: '0 0 96 96', width: 76, height: 76, role: 'img' },
    svg('circle', { cx: 48, cy: 48, r: 44, class: 'wx2-dial-face' }),
    svg('rect', { x: 41, y: 34, width: 14, height: 30, rx: 4, class: 'wx2-dial-truck' }), arrow, top); // the word over the arrow: a head-on wind does not hide it
  return {
    el,
    set(relDeg, label) {
      el.setAttribute('aria-label', label);
      top.textContent = el.dataset.northUp === 'true' ? 'N' : 'AHEAD';
      arrow.style.display = relDeg === null ? 'none' : '';
      if (relDeg !== null) arrow.setAttribute('transform', `rotate(${Math.round(relDeg)} 48 48)`);
    },
  };
}

export function weatherScreen(d: WeatherScreenDeps): { el: HTMLElement; here: HTMLElement; start(): void; stop(): void } {
  const here = h('span', { class: 'wx2-here' });
  // the worst hazard on the way
  const wTag = h('span', { class: 'wx2-tag' }), wTitle = h('p', { class: 'wx2-worst-title' }), wWhere = h('p', { class: 'wx2-worst-where' }), wWhy = h('p', { class: 'wx2-worst-why' });
  const worst = h('section', { class: 'wx2-worst', 'aria-label': 'Worst hazard ahead', role: 'status' }, h('div', { class: 'wx2-tagrow' }, icon('alert', 18), wTag), wTitle, wWhere, wWhy);
  // a truck stop before it
  const sWhere = h('span', { class: 'wx2-stop-where' }), sWhy = h('span', { class: 'wx2-stop-why' });
  const sMap = h('button', { type: 'button', class: 'wx2-stop-map', onclick: () => d.showMap?.() }, 'Map');
  sMap.hidden = !d.showMap;
  const stopEl = h('section', { class: 'wx2-stop', 'aria-label': 'A place to stop before it' },
    h('span', { class: 'wx2-ic' }, icon('fuelPump', 26)),
    h('div', { class: 'wx2-stop-text' }, h('span', { class: 'wx2-stop-tag' }, 'Stop before it'), sWhere, sWhy), sMap);
  // rain and snow
  const bars = h('div', { class: 'wx2-bars', 'aria-hidden': 'true' });
  const pLine = h('p', { class: 'wx2-line' });
  const precip = card('Rain and snow', 'snow', 'Rain & snow', bars, pLine);
  // black ice
  const scale = h('div', { class: 'wx2-scale', 'aria-hidden': 'true' }, h('span', { dataset: { l: '0' } }), h('span', { dataset: { l: '1' } }), h('span', { dataset: { l: '2' } }));
  const sLow = h('span'), sWatch = h('span'), sHigh = h('span', { class: 'wx2-bad' });
  const iWhy = h('p', { class: 'wx2-why' });
  const ice = card('Black ice', 'road', 'Black ice', scale, h('div', { class: 'wx2-scale-words' }, sLow, sWatch, sHigh), iWhy);
  // wind against the truck
  const dial = windDial();
  const windSideEl = h('span', { class: 'wx2-now' }), windBig = h('span', { class: 'wx2-wind-big' }), windAheadEl = h('p', { class: 'wx2-line' });
  const wind = h('section', { class: 'wx2-card wx2-wind', 'aria-label': 'Wind' }, dial.el,
    h('div', { class: 'wx2-wind-text' }, h('div', { class: 'wx2-head' }, h('h2', null, 'Wind'), windSideEl), windBig, windAheadEl));
  const placesBtn = h('button', { type: 'button', class: 'wx2-places', onclick: () => d.openPlaces() }, 'All places on the route, hour by hour', icon('chevronRight', 16));
  // the rest, folded: the details here, and the compass that turns with the phone
  const rows = h('dl', { class: 'wx-rows' }), when = h('p', { class: 'wx-when' });
  const more = h('details', { class: 'wx2-more' }, h('summary', null, 'More about the weather here'), rows, when);
  const compassBox = h('details', { class: 'wx2-more' }, h('summary', null, 'Wind compass (turns with your phone)'), d.compass.el);
  let open = false;
  compassBox.addEventListener('toggle', () => { if (compassBox.open && open) d.compass.start(); else d.compass.stop(); });
  const el = h('div', { class: 'wx-screen wx2' }, worst, stopEl, precip.el, ice.el, wind, placesBtn, more, compassBox);

  const draw = (): void => {
    const t = d.clock();
    const n: WeatherNowState = d.nowSvc.get();
    const w = n.weather;
    const r = d.routeSvc.get();
    const routeRows = r.status === 'ready' ? r.rows : [];
    const hasRoute = r.status !== 'no-route';
    here.textContent = w ? `${tileText(w).temp} here` : '';
    d.compass.setWind(w ? w.windFromDeg : null);

    // the worst: on the way, else here
    const top = worstAhead(routeRows);
    const hereHaz = w ? hazardsOf({ ts: w.at, tempC: w.tempC, precipPct: null, precipMm: w.precipMm, code: w.code, windMps: w.windMps, windFromDeg: w.windFromDeg, gustMps: w.gustMps, visibilityM: w.visibilityM, isDay: w.isDay, dewC: null, surfaceC: null, cloudPct: null }) : [];
    if (top) {
      worst.dataset.tone = 'bad';
      wTag.textContent = top.row.cp.kind === 'here' ? 'Where you are' : 'Worst ahead';
      wTitle.textContent = top.title;
      wWhere.textContent = top.row.cp.kind === 'here' ? 'Now' : `${placeName(top.row)} · ${arrivalText(top.row.cp.arriveTs, t, top.row.timezone)} · ${inText(top.row.cp.arriveTs - t)}`;
      wWhy.textContent = top.why;
    } else if (!hasRoute && hereHaz.length) {
      worst.dataset.tone = 'bad';
      wTag.textContent = 'Where you are';
      wTitle.textContent = HAZARD_TEXT[hereHaz[0]!];
      wWhere.textContent = 'Now';
      wWhy.textContent = 'Put a route on the map to see what is ahead.';
    } else {
      worst.dataset.tone = 'ok';
      wTag.textContent = hasRoute ? 'Your route' : 'Where you are';
      wTitle.textContent = r.status === 'loading' ? 'Checking the route…' : hasRoute ? 'No driving hazards' : w ? 'Nothing to watch' : 'Loading the weather…';
      const last = routeRows[routeRows.length - 1];
      wWhere.textContent = hasRoute && last && r.status === 'ready' ? `All the way to ${placeName(last)} · ${arrivalText(last.cp.arriveTs, t, last.timezone)}` : '';
      wWhy.textContent = hasRoute ? (r.status === 'error' ? r.problem ?? '' : '') : 'Put a route on the map to see what is ahead.';
    }
    wWhere.hidden = !wWhere.textContent;
    wWhy.hidden = !wWhy.textContent;

    // a truck stop before a serious hazard on the way
    const s = top && top.row.cp.kind !== 'here' && top.hazard !== 'fog' && top.hazard !== 'heavy-rain'
      ? d.stopBefore(top.row.cp.alongM, routeRows[0]?.cp.alongM ?? 0, draw) : null;
    stopEl.hidden = !s;
    if (s && top) {
      const at = s.arriveTs !== null ? ` · ${arrivalText(s.arriveTs, t, s.timezone)}` : '';
      sWhere.textContent = `${s.stop.stop.name}, ${s.stop.stop.city}${s.stop.stop.state ? `, ${s.stop.stop.state}` : ''}${at}`;
      sWhy.textContent = `${milesText(top.row.cp.alongM - s.stop.alongM)} before ${placeName(top.row)}${s.restNote ? ` · ${s.restNote}` : ''}`;
    }

    // rain and snow
    precip.now.textContent = w ? `Now: ${conditionText(w.code).toLowerCase()}` : '';
    const pb = precipBars(routeRows);
    bars.hidden = !pb.some((b) => b.level > 0); // dry all the way: no row of empty bars, the line says it
    bars.replaceChildren(...pb.map((b) => h('span', { dataset: { l: String(b.level) }, style: { height: `${Math.round(b.h * 100)}%` } })));
    const pw = precipWorst(routeRows);
    pLine.replaceChildren(...(pw
      ? [h('span', { class: pw.heavy ? 'wx2-bad' : 'wx2-warn' }, pw.text), pw.row.cp.kind === 'here' ? '' : ` · ${arrivalText(pw.row.cp.arriveTs, t, pw.row.timezone)}`]
      : [hasRoute ? (r.status === 'ready' ? 'Dry all the way' : '') : 'Put a route on the map to see what is ahead.']));

    // black ice
    const sc = iceScale(routeRows);
    ice.now.textContent = routeRows.length ? `Now: ${ICE_WORD[sc.now].toLowerCase()}` : '';
    ice.el.dataset.level = String(sc.high ? 2 : sc.watch ? 1 : 0);
    sLow.textContent = 'Low';
    sWatch.textContent = sc.watch ? `Watch · ${sc.watch.cp.kind === 'here' ? 'now' : placeName(sc.watch)}` : 'Watch';
    sHigh.textContent = sc.high ? `High · ${sc.high.cp.kind === 'here' ? 'now' : arrivalText(sc.high.cp.arriveTs, t, sc.high.timezone)}` : 'High';
    const iceRow = sc.high ?? sc.watch;
    iWhy.textContent = iceRow ? `${iceRow.cp.kind === 'here' ? 'Here' : placeName(iceRow)}: ${iceRow.ice.why}` : hasRoute ? (r.status === 'ready' ? 'Not expected on this route.' : '') : 'Needs a route on the map.';

    // wind against the truck
    const heading = d.heading();
    const side = w && heading !== null ? windSide(w.windFromDeg, heading) : null;
    windSideEl.textContent = !w ? '' : mph(w.windMps) === 0 ? 'calm' : side ? side.text : `from the ${compassPoint(w.windFromDeg)}`;
    dial.el.dataset.northUp = String(!side);
    dial.set(w && mph(w.windMps) > 0 ? (side ? side.relDeg : w.windFromDeg) : null, side ? `Wind ${side.text}` : w ? `Wind from the ${compassPoint(w.windFromDeg)}, north up` : 'Wind');
    const gust = w && w.gustMps !== null && mph(w.gustMps) >= mph(w.windMps) + 5 ? h('span', { class: 'wx2-gust' }, ` · gusts ${mph(w.gustMps)}`) : '';
    windBig.replaceChildren(w ? `${mph(w.windMps)}` : '—', h('small', null, ' mph'), gust); // "gusts 27" never split over two lines
    const wa = windAhead(routeRows.filter((x) => x.cp.kind !== 'here'));
    windAheadEl.replaceChildren(...(wa && wa.strong ? [h('span', { class: 'wx2-bad' }, `Gusts ${wa.mph}`), ` at ${placeName(wa.row)} · ${arrivalText(wa.row.cp.arriveTs, t, wa.row.timezone)}`] : wa ? [`Up to ${wa.mph} mph on the way`] : []));

    placesBtn.hidden = !routeRows.length;
    placesBtn.firstChild!.textContent = `All ${routeRows.length} places on the route, hour by hour`;
    rows.replaceChildren(...(w ? detailRows(w).flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)]) : []));
    when.textContent = w ? `Where you are now · updated ${ago(t - n.fetchedAt)} · Open-Meteo${n.problem ? ` · ${n.problem}` : ''}` : n.problem ?? '';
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
