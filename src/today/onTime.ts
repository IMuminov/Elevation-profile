// Will the load make its delivery appointment? The estimated arrival against the time the load gives for the receiver
// (the end of its window). Pure.
import { TODAY_UI } from '../config';
import type { Stop } from '../loads/api';
import { parseStopWhen, stopInstant } from '../loads/time';

export interface OnTime {
  /** 'late': after the appointment; 'tight': less than `TODAY_UI.onTimeTightMin` to spare; 'ok': more. */
  kind: 'ok' | 'tight' | 'late';
  /** Appointment − arrival (ms): negative when late. */
  marginMs: number;
  /** "3 h 05 min to spare" / "only 25 min to spare" / "late by 2 h 10 min". */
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
  if (marginMs < 0) return { kind: 'late', marginMs, text: `late by ${spanText(marginMs)}` };
  const tight = marginMs < TODAY_UI.onTimeTightMin * 60_000;
  return { kind: tight ? 'tight' : 'ok', marginMs, text: `${tight ? 'only ' : ''}${spanText(marginMs)} to spare` };
}
