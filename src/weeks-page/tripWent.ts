// The Trip screen's last two answers (design C, owner 2026-12-20): How long did it take? (the trip's hours split into
// the shipper, driving, rest, fuel stops, the rest of the road and the receiver) and How did it go? (arrival against the
// appointment, mileage against the usual, the wait at the shipper, the driving, the road and the weather; one word
// over them). Pure.
import { WORK } from '../config';
import { stopInstant } from '../loads/time';
import { formatTemp, M_PER_FT } from '../util/units';
import type { Phase, PhaseKind, Trip } from '../work/types';
import { terrainProblem } from '../work/terrainOf';
import { median, peersOf } from './tripAnswers';
import { hoursText } from './words';

const H = 3_600_000;
const phaseOf = (t: Trip, k: PhaseKind): Phase | undefined => t.phases.find((p) => p.kind === k);
const lengthH = (p: Phase | undefined, now: number): number => (p ? Math.max(0, (Math.min(p.endTs ?? now, now) - p.startTs) / H) : 0);

export type TimePartId = 'pickup' | 'driving' | 'rest' | 'fuel' | 'other' | 'road' | 'delivery';
export interface TimePart { id: TimePartId; label: string; hours: number; value: string }
export interface TimeAnswer {
  caption: string; value: string; sub: string;
  /** In the bar's order; a part of no length is left out. */ parts: TimePart[];
  /** "Engine idling 1 h 5 min of it", when the recording knows. */ idle: string | null;
  recorded: boolean;
}

/** Hours of the trip's stops of a kind inside the loaded phase. */
function stopHours(t: Trip, kind: 'rest' | 'fuel', loaded: Phase, now: number): number {
  const a = loaded.startTs, b = Math.min(loaded.endTs ?? now, now);
  return t.stops.filter((s) => s.kind === kind).reduce((sum, s) => sum + Math.max(0, Math.min(s.endTs, b) - Math.max(s.startTs, a)) / H, 0);
}

export function timeAnswer(t: Trip, now: number): TimeAnswer {
  const closed = t.status === 'closed';
  const caption = closed ? 'How long did it take?' : 'How long so far?';
  const pick = phaseOf(t, 'pickup'), loaded = phaseOf(t, 'loaded'), drop = phaseOf(t, 'delivery');
  const total = lengthH(pick, now) + lengthH(loaded, now) + lengthH(drop, now);
  const part = (id: TimePartId, label: string, hours: number): TimePart => ({ id, label, hours, value: hoursText(hours) });
  const recorded = !!loaded && loaded.time.movingS !== null;
  const road: TimePart[] = [];
  if (loaded && recorded) {
    const len = lengthH(loaded, now), driving = (loaded.time.movingS ?? 0) / 3600;
    const rest = stopHours(t, 'rest', loaded, now), fuel = stopHours(t, 'fuel', loaded, now);
    road.push(part('driving', 'Driving', driving), part('rest', 'Rest', rest), part('fuel', 'Fuel stops', fuel), part('other', 'Other stops', Math.max(0, len - driving - rest - fuel)));
  } else if (loaded) road.push(part('road', 'On the road', lengthH(loaded, now)));
  const parts = [part('pickup', 'Shipper', lengthH(pick, now)), ...road, part('delivery', 'Receiver', lengthH(drop, now))]
    .filter((p) => p.hours >= 1 / 60 || p.id === 'driving');
  const idleS = t.phases.reduce<number | null>((s, p) => (p.time.idleS === null ? s : (s ?? 0) + p.time.idleS), null);
  return {
    caption, value: total > 0 ? hoursText(total) : '—', sub: total > 0 ? (closed ? 'shipper to receiver' : 'since the shipper') : 'not started yet',
    parts: total > 0 ? parts : [], idle: idleS !== null && idleS >= 60 ? `Engine idling ${hoursText(idleS / 3600)} of it` : null, recorded,
  };
}

export type Tone = 'good' | 'warn' | 'info' | 'none';
export interface WentBox { id: 'arrival' | 'mileage' | 'pickup' | 'driving' | 'road'; label: string; text: string; tone: Tone }
export interface WentAnswer { caption: string; /** null: nothing could be judged (`sub` says so). */ word: string | null; sub: string; boxes: WentBox[] }

/** Arrival at the receiver against the delivery appointment. */
export function arrivalBox(t: Trip): WentBox {
  const box = (text: string, tone: Tone): WentBox => ({ id: 'arrival', label: 'On time', text, tone });
  const a = t.delivery.arrive, appt = stopInstant(t.load.delivery, 'start');
  if (t.status !== 'closed' && t.status !== 'at-delivery') return box('not there yet', 'none');
  if (!a) return box('— not known', 'none');
  if (appt === null) return box('— no appointment', 'none');
  if (a.src === 'board' || a.src === 'statement') return box('— no arrival time recorded', 'none');
  const min = Math.round((a.ts - appt) / 60_000);
  if (min > WORK.ui.lateGraceMin) return { ...box(`${hoursText(min / 60)} late`, 'warn'), label: 'Late' };
  return box(min < 0 ? `${hoursText(-min / 60)} early` : 'Right on time', 'good');
}

