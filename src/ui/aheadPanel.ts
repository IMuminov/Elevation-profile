import { ALERT_DISTANCE_M } from '../config';
import { TRUCK_LIVE } from '../truck/config';
import type { Forecast } from '../truck/ui/forecast';
import type { Store } from '../state/store';
import { throttle } from '../util/debounce';
import { formatDistance, formatElevation } from '../util/units';
import { h } from './dom';

export interface AheadPanel {
  /** Off-route banner: shown above the stats strip while driving. */
  banner: HTMLElement;
  compact?: HTMLElement;
  /** Secondary look-ahead cards (behind the "Trip details" disclosure). */
  cards: HTMLElement;
  attachForecast(f: Forecast): void;
}

export interface AheadPanelOptions {
  /** Ask for a new route from the current position (the automatic reroute, by hand). */
  highlight?(startM:number,endM:number):void;
  rerouteNow(): void;
}

export function createAheadPanel(store: Store, opts: AheadPanelOptions): AheadPanel {
  const compact = h('div',{class:'hill-strip',hidden:true});
  const banner = h('div', { class: 'ahead-banner', role: 'alert', hidden: true });
  const cards = h('div', { class: 'ahead-cards' });
  const root = h('div', { class: 'ahead', 'aria-label': "What's ahead" }, cards);
  let forecast: Forecast | null = null;
  const render = () => {
    const s = store.get();
    const la = s.lookahead;
    const prog = s.progress;
    if (s.liveMode === 'off' || !la || !prog || !s.profile) {
      cards.replaceChildren(
        h('div', { class: 'ahead-wait' }, s.liveMode === 'off' ? 'Start driving or Simulate to see what is ahead.' : 'Waiting for position…'),
      );
      banner.hidden = true;
      compact.hidden = true;
      return;
    }
    const u = s.units;
    if (prog.offRoute) {
      banner.hidden = false;
      const finding = s.rerouteStatus === 'loading';
      banner.replaceChildren(
        h(
          'span',
          null,
          `Off route — ${formatDistance(prog.offsetMeters, u)} from route${finding ? ' · finding a new route…' : s.rerouteStatus === 'failed' ? ' · new route failed' : ''}`,
        ),
        h(
          'button',
          { type: 'button', class: 'pp-btn', disabled: finding, onclick: () => opts.rerouteNow() },
          finding ? 'Re-routing…' : 'Re-route from here',
        ),
      );
    } else banner.hidden = true;

    const f = forecast?.get();
    const stale = s.liveMode === 'gps' && (s.lastFixAt === null || Date.now() - s.lastFixAt > TRUCK_LIVE.staleMs);
    const ready = f?.status === 'ready' && f.reference?.complete && f.reference.sim.coverage.terrainUsableFraction === 1 && f.reference.sim.coverage.lowQualityM === 0 && !(s.profile.missingFraction ?? 0);
    const hill = ready && !stale && !prog.offRoute ? f.hills?.find((x) => x.endM > prog.distanceAlong) : null;
    const distance = hill ? Math.max(0, hill.startM - prog.distanceAlong) : 0;
    const text = stale || prog.offRoute ? 'Terrain unavailable — position uncertain'
      : !ready ? 'Terrain forecast unavailable'
      : !hill ? 'No significant grades ahead'
      : `${hill.gradePct >= 0 ? 'Climb' : 'Descent'} ${distance > 0 ? `in ${formatDistance(distance, u)}` : 'now'} · ${hill.gradePct >= 0 ? '+' : ''}${hill.gradePct.toFixed(1)}% for ${formatDistance(hill.endM - Math.max(hill.startM, prog.distanceAlong), u)}`;
    compact.hidden = !hill;
    if (hill) compact.textContent=text;
    const near = !!hill && distance <= ALERT_DISTANCE_M;
    const reliable = !prog.offRoute && !stale && !(s.profile.missingFraction ?? 0);
    const elevation = (m: number) => reliable && Number.isFinite(m) ? formatElevation(m,u) : '—';
    cards.replaceChildren(
      h('div',{class:'ahead-card'},h('span',{class:'ahead-label'},'Current elevation'),h('strong',{class:'ahead-med'},elevation(la.currentElevation))),
      h('div',{class:'ahead-card'},h('span',{class:'ahead-label'},'Climb ahead'),h('strong',{class:'ahead-med'},elevation(la.totalClimb))),
      h('div', { class: `ahead-card steep${near ? ' near' : ''}` },
      h('span', { class: 'ahead-label' }, 'Next steep hill'),
      h('strong', { class: 'ahead-med' }, text),
      hill ? h('button', { type:'button', class:'pp-btn', onclick: () => opts.highlight?.(hill.startM,hill.endM) }, 'Highlight on map and profile') : null,
      hill?.flatFuelGal !== undefined ? h('small',null,`${(hill.fuelGal-hill.flatFuelGal).toFixed(2)} gal vs flat · ${Math.round(hill.timeS/60)} min`) : null,
      hill ? h('small', null, `Model: ${hill.fuelGal.toFixed(1)} gal over entire hill · ${formatElevation(Math.abs(hill.elevationDeltaM), u)} elevation change · low speed ${Math.round(hill.minimumMps * (u === 'metric' ? 3.6 : 2.236936))} ${u === 'metric' ? 'km/h' : 'mph'} (estimate)`) : null));

  };
  const throttled = throttle(render, 250);
  store.subscribe(['liveMode', 'lookahead', 'progress', 'units', 'speedMps', 'rerouteStatus'], throttled);
  render();
  return { banner, compact, cards: root, attachForecast(f) { if (forecast !== f) { forecast = f; f.subscribe(throttled); render(); } } };
}
