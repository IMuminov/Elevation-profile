// The Days data (no DOM): the recorded days, which are picked, the analysis, links, weather, fuel model and calibration
// for the pick. The screens (daysList, dayScreen, fuelWentScreen…) draw from `get()` and redraw on `subscribe`.
// Reuses analyzeDay / linkTrip (pure); this file only fetches and keeps the state.
import { TRIP } from '../config';
import type { Fillup } from '../fuel/fillups';
import type { Place } from '../geocode/photon';
import type { Load } from '../loads/api';
import { sharedCostStore, type CostStore } from '../money/costs';
import { sharedMeasuredStore, type MeasuredLoad, type MeasuredStore } from '../money/measured';
import type { TruckProfile } from '../truck/physics/profile';
import { sharedSettings } from '../truck/state/sharedSettings';
import { profileFromSettings } from '../truck/state/truckSettings';
import { createRouteWorker } from '../truck/worker/createWorker';
import { TripModelClient } from '../truck/worker/tripModelClient';
import { toast } from '../ui/toast';
import type { WeatherField } from '../weather/field';
import { combinedWeather, liveCovers } from '../weather/live';
import { loadWeather } from '../weather/service';
import type { WeatherLookup } from '../weather/types';
import { calibSignature, effectiveProfile, fitInUse, saveIntervals, tripMass, viewFor, type TripMass } from './calibLink';
import { createCalibBackfill, createTriedStore } from './calibBackfill';
import type { CalibStore } from './calibStore';
import { sharedCalibStore } from './calibStore';
import { buildLoadPlaces, relevantLoads, type GeoCache } from './loadPlaces';
import type { LoadPlaces } from './loadLink';
import { loadInsights } from './insights';
import { attachCalibration, waterfalls, type Waterfall } from './modelTotals';
import { modelBasis, newSegmentCache, runTripModel, type TripModelRun } from './tripModel';
import { computeTrip, contextDates, mergedDay, prepareDay, type DayData, type TripResult } from './tripData';
import type { TripStore } from './tripStore';
import { computeTripWeather, type TripWeather } from './tripWeather';
import type { Step } from './steps';
import { demSampler, type ElevationSampler } from './trackGrade';
import { showDay } from './shown';
import type { DaySummary, RecordedDay } from './types';
import type { DayBrief } from './daySummary';
import { createDaySync } from './daySync';
import { createBotContext, type BotContextDeps } from './botContext';
import { fetchBotDay, fetchBotDays } from './botApi';
import { loadAuth } from '../loads/auth';
import type { ModelState } from './modelSection';
import type { KeyValueStorage } from '../truck/state/truckStore';
import { rememberRunMph } from '../fuel/runSpeed';

export interface TripControllerDeps {
  store: Promise<TripStore>;
  /** Refreshes saved days the bot has more of (daySync.ts); by default the bot, with the bot login (Money). */
  syncDays?(force?: boolean): Promise<number>;
  fillups: { all(): Fillup[]; subscribe(fn: () => void): () => void };
  /** The saved loads (empty when logged out). */
  loads(): Promise<Load[]>;
  search(q: string): Promise<Place[]>;
  showMap(): void;
  /** The weather for a track (Open-Meteo, then airports); injectable for tests. */
  weather?(steps: readonly Step[], signal?: AbortSignal): Promise<WeatherField>;
  /** The fuel model's elevation source, worker and truck profile; injectable for tests. */
  model?: { sampler?: ElevationSampler; client?: Pick<TripModelClient, 'run'>; profile?(): TruckProfile };
  calib?: CalibStore;
  /** The costs the owner types: loads' measured fuel is worked out with them. */
  costs?: CostStore;
  /** Where the measured fuel and DEF of each load are written for Loads and Finance. */
  measured?: MeasuredStore;
  /** The bot's days, read when a fill-up interval reaches into a day not saved here; by default the bot, with the bot login (Money). */
  botContext?: BotContextDeps;
  /** New fill-up intervals are modelled in the background (calibBackfill.ts); false turns it off (tests). */
  backfill?: false | { delayMs?: number; tried?: KeyValueStorage | null; client?: Pick<TripModelClient, 'run'> };
}

