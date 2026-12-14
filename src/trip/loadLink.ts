// Load ↔ stops, detention (PLAN Part 5.2, pure). The caller geocodes the load's addresses (src/loads/openRoute.ts
// `stopQueries`) and passes the places in; nothing here touches the network.
import { TRIP } from '../config';
import type { LngLat } from '../types';
import { haversine } from '../util/geo';
import type { Stop } from './types';

export type LoadStopKind = 'pickup' | 'delivery';
export interface LoadPlace {
  /** Geocoded address (maybe only a ZIP centre); null when it could not be found. */
  at: LngLat | null;
  /** Which query found it (`loadPlaces.ts`); absent on places made elsewhere. */
  precision?: 'street' | 'city' | 'zip' | null;
  /** The appointment window in epoch ms; null when the message gives no date. */
  fromTs: number | null; toTs: number | null;
  /** "Dallas, TX" for the text block; the zone the times are shown in (the stop's own). */
  label: string; tz: string | null;
}
export interface LoadPlaces { loadId: string; loadNo: string | null; pickup: LoadPlace; delivery: LoadPlace }

export interface Detention {
  loadId: string; loadNo: string | null; kind: LoadStopKind; stopStartTs: number;
  arrivalTs: number; departureTs: number; onSiteS: number; freeS: number; detentionS: number;
  label: string; tz: string | null;
  /** Copy-ready text. */
  text: string;
}
export interface LoadLinkResult { stops: Stop[]; detentions: Detention[]; unmatched: { loadId: string; kind: LoadStopKind }[] }

const hm = (s: number): string => {
  const m = Math.round(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
};
const clock = (ts: number, tz: string | null): string =>
  new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', ...(tz ? { timeZone: tz } : {}) }).format(ts);

/** The copy-ready detention block. */
export function detentionText(d: Omit<Detention, 'text'>): string {
  const what = d.kind === 'pickup' ? 'Pickup' : 'Delivery';
  const lines = [
    `${what} — ${d.loadNo ? `load ${d.loadNo}` : 'load'}, ${d.label}`,
    `Arrived: ${clock(d.arrivalTs, d.tz)}`,
    `Departed: ${clock(d.departureTs, d.tz)}`,
    `Time on site: ${hm(d.onSiteS)} (free time ${hm(d.freeS)})`,
    d.detentionS > 0 ? `Detention: ${hm(d.detentionS)}` : 'Detention: none',
    'Times from the truck’s GPS recorder (arrival and departure at the location).',
  ];
  return lines.join('\n');
}

/** Distance from a time to a window (0 inside). */
const gapTo = (ts: number, from: number, to: number): number => (ts < from ? from - ts : ts > to ? ts - to : 0);

/**
 * The stop that served a place. First pass: stops of at least `loadMinDwellMin` within `loadNearH` of the appointment
 * window and within the radius its precision allows (`loadNearRadiusM`); a stop right at a street address
 * (`loadAtAddressM`) first, then nearest in time, then in distance. Else the old rule: within `loadRadiusM` of the place
 * and `loadSlackH` of the window (a long wait, a late truck), at the address first.
 */
function pick(stops: Stop[], used: Set<number>, p: LoadPlace): number {
  if (!p.at) return -1;
  const timed = p.fromTs !== null && p.toTs !== null;
  const L = TRIP.link;
  // a stop right at a street address is the place itself, before a truck stop or parking down the road nearer in time
  // (drop and hook: the empty trailer dropped in the evening, the night at a truck stop, a short hook in the morning)
  const atAddress = (d: number): boolean => (p.precision ?? 'street') === 'street' && d <= L.loadAtAddressM;
  const free = stops.map((s, i) => ({ s, i, d: haversine(p.at!, [s.lng, s.lat]) })).filter((x) => !used.has(x.i) && x.s.kind !== 'fuel');
  if (timed) {
    const near = L.loadNearH * 3_600_000;
    const radius = L.loadNearRadiusM[p.precision ?? 'street'];
    const first = free
      .filter((x) => x.d <= radius && x.s.endTs - x.s.startTs >= L.loadMinDwellMin * 60_000)
      .map((x) => ({ ...x, gap: x.s.endTs >= p.fromTs! && x.s.startTs <= p.toTs! ? 0 : Math.min(gapTo(x.s.startTs, p.fromTs!, p.toTs!), gapTo(x.s.endTs, p.fromTs!, p.toTs!)) }))
      .filter((x) => x.gap <= near)
      .sort((a, b) => Number(!atAddress(a.d)) - Number(!atAddress(b.d)) || a.gap - b.gap || a.d - b.d)[0];
    if (first) return first.i;
  }
  const slack = L.loadSlackH * 3_600_000;
  let best = -1, bestScore = Infinity;
  for (const { s, i, d } of free) {
    if (d > L.loadRadiusM) continue;
    let score: number;
    if (timed) {
      const gap = Math.min(gapTo(s.startTs, p.fromTs!, p.toTs!), gapTo(s.endTs, p.fromTs!, p.toTs!));
      const inside = s.endTs >= p.fromTs! && s.startTs <= p.toTs!;
      if (!inside && gap > slack) continue;
      score = (atAddress(d) ? 0 : slack) + gap + d;
    } else score = -(s.endTs - s.startTs) + d; // no appointment: the longest stop there
    if (score < bestScore) { bestScore = score; best = i; }
  }
  return best;
}

/** Sets kind pickup/delivery and `loadId` on the matching stops and works out detention. Each stop serves one place. */
export function linkLoads(stops: readonly Stop[], loads: readonly LoadPlaces[], freeH: number = TRIP.link.detentionFreeH): LoadLinkResult {
  const out = stops.map((s) => ({ ...s }));
  const used = new Set<number>();
  const detentions: Detention[] = [];
  const unmatched: LoadLinkResult['unmatched'] = [];
  for (const l of loads) {
    for (const kind of ['pickup', 'delivery'] as const) {
      const p = l[kind];
      const i = pick(out, used, p);
      if (i < 0) { unmatched.push({ loadId: l.loadId, kind }); continue; }
      used.add(i);
      const s = out[i]!;
      out[i] = { ...s, kind, loadId: l.loadId, placeLabel: p.label };
      const onSiteS = (s.endTs - s.startTs) / 1000, freeS = freeH * 3600;
      const base = {
        loadId: l.loadId, loadNo: l.loadNo, kind, stopStartTs: s.startTs, arrivalTs: s.startTs, departureTs: s.endTs,
        onSiteS, freeS, detentionS: Math.max(0, onSiteS - freeS), label: p.label, tz: p.tz,
      };
      detentions.push({ ...base, text: detentionText(base) });
    }
  }
  return { stops: out, detentions, unmatched };
}