export function mileageBox(t: Trip, trips: readonly Trip[]): WentBox {
  const box = (text: string, tone: Tone): WentBox => ({ id: 'mileage', label: 'Mileage', text, tone });
  const mpg = t.fuel.mpg;
  if (mpg === null) return box('— not known yet', 'none');
  const usual = median(peersOf(trips, t).map((x) => x.fuel.mpg).filter((v): v is number => v !== null));
  const n = peersOf(trips, t).filter((x) => x.fuel.mpg !== null).length;
  if (usual === null || n < WORK.ui.usualMin) return box(`${mpg.toFixed(1)} mpg`, 'info');
  return box(`${mpg.toFixed(1)} vs usual ${usual.toFixed(1)}`, mpg >= usual - 0.05 ? 'good' : 'warn');
}

export function pickupBox(t: Trip, now: number): WentBox {
  const box = (text: string, tone: Tone): WentBox => ({ id: 'pickup', label: 'Pickup', text, tone });
  const a = t.pickup.arrive, d = t.pickup.depart;
  const seen = (x: typeof a): boolean => !!x && x.src !== 'board' && x.src !== 'statement';
  if (!seen(a)) return box('— no arrival time recorded', 'none');
  const hours = lengthH(phaseOf(t, 'pickup'), now);
  if (!d && t.status === 'at-pickup') return box(`${hoursText(hours)} so far`, hours >= WORK.ui.slowSiteH ? 'warn' : 'info');
  return box(hours >= WORK.ui.slowSiteH ? `${hoursText(hours)} wait` : `${hoursText(hours)} at the shipper`, hours >= WORK.ui.slowSiteH ? 'warn' : 'good');
}

export function drivingBox(t: Trip): WentBox {
  const box = (text: string, tone: Tone): WentBox => ({ id: 'driving', label: 'Driving', text, tone });
  const d = t.driving;
  if (!d) return box('— no recording', 'none');
  const text = d.harsh === 0 ? 'No hard brakes or turns' : `${d.harsh} hard ${d.harsh === 1 ? 'brake or turn' : 'brakes or turns'}`;
  return box(text, d.harsh <= WORK.ui.harshOk ? 'good' : 'warn');
}

/** The road and the weather in one line: "9,800 ft climb · 2 h rain · down to −1°C". Told, not judged. */
export function roadBox(t: Trip): WentBox {
  const parts: string[] = [];
  const r = t.terrain;
  if (r && !terrainProblem(r) && r.climbM >= 1) parts.push(`${Math.round(r.climbM / M_PER_FT).toLocaleString('en-US')} ft climb`);
  const w = t.weather;
  if (w) {
    if (w.snowS >= 60) parts.push(`${hoursText(w.snowS / 3600)} snow`);
    if (w.wetS >= 60) parts.push(`${hoursText(w.wetS / 3600)} rain`);
    if (w.wetS < 60 && w.snowS < 60) parts.push('dry roads');
    if (w.tempMinC !== null && w.tempMinC <= 3) parts.push(`down to ${formatTemp(w.tempMinC)}`);
  }
  return { id: 'road', label: 'Road and weather', text: parts.length ? parts.join(' · ') : '— no recording', tone: parts.length ? 'info' : 'none' };
}

/** One word over the judged boxes: Great (all went well), Good, Mixed, Rough; none when fewer than WORK.ui.judgeMin things could be judged. */
export function wentAnswer(t: Trip, trips: readonly Trip[], now: number): WentAnswer {
  const boxes = [arrivalBox(t), mileageBox(t, trips), pickupBox(t, now), drivingBox(t), roadBox(t)];
  const judged = boxes.filter((b) => b.tone === 'good' || b.tone === 'warn');
  const good = judged.filter((b) => b.tone === 'good').length;
  const caption = t.status === 'closed' ? 'How did it go?' : 'How is it going?';
  if (!judged.length) return { caption, word: null, sub: 'Not enough was recorded to judge this trip.', boxes };
  if (judged.length < WORK.ui.judgeMin) return { caption, word: null, sub: `Too little recorded to judge yet: ${good} of ${judged.length} went well.`, boxes };
  const share = good / judged.length;
  const word = share === 1 ? 'Great' : share >= 0.6 ? 'Good' : share >= 0.4 ? 'Mixed' : 'Rough';
  return { caption, word, sub: `${good} of ${judged.length} went well`, boxes };
}
