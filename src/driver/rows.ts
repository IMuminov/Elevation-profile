// One row per eligible trip and per stretch between loads: everything the habits are learned from. Pure.
import { DRIVER, WORK } from '../config';
import { habitDays } from '../habits/days';
import type { StateShape } from '../live/stateLines';
import { exactPinOf } from '../loads/pin';
import type { Load } from '../loads/api';
import type { TruckStop } from '../stops/truckStops';
import type { Stop } from '../trip/types';
import type { LngLat } from '../types';
import { M_PER_MI } from '../util/units';
import { factsByDate, holesOf, type DayFacts } from '../work/dayFacts';
import { enrichKey, type EnrichRecord } from '../work/enrich';
import { zoneOfFacts } from '../work/trackTrip';
import { dateIn } from '../work/clock';
import type { Trip, WorkModel } from '../work/types';
import { eligibility } from './eligible';
import { facilityOf } from './facility';
import { quickStops, samplesBetween } from './halts';
import { weatherBin } from './idle';
import { paceWindows } from './pace';
import { placeStop, type PlaceContext } from './places';
import { restLog } from './rests';
import { rowSpeed } from './rowSpeed';
import type { Row, Skipped, WeatherBin } from './types';

export interface RowsInput {
  model: Pick<WorkModel, 'trips' | 'gaps' | 'track' | 'profiles' | 'seen'>;
  /** The day facts the model was built from (times not in the truck already cut out). */ facts: readonly DayFacts[];
  enrich: Readonly<Record<string, EnrichRecord>>;
  truckStops: readonly TruckStop[];
  states?: StateShape[] | null;
  isUrban?: (p: LngLat) => boolean;
  /** Learn from trips that ended at or after this (null: everything). */ learnFromTs?: number | null;
  now: number;
}

const pinsOf = (load: Load | undefined, role: 'shipper' | 'receiver'): { at: LngLat; role: 'shipper' | 'receiver' }[] => {
  const at = load ? exactPinOf(role === 'shipper' ? load.pickup : load.delivery)?.at : undefined;
  return at ? [{ at, role }] : [];
};

interface Span {
  kind: 'trip' | 'gap'; id: string; loadId: string | null; trip: Trip | null;
  startTs: number; endTs: number; legStartTs: number; legEndTs: number;
  pins: { at: LngLat; role: 'shipper' | 'receiver' }[]; stops: Stop[]; weather: WeatherBin;
}

function spansOf(i: RowsInput): { spans: Span[]; skipped: Skipped[] } {
  const spans: Span[] = [], skipped: Skipped[] = [];
  const byId = new Map(i.model.trips.map((t) => [t.id, t]));
  for (const t of i.model.trips) {
    const e = eligibility(t, i.learnFromTs ?? null);
    if (!e.ok) { if (t.status === 'closed') skipped.push({ loadId: t.id, reason: e.reason }); continue; }
    spans.push({
      kind: 'trip', id: `trip:${t.id}`, loadId: t.id, trip: t, startTs: t.startTs ?? e.leftTs, endTs: t.endTs ?? e.arrivedTs,
      legStartTs: e.leftTs, legEndTs: e.arrivedTs, pins: [...pinsOf(t.load, 'shipper'), ...pinsOf(t.load, 'receiver')], stops: t.stops,
      weather: weatherBin(t.weather?.tempMeanC),
    });
  }
  for (const g of i.model.gaps) {
    if (g.endTs === null || !(g.endTs > g.startTs) || (i.learnFromTs != null && g.endTs < i.learnFromTs)) continue;
    spans.push({
      kind: 'gap', id: `gap:${g.id}`, loadId: g.toTripId, trip: null, startTs: g.startTs, endTs: g.endTs, legStartTs: g.startTs, legEndTs: g.endTs,
      pins: [...pinsOf(byId.get(g.fromTripId)?.load, 'receiver'), ...pinsOf(g.toTripId ? byId.get(g.toTripId)?.load : undefined, 'shipper')],
      stops: g.stops, weather: weatherBin(g.toTripId ? i.enrich[enrichKey('gap', g.toTripId)]?.weather?.tempMeanC : null),
    });
  }
  return { spans: spans.sort((a, b) => a.startTs - b.startTs), skipped };
}

