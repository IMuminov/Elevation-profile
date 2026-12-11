// The Fuel page's "Trips" view (PLAN Part 6): pick recorded days, see the timeline, figures, fill-up intervals and
// detention blocks, and draw the track on the map. Reuses analyzeDay / linkTrip (pure); this file only fetches and draws.
import '../styles/trips.css';
import { TRIP } from '../config';
import type { Fillup } from '../fuel/fillups';
import type { Place } from '../geocode/photon';
import type { Load } from '../loads/api';
import { h } from '../ui/dom';
import { toast } from '../ui/toast';
import { dateLabel } from './dayList';
import { buildLoadPlaces, relevantLoads, type GeoCache } from './loadPlaces';
import { showDay } from './shown';
import { fmtMiles } from './tripFormat';
import { computeTrip, mergedDay, prepareDay, type DayData, type TripResult } from './tripData';
import { renderNotes, renderStats, renderTimeline } from './tripSections';
import { renderDetentions, renderIntervals } from './tripTables';
import type { TripStore } from './tripStore';
import type { DaySummary } from './types';
import type { LoadPlaces } from './loadLink';
import { computeTripWeather, type TripWeather } from './tripWeather';
import { renderWeather } from './weatherSection';
import { loadWeather } from '../weather/service';
import type { WeatherField } from '../weather/field';
import { combinedWeather, liveCovers } from '../weather/live';
import type { WeatherLookup } from '../weather/types';
import type { Step } from './steps';
import { demSampler, type ElevationSampler } from './trackGrade';
import { newSegmentCache, runTripModel, type TripModelRun } from './tripModel';
import { attachCalibration, waterfalls, withModelled } from './modelTotals';
import { renderModel, type ModelState } from './modelSection';
import { TripModelClient } from '../truck/worker/tripModelClient';
import { createRouteWorker } from '../truck/worker/createWorker';
import { profileFromSettings } from '../truck/state/truckSettings';
import { sharedSettings } from '../truck/state/sharedSettings';
import type { TruckProfile } from '../truck/physics/profile';
import { sharedCalibStore, type CalibStore } from './calibStore';
import { calibSignature, effectiveProfile, fitInUse, saveIntervals, tripMass, viewFor, type TripMass } from './calibLink';
import { renderCalibration } from './calibSection';
import { sharedCostStore, type CostStore } from '../money/costs';
import { sharedMeasuredStore, type MeasuredLoad, type MeasuredStore } from '../money/measured';
import { loadInsights, weekInsights } from './insights';
import { renderCostForm, renderLoadCosts, renderWeeks } from './insightsSection';
import { localDate } from '../loads/weeks';

export interface TripsViewDeps {
  store: Promise<TripStore>;
  fillups: { all(): Fillup[]; subscribe(fn: () => void): () => void };
  /** The saved loads (empty when logged out). */
  loads(): Promise<Load[]>;
  search(q: string): Promise<Place[]>;
  showMap(): void;
  /** Switch to the Recorded view (import days there). */
  openRecorded(): void;
  /** The weather for a track (Open-Meteo, then airports); injectable for tests. */
  weather?(steps: readonly Step[], signal?: AbortSignal): Promise<WeatherField>;
  /** The fuel model's elevation source, worker and truck profile; injectable for tests. */
  model?: { sampler?: ElevationSampler; client?: Pick<TripModelClient, 'run'>; profile?(): TruckProfile };
  /** The saved calibration (Part 9); the device's by default, injectable for tests. */
  calib?: CalibStore;
  /** The costs the owner types (Part 10); the device's by default. */
  costs?: CostStore;
  /** Where the measured fuel and DEF of each load are written for Loads and Finance. */
  measured?: MeasuredStore;
}
export interface TripsView { el: HTMLElement; refresh(): void }

const sameDay = (a: DaySummary, b: DaySummary): boolean => a.date === b.date;

