// The scale-weight form's checks: pure. Mirrors the bot's `parseLbs` and `saveScale` (load-board-bot `src/weight.js`).
import type { ENTRY } from '../config';

/** "78,000", "78000 lbs", "78k" -> 78000, or null. */
export function parseLbs(text: string): number | null {
  const m = /^(\d[\d,]*(?:\.\d+)?)\s*(k)?\s*(?:lbs?|pounds?|#)?\.?$/i.exec(text.trim());
  if (!m) return null;
  const n = Number((m[1] ?? '').replace(/,/g, '')) * (m[2] ? 1000 : 1);
  return Number.isFinite(n) ? Math.round(n) : null;
}

const lb = (n: number): string => n.toLocaleString('en-US');

export function checkWeight(text: string, limits: typeof ENTRY.weight): { ok: true; scaleLbs: number } | { ok: false; error: string } {
  const n = parseLbs(text);
  if (n === null || n <= 0 || n > limits.maxLbs) return { ok: false, error: `Weight: the scale's total in pounds, like 78000 (up to ${lb(limits.maxLbs)})` };
  if (n <= limits.emptyTruckLbs) return { ok: false, error: `Weight: ${lb(n)} lb is not more than the empty truck and trailer (${lb(limits.emptyTruckLbs)} lb). Use the scale's total` };
  return { ok: true, scaleLbs: n };
}

/** "Load alone: 43,000 lb (truck and trailer 35,000 lb)", or '' while the number is not usable. */
export function cargoLine(text: string, limits: typeof ENTRY.weight): string {
  const r = checkWeight(text, limits);
  return r.ok ? `Load alone: ${lb(r.scaleLbs - limits.emptyTruckLbs)} lb (truck and trailer ${lb(limits.emptyTruckLbs)} lb)` : '';
}
