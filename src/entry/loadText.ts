// Text for "Add a load": typed, pasted or shared from another app (event `share.text`, PLAN §6.3). Pure.
import { ENTRY } from '../config';

/** Shared text, trimmed and cut to what the bot accepts; null when there is nothing in it. */
export function cleanSharedText(raw: unknown, max: number = ENTRY.loadTextMax): string | null {
  if (typeof raw !== 'string') return null;
  const t = raw.replace(/\r\n?/g, '\n').trim();
  return t ? t.slice(0, max) : null;
}

/** The text of a `share.text` event: `{ text }`, or a plain string. */
export function sharedTextOf(data: unknown): string | null {
  if (typeof data === 'string') return cleanSharedText(data);
  if (typeof data === 'object' && data !== null && 'text' in data) return cleanSharedText((data as { text?: unknown }).text);
  return null;
}

export type LoadTextCheck = { ok: true; text: string; rate: number | null } | { ok: false; error: string; field: 'text' | 'rate' };
export function checkLoadText(text: string, rateText: string, parseRate: (t: string) => { ok: true; rate: number } | { ok: false; error: string }): LoadTextCheck {
  const t = text.trim();
  if (!t) return { ok: false, field: 'text', error: 'Paste the load first.' };
  if (t.length > ENTRY.loadTextMax) return { ok: false, field: 'text', error: `That is too long (up to ${ENTRY.loadTextMax.toLocaleString('en-US')} characters).` };
  if (!rateText.trim()) return { ok: true, text: t, rate: null };
  const r = parseRate(rateText);
  return r.ok ? { ok: true, text: t, rate: r.rate } : { ok: false, field: 'rate', error: r.error };
}