export function buildRows(i: RowsInput): { rows: Row[]; skipped: Skipped[] } {
  const { spans, skipped } = spansOf(i);
  const track = i.model.track;
  if (!track?.samples.length) return { rows: [], skipped };
  const samples = track.samples, holes = holesOf(samples);
  const days = factsByDate(i.facts);
  const zone = zoneOfFacts(days);
  const zoneAt = (ts: number): string => zone(dateIn(ts, WORK.weekZone));
  const raw = new Map(days.flatMap((d) => d.stops).map((s) => [s.startTs, s]));
  const coarse = days.filter((d) => d.samples.some((s) => s.t1 - s.t0 > DRIVER.coarseSampleS * 1000))
    .map((d) => [d.samples[0]!.t0, d.samples[d.samples.length - 1]!.t1] as const);
  const stays = habitDays(i.facts, i.now).stays;
  const log = restLog(stays, samples, holes, zoneAt);
  const listed = i.truckStops.map((s) => ({ at: s.lngLat, radiusM: DRIVER.truckStopNameM }));

  const rows: Row[] = [];
  for (const s of spans) {
    const leg = samplesBetween(samples, s.legStartTs, s.legEndTs);
    if (!leg.length && !s.stops.length) continue;
    const fine = !coarse.some(([a, b]) => b > s.legStartTs && a < s.legEndTs);
    const near = [...s.pins.map((p) => ({ at: p.at, radiusM: WORK.atPin.stayRadiusM })), ...listed];
    const quick = fine ? quickStops(samples, s.stops, s.legStartTs, s.legEndTs, near) : [];
    const ctx: PlaceContext = { pins: s.pins, quick, truckStops: i.truckStops, weather: s.weather, raw };
    const profile = s.trip ? i.model.profiles[s.trip.id] ?? null : null;
    const { daySeconds, nightSeconds, ...speed } = rowSpeed({
      samples: leg, segments: track.segments, profile, states: i.states ?? null,
      context: { pins: s.pins.map((p) => p.at), ...(i.isUrban ? { isUrban: i.isUrban } : {}) },
    });
    const leaves = stays.filter((x) => (x.endTs - x.startTs) / 1000 >= DRIVER.paceStopS && x.endTs > s.legStartTs && x.endTs < s.legEndTs).map((x) => x.endTs);
    const gps = s.trip?.miles.gps;
    rows.push({
      kind: s.kind, id: s.id, loadId: s.loadId, startTs: s.startTs, endTs: s.endTs, legStartTs: s.legStartTs, legEndTs: s.legEndTs,
      tz: zoneAt(s.startTs), band: null, // set by buildDriver once the labels are known
      heavy: s.trip ? s.trip.weight.grossLb.v > DRIVER.heavyGrossLb : null,
      recordedM: gps === null || gps === undefined ? null : gps * M_PER_MI,
      drivingS: speed.all.movingS, daySeconds, nightSeconds, fine,
      stops: s.stops.map((x) => placeStop(x, ctx)), quickStops: quick,
      facility: s.trip ? facilityOf(s.trip, i.model.seen?.get(s.trip.id), samples) : [],
      speed,
      pace: paceWindows({ samples: leg, holes, leaves, startTs: s.legStartTs, endTs: s.legEndTs }),
      // a rest at the shipper or receiver is not a rest on the road
      rests: log.rests.filter((r) => r.startTs >= s.legStartTs && r.startTs < s.legEndTs),
      restFreeMaxS: log.restFreeMaxUpTo(s.endTs),
    });
  }
  return { rows, skipped };
}
