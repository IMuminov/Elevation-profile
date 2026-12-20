// The Route view's card: the one place a route is planned and priced. The selected route's miles and time with what it
// costs (fuel, tolls, both), the routes to choose from with the difference each makes in money and time, Start driving,
// then one row each for the tolls one by one, the weather on each route side by side, the elevation, and the settings
// the prices rest on. Every state says what
// to do next: no route yet, finding one, or the route itself (a failed search is told in the planner, by the stops).
import type { RouteFuelSource } from '../fuel/routeFuelSource';
import type { Store } from '../state/store';
import { compareRows, routeTitle, tollShort, tollText, totalShort, type CompareRow } from '../tolls/compareView';
import { rankCandidates, type CandidateRow } from '../tolls/rank';
import type { TollStore } from '../tolls/state';
import type { Profile } from '../types';
import { formatDistance, formatDuration, formatElevation } from '../util/units';
import { h } from './dom';
import { icon } from './icons';
import { openInfoSheet } from './infoSheet';
import { row } from './listRow';
import { chooseMapMode } from './mapMenu';
import { createRouteTools } from './routeTools';
import { openSheet, type SheetHandle } from './sheet';
import { TOLL_DISCLAIMER, tollDetails } from './tollDetails';
import { weatherLine, weatherSheetContent } from './routeWeather';
import type { WeatherCompare } from '../weather/compareService';
import { createTollInputs } from './tollInputs';

export const NO_ROUTE_TEXT = 'Enter a start and a destination above. The route is found as soon as both are set.';

const usd = (x: number): string => `$${Math.round(x).toLocaleString('en-US')}`;
const AVOID_TEXT: Record<string, string> = {
  loading: 'Looking for a route without tolls…',
  none: 'No route without tolls was found.',
  error: 'The route without tolls could not be loaded. The routes above are not affected.',
};
/** The search for other ways to go (src/routing/controller.ts), when the router offered too few routes. */
const MORE_TEXT: Record<string, string> = {
  loading: 'Looking for other ways to go…',
  none: 'No other sensible way was found for this trip.',
};

/** The profile as a small filled line (the Elevation row's preview): at most `n` points, drawn in a 100 × 32 box. */
export function sparkPath(profile: Profile, n = 80): string {
  const pts = profile.points;
  if (pts.length < 2) return '';
  const step = Math.max(1, Math.floor(pts.length / n));
  const lo = profile.stats.minElev;
  const span = Math.max(1, profile.stats.maxElev - lo);
  const total = Math.max(1, profile.stats.totalDistance);
  let d = '';
  for (let i = 0; i < pts.length; i += step) {
    const p = pts[i]!;
    d += `${d ? 'L' : 'M'}${((p.d / total) * 100).toFixed(1)} ${(30 - ((p.e - lo) / span) * 26).toFixed(1)}`;
  }
  return `${d}L100 32L0 32Z`;
}

