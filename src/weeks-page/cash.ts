// Money on the Weeks page in the currency of the "$ | UZS" button (owner, 2026-12-18: the page has the button Today
// has): US dollars, or Uzbek sum in thousands with K. The page sets the currency before it draws; the screens read it.
import { moneyIn, type Currency } from '../today/counters';

let current: Currency = { kind: 'usd' };

/** The currency the next drawing uses (the page calls it before each render). */
export function setCash(c: Currency): void { current = c; }

/** "$2,180" or "26,814K". */
export const cash = (usd: number): string => moneyIn(usd, current);
/** A figure or `—`; `est` puts ≈ in front. */
export const cashOr = (usd: number | null, est = false): string => (usd === null ? '—' : `${est ? '≈ ' : ''}${cash(usd)}`);
/** "+$380", "−$214" (no sign under half a dollar). */
export const signedCash = (usd: number): string => `${Math.abs(usd) < 0.5 ? '' : usd < 0 ? '−' : '+'}${cash(Math.abs(usd))}`;
