import type { Store } from '../../state/store';
import { applyTheme, saveTheme } from '../../util/theme';
import { h } from '../../ui/dom';
import { summarizeTrip } from '../live/tripTracker';
import { defaultDrivetrain } from '../physics/transmissionModel';
import { M_PER_MILE } from '../physics/units';
import { remainingForecast, updatedForecast } from '../simulation';
import { profileFromSettings, type SettingsStore } from '../state/truckSettings';
import type { TruckStore } from '../state/truckStore';
import type { SimulationClient } from '../worker/simulationClient';
import { createComparisonPanel } from './comparisonPanel';
import { createDiagnostics } from './diagnostics';
import { createForecast, type Forecast } from './forecast';
import { fmtGal, fmtMpg } from './format';
import { createMetricsView } from './metricsView';
import { createSettingsPanel } from './settingsPanel';
import { createSpeedPanel } from './speedPanel';
import { buildMetrics, qualityIndicator } from './viewModel';

export interface TruckPageDeps {
  store: Store;
  truck: TruckStore;
  settings: SettingsStore;
  client: SimulationClient;
  onClose(): void;
}

export interface TruckPage {
  el: HTMLElement;
  /** The live speed forecast for the active route (also read by the Finance fuel estimate). */
  forecast: Forecast;
  open(): void;
  close(): void;
  destroy(): void;
}

/** The Truck Optimization page: six metrics, one speed slider, and collapsed detail. Uses the real simulator. */
export function createTruckPage(deps: TruckPageDeps): TruckPage {
  const { store, truck, settings } = deps;
  const dt = defaultDrivetrain();
  const getProfile = () => profileFromSettings(settings.get()).profile;
  const syncProfile = (): void => truck.set({ profile: getProfile() });
  syncProfile();
  const unsubSettings = settings.subscribe(syncProfile);

  const forecast = createForecast({ store, settings, getProfile, client: deps.client });
  const metrics = createMetricsView();
  const speed = createSpeedPanel(settings);
  const compare = createComparisonPanel(settings);
  const settingsPanel = createSettingsPanel(settings, getProfile);
  const diag = createDiagnostics();

  const themeBtn = h('button', { type: 'button', class: 'tk-back tk-theme' });
  const syncTheme = () => {
    const dark = document.documentElement.dataset.theme === 'dark';
    themeBtn.textContent = dark ? '☀' : '☾';
    themeBtn.title = dark ? 'Switch to light mode' : 'Switch to night mode';
    themeBtn.setAttribute('aria-label', themeBtn.title);
  };
  themeBtn.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    saveTheme(next);
    window.dispatchEvent(new Event('ep:theme'));
  });
  window.addEventListener('ep:theme', syncTheme);
  syncTheme();
  const back = h('button', { type: 'button', class: 'tk-back', onclick: () => deps.onClose() }, '← Map');
  const empty = h('p', { class: 'tk-empty', role: 'status' });
  const priceBtn = h('button', { type: 'button', class: 'tk-btn' }, 'Add diesel price');
  priceBtn.addEventListener('click', () => settingsPanel.open('tk-f-price'));
  const track = h('input', { id: 'tk-track', type: 'checkbox' });
  track.addEventListener('change', () => truck.set({ tracking: track.checked }));
  const tripText = h('span', { class: 'tk-trip-text', 'aria-live': 'polite' });
  const resetTrip = h('button', { type: 'button', class: 'tk-btn' }, 'Reset trip');
  resetTrip.addEventListener('click', () => truck.resetTrip(Date.now()));
  const tripRow = h(
    'div', { class: 'tk-trip' },
    h('label', { class: 'tk-check', for: 'tk-track' }, track, ' Track fuel on this drive'),
    tripText, resetTrip,
  );

  const el = h(
    'section', { class: 'truck-page', 'aria-label': 'Truck fuel optimization', hidden: true },
    h('header', { class: 'tk-head' }, back, h('h1', { tabindex: '-1' }, 'Truck fuel'), h('span', { class: 'tk-estimated' }, 'Estimated'), themeBtn),
    h('div', { class: 'tk-body' }, empty, metrics.el, priceBtn, speed.el, tripRow, compare.el, settingsPanel.el, diag.el),
  );

  let queued = false;
  const render = (): void => {
    queued = false;
    const f = forecast.get();
    const s = store.get();
    const t = truck.get();
    const set = settings.get();
    const ref = f.reference;
    const prog = s.progress?.distanceAlong ?? null;
    const liveOn = s.liveMode !== 'off';
    const remaining = ref && prog !== null && liveOn ? remainingForecast(ref.sim, prog) : null;
    const updated = t.tracking && ref && prog !== null
      ? updatedForecast(ref.sim, { fuelGal: t.trip.fuelGal, distanceM: t.trip.distanceM, coveredS: t.trip.coveredS, gapS: t.trip.gapS }, prog)
      : null;
    metrics.update(
      buildMetrics({
        reference: ref, impact: f.impact, live: t.live, liveOn, updated, remaining, dieselPrice: set.dieselPrice,
        computing: f.status === 'computing' || f.status === 'noProfile',
      }),
      qualityIndicator(ref, t.live),
    );
    speed.update(f);
    compare.update(f);
    diag.update(t.live, f, t.profile, dt);
    empty.hidden = f.status !== 'noRoute' && f.status !== 'error';
    empty.textContent = f.status === 'error' ? (f.message ?? 'The forecast could not be calculated.')
      : 'Plan a route on the map to see fuel estimates for it.';
    priceBtn.hidden = set.dieselPrice !== null;
    track.checked = t.tracking;
    const sum = summarizeTrip(t.trip);
    tripText.textContent = t.tracking || sum.distanceMiles > 0
      ? `${fmtGal(sum.fuelGal)} gal over ${(t.trip.distanceM / M_PER_MILE).toFixed(1)} mi${sum.tripMpg ? ` (${fmtMpg(sum.tripMpg)} mpg)` : ''}${sum.partial ? ', partial' : ''}`
      : 'No trip tracked yet';
  };
  const schedule = (): void => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(render);
  };
  const unsubs = [
    forecast.subscribe(schedule), truck.subscribe(schedule), settings.subscribe(schedule),
    store.subscribe(['progress', 'liveMode', 'routes', 'activeRouteIndex', 'profile'], schedule),
  ];
  render();

  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && !el.hidden && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLSelectElement)) deps.onClose();
  };
  document.addEventListener('keydown', onKey);

  return {
    el,
    forecast,
    open() {
      el.hidden = false;
      truck.set({ pageActive: true });
      render();
      el.querySelector<HTMLElement>('h1')?.focus();
    },
    close() {
      el.hidden = true;
      truck.set({ pageActive: false });
    },
    destroy() {
      for (const u of unsubs) u();
      unsubSettings();
      forecast.dispose();
      document.removeEventListener('keydown', onKey);
      el.remove();
    },
  };
}
