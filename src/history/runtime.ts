import type { Fillup } from '../fuel/fillups';
import { fillupIntervals } from '../trip/intervals';
import { hashOf } from '../truck/simulation/simulationCache';
import { stepsOf, type DayFacts } from '../work/dayFacts';
import { zoneOfFacts } from '../work/trackTrip';
import type { WorkModel } from '../work/types';
import { scoreInterval } from './alignment';
import { publishHistory } from './context';
import { lockDeparture, sharedDepartureDb } from './departureStore';
import { deriveHistory } from './derive';
import { historyIndex } from './indexDb';
import { historyScope, preferences, savePreferences } from './scope';
import type { HistoryTrip } from './types';
import type { DepartureForecast } from './departure';
import { HISTORY } from '../config';

let schedule = () => {};
let force = false;
export function rebuildHistory() {
  force = true;
  schedule();
}

export function startHistory(
  work: { get(): WorkModel; subscribe(fn: () => void): unknown },
  days: () => readonly DayFacts[],
  fills: () => readonly Fillup[],
  records: () => Readonly<Record<string, import('../work/enrich').EnrichRecord>>,
) {
  let storage: ReturnType<typeof historyIndex> | undefined;
  let cachedScope: string | null = null;
  let cachedTrips: HistoryTrip[] = [];
  const locked = new Map<string, DepartureForecast>();
  let pending = false,
    busy = false;
  async function update() {
    const p = preferences(),
      scope = historyScope(p),
      model = work.get(),
      now = Date.now();
    if (!scope) return publishHistory({ scope, trips: [], scores: [], engine: model.engine });
    const [index, db] = await Promise.all([(storage ??= historyIndex()), sharedDepartureDb()]);
    if (cachedScope !== scope) {
      cachedTrips = await index.read(scope);
      cachedScope = scope;
      locked.clear();
    }
    const prior = cachedTrips,
      facts = days();
    const old = new Map(prior.map((t) => [t.id, t]));
    const originals = new Map<string, DepartureForecast>();
    let changed = false;
    const assigned = model.trips.filter((t) => {
      if (t.status === 'booked') return false;
      if (!Object.hasOwn(p.assignments, t.id)) {
        p.assignments[t.id] = scope;
        changed = true;
      }
      return p.assignments[t.id] === scope;
    });
    if (historyScope() !== scope) return;
    if (changed) savePreferences(p);
    for (const t of assigned) {
      if (!t.pickup.depart || t.pickup.depart.ts > now) continue;
      const f = locked.get(t.id) ?? (await lockDeparture(db, scope, t.id, t.pickup.depart));
      if (f) {
        originals.set(t.id, f);
        locked.set(t.id, f);
      }
    }
    const enriched = records();
    const recorded = (id: string) => enriched['trip:' + id]?.parts?.total ?? null;
    const slices = Object.values(enriched)
      .filter((x) => p.assignments[x.loadId] === scope)
      .flatMap((x) => x.slices.map((s) => ({ ...s, fp: x.fp })))
      .sort((a, b) => a.fromTs - b.fromTs);
    const resetAt = p.resetAt?.[scope] ?? 0;
    const scores = fillupIntervals(fills(), stepsOf(model.track?.samples ?? []), zoneOfFacts(facts))
      .filter((i) => i.toTs <= now && i.fromTs >= resetAt)
      .map((i) => {
        const relevant = slices.filter((s) => s.fromTs < i.toTs && s.toTs > i.fromTs);
        const score = scoreInterval(i, model, originals);
        const revision = hashOf([i.fromTs, i.toTs, i.gallonsMeasured, i.milesOdometer, relevant, score]);
        return { ...score, revision, replayGal: replayGallons(relevant, i.fromTs, i.toTs) };
      });
    const trips: HistoryTrip[] = [];
    const rebuild = force;
    force = false;
    const revisions = facts.map((d) => ({
      from: d.samples[0]?.t0,
      to: d.samples.at(-1)?.t1,
      key: [d.deviceId, d.date, d.madeAt, d.rows],
    }));
    for (const t of assigned) {
      if (
        t.status !== 'closed' ||
        t.startTs === null ||
        t.endTs === null ||
        t.endTs >= now ||
        t.startTs < resetAt
      )
        continue;
      const gap = model.gaps.find((g) => g.toTripId === t.id);
      const before = gap && {
        id: gap.id,
        miles: gap.emptyMiles?.v ?? null,
        pieces: gap.pieces.map((x) => x.time),
      };
      const stops = [...t.stops, ...(gap?.stops ?? [])];
      const revisionKey = hashOf([
        HISTORY.modelVersion,
        t.phases,
        t.weight,
        t.terrain,
        t.weather,
        t.notes,
        recorded(t.id),
        before,
        stops,
        revisions.filter(
          (d) => d.from !== undefined && d.to !== undefined && d.from < t.endTs! && d.to > t.startTs!,
        ),
      ]);
      const cached = old.get(t.id);
      if (!rebuild && cached?.revisionKey === revisionKey) {
        trips.push(cached);
        continue;
      }
      const row = deriveHistory({ ...model, trips: [t] }, p.vehicle, p.trailer, now, recorded)[0];
      if (!row) continue;
      const facilities = stops
        .filter((s) => ['pickup', 'delivery', 'fuel'].includes(s.kind) && s.endTs > s.startTs)
        .map((s) => ({
          key: [s.kind, s.lng.toFixed(3), s.lat.toFixed(3)].join('/'),
          label: s.placeLabel || s.kind,
          seconds: (s.endTs - s.startTs) / 1000,
        }));
      trips.push({
        ...row,
        revisionKey,
        sourceRevision: hashOf([revisionKey, row.sourceRevision]),
        facilities,
        gap: before,
        loadedTime: t.phases.find((x) => x.kind === 'loaded')?.time,
      });
    }
    if (scope !== historyScope() || pending) return;
    await index.update(scope, prior, trips, scores);
    cachedTrips = trips;
    if (scope === historyScope()) publishHistory({ scope, trips, scores, engine: model.engine });
  }
  schedule = () => {
    pending = true;
    if (busy) return;
    busy = true;
    void (async () => {
      try {
        while (pending) {
          pending = false;
          await update();
        }
      } catch {
        storage = undefined;
        cachedScope = null;
        publishHistory({
          scope: historyScope(),
          trips: [],
          scores: [],
          engine: work.get().engine,
          error: 'History storage unavailable',
        });
      } finally {
        busy = false;
      }
    })();
  };
  work.subscribe(schedule);
  schedule();
}

// Enrichment is already split at pump timestamps. Never prorate allocated trip data into replay.
export function replayGallons(
  rows: readonly { fromTs: number; toTs: number; gal: number }[],
  start: number,
  end: number,
) {
  let cursor = start,
    gal = 0;
  for (const row of rows) {
    if (
      row.fromTs !== cursor ||
      row.toTs <= cursor ||
      row.toTs > end ||
      !Number.isFinite(row.gal) ||
      row.gal < 0
    )
      return null;
    cursor = row.toTs;
    gal += row.gal;
  }
  return cursor === end && end > start ? gal : null;
}
