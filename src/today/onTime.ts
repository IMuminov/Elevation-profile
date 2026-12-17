// Will the load make its delivery appointment? The estimated arrival against the time the load gives for the receiver
// (the end of its window). Pure.
import type { Stop } from '../loads/api';
import { parseStopWhen, stopInstant } from '../loads/time';

export interface OnTime {
  /** 'early': on time or before the appointment (green); 'late': after it (red). */
  kind: 'early' | 'late';
  /** Appointment − arrival (ms): negative when late. */
  marginMs: number;
  /** "+3 h 05 min" before the appointment, "−1 h 45 min" after it (owner, 2026-12-17: the sign and the colour say it). */
  text: string;
}

/** The moment the receiver expects the truck by: the last time written on the delivery stop, on the receiver's clock.
 *  Null when the stop gives a date but no time (nothing to be late for yet) or cannot be read. */
export function dueAt(delivery: Stop | null | undefined): number | null {
  const w = parseStopWhen(delivery?.when);
  return w && w.endMinutes !== null ? stopInstant(delivery, 'end') : null;
}

/** "45 min", "3 h 05 min", "1 d 2 h". */
export function spanText(ms: number): string {
  const min = Math.round(Math.abs(ms) / 60_000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return h >= 24 ? `${Math.floor(h / 24)} d ${h % 24} h` : `${h} h ${String(min % 60).padStart(2, '0')} min`;
}

export function onTime(etaAt: number | null, due: number | null): OnTime | null {
  if (etaAt === null || due === null || !Number.isFinite(etaAt) || !Number.isFinite(due)) return null;
  const marginMs = due - etaAt;
  return marginMs < 0 ? { kind: 'late', marginMs, text: `−${spanText(marginMs)}` } : { kind: 'early', marginMs, text: `+${spanText(marginMs)}` };
}