export type WxState = 'loading' | 'failed' | 'ready';

export interface TripState {
  summaries: readonly DaySummary[];
  /** Keys of the picked days. */
  selected: readonly string[];
  result: TripResult | null;
  loadNos: ReadonlyMap<string, string | null>;
  fills: readonly Fillup[];
  wx: TripWeather | null;
  wxState: WxState;
  modelState: ModelState;
  model: TripModelRun | null;
  /** The waterfalls: the picked days first, then one per usable fill-up interval. */
  cards: readonly Waterfall[];
  /** True when the model runs with the fitted profile. */
  calibrated: boolean;
  /** What is happening ("Reading the days…"), empty when idle. */
  status: string;
  /** Moving time and stop count of each listed day, once analysed. */
  briefs: ReadonlyMap<string, DayBrief>;
  /** The modelled waterfall of each day that was opened on its own. */
  dayCards: ReadonlyMap<string, Waterfall>;
}

export interface TripController {
  get(): TripState;
  subscribe(fn: () => void): () => void;
  select(keys: readonly string[]): void;
  /** Re-reads the list of days and the loads. */
  refresh(): void;
  /** Re-reads from the bot the saved days it has more of (at most every few minutes). */
  sync(): void;
  retryWeather(): void;
  retryModel(): void;
  /** Draws the picked days on the map and switches to it. */
  showOnMap(): void;
}

const sameDay = (a: DaySummary, b: DaySummary): boolean => a.date === b.date;

