// The loads and fill-ups as they will look once the waiting changes are sent, so the lists show them at once.
// Pure. Refused changes are not applied (the bot said no).
import { SYNC } from '../config';
import type { Load, LoadsData } from '../loads/api';
import type { Change } from './types';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** The id in `/loads/<id>/<what>` or `/fuelups/<id>/delete`. */
export function targetId(path: string): string | null {
  const m = /^\/(?:loads|fuelups)\/([^/]+)\/(?:rate|weight|stamp|delete)$/.exec(path);
  return m?.[1] ? decodeURIComponent(m[1]) : null;
}

/** A waiting fill-up as the bot would return it (the shape src/fuel/fillups.ts parses), marked `pending`. */
export function pendingFillup(c: Change, now: Date): Record<string, unknown> | null {
  const b = c.body;
  if (!isObj(b) || !str(b.id) || typeof b.gallons !== 'number' || typeof b.pricePerGal !== 'number') return null;
  const place = isObj(b.place) ? b.place : {};
  const geo = typeof place.lat === 'number' && typeof place.lng === 'number';
  const whenIsNow = b.when == null;
  return {
    id: b.id, gallons: b.gallons, pricePerGal: b.pricePerGal, totalUsd: Math.round(b.gallons * b.pricePerGal * 100) / 100,
    odometer: typeof b.odometer === 'number' ? b.odometer : null, engineMinutes: typeof b.engineMinutes === 'number' ? b.engineMinutes : null,
    when: whenIsNow ? new Date(c.createdAt).toISOString() : b.when, whenIsNow,
    location: { lat: geo ? place.lat : null, lng: geo ? place.lng : null, label: str(place.label) ?? str(place.text) },
    ...(b.partial === true ? { partial: true } : {}), ...(typeof b.gaugePct === 'number' ? { gaugePct: b.gaugePct } : {}), addedAt: now.toISOString(), pending: true,
  };
}

const placeholder = (c: Change): Load => ({
  id: `pending-${c.id}`, loadNo: null, broker: 'Reading the load…', pickup: null, delivery: null,
  miles: { deadhead: null, loaded: null, total: null },
  rate: isObj(c.body) && typeof c.body.rate === 'number' ? c.body.rate : null, weight: null, equipment: null, commodity: null, pending: true,
});

/** The fill-up ids the waiting changes delete. */
export function deletedFillupIds(q: readonly Change[]): Set<string> {
  const out = new Set<string>();
  for (const c of q) if (c.state === 'waiting' && c.kind === 'fuelup.delete') { const id = targetId(c.path); if (id) out.add(id); }
  return out;
}

export function applyPending(data: LoadsData, q: readonly Change[], now: Date): LoadsData {
  const waiting = q.filter((c) => c.state === 'waiting');
  if (!waiting.length) return data;
  let loads: Load[] = data.loads.map((l) => ({ ...l }));
  let fuelups: unknown[] = Array.isArray(data.fuelups) ? [...(data.fuelups as unknown[])] : [];
  const touch = (id: string | null, fn: (l: Load) => void): void => {
    const l = loads.find((x) => x.id === id);
    if (l) { fn(l); l.pending = true; }
  };
  for (const c of waiting) {
    const b = isObj(c.body) ? c.body : {};
    switch (c.kind) {
      case 'fuelup.add': {
        const f = pendingFillup(c, now);
        if (f && !fuelups.some((x) => isObj(x) && x.id === f.id)) fuelups = [f, ...fuelups];
        break;
      }
      case 'fuelup.delete': {
        const id = targetId(c.path);
        fuelups = fuelups.filter((x) => !(isObj(x) && x.id === id));
        break;
      }
      case 'load.text': loads = [placeholder(c), ...loads]; break;
      case 'load.rate': touch(targetId(c.path), (l) => { l.rate = typeof b.rate === 'number' ? b.rate : null; }); break;
      case 'load.weight': touch(targetId(c.path), (l) => {
        if (typeof b.scaleLbs === 'number') { l.scaleLbs = b.scaleLbs; l.weight = `${Math.round(b.scaleLbs - SYNC.emptyTruckLbs).toLocaleString('en-US')} lbs`; }
      }); break;
      case 'load.stamp': touch(targetId(c.path), (l) => {
        const field = b.kind === 'delivered' ? 'deliveredAt' : 'pickedUpAt';
        if (typeof b.at === 'string') l[field] = b.at; else delete l[field];
      }); break;
      case 'load.delete': { const id = targetId(c.path); loads = loads.filter((l) => l.id !== id); break; }
    }
  }
  return { ...data, loads, fuelups };
}
