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

export interface TripsViewDeps {
  store: Promise<TripStore>;
  fillups: { all(): Fillup[]; subscribe(fn: () => void): () => void };
  /** The saved loads (empty when logged out). */
  loads(): Promise<Load[]>;
  search(q: string): Promise<Place[]>;
  showMap(): void;
  /** Switch to the Recorded view (import days there). */
  openRecorded(): void;
}
export interface TripsView { el: HTMLElement; refresh(): void }

const sameDay = (a: DaySummary, b: DaySummary): boolean => a.date === b.date;

export function createTripsView(deps: TripsViewDeps): TripsView {
  let summaries: DaySummary[] = [];
  const selected = new Set<string>();
  const analysed = new Map<string, DayData>(); // key + savedAt → analysed day
  const geo: GeoCache = new Map();
  let result: TripResult | null = null;
  let run = 0;

  const status = h('p', { class: 'tr-status', role: 'status', 'aria-live': 'polite' });
  const picker = h('div', { class: 'tr-days', role: 'group', 'aria-label': 'Days to show' });
  const mapBtn = h('button', { type: 'button', class: 'fin-btn fin-primary' }, 'Show track on map');
  const allBtn = h('button', { type: 'button', class: 'fin-btn' }, 'All days');
  const goRecorded = h('button', { type: 'button', class: 'fin-btn' }, 'Open Recorded');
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
      draw(first, loadPlaces);
      if (my !== run) return;
      setStatus('Matching loads…');
      loadPlaces = await places(first);
      if (my !== run) return;
      if (loadPlaces.length) draw(computeTrip({ days, fillups: deps.fillups.all(), loads: loadPlaces }), loadPlaces);
      setStatus('');
    } catch (e) {
      if (my === run) { setStatus(''); toast(e instanceof Error ? e.message : 'The trip could not be worked out.', { type: 'error' }); }
    }
  }

  function draw(r: TripResult, loadPlaces: readonly LoadPlaces[]): void {
    result = r;
    const fills = deps.fillups.all();
    const loadNos = new Map(loadPlaces.map((l) => [l.loadId, l.loadNo]));
    body.replaceChildren(...[
      renderStats(r.stats), renderTimeline(r, fills, loadNos), renderNotes(r, loadNos),
      renderIntervals(r.intervals, fills, r.tz), renderDetentions(r.links.detentions),
    ].filter((x): x is HTMLElement => x !== null));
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

  void deps.store.then((s) => s.subscribe(() => { void refreshList(); }));
  deps.fillups.subscribe(() => { if (selected.size && result) void recompute(); });
  void refreshList();

  return { el, refresh() { loadsCache = null; void refreshList(); } };
}