export function createTripsView(deps: TripsViewDeps): TripsView {
  let summaries: DaySummary[] = [];
  const selected = new Set<string>();
  const analysed = new Map<string, DayData>(); // key + savedAt → analysed day
  const geo: GeoCache = new Map();
  let result: TripResult | null = null;
  let wx: TripWeather | null = null;
  let wxState: 'loading' | 'failed' | 'ready' = 'loading';
  let wxAbort: AbortController | null = null;
  let wxField: WeatherLookup | null = null;
  let wxBackfill: WeatherLookup['source'] = null;
  const fields = new Map<string, WeatherField>(); // the days' backfill weather, kept while the page lives
  const getWeather = deps.weather ?? ((steps, signal) => loadWeather(steps, undefined, signal));
  let run = 0;
  let model: TripModelRun | null = null;
  let modelState: ModelState = 'loading';
  let modelKey = '';
  let modelAbort: AbortController | null = null;
  const modelCache = newSegmentCache();
  let modelClient: Pick<TripModelClient, 'run'> | null = null;
  const calib = deps.calib ?? sharedCalibStore();
  const priorProfile = (): TruckProfile => (deps.model?.profile ?? (() => profileFromSettings(sharedSettings().get()).profile))();
  const modelDeps = () => ({
    sampler: deps.model?.sampler ?? demSampler,
    client: deps.model?.client ?? (modelClient ??= new TripModelClient(createRouteWorker)),
    profile: () => effectiveProfile(calib, priorProfile()),
    priorProfile,
    cache: modelCache,
  });
  const costs = deps.costs ?? sharedCostStore();
  let mass: TripMass | null = null;
  let forgetArmed = false;

  const status = h('p', { class: 'tr-status', role: 'status', 'aria-live': 'polite' });
  const picker = h('div', { class: 'tr-days', role: 'group', 'aria-label': 'Days to show' });
  const mapBtn = h('button', { type: 'button', class: 'fin-btn fin-primary' }, 'Show track on map');
  const allBtn = h('button', { type: 'button', class: 'fin-btn' }, 'All days');
  const goRecorded = h('button', { type: 'button', class: 'fin-btn' }, 'Open Settings');
  const body = h('div', { class: 'tr-body' });
  const head = h('section', { class: 'fp-card tr-sec', 'aria-label': 'Trips' },
    h('h2', { class: 'fp-card-title' }, 'Trips'),
    h('p', { class: 'tr-hint' }, 'Pick one or more recorded days to see the trip: timeline, stops, figures, fill-up intervals and detention. Figures are labelled Measured or Estimated.'),
    picker, h('div', { class: 'tr-actions' }, mapBtn, allBtn, goRecorded), status);
  const el = h('div', { class: 'tr-trips' }, head, body);

  const picked = (): DaySummary[] => summaries.filter((s) => selected.has(s.key));
  const setStatus = (t: string): void => { status.textContent = t; };

  function renderPicker(): void {
    picker.replaceChildren(...summaries.map((s) => {
      const b = h('button', { type: 'button', class: 'tk-chip tr-day-chip', 'aria-pressed': String(selected.has(s.key)), 'data-key': s.key }, `${dateLabel(s.date)} · ${fmtMiles(s.distanceM)}`);
      b.addEventListener('click', () => { toggle(s); });
      return b;
    }));
    picker.hidden = !summaries.length;
    mapBtn.hidden = allBtn.hidden = !summaries.length;
    goRecorded.hidden = summaries.length > 0;
    mapBtn.disabled = !selected.size;
  }

  function toggle(s: DaySummary): void {
    if (selected.has(s.key)) selected.delete(s.key);
    else { for (const o of summaries) if (sameDay(o, s)) selected.delete(o.key); selected.add(s.key); } // one copy of a date
    renderPicker();
    void recompute();
  }
  allBtn.addEventListener('click', () => {
    selected.clear();
    const seen = new Set<string>();
    for (const s of summaries) if (!seen.has(s.date)) { seen.add(s.date); selected.add(s.key); }
    renderPicker();
    void recompute();
  });
  goRecorded.addEventListener('click', deps.openRecorded);
  mapBtn.addEventListener('click', () => { void showOnMap(); });

  async function dayData(s: DaySummary): Promise<DayData | null> {
    const k = `${s.key}:${s.savedAt}`;
    const had = analysed.get(k);
    if (had) return had;
    const day = await (await deps.store).get(s.deviceId, s.date);
    if (!day) return null;
    await new Promise<void>((r) => setTimeout(r)); // let the status text paint before the analysis
    const d = prepareDay(day);
    analysed.set(k, d);
    return d;
  }

  async function showOnMap(): Promise<void> {
    const days: DayData[] = result?.days ?? [];
    const merged = mergedDay(days.map((d) => d.day));
    if (!merged?.points.length) { toast('The selected days have no GPS fixes to draw.', { type: 'info' }); return; }
    showDay(merged);
    deps.showMap();
  }

  let lastPlaces: readonly LoadPlaces[] = [];
  let loadsCache: Load[] | null = null;
  let geoLock: Promise<unknown> = Promise.resolve(); // lookups run one run at a time, so a second run finds them cached
  const locked = <T>(fn: () => Promise<T>): Promise<T> => { const p = geoLock.then(fn, fn); geoLock = p.catch(() => undefined); return p; };
  async function places(r: TripResult): Promise<LoadPlaces[]> {
    if (!r.range) return [];
    try { loadsCache ??= await deps.loads(); } catch { loadsCache = []; }
    const near = relevantLoads(loadsCache, r.range[0], r.range[1]);
    if (!near.length) return [];
    const out = await locked(() => buildLoadPlaces(near, deps.search, geo));
    if (out.failed) toast('Some load addresses could not be looked up, so those loads are not matched to stops. Try again later.', { type: 'error' });
    return out.places;
  }

  async function recompute(): Promise<void> {
    const my = ++run;
    const chosen = picked();
    if (!chosen.length) { result = null; body.replaceChildren(); setStatus(summaries.length ? 'Pick a day above.' : ''); return; }
    setStatus('Reading the days…');
    try {
      const days: DayData[] = [];
      for (const s of chosen) { const d = await dayData(s); if (d) days.push(d); }
      if (my !== run) return;
      if (!days.length) { toast('Those days are not saved on this device any more.', { type: 'error' }); body.replaceChildren(); setStatus(''); return; }
      let loadPlaces: LoadPlaces[] = [];
      const first = computeTrip({ days, fillups: deps.fillups.all(), loads: loadPlaces });
      void startWeather(first, my); // memory hit: ready before the first draw; else it redraws when it arrives
      draw(first, loadPlaces);
      if (my !== run) return;
      setStatus('Matching loads…');
      loadPlaces = await places(first);
      if (my !== run) return;
      if (loadPlaces.length) {
        const second = computeTrip({ days, fillups: deps.fillups.all(), loads: loadPlaces });
        if (wxField) wx = computeTripWeather(second, wxField, wxBackfill);
        draw(second, loadPlaces);
      }
      setStatus('');
    } catch (e) {
      if (my === run) { setStatus(''); toast(e instanceof Error ? e.message : 'The trip could not be worked out.', { type: 'error' }); }
    }
  }

  const wxKey = (r: TripResult): string => r.days.map((d) => `${d.day.deviceId}:${d.day.date}:${d.steps.length}`).join('|');
  /**
   * Weather for the days of `r`: the phone's own live readings (app 0.3.0+) first, and a backfill (Open-Meteo history,
   * then airports) for the gaps between them. No gaps → no network call. The backfill comes from this page's memory at
   * once, else it is fetched and the view redrawn when it arrives.
   */
  async function startWeather(r: TripResult, my: number): Promise<void> {
    wxAbort?.abort();
    const key = wxKey(r);
    const live = r.days.flatMap((d) => d.day.weather ?? []);
    const steps = r.days.flatMap((d) => d.steps);
    const use = (backfill: WeatherField | null): void => {
      wxBackfill = live.length ? backfill?.source ?? null : null;
      wxField = combinedWeather(live, backfill);
      wxState = 'ready';
      wx = computeTripWeather(result ?? r, wxField, wxBackfill);
    };
    const had = fields.get(key);
    if (had) { use(had); return; }
    if (live.length && liveCovers(live, steps.map((s) => [s.lng, s.lat, s.t1] as const))) { use(null); return; }
    wx = null; wxField = null; wxState = 'loading';
    const ctl = (wxAbort = new AbortController());
    try {
      const field = await getWeather(steps, ctl.signal);
      if (my !== run) return;
      fields.set(key, field);
      use(field);
    } catch {
      if (ctl.signal.aborted || my !== run) return;
      if (live.length) {
        use(null);
        toast('The weather history could not be loaded. The phone\'s own readings are used where it has them.', { type: 'info' });
      } else {
        wxState = 'failed';
        toast('The weather could not be loaded. The trip is shown without it.', { type: 'error' });
      }
    }
    if (result) draw(result, lastPlaces);
  }

  /** Runs the fuel model once the weather is settled (loaded or failed); the view redraws when it is done. */
  function ensureModel(r: TripResult): void {
    if (wxState === 'loading') return;
    const key = `${wxKey(r)}|${wx ? wx.segs.length : 'none'}|${wxState}|${r.days.map((d) => d.day.points.length).join(',')}|${mass?.signature ?? ''}|${calibSignature(calib, priorProfile())}`;
    if (key === modelKey) return;
    modelKey = key;
    modelAbort?.abort();
    const ctl = (modelAbort = new AbortController());
    model = null; modelState = 'loading';
    const my = run;
    runTripModel(r, wx, modelDeps(), ctl.signal, mass?.at).then((m) => {
      if (ctl.signal.aborted || my !== run || !m) return;
      model = m; modelState = 'ready';
      saveIntervals(calib, m, r, priorProfile(), Date.now()); // the calibration collects every usable interval it models
      if (result) draw(result, lastPlaces);
    }, () => {
      if (ctl.signal.aborted || my !== run) return;
      modelState = 'failed'; modelKey = '';
      toast('The fuel model could not be run. The trip is shown without it.', { type: 'error' });
      if (result) draw(result, lastPlaces);
    });
  }

  function insights(r: TripResult, ready: boolean, fills: readonly Fillup[]): HTMLElement[] {
    if (!model || !ready || modelState !== 'ready') return [];
    const loads = loadsCache ?? [];
    const perLoad = loadInsights(model, r, fills, loads, costs.get());
    const entries: Record<string, MeasuredLoad | null> = {};
    for (const l of perLoad) entries[l.loadId] = l.fuel !== null && l.def !== null ? { fuelGal: l.gal, fuelUsd: l.fuel, defUsd: l.def, loadedMiles: l.loadedMiles } : null;
    (deps.measured ?? sharedMeasuredStore()).update(entries);
    return [
      renderWeeks(weekInsights(model, r, fills, loads, costs.get(), localDate(Date.now())), localDate(Date.now())),
      renderLoadCosts(perLoad, (id, usd) => { const c = costs.get(); const tolls = { ...c.tolls }; if (usd === null) delete tolls[id]; else tolls[id] = usd; costs.set({ ...c, tolls }); }),
      renderCostForm(costs.get(), (n) => { costs.set(n); }),
    ];
  }

  function draw(r: TripResult, loadPlaces: readonly LoadPlaces[]): void {
    result = r;
    lastPlaces = loadPlaces;
    const fills = deps.fillups.all();
    const loadNos = new Map(loadPlaces.map((l) => [l.loadId, l.loadNo]));
    const prior = priorProfile();
    mass = tripMass(r, loadsCache ?? [], loadPlaces, prior.massKg);
    const cv = viewFor(calib, prior);
    const cards = model && modelState === 'ready' ? attachCalibration(waterfalls(model, r, fills), cv.fit?.intervals ?? []) : [];
    const actions = { setEnabled: (on: boolean) => { calib.setEnabled(on); }, forget: () => { if (!forgetArmed) { forgetArmed = true; draw(r, lastPlaces); return; } forgetArmed = false; calib.clear(); toast('The saved calibration was forgotten.', { type: 'info' }); } };
    body.replaceChildren(...[
      renderStats(r.stats), renderWeather(wx, wxState, () => { void startWeather(r, run); draw(r, lastPlaces); }), renderTimeline(r, fills, loadNos, wx), renderNotes(r, loadNos),
      renderIntervals(withModelled(r.intervals, cards), fills, r.tz),
      renderModel(cards, modelState, { tz: r.tz, gradeGapShare: model?.gradeGapShare ?? 0, weatherMissing: wxState === 'failed', calibrated: fitInUse(cv, prior), retry: () => { modelKey = ''; ensureModel(r); draw(r, lastPlaces); } }),
      ...insights(r, cards.length > 0, fills),
      renderCalibration(cv, prior, actions, { forgetArmed, matchedLoads: mass.matchedLoads, hasSaved: Object.keys(calib.get().rows).length > 0 }),
      renderDetentions(r.links.detentions),
    ].filter((x): x is HTMLElement => x !== null));
    ensureModel(r);
  }

  async function refreshList(): Promise<void> {
    try {
      summaries = (await (await deps.store).list()).filter((s) => s.points > 0).slice(0, TRIP.ui.maxDaysListed);
    } catch {
      summaries = [];
      toast('The saved days could not be read.', { type: 'error' });
    }
    for (const k of [...selected]) if (!summaries.some((s) => s.key === k)) selected.delete(k);
    if (!selected.size && summaries[0]) selected.add(summaries[0].key); // the newest day to begin with
    renderPicker();
    await recompute();
  }

  costs.subscribe(() => { if (result) draw(result, lastPlaces); });
  calib.subscribe(() => { forgetArmed = false; if (result) draw(result, lastPlaces); });
  void deps.store.then((s) => s.subscribe(() => { void refreshList(); }));
  deps.fillups.subscribe(() => { if (selected.size && result) void recompute(); });
  void refreshList();

  return { el, refresh() { loadsCache = null; void refreshList(); } };
}