export function createTripController(deps: TripControllerDeps): TripController {
  const syncDays = deps.syncDays ?? createDaySync({
    list: async () => (await deps.store).list(),
    save: async (days) => (await deps.store).save(days),
    botDays: () => { const a = loadAuth(); return a ? fetchBotDays(a) : null; },
    botDay: (date, device) => { const a = loadAuth(); if (!a) throw new Error('Not logged in'); return fetchBotDay(a, date, { device }); },
  });
  const botCtx = createBotContext(deps.botContext ?? {
    botDays: () => { const a = loadAuth(); return a ? fetchBotDays(a) : null; },
    botDay: (date, device) => { const a = loadAuth(); if (!a) return Promise.reject(new Error('Not logged in')); return fetchBotDay(a, date, { device }); },
  });
  const botAnalysed = new Map<RecordedDay, DayData>();
  let summaries: DaySummary[] = [];
  const selected = new Set<string>();
  const analysed = new Map<string, DayData>(); // key + savedAt → analysed day
  const briefs = new Map<string, DayBrief>();
  const dayCards = new Map<string, Waterfall>();
  const geo: GeoCache = new Map();
  let result: TripResult | null = null;
  let wx: TripWeather | null = null;
  let wxState: WxState = 'loading';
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
  const costs = deps.costs ?? sharedCostStore();
  const priorProfile = (): TruckProfile => (deps.model?.profile ?? (() => profileFromSettings(sharedSettings().get()).profile))();
  const modelDeps = () => ({
    sampler: deps.model?.sampler ?? demSampler,
    client: deps.model?.client ?? (modelClient ??= new TripModelClient(createRouteWorker)),
    profile: () => effectiveProfile(calib, priorProfile()),
    priorProfile,
    cache: modelCache,
  });
  let mass: TripMass | null = null;
  let status = '';
  let lastPlaces: readonly LoadPlaces[] = [];
  let loadsCache: Load[] | null = null;
  let geoLock: Promise<unknown> = Promise.resolve(); // lookups run one run at a time, so a second run finds them cached
  const subs = new Set<() => void>();
  let state: TripState | null = null;
  let notifyQueued = false;

  const fills = (): readonly Fillup[] => deps.fillups.all();
  function build(): TripState {
    const loadNos = new Map(lastPlaces.map((l) => [l.loadId, l.loadNo]));
    const prior = priorProfile();
    const cv = viewFor(calib, prior);
    const cards = result && model && modelState === 'ready' ? attachCalibration(waterfalls(model, result, fills()), cv.fit?.intervals ?? []) : [];
    return { summaries, selected: [...selected], result, loadNos, fills: fills(), wx, wxState, modelState, model, cards, calibrated: fitInUse(cv, prior), status, briefs, dayCards };
  }
  const notify = (): void => {
    state = null;
    for (const fn of [...subs]) fn();
  };
  /** Several changes in one tick draw once. */
  const notifyLater = (): void => {
    state = null;
    if (notifyQueued) return;
    notifyQueued = true;
    queueMicrotask(() => { notifyQueued = false; for (const fn of [...subs]) fn(); });
  };
  const setStatus = (t: string): void => { status = t; notifyLater(); };

  async function dayData(s: DaySummary): Promise<DayData | null> {
    const k = `${s.key}:${s.savedAt}`;
    const had = analysed.get(k);
    if (had) return had;
    const day = await (await deps.store).get(s.deviceId, s.date);
    if (!day) return null;
    await new Promise<void>((r) => setTimeout(r)); // let the status text paint before the analysis
    const d = prepareDay(day);
    analysed.set(k, d);
    briefs.set(s.key, { movingS: d.analysis.report.movingS, stops: d.analysis.stops.length });
    return d;
  }

  /** The listed days' brief lines (driving time, stops), one day at a time so the page stays responsive. */
  let briefRun = 0;
  async function analyseListed(): Promise<void> {
    const my = ++briefRun;
    for (const s of summaries) {
      if (my !== briefRun) return;
      if (briefs.has(s.key) && analysed.has(`${s.key}:${s.savedAt}`)) continue;
      try { if (await dayData(s)) notifyLater(); } catch { /* the row just keeps its distance only */ }
      await new Promise<void>((r) => setTimeout(r, 0));
    }
  }

  /**
   * The other saved days the picked days' fill-up intervals span (one copy of a date, the fuller one): their track counts
   * for the intervals' coverage and GPS miles. A day that cannot be read is left out (the interval then shows less track).
   */
  async function contextFor(days: readonly DayData[]): Promise<{ saved: DayData[]; missing: string[] }> {
    const dates = contextDates(computeTrip({ days, fillups: fills(), loads: [] }));
    const saved: DayData[] = [], missing: string[] = [];
    for (const date of dates) {
      const s = summaries.filter((x) => x.date === date).sort((a, b) => b.points - a.points)[0];
      let d: DayData | null = null;
      if (s) { try { d = await dayData(s); } catch { /* read from the bot instead */ } }
      if (d) saved.push(d); else missing.push(date);
    }
    return { saved, missing };
  }

  /** The `missing` dates from the bot (only when a fill-up interval of `r` still lacks track), analysed once per copy. */
  async function botContextFor(r: TripResult, missing: readonly string[]): Promise<DayData[]> {
    if (!missing.length || !r.intervals.some((i) => i.coverage < TRIP.link.minCoverage)) return [];
    const got = await botCtx.days(missing, r.days[0]?.day.deviceId ?? null);
    return got.map((day) => { let d = botAnalysed.get(day); if (!d) { d = prepareDay(day); botAnalysed.set(day, d); } return d; });
  }

  const places = async (r: TripResult, quiet = false): Promise<LoadPlaces[]> => {
    if (!r.range) return [];
    try { loadsCache ??= await deps.loads(); } catch { loadsCache = []; }
    const near = relevantLoads(loadsCache, r.range[0], r.range[1]);
    if (!near.length) return [];
    const p = geoLock.then(() => buildLoadPlaces(near, deps.search, geo));
    geoLock = p.catch(() => undefined);
    const out = await p;
    if (out.failed && !quiet) toast('Some load addresses could not be looked up, so those loads are not matched to stops. Try again later.', { type: 'error' });
    return out.places;
  };

  async function recompute(): Promise<void> {
    const my = ++run;
    const chosen = summaries.filter((s) => selected.has(s.key));
    if (!chosen.length) { result = null; lastPlaces = []; status = ''; notify(); return; }
    setStatus('Reading the days…');
    try {
      const days: DayData[] = [];
      for (const s of chosen) { const d = await dayData(s); if (d) days.push(d); }
      if (my !== run) return;
      if (!days.length) { toast('Those days are not saved on this device any more.', { type: 'error' }); result = null; status = ''; notify(); return; }
      const ctx = await contextFor(days);
      let context = ctx.saved;
      if (my !== run) return;
      const first = computeTrip({ days, fillups: fills(), loads: [], context });
      rememberRunMph(first.intervals, typeof localStorage === 'undefined' ? null : localStorage);
      void startWeather(first, my); // memory hit: ready before the first draw; else it redraws when it arrives
      draw(first, []);
      if (my !== run) return;
      setStatus('Matching loads…');
      const found = await places(first);
      if (my !== run) return;
      if (ctx.missing.length) {
        setStatus('Reading the days around it from the bot…');
        const fromBot = await botContextFor(first, ctx.missing);
        if (my !== run) return;
        if (fromBot.length) context = [...context, ...fromBot];
      }
      if (found.length || context !== ctx.saved) {
        const second = computeTrip({ days, fillups: fills(), loads: found, context });
        if (wxField) wx = computeTripWeather(second, wxField, wxBackfill);
        draw(second, found);
      }
      status = '';
      notify();
    } catch (e) {
      if (my === run) { status = ''; notify(); toast(e instanceof Error ? e.message : 'The trip could not be worked out.', { type: 'error' }); }
    }
  }

  /** The weather of `r` without touching the view (the background calibration): live readings, then a backfill. */
  async function quietWeather(r: TripResult, signal: AbortSignal): Promise<TripWeather | null> {
    const live = r.days.flatMap((d) => d.day.weather ?? []);
    const steps = r.days.flatMap((d) => d.steps);
    let backfill = fields.get(wxKey(r)) ?? null;
    if (!backfill && !(live.length && liveCovers(live, steps.map((s) => [s.lng, s.lat, s.t1] as const)))) {
      try { backfill = await getWeather(steps, signal); fields.set(wxKey(r), backfill); } catch { if (!live.length) return null; }
    }
    return computeTripWeather(r, combinedWeather(live, backfill), live.length ? backfill?.source ?? null : null);
  }

  /** One fill-up interval's days through the Days view's pipeline, off screen; the usable rows are saved. */
  async function modelForCalibration(chosen: readonly DaySummary[], signal: AbortSignal, client: Pick<TripModelClient, 'run'>): Promise<void> {
    const days: DayData[] = [];
    for (const s of chosen) { const d = await dayData(s); if (!d) return; days.push(d); }
    const first = computeTrip({ days, fillups: fills(), loads: [] });
    if (!first.intervals.some((i) => i.usable)) return; // the fill-up check already rules it out: nothing to model
    const found = await places(first, true);
    const r = found.length ? computeTrip({ days, fillups: fills(), loads: found }) : first;
    const wxr = await quietWeather(r, signal);
    if (signal.aborted) return;
    const m = await runTripModel(r, wxr, { ...modelDeps(), client }, signal, tripMass(r, loadsCache ?? [], found, priorProfile().massKg).at);
    if (m && !signal.aborted) saveIntervals(calib, m, r, priorProfile(), Date.now());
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

  /** Tells Loads and Finance what each delivered load's fuel measured (they read it without running the model). */
  function writeMeasured(r: TripResult, cards: readonly Waterfall[]): void {
    if (!model || !cards.length) return;
    const perLoad = loadInsights(model, r, fills(), loadsCache ?? [], costs.get());
    const entries: Record<string, MeasuredLoad | null> = {};
    for (const l of perLoad) entries[l.loadId] = l.fuel !== null && l.def !== null ? { fuelGal: l.gal, fuelUsd: l.fuel, defUsd: l.def, loadedMiles: l.loadedMiles, measuredShare: l.measuredShare } : null;
    (deps.measured ?? sharedMeasuredStore()).update(entries);
  }

  function draw(r: TripResult, loadPlaces: readonly LoadPlaces[]): void {
    result = r;
    lastPlaces = loadPlaces;
    mass = tripMass(r, loadsCache ?? [], loadPlaces, priorProfile().massKg);
    state = null;
    const cards = get().cards;
    writeMeasured(r, cards);
    const only = selected.size === 1 ? [...selected][0]! : null;
    if (only && cards[0]) dayCards.set(only, cards[0]);
    ensureModel(r);
    notify();
  }

  const get = (): TripState => (state ??= build());

  async function refreshList(): Promise<void> {
    try {
      summaries = (await (await deps.store).list()).filter((s) => s.points > 0).slice(0, TRIP.ui.maxDaysListed);
    } catch {
      summaries = [];
      toast('The saved days could not be read.', { type: 'error' });
    }
    for (const k of [...selected]) if (!summaries.some((s) => s.key === k)) selected.delete(k);
    if (!selected.size && summaries[0]) selected.add(summaries[0].key); // the newest day to begin with
    notify();
    void analyseListed();
    await recompute();
  }

  calib.subscribe(() => { if (result) draw(result, lastPlaces); });
  costs.subscribe(() => { if (result) draw(result, lastPlaces); });
  void deps.store.then((s) => s.subscribe(() => { void refreshList(); }));
  deps.fillups.subscribe(() => { if (selected.size && result) void recompute(); });
  void refreshList();
  void syncDays();

  if (deps.backfill !== false) {
    const o = deps.backfill ?? {};
    let client: Pick<TripModelClient, 'run'> | null = o.client ?? deps.model?.client ?? null;
    const backfill = createCalibBackfill({
      days: async () => (await deps.store).list(),
      fillups: () => deps.fillups.all(),
      rows: () => calib.get().rows,
      basis: () => modelBasis(priorProfile()),
      tried: createTriedStore(o.tried !== undefined ? o.tried : typeof localStorage === 'undefined' ? null : localStorage),
      // its own worker: a run here must not cancel the one the Days view is drawing
      model: (days, signal) => modelForCalibration(days, signal, (client ??= new TripModelClient(createRouteWorker))),
      ...(o.delayMs !== undefined ? { delayMs: o.delayMs } : {}),
    });
    deps.fillups.subscribe(backfill.poke);
    void deps.store.then((s) => s.subscribe(backfill.poke));
    calib.subscribe(backfill.poke);
  }

  return {
    get,
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    select(keys) {
      const next = new Set<string>();
      for (const k of keys) { // one copy of a date
        const s = summaries.find((x) => x.key === k);
        if (s && ![...next].some((o) => summaries.find((y) => y.key === o && sameDay(y, s)))) next.add(k);
      }
      if (next.size === selected.size && [...next].every((k) => selected.has(k))) return;
      selected.clear();
      for (const k of next) selected.add(k);
      state = null;
      void recompute();
    },
    refresh() { loadsCache = null; botCtx.reset(); botAnalysed.clear(); void refreshList(); void syncDays(); },
    sync() { void syncDays(); },
    retryWeather() { if (result) { void startWeather(result, run); draw(result, lastPlaces); } },
    retryModel() { modelKey = ''; if (result) { ensureModel(result); draw(result, lastPlaces); } },
    showOnMap() {
      const merged = mergedDay((result?.days ?? []).map((d) => d.day));
      if (!merged?.points.length) { toast('The selected days have no GPS fixes to draw.', { type: 'info' }); return; }
      showDay(merged);
      deps.showMap();
    },
  };
}
