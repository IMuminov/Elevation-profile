import { searchPlaces } from '../../geocode/photon';
import type { Store } from '../../state/store';
import { toast } from '../../ui/toast';
import { h } from '../../ui/dom';
import type { Waypoint } from '../../types';
import type { TruckApp } from '../../truck/ui/mount';
import type { ForecastState } from '../../truck/ui/forecast';
import { routeKey } from '../../truck/ui/forecast';
import { financeApi, FinanceError } from '../api';
import { buildEstimateBody, previewEstimate, type EstimateInput } from '../fuelEstimate';
import { miles, usd } from '../format';
import type { LoadDetail } from '../types';
import { badge } from './parts';
import { basisText, dieselPriceAt, type PriceBasis } from '../../fuel/dieselPrice';
import { sharedFillups } from '../../fuel/fillupStore';
import { tripEndMs } from '../../loads/fuelPrice';

/** The load's delivery date and time (epoch ms), else the end of its delivery date, else now. */
function deliveryMs(load: LoadDetail['load'], now: number): number {
  const stop = (when: string | null) => ({ when, address: null, zip: load.del_zip });
  const at = tripEndMs({ pickup: stop(load.pu_when), delivery: stop(load.del_when) });
  if (at !== null) return at;
  const d = load.delivery_date?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return d ? new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), 23, 59).getTime() : now;
}

export interface FuelPanelDeps {
  store: Store;
  getTruck(): Promise<TruckApp>;
  load: LoadDetail['load'];
  today: string;
  onSaved(): void;
}

const isoDay = (t: number): string => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const input = (id: string, label: string, value: string, extra: Record<string, unknown> = {}) => {
  const el = h('input', { id, value, autocomplete: 'off', ...extra });
  return { el, row: h('div', { class: 'fin-field' }, h('label', { for: id }, label), el) };
};

/**
 * Estimate fuel for one load with the existing Truck Optimization forecast. Either route the load's two ZIPs (approximate:
 * ZIP centres) or use the route already open on the map. The previous route is kept so it can be restored.
 */