export function createRouteCard(store: Store, tolls: TollStore, fuel?: RouteFuelSource, wx?: WeatherCompare): HTMLElement {
  const empty = h('p', { class: 'rc-empty' }, NO_ROUTE_TEXT);
  const loading = h('div', { class: 'rc-loading', role: 'status', hidden: true }, 'Finding the route…');
  const hero = h('div', { class: 'rc-hero' });
  const routesTitle = h('h2', { class: 'rc-title' }, 'Compare routes');
  const routesList = h('div', { class: 'rc-routes', 'aria-live': 'polite' });
  const routesNote = h('p', { class: 'rc-note', hidden: true });
  const routesBox = h('div', { class: 'rc-compare' }, routesTitle, routesList, routesNote);
  const driveBtn = h('button', { type: 'button', class: 'rc-drive', onclick: () => window.dispatchEvent(new Event(store.get().liveMode !== 'off' ? 'ep:stop-nav' : 'ep:start-nav')) });
  const driveHint = h('p', { class: 'rc-note' }, 'Shows where you are on the route and its elevation. If you take another road, a new route is found from where you are.');
  const rows = h('div', { class: 'ns-list rc-rows' });
  const tools = createRouteTools(store);
  const body = h('div', { class: 'rc-body' }, hero, routesBox, driveBtn, driveHint, rows);
  const root = h('section', { class: 'route-card', 'aria-label': 'Route' }, empty, loading, body, tools);
  const inputs = createTollInputs(tolls);

  let sheet: { handle: SheetHandle; kind: 'tolls' | 'settings' | 'weather' } | null = null;
  const ranking = () => {
    const s = store.get();
    const t = tolls.get();
    return rankCandidates(s.routes, t.results, t.free, s.activeRouteIndex, t.settings, fuel?.gallons);
  };
  const tollSheetContent = (): HTMLElement => {
    const s = store.get();
    const t = tolls.get();
    const res = t.results[s.activeRouteIndex];
    return tollDetails(res?.charges ?? [], t.settings.axles, !!res);
  };
  const openTolls = (opener: HTMLElement) => {
    const handle = openSheet({ title: 'Tolls on this route', content: tollSheetContent(), opener, onClose: () => { sheet = null; } });
    sheet = { handle, kind: 'tolls' };
  };
  const weatherContent = (): HTMLElement => {
    const s = store.get();
    const rk = ranking();
    const titles = compareRows(rk, s.activeRouteIndex, s.units).map((r) => ({ title: r.title, facts: r.facts }));
    return weatherSheetContent(wx!.get(), store, titles, Date.now());
  };
  let wxShown: unknown[] = [];
  const openWeather = (opener: HTMLElement) => {
    const handle = openSheet({ title: 'Weather on each route', content: weatherContent(), opener, onClose: () => { sheet = null; } });
    handle.el.classList.add('wx-sheet');
    const s = store.get();
    wxShown = [wx?.get(), s.activeRouteIndex, s.routes, s.units];
    sheet = { handle, kind: 'weather' };
  };
  const openSettings = (opener: HTMLElement) => {
    const handle = openSheet({ title: 'Truck, payment and fuel', content: h('div', { class: 'toll-details' }, inputs, h('p', { class: 'toll-disclaimer' }, 'Every change prices the routes again.')), opener, onClose: () => { sheet = null; } });
    sheet = { handle, kind: 'settings' };
  };

  const figure = (label: string, value: string, sub?: string, tone?: string) =>
    h('div', { class: 'rc-fig', 'data-tone': tone }, h('span', { class: 'rc-fig-l' }, label), h('span', { class: 'rc-fig-v' }, value), sub ? h('span', { class: 'rc-fig-s' }, sub) : null);

  const renderHero = (sel: CandidateRow, pricing: 'loading' | 'error' | 'ready') => {
    const s = store.get();
    const t = tolls.get();
    const gallons = sel.modeledGallons ?? sel.miles / t.settings.mpg;
    const tollsFig = pricing === 'loading' ? figure('Tolls', '…', 'pricing') : pricing === 'error' ? figure('Tolls', '—', 'not available')
      : figure('Tolls', tollShort(sel), sel.tollKind === 'partial' ? `${sel.unpriced} not priced` : sel.tollKind === 'free-unverified' ? 'not verified' : sel.tollKind === 'prohibited' ? 'on part of it' : sel.estimated ? 'estimate' : undefined,
        sel.tollKind === 'partial' || sel.tollKind === 'prohibited' ? 'warn' : undefined);
    hero.replaceChildren(
      h('div', { class: 'rc-name' }, routeTitle(sel)),
      h('div', { class: 'rc-big' }, h('strong', null, formatDistance(sel.route.distance, s.units)), sel.route.duration > 0 ? h('span', null, formatDuration(sel.route.duration)) : null),
      h('div', { class: 'rc-figs' },
        figure('Fuel', usd(sel.fuel), `${Math.round(gallons)} gal`),
        tollsFig,
        figure('Fuel + tolls', pricing === 'ready' ? totalShort(sel) : usd(sel.fuel), undefined, 'total')),
    );
  };

  const routeRow = (r: CompareRow): HTMLElement =>
    h('button', { type: 'button', class: 'rc-route', 'aria-pressed': String(r.selected), onclick: () => store.set({ activeRouteIndex: r.index }) },
      h('span', { class: 'rc-route-main' },
        h('span', { class: 'rc-route-title' }, r.title),
        r.badges.length ? h('span', { class: 'rc-badges' }, ...r.badges.map((b) => h('span', { class: 'rc-badge', 'data-kind': b === 'Cheapest' || b === 'Best weather' ? 'ok' : '' }, b))) : null,
        h('span', { class: 'rc-route-facts' }, r.facts),
        h('span', { class: 'rc-route-parts' }, r.parts),
        weatherLine(wx?.get().routes[r.index])),
      h('span', { class: 'rc-route-cost' },
        h('span', { class: 'rc-route-total' }, r.total),
        r.selected ? h('span', { class: 'rc-diff', 'data-tone': 'muted' }, 'Selected') : null,
        r.money ? h('span', { class: 'rc-diff', 'data-tone': r.money.tone }, r.money.text) : null,
        r.time ? h('span', { class: 'rc-diff', 'data-tone': r.time.tone }, r.time.text) : null));

  const renderRows = (sel: CandidateRow, pricing: 'loading' | 'error' | 'ready') => {
    const s = store.get();
    const t = tolls.get();
    const charges = (t.results[s.activeRouteIndex]?.charges ?? []).filter((c) => c.kind !== 'no-charge').length;
    const out: HTMLElement[] = [];
    const tollRow = row({
      title: 'Tolls on this route', icon: 'receipt',
      subtitle: pricing === 'loading' ? 'Pricing…' : pricing === 'error' ? 'Toll prices are not available' : charges ? `${charges} toll${charges === 1 ? '' : 's'}${sel.facilities.length ? ` · ${sel.facilities.join(', ')}` : ''}` : tollText(sel),
      value: pricing === 'ready' && charges ? tollShort(sel) : undefined,
      onClick: () => openTolls(tollRow),
    });
    tollRow.classList.add('rc-row-tolls');
    out.push(tollRow);
    if (wx) {
      const w = wx.get();
      const mine = w.routes[s.activeRouteIndex];
      const wxRow = row({
        title: s.routes.length > 1 ? 'Weather on each route' : 'Weather on the way', icon: 'rain',
        subtitle: mine ? mine.summary.headline : w.status === 'loading' ? 'Getting the forecast…' : 'Forecast not available',
        onClick: () => openWeather(wxRow),
      });
      wxRow.classList.add('rc-row-wx');
      out.push(wxRow);
    }
    const p = s.profile;
    if (p && s.profileStatus === 'ready') {
      const spark = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      spark.setAttribute('viewBox', '0 0 100 32');
      spark.setAttribute('preserveAspectRatio', 'none');
      spark.setAttribute('class', 'rc-spark');
      spark.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', sparkPath(p));
      spark.append(path);
      const elev = h('button', { type: 'button', class: 'ns-row ns-row-btn rc-row-elev', onclick: () => chooseMapMode(store, 'elevation') },
        h('span', { class: 'ns-row-icon' }, icon('mountain', 20)),
        h('span', { class: 'ns-row-text' }, h('span', { class: 'ns-row-title' }, 'Elevation'),
          h('span', { class: 'ns-row-sub' }, `▲ ${formatElevation(p.stats.ascent, s.units)} · ▼ ${formatElevation(p.stats.descent, s.units)}`)),
        spark, h('span', { class: 'ns-row-chev' }, icon('chevronRight', 18)));
      out.push(elev);
    } else if (s.profileStatus === 'loading') {
      out.push(row({ title: 'Elevation', icon: 'mountain', subtitle: `Reading the heights along the route… ${Math.round(s.profileProgress * 100)}%` }));
    }
    const pay = t.settings.payment === 'ezpass' ? 'transponder' : t.settings.payment === 'plate' ? 'toll by plate' : 'cash';
    const setRow = row({
      title: 'Truck, payment and fuel', icon: 'settings',
      subtitle: `${t.settings.axles} axles · ${pay} · diesel $${t.settings.dieselPrice.toFixed(2)}`,
      onClick: () => openSettings(setRow),
    });
    out.push(setRow);
    const line = fuel?.line(sel.route.distance) ?? null;
    const info = row({
      title: 'How this is worked out', icon: 'list',
      onClick: () => openInfoSheet('How this is worked out', [
        line ? `${line.text}. ${line.note}.` : 'Fuel is the route’s miles at your measured miles per gallon, at your last fill-up price.',
        'Each route’s cost is its fuel plus its tolls. The difference shown on a route is against the route now selected.',
        '“Cheapest” is the lowest cost among the routes shown that could be priced in full, not among every possible road.',
        TOLL_DISCLAIMER,
      ], info),
    });
    out.push(info);
    rows.replaceChildren(...out);
  };

  const render = () => {
    const s = store.get();
    const t = tolls.get();
    const active = s.routes[s.activeRouteIndex];
    const ready = s.routeStatus === 'ready' && !!active;
    empty.hidden = !!(s.slots.start && s.slots.end) || s.routes.length > 0 || s.routeStatus === 'loading';
    loading.hidden = s.routeStatus !== 'loading';
    body.hidden = !ready;
    if (!ready) return;
    const rk = ranking();
    const sel = rk.rows[s.activeRouteIndex];
    if (!sel) { body.hidden = true; return; }
    const pricing = t.status === 'loading' ? 'loading' : t.status === 'error' ? 'error' : 'ready';
    renderHero(sel, pricing);
    const many = s.routes.length > 1;
    const more = MORE_TEXT[t.more] && !(t.more === 'none' && many) ? MORE_TEXT[t.more] : '';
    routesBox.hidden = !many && !AVOID_TEXT[t.avoid] && !more;
    routesTitle.hidden = routesList.hidden = !many;
    if (many) {
      // the list is drawn again on every change: a keyboard user's place in it is kept
      const had = document.activeElement instanceof HTMLElement && routesList.contains(document.activeElement) ? [...routesList.children].indexOf(document.activeElement) : -1;
      routesList.replaceChildren(...compareRows(rk, s.activeRouteIndex, s.units, wx?.get().best ?? null).map(routeRow));
      if (had >= 0) (routesList.children[had] as HTMLElement | undefined)?.focus({ preventScroll: true });
    }
    const note = more || (AVOID_TEXT[t.avoid] ?? (many && rk.best === null && pricing === 'ready' ? 'Not every route could be priced in full, so none is marked cheapest.' : ''));
    routesNote.hidden = !note;
    routesNote.textContent = note;
    const driving = s.liveMode !== 'off';
    driveBtn.classList.toggle('is-driving', driving);
    driveBtn.replaceChildren(icon(driving ? 'stop' : 'play', 18), driving ? 'Stop driving' : 'Start driving');
    driveBtn.disabled = !driving && !s.profile;
    driveHint.hidden = driving;
    renderRows(sel, pricing);
    if (sheet?.kind === 'tolls') sheet.handle.body.replaceChildren(tollSheetContent());
    if (sheet?.kind === 'weather') {
      // only when what it shows changed, keeping where it was scrolled to (a phone scrolls the routes sideways)
      const key = [wx?.get(), s.activeRouteIndex, s.routes, s.units];
      if (key.some((x, i) => x !== wxShown[i])) {
        wxShown = key;
        const cols = sheet.handle.body.querySelector('.wx-cols');
        const left = cols?.scrollLeft ?? 0, top = sheet.handle.body.scrollTop;
        sheet.handle.body.replaceChildren(weatherContent());
        const next = sheet.handle.body.querySelector('.wx-cols');
        if (next) next.scrollLeft = left;
        sheet.handle.body.scrollTop = top;
      }
    }
  };
  store.subscribe(['routes', 'routeStatus', 'activeRouteIndex', 'units', 'slots', 'profile', 'profileStatus', 'profileProgress', 'liveMode'], render);
  tolls.subscribe(render);
  fuel?.subscribe(render);
  wx?.subscribe(render);
  render();
  return root;
}