export function createFuelPanel(deps: FuelPanelDeps): HTMLElement {
  const { store, load } = deps;
  const pu = input('ff-pu', 'Pickup ZIP', load.pu_zip ?? '', { inputmode: 'numeric', maxlength: 5 });
  const del = input('ff-del', 'Delivery ZIP', load.del_zip ?? '', { inputmode: 'numeric', maxlength: 5 });
  const dead = input('ff-dead', 'Deadhead miles (not on this route)', String(load.deadhead_miles ?? 0), { inputmode: 'decimal' });
  // the price is the fill-up average of the 7 days before this load's delivery; it is shown, not typed
  const price = input('ff-price', 'Diesel price ($/gal, from fill-ups)', '', { readonly: true, placeholder: 'no fill-ups yet' });
  const priceNote = h('p', { class: 'fin-hint' });
  let basis: PriceBasis | null = null;
  const syncPrice = (): void => {
    basis = dieselPriceAt(sharedFillups().all(), deliveryMs(load, Date.now()));
    price.el.value = basis ? basis.pricePerGal.toFixed(3) : '';
    priceNote.textContent = basis ? `Price: ${basisText(basis)}.` : 'No diesel fill-ups yet: log one with the bot\'s Fill up button.';
  };
  syncPrice();
  const status = h('p', { class: 'fin-hint', role: 'status' }, 'Choose a route to estimate from.');
  const result = h('div', { class: 'fin-fuel-result' });
  const root = h('section', { class: 'fin-fuel', 'aria-label': 'Fuel estimate' });
  let truck: TruckApp | null = null;
  let zipOnly = false;
  let saved: Waypoint[] | null = null;
  let unsub: (() => void) | null = null;
  let waitFor: string | null = null; // route key that must change before a result is trusted
  dead.el.addEventListener('input', () => render(truck?.forecast.get()));

  const activeRoute = () => { const s = store.get(); return s.routes[s.activeRouteIndex] ?? null; };
  const restore = h('button', { type: 'button', class: 'fin-btn', hidden: true, onclick: () => { if (saved) store.set({ waypoints: saved }); saved = null; restore.hidden = true; } }, 'Restore my previous route');

  function input_(): EstimateInput | null {
    const f = truck?.forecast.get();
    const route = activeRoute();
    const ref = f?.reference;
    if (!f || f.status !== 'ready' || !ref || !route || !truck) return null;
    const set = truck.settings.get();
    return {
      loadRevision: load.revision, routeRef: routeKey(route),
      sim: { speedMph: ref.speedMph, fuelGal: ref.sim.totals.fuelGal, distanceM: ref.sim.totals.distanceM, reducedFidelity: ref.sim.coverage.reducedFidelity, terrainUsableFraction: ref.sim.coverage.terrainUsableFraction },
      truck: { weightLb: set.weightLb, cruiseMph: set.cruiseMph }, deadheadMiles: Math.max(0, Number(dead.el.value) || 0),
      dieselPriceUsd: basis ? basis.pricePerGal : null,
      priceSource: basis ? `Diesel fill-ups: ${basisText(basis)}` : '', priceDate: basis ? isoDay(basis.atMs) : deps.today, zipOnly,
    };
  }

  function render(f: ForecastState | undefined): void {
    result.replaceChildren();
    const route = activeRoute();
    if (waitFor !== null && (store.get().routeStatus !== 'ready' || !route || routeKey(route) === waitFor)) { status.textContent = 'Routing…'; return; }
    if (!f || f.status === 'noRoute') { status.textContent = 'No route on the map yet.'; return; }
    if (f.status === 'computing' || f.status === 'noProfile') { status.textContent = 'Calculating fuel from the route and terrain…'; return; }
    if (f.status === 'error') { status.textContent = f.message ?? 'The forecast could not be calculated.'; return; }
    const e = input_();
    if (!e || !route) return;
    // the forecast must belong to this route (it recomputes after a route change)
    if (Math.abs(f.routeLengthM - route.distance) > 0.05 * route.distance) { status.textContent = 'Calculating fuel from the route and terrain…'; return; }
    waitFor = null;
    const p = previewEstimate(e);
    status.textContent = `Route ready: ${miles(p.loadedMiles)} loaded at ${e.sim.speedMph} mph, ${e.truck.weightLb.toLocaleString('en-US')} lb.`;
    const rows: (HTMLElement | null)[] = [
      h('div', { class: 'fin-kv' }, h('span', null, 'Loaded fuel'), h('strong', null, `${p.loadedGallons.toFixed(1)} gal`)),
      p.deadheadGallons > 0 ? h('div', { class: 'fin-kv' }, h('span', null, 'Deadhead fuel (mileage rule)'), h('strong', null, `${p.deadheadGallons.toFixed(1)} gal`)) : null,
      h('div', { class: 'fin-kv' }, h('span', null, 'Total'), h('strong', null, `${p.gallons.toFixed(1)} gal`)),
      h('div', { class: 'fin-kv' }, h('span', null, 'Cost'), p.costCents == null ? badge('Pending: no diesel fill-ups yet', 'pend') : h('strong', null, usd(p.costCents))),
      e.zipOnly ? badge('Approximate: ZIP centres, not street addresses', 'pend') : null,
      e.sim.reducedFidelity ? badge('Limited terrain data', 'pend') : null,
      h('p', { class: 'fin-hint' }, p.costCents == null ? 'Saved gallons will show with the cost pending; the mileage estimate keeps counting until a price is saved.' : 'Saving replaces the mileage estimate for this load. Both are never counted.'),
      h('button', { type: 'button', class: 'fin-btn fin-primary', onclick: () => void save(e) }, 'Save estimate')];
    result.append(...rows.filter((x): x is HTMLElement => x !== null));
  }

  async function save(e: EstimateInput): Promise<void> {
    try {
      const r = await financeApi.saveFuelEstimate(load.id, buildEstimateBody(e));
      toast(r.cost_pending ? 'Gallons saved; cost pending a price' : 'Fuel estimate saved', { type: 'success' });
      deps.onSaved();
    } catch (err) {
      toast(err instanceof FinanceError && err.status === 409 ? 'This load changed. Reloading…' : err instanceof Error ? err.message : 'Could not save', { type: 'error' });
      if (err instanceof FinanceError && err.status === 409) deps.onSaved();
    }
  }

  async function attach(): Promise<void> {
    truck ??= await deps.getTruck();
    syncPrice();
    unsub?.();
    unsub = truck.forecast.subscribe(render);
    render(truck.forecast.get());
  }

  async function routeLoad(): Promise<void> {
    status.textContent = 'Finding the stops…';
    try {
      const [a, b] = await Promise.all([searchPlaces(pu.el.value.trim()), searchPlaces(del.el.value.trim())]);
      const from = a[0], to = b[0];
      if (!from || !to) { status.textContent = 'Could not find one of the ZIP codes. Check them and try again.'; return; }
      if (!window.confirm(`Route ${from.label} → ${to.label} on the map?\nYour current route will be replaced; you can restore it afterwards.`)) { status.textContent = 'Cancelled.'; return; }
      saved ??= store.get().waypoints;
      restore.hidden = false;
      zipOnly = true;
      const cur = activeRoute();
      waitFor = cur ? routeKey(cur) : '';
      const wp = (p: typeof from): Waypoint => ({ id: crypto.randomUUID(), lngLat: p.lngLat, label: p.label });
      store.set({ waypoints: [wp(from), wp(to)] });
      status.textContent = 'Routing…';
      await attach();
    } catch (err) { status.textContent = err instanceof Error ? err.message : 'Could not route'; }
  }

  const useCurrent = h('button', { type: 'button', class: 'fin-btn', onclick: () => { zipOnly = false; waitFor = null; void attach(); } }, 'Use current route');
  const sync = (): void => { useCurrent.toggleAttribute('disabled', activeRoute() === null); };
  store.subscribe(['routes', 'activeRouteIndex'], () => { sync(); if (truck) render(truck.forecast.get()); });
  sync();
  root.append(
    h('h3', null, 'Estimate fuel'),
    h('p', { class: 'fin-hint' }, 'Confirm the stops. Loaded miles come from the route; deadhead is added separately.'),
    h('div', { class: 'fin-fields' }, pu.row, del.row, dead.row, price.row), priceNote,
    h('div', { class: 'fin-actions' }, h('button', { type: 'button', class: 'fin-btn', onclick: () => void routeLoad() }, 'Route this load'), useCurrent, restore),
    status, result);
  return root;
}
